import {
  formatPresetJson,
  generatePattern,
  hex,
  hexColor,
  Keyboard,
  pack,
  parseColor,
  sleep,
  uniformColors,
} from '../protocol/index.js';
import {
  DEFAULT_SWATCHES,
  formatProfileCode,
  selectActiveSwatchColor,
  selectDisplayFrame,
} from '../state/store.js';
import {
  isAbortError,
  listFolderJsonFiles,
  loadPresetFromHandle,
  pickFolder,
  pickJsonFile,
  saveJsonAs,
  writeJsonToHandle,
} from './files.js';
import {
  checkHidSupport,
  getAuthorizedKeyboard,
  isSupportedDevice,
  requestKeyboardDevice,
} from './hid.js';
import { logger } from './logger.js';

const THEME_KEY = 'hx-core-theme';
const PALETTE_KEY = 'hx-core-palette';
const MAX_UNDO = 40;
const PREVIEW_INTERVAL_MS = 33;

/**
 * Load persisted 8-slot swatch palette (falls back to DEFAULT_SWATCHES).
 * @returns {string[]}
 */
export function loadInitialSwatches() {
  try {
    const raw = localStorage.getItem(PALETTE_KEY);
    if (!raw) return [...DEFAULT_SWATCHES];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length === DEFAULT_SWATCHES.length) {
      return parsed.map(item => hexColor(parseColor(item)));
    }
  } catch {
    // ignore storage or parse errors
  }
  return [...DEFAULT_SWATCHES];
}

/** @param {string[]} swatches */
function persistSwatches(swatches) {
  try {
    localStorage.setItem(PALETTE_KEY, JSON.stringify(swatches));
  } catch {
    // ignore storage errors
  }
}

/**
 * Clone a 94-LED frame buffer.
 * @param {import('../types/domain.js').Frame} frame
 * @returns {import('../types/domain.js').Frame}
 */
function cloneFrame(frame) {
  return frame.map(
    rgb =>
      /** @type {import('../types/domain.js').RGB} */ ([
        rgb[0],
        rgb[1],
        rgb[2],
      ]),
  );
}

/**
 * Return true if every LED in `frame` is `[0, 0, 0]`.
 * @param {import('../types/domain.js').Frame} frame
 * @returns {boolean}
 */
function isFrameOff(frame) {
  return frame.every(rgb => rgb[0] === 0 && rgb[1] === 0 && rgb[2] === 0);
}

/**
 * Return true if all LEDs in `frame` share the same colour.
 * @param {import('../types/domain.js').Frame} frame
 * @returns {boolean}
 */
function isFrameUniform(frame) {
  if (!frame.length) return true;
  const [r, g, b] = frame[0];
  return frame.every(rgb => rgb[0] === r && rgb[1] === g && rgb[2] === b);
}

/**
 * Detect initial theme preference (saved choice -> auto).
 * @returns {import('../types/domain.js').Theme}
 */
export function loadInitialTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'auto' || saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

/**
 * Count differing bytes between expected and read-back buffers.
 * @param {Uint8Array} want
 * @param {Uint8Array} got
 * @returns {number}
 */
function countMismatchedBytes(want, got) {
  let bad = 0;
  for (let i = 0; i < want.length; i++) {
    if (want[i] !== got[i]) bad += 1;
  }
  return bad;
}

/**
 * Create the application controller coordinating store, HID, and FS Access.
 * @param {ReturnType<typeof import('../state/store.js').createStore>} store
 */
export function createController(store) {
  /** @type {Keyboard | null} */
  let kb = null;
  /** @type {HIDDevice | null} */
  let device = null;
  let sourceSeq = 0;

  /** @type {Array<{ frames: import('../types/domain.js').Frame[], keypress: import('../types/domain.js').Frame | null, label: string }>} */
  const undoStack = [];
  let strokeActive = false;
  /** @type {{ frames: import('../types/domain.js').Frame[], keypress: import('../types/domain.js').Frame | null, label: string } | null} */
  let strokeSnapshot = null;

  /** @type {AbortController | null} */
  let previewAbort = null;
  /** @type {Promise<void> | null} */
  let previewTask = null;
  let previewPaused = false;

  /** @returns {{ frames: import('../types/domain.js').Frame[], keypress: import('../types/domain.js').Frame | null, label: string }} */
  function captureSnapshot() {
    const s = store.getState().source;
    return {
      frames: s.frames.map(cloneFrame),
      keypress: s.keypress ? cloneFrame(s.keypress) : null,
      label: s.label,
    };
  }

  /** @param {{ frames: import('../types/domain.js').Frame[], keypress: import('../types/domain.js').Frame | null, label: string }} snap */
  function pushUndo(snap) {
    undoStack.push(snap);
    if (undoStack.length > MAX_UNDO) undoStack.shift();
  }

  /** Stop live preview streaming if active and wait for any in-flight write. */
  async function stopPreview() {
    if (previewAbort) {
      previewAbort.abort();
      previewAbort = null;
    }
    const task = previewTask;
    previewTask = null;
    if (store.getState().previewing) {
      store.setState({ previewing: false });
    }
    if (task) {
      await task;
    }
  }

  /**
   * @param {string} message
   * @param {string} [counter]
   * @param {import('../types/domain.js').StatusTone} [tone]
   * @param {number | null} [progress]
   */
  function setStatus(message, counter, tone = 'normal', progress = null) {
    const prev = store.getState().status;
    store.setState({
      status: {
        message,
        counter: counter ?? prev.counter,
        tone,
        progress,
      },
    });
  }

  /**
   * Compute counter text from current preview state.
   * @returns {string}
   */
  function defaultCounter() {
    const s = store.getState();
    if (s.deckTab === 'keypress') {
      return s.keypressAll ? 'KEY-PRESS LAYER' : 'KEY-PRESS · PAINT';
    }
    if (s.deckTab === 'edit') {
      return 'EDIT BASE';
    }
    if (s.source.frames.length > 1) {
      const total = String(s.source.frames.length).padStart(2, '0');
      return `FRAME 01 / ${total}`;
    }
    return '';
  }

  /**
   * Restore idle status readout reflecting connection, source, and slot status.
   */
  function syncIdleStatus() {
    const s = store.getState();
    if (s.connection === 'unsupported') return;
    if (s.connection !== 'connected') {
      if (s.source.error) {
        setStatus('SOURCE ERROR — SEE CONSOLE', '', 'error', null);
      } else {
        setStatus('OFFLINE', defaultCounter(), 'normal', null);
      }
      return;
    }
    if (s.source.error) {
      setStatus('SOURCE ERROR — SEE CONSOLE', '', 'error', null);
      return;
    }
    if (s.previewing) {
      setStatus(
        'PREVIEWING LIVE · NOT SAVED',
        defaultCounter(),
        'accent',
        null,
      );
      return;
    }
    const target = formatProfileCode(s.selectedProfile);
    if (s.activeProfile !== null && s.activeProfile !== s.selectedProfile) {
      const active = formatProfileCode(s.activeProfile);
      setStatus(
        `TARGET P${target} · KEYBOARD ON P${active}`,
        defaultCounter(),
        'normal',
        null,
      );
      return;
    }
    setStatus(`READY · P${target} ACTIVE`, defaultCounter(), 'accent', null);
  }

  /**
   * Guard async device operations with busy state & unified error handling.
   * @param {string} label
   * @param {() => Promise<void>} fn
   */
  async function runDeviceAction(label, fn) {
    const s = store.getState();
    if (s.busy !== null) return;
    if (!kb || s.connection !== 'connected') {
      logger.warn(`${label}: keyboard not connected`);
      setStatus('OFFLINE', defaultCounter(), 'normal', null);
      return;
    }
    await stopPreview();
    store.setState({ busy: label });
    try {
      await fn();
    } catch (err) {
      logger.error(`${label} failed`, err);
      setStatus('FAILED — SEE CONSOLE', defaultCounter(), 'error', null);
    } finally {
      store.setState({ busy: null });
    }
  }

  async function refreshDeviceInfo() {
    if (!kb) return;
    const info = await kb.info();
    const active = await kb.getActiveProfile();
    const brightness = await kb.getBrightness();
    /** @type {import('../types/domain.js').ProfileId} */
    const activeProfile =
      active === 1 || active === 2 || active === 3 ? active : 1;
    store.setState({
      deviceInfo: info,
      activeProfile,
      brightness,
    });
    logger.info(
      `Connected device: ${info.name} | FW ${info.firmware} | variant 0x${hex(info.variant)} | active P0${activeProfile} | brightness ${brightness}/255`,
    );
  }

  /** @param {HIDDevice} target */
  async function attachDevice(target) {
    if (kb) await disconnect();
    store.setState({ connection: 'connecting' });
    setStatus('CONNECTING…', defaultCounter(), 'accent', null);

    const client = new Keyboard(target);
    try {
      await client.open();
    } catch (err) {
      logger.error('Failed to open WebHID device', err);
      store.setState({ connection: 'offline' });
      setStatus(
        'CONNECT FAILED — SEE CONSOLE',
        defaultCounter(),
        'error',
        null,
      );
      return;
    }

    kb = client;
    device = target;
    store.setState({ connection: 'connected' });
    logger.info(
      `Opened HID ${target.productName || 'device'} (${hex(target.vendorId, 4).toUpperCase()}:${hex(target.productId, 4).toUpperCase()})`,
    );

    try {
      await refreshDeviceInfo();
      const active =
        store.getState().activeProfile ?? store.getState().selectedProfile;
      store.setState({ selectedProfile: active });
      syncIdleStatus();
    } catch (err) {
      logger.warn('Initial device read failed', err);
      setStatus('READ FAILED — SEE CONSOLE', defaultCounter(), 'error', null);
    }
  }

  async function disconnect() {
    await stopPreview();
    const prevKb = kb;
    kb = null;
    device = null;
    store.setState({
      connection: 'offline',
      deviceInfo: null,
      activeProfile: null,
      busy: null,
      previewing: false,
    });
    if (prevKb) {
      try {
        await prevKb.close();
      } catch (err) {
        logger.debug('Close error ignored', err);
      }
    }
    logger.info('Keyboard disconnected');
    syncIdleStatus();
  }

  function rebuildPatternSource() {
    const seq = ++sourceSeq;
    const { patternName, patternColor, patternFrames } =
      store.getState().source;
    try {
      const frames = generatePattern(
        `${patternName}:${patternColor.replace(/^#/, '')}`,
        patternFrames,
      );
      if (seq !== sourceSeq) return;
      store.setState(prev => ({
        source: {
          ...prev.source,
          kind: 'pattern',
          frames,
          label: `${patternName.toUpperCase()} ${patternColor.toUpperCase()}`,
          error: null,
          fileName: null,
        },
      }));
    } catch (err) {
      if (seq !== sourceSeq) return;
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('Pattern generation error', err);
      store.setState(prev => ({
        source: {
          ...prev.source,
          frames: [],
          label: '',
          error: msg,
        },
      }));
    }
  }

  /**
   * Build the JSON payload representing the current source.
   * @returns {{ suggestedName: string, data: unknown }}
   */
  function buildSavePayload() {
    const s = store.getState();
    const code = formatProfileCode(s.selectedProfile);
    if (s.source.frames.length) {
      const data = formatPresetJson({
        name: s.source.label || `profile-${code}`,
        frames: s.source.frames,
        keypress: s.source.keypress,
        reactive: s.source.reactive,
      });
      return {
        suggestedName:
          s.files.activeFileName || s.source.fileName || `profile-${code}.json`,
        data,
      };
    }
    throw new Error('Nothing loaded to save');
  }

  const actions = {
    async boot() {
      rebuildPatternSource();
      const support = checkHidSupport();
      if (!support.supported) {
        store.setState({ connection: 'unsupported' });
        setStatus(support.reason || 'WEBHID UNAVAILABLE', '—', 'error', null);
        logger.warn(support.reason);
        return;
      }

      navigator.hid?.addEventListener('disconnect', event => {
        if (event.device === device) {
          logger.warn('USB disconnect event received');
          void disconnect();
        }
      });
      navigator.hid?.addEventListener('connect', event => {
        if (isSupportedDevice(event.device)) {
          logger.info(
            `Keyboard detected (${hex(event.device.vendorId, 4).toUpperCase()}:${hex(event.device.productId, 4).toUpperCase()})`,
          );
        }
      });

      try {
        const authorized = await getAuthorizedKeyboard();
        if (authorized) {
          logger.info('Found previously authorized keyboard; reconnecting');
          await attachDevice(authorized);
        }
      } catch (err) {
        logger.warn('Failed to enumerate authorized WebHID devices', err);
      }
      syncIdleStatus();
    },

    /** @param {import('../types/domain.js').Theme} theme */
    setTheme(theme) {
      if (theme !== 'auto' && theme !== 'dark' && theme !== 'light') return;
      try {
        localStorage.setItem(THEME_KEY, theme);
      } catch {
        // ignore
      }
      store.setState({ theme });
    },

    async toggleConnection() {
      if (store.getState().busy !== null) return;
      if (kb) {
        await disconnect();
        return;
      }
      try {
        const chosen = await requestKeyboardDevice();
        if (!chosen) {
          logger.info('Device picker cancelled');
          return;
        }
        await attachDevice(chosen);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'NotFoundError') {
          logger.info('No matching keyboard selected');
          return;
        }
        logger.error('Connection request failed', err);
        setStatus('CONNECT FAILED — SEE CONSOLE', '', 'error', null);
      }
    },

    /** @param {import('../types/domain.js').ProfileId} profile */
    selectProfile(profile) {
      store.setState({ selectedProfile: profile, hoverText: null });
      syncIdleStatus();
    },

    async activateSelectedProfile() {
      const profile = store.getState().selectedProfile;
      await runDeviceAction('Activate profile', async () => {
        if (!kb) return;
        await kb.setActiveProfile(profile);
        const got = await kb.getActiveProfile();
        /** @type {import('../types/domain.js').ProfileId} */
        const active = got === 1 || got === 2 || got === 3 ? got : profile;
        store.setState({ activeProfile: active, optionsOpen: false });
        setStatus(
          `ACTIVE · PROFILE ${formatProfileCode(active)}`,
          '',
          'accent',
          null,
        );
        logger.info(`Active profile set to P0${active}`);
      });
    },

    /** @param {number} level */
    setBrightnessLocal(level) {
      const clamped = Math.max(0, Math.min(255, Math.round(level)));
      store.setState({ brightness: clamped });
    },

    /** @param {number} level */
    async commitBrightness(level) {
      const clamped = Math.max(0, Math.min(255, Math.round(level)));
      store.setState({ brightness: clamped });
      if (
        !kb ||
        store.getState().connection !== 'connected' ||
        store.getState().busy !== null
      )
        return;
      previewPaused = true;
      try {
        await kb.setBrightness(clamped);
        const got = await kb.getBrightness();
        store.setState({ brightness: got });
        logger.info(`Brightness set to ${got}/255`);
      } catch (err) {
        logger.error('Failed to set brightness', err);
        setStatus('FAILED — SEE CONSOLE', defaultCounter(), 'error', null);
      } finally {
        previewPaused = false;
      }
    },

    /** @param {import('../types/domain.js').DeckTab} tab */
    setDeckTab(tab) {
      store.setState({ deckTab: tab });
      syncIdleStatus();
    },

    /** @param {boolean} [open] */
    setFilesDrawerOpen(open) {
      const next = open ?? !store.getState().filesDrawerOpen;
      store.setState({ filesDrawerOpen: next, optionsOpen: false });
    },

    /** @param {boolean} [open] */
    setOptionsOpen(open) {
      const next = open ?? !store.getState().optionsOpen;
      store.setState({ optionsOpen: next, filesDrawerOpen: false });
    },

    closeOverlays() {
      if (store.getState().filesDrawerOpen || store.getState().optionsOpen) {
        store.setState({ filesDrawerOpen: false, optionsOpen: false });
      }
    },

    /** @param {string | null} text */
    setHoverText(text) {
      store.setState({ hoverText: text });
    },

    /** @param {Partial<import('../types/domain.js').SourceState>} patch */
    updatePattern(patch) {
      store.setState(prev => ({
        source: { ...prev.source, ...patch, kind: 'pattern' },
        files: { ...prev.files, dirty: true },
      }));
      rebuildPatternSource();
      syncIdleStatus();
    },

    /** @param {Partial<import('../types/domain.js').UploadOptionsState>} patch */
    updateUploadOptions(patch) {
      store.setState(prev => ({
        uploadOptions: { ...prev.uploadOptions, ...patch },
      }));
    },

    /**
     * Select one of the 8 swatch slots for `'edit'` or `'keypress'`.
     * @param {'edit' | 'keypress'} target
     * @param {number} index
     */
    selectSwatch(target, index) {
      const s = store.getState();
      if (index < 0 || index >= s.palette.swatches.length) return;
      if (target === 'edit') {
        store.setState(prev => ({
          palette: { ...prev.palette, editorIndex: index },
        }));
        return;
      }
      const hexVal = s.palette.swatches[index];
      if (!s.keypressAll) {
        store.setState(prev => ({
          palette: { ...prev.palette, keypressIndex: index },
        }));
        return;
      }
      const rgb = parseColor(hexVal);
      const isOff = rgb[0] === 0 && rgb[1] === 0 && rgb[2] === 0;
      pushUndo(captureSnapshot());
      store.setState(prev => ({
        palette: { ...prev.palette, keypressIndex: index },
        source: {
          ...prev.source,
          keypress: isOff ? null : uniformColors(rgb),
        },
        files: { ...prev.files, dirty: true },
      }));
    },

    /**
     * Update the colour stored in swatch slot `index` and persist to storage.
     * @param {'edit' | 'keypress'} target
     * @param {number} index
     * @param {string} hexVal
     */
    updateSwatchColor(target, index, hexVal) {
      const s = store.getState();
      if (index < 0 || index >= s.palette.swatches.length) return;
      const rgb = parseColor(hexVal);
      const normalized = hexColor(rgb);
      const swatches = [...s.palette.swatches];
      swatches[index] = normalized;
      persistSwatches(swatches);

      if (target === 'keypress' && s.keypressAll) {
        const isOff = rgb[0] === 0 && rgb[1] === 0 && rgb[2] === 0;
        store.setState(prev => ({
          palette: { ...prev.palette, swatches, keypressIndex: index },
          source: {
            ...prev.source,
            keypress: isOff ? null : uniformColors(rgb),
          },
          files: { ...prev.files, dirty: true },
        }));
        return;
      }

      store.setState(prev => ({
        palette: {
          ...prev.palette,
          swatches,
          editorIndex: target === 'edit' ? index : prev.palette.editorIndex,
          keypressIndex:
            target === 'keypress' ? index : prev.palette.keypressIndex,
        },
      }));
    },

    /** @param {boolean} all */
    setKeypressAll(all) {
      const s = store.getState();
      if (s.keypressAll === all) return;
      if (all) {
        const rgb = parseColor(selectActiveSwatchColor(s, 'keypress'));
        const isOff = rgb[0] === 0 && rgb[1] === 0 && rgb[2] === 0;
        pushUndo(captureSnapshot());
        store.setState(prev => ({
          keypressAll: true,
          source: {
            ...prev.source,
            keypress: isOff ? null : uniformColors(rgb),
          },
          files: { ...prev.files, dirty: true },
        }));
      } else {
        store.setState({ keypressAll: false });
      }
      syncIdleStatus();
    },

    toggleKeypressReactive() {
      store.setState(prev => ({
        source: { ...prev.source, reactive: !prev.source.reactive },
        files: { ...prev.files, dirty: true },
      }));
    },

    beginPaintStroke() {
      strokeActive = true;
      strokeSnapshot = captureSnapshot();
    },

    endPaintStroke() {
      strokeActive = false;
      strokeSnapshot = null;
    },

    /** @param {number} index */
    paintKey(index) {
      const s = store.getState();
      if (s.deckTab === 'edit') {
        const rgb = parseColor(selectActiveSwatchColor(s, 'edit'));
        const baseFrame = s.source.frames.length
          ? cloneFrame(s.source.frames[0])
          : uniformColors([0, 0, 0]);
        const cur = baseFrame[index];
        const unchanged =
          cur &&
          cur[0] === rgb[0] &&
          cur[1] === rgb[1] &&
          cur[2] === rgb[2] &&
          s.source.frames.length === 1;
        if (unchanged) return;

        if (strokeActive) {
          if (strokeSnapshot) {
            pushUndo(strokeSnapshot);
            strokeSnapshot = null;
          }
        } else {
          pushUndo(captureSnapshot());
        }

        baseFrame[index] = [rgb[0], rgb[1], rgb[2]];
        store.setState(prev => ({
          source: {
            ...prev.source,
            frames: [baseFrame],
            label: prev.source.fileName ? prev.source.label : 'CUSTOM',
            error: null,
          },
          files: { ...prev.files, dirty: true },
        }));
        return;
      }

      if (s.deckTab === 'keypress' && !s.keypressAll) {
        const rgb = parseColor(selectActiveSwatchColor(s, 'keypress'));
        const kpFrame = s.source.keypress
          ? cloneFrame(s.source.keypress)
          : uniformColors([0, 0, 0]);
        const cur = kpFrame[index];
        if (
          cur &&
          cur[0] === rgb[0] &&
          cur[1] === rgb[1] &&
          cur[2] === rgb[2]
        ) {
          return;
        }

        if (strokeActive) {
          if (strokeSnapshot) {
            pushUndo(strokeSnapshot);
            strokeSnapshot = null;
          }
        } else {
          pushUndo(captureSnapshot());
        }

        kpFrame[index] = [rgb[0], rgb[1], rgb[2]];
        store.setState(prev => ({
          source: {
            ...prev.source,
            keypress: isFrameOff(kpFrame) ? null : kpFrame,
          },
          files: { ...prev.files, dirty: true },
        }));
      }
    },

    undoPaint() {
      const snap = undoStack.pop();
      if (!snap) return;
      store.setState(prev => ({
        source: {
          ...prev.source,
          frames: snap.frames,
          keypress: snap.keypress,
          label: snap.label,
        },
        files: { ...prev.files, dirty: true },
      }));
      syncIdleStatus();
    },

    async togglePreview() {
      if (store.getState().previewing) {
        await stopPreview();
        syncIdleStatus();
        return;
      }
      const s = store.getState();
      if (!kb || s.connection !== 'connected' || s.busy !== null) return;

      const controller = new AbortController();
      previewAbort = controller;
      store.setState({ previewing: true });
      syncIdleStatus();

      let animIndex = 0;
      previewTask = (async () => {
        try {
          while (!controller.signal.aborted && kb) {
            if (!previewPaused) {
              const cur = store.getState();
              const frame =
                selectDisplayFrame(cur, animIndex) ?? uniformColors([0, 0, 0]);
              if (cur.deckTab === 'pattern' && cur.source.frames.length > 1) {
                animIndex = (animIndex + 1) % cur.source.frames.length;
              } else {
                animIndex = 0;
              }
              await kb.stream(pack(frame));
            }
            if (controller.signal.aborted) break;
            await sleep(PREVIEW_INTERVAL_MS);
          }
        } catch (err) {
          if (!controller.signal.aborted) {
            logger.error('Live preview failed', err);
            setStatus(
              'PREVIEW FAILED — SEE CONSOLE',
              defaultCounter(),
              'error',
              null,
            );
          }
        } finally {
          if (previewAbort === controller) {
            previewAbort = null;
          }
          if (store.getState().previewing) {
            store.setState({ previewing: false });
          }
        }
      })();
    },

    async openFile() {
      try {
        const handle = await pickJsonFile();
        if (!handle) return;
        await actions.openFileHandle(handle);
      } catch (err) {
        if (isAbortError(err)) return;
        logger.error('Open file failed', err);
        setStatus('OPEN FAILED — SEE CONSOLE', defaultCounter(), 'error', null);
      }
    },

    async openFolder() {
      try {
        const folderHandle = await pickFolder();
        if (!folderHandle) return;
        const entries = await listFolderJsonFiles(folderHandle);
        store.setState(prev => ({
          files: {
            ...prev.files,
            folderHandle,
            folderName: folderHandle.name,
            entries,
          },
          filesDrawerOpen: true,
        }));
        logger.info(
          `Linked folder "${folderHandle.name}" (${entries.length} JSON files)`,
        );
      } catch (err) {
        if (isAbortError(err)) return;
        logger.error('Open folder failed', err);
        setStatus(
          'FOLDER FAILED — SEE CONSOLE',
          defaultCounter(),
          'error',
          null,
        );
      }
    },

    /** @param {FileSystemFileHandle} handle */
    async openFileHandle(handle) {
      const seq = ++sourceSeq;
      try {
        const parsed = await loadPresetFromHandle(handle);
        if (seq !== sourceSeq) return;
        const kpUniform = parsed.keypress
          ? isFrameUniform(parsed.keypress)
          : true;
        undoStack.length = 0;
        strokeSnapshot = null;
        store.setState(prev => ({
          keypressAll: kpUniform,
          source: {
            ...prev.source,
            kind: 'file',
            frames: parsed.frames,
            keypress: parsed.keypress,
            reactive: parsed.reactive,
            label: parsed.name?.trim() || parsed.fileName,
            fileName: parsed.fileName,
            error: null,
          },
          files: {
            ...prev.files,
            activeFileHandle: handle,
            activeFileName: handle.name,
            dirty: false,
          },
          filesDrawerOpen: false,
        }));
        logger.info(
          `Loaded "${handle.name}" (${parsed.frames.length} frame(s)${parsed.keypress ? ', with keypress layer' : ''})`,
        );
        syncIdleStatus();
      } catch (err) {
        if (seq !== sourceSeq) return;
        logger.error(`Failed to parse "${handle.name}"`, err);
        setStatus('INVALID JSON — SEE CONSOLE', '', 'error', null);
      }
    },

    async saveCurrentFile() {
      const handle = store.getState().files.activeFileHandle;
      if (!handle) {
        await actions.saveFileAs();
        return;
      }
      try {
        const { data } = buildSavePayload();
        await writeJsonToHandle(handle, data);
        store.setState(prev => ({
          files: { ...prev.files, dirty: false },
        }));
        setStatus(
          `SAVED · ${handle.name.toUpperCase()}`,
          defaultCounter(),
          'accent',
          null,
        );
        logger.info(`Saved "${handle.name}"`);
      } catch (err) {
        if (isAbortError(err)) return;
        logger.error('Save failed', err);
        setStatus('SAVE FAILED — SEE CONSOLE', defaultCounter(), 'error', null);
      }
    },

    async saveFileAs() {
      try {
        const { suggestedName, data } = buildSavePayload();
        const handle = await saveJsonAs(suggestedName, data);
        const dir = store.getState().files.folderHandle;
        const entries = dir
          ? await listFolderJsonFiles(dir)
          : store.getState().files.entries;
        store.setState(prev => ({
          files: {
            ...prev.files,
            activeFileHandle: handle,
            activeFileName: handle.name,
            entries,
            dirty: false,
          },
        }));
        setStatus(
          `SAVED · ${handle.name.toUpperCase()}`,
          defaultCounter(),
          'accent',
          null,
        );
        logger.info(`Saved as "${handle.name}"`);
      } catch (err) {
        if (isAbortError(err)) return;
        logger.error('Save As failed', err);
        setStatus('SAVE FAILED — SEE CONSOLE', defaultCounter(), 'error', null);
      }
    },

    async runPrimaryAction() {
      await actions.uploadSource();
    },

    async uploadSource() {
      const s = store.getState();
      const profile = s.selectedProfile;
      const code = formatProfileCode(profile);
      const { frames, keypress, reactive } = s.source;
      const { delayMs } = s.uploadOptions;

      if (!frames.length) {
        setStatus('NO SOURCE LOADED', '', 'error', null);
        return;
      }
      if (frames.length > 255) {
        setStatus('MAX 255 FRAMES', `${frames.length}`, 'error', null);
        return;
      }

      await runDeviceAction('Upload animation', async () => {
        if (!kb) return;
        const total = String(frames.length).padStart(2, '0');
        setStatus(`READING P${code} STORE…`, `00 / ${total}`, 'accent', 0.05);

        const peak = await kb.uploadAnimation(profile, frames, {
          delayMs,
          reactive,
          onProgress: p => {
            if (p.phase === 'store') {
              setStatus(
                `UPLOADING TO P${code}…`,
                `00 / ${total}`,
                'accent',
                0.1,
              );
            } else {
              const cur = String(p.frame).padStart(2, '0');
              setStatus(
                `UPLOADING TO P${code}…`,
                `${cur} / ${total}`,
                'accent',
                p.frame / p.frames,
              );
            }
          },
        });
        logger.info(
          `Uploaded ${frames.length} frame(s) to P${code}, peak ${hexColor(peak)}, reactive ${reactive ? 'on' : 'off'}`,
        );

        const kpColors = keypress ?? uniformColors([0, 0, 0]);
        setStatus(
          `WRITING P${code} KEY-PRESS…`,
          `${total} / ${total}`,
          'accent',
          1,
        );
        const result = await kb.saveProfile(profile, kpColors);
        if (!result.exact) {
          logger.warn(
            `Key-press mismatch: ${countMismatchedBytes(result.want, result.got)} bytes differ`,
          );
        } else {
          logger.info(
            `Key-press layer updated on P${code} (${keypress ? 'from file' : 'off'}, exact read-back)`,
          );
        }

        await kb.setActiveProfile(profile);
        store.setState({ activeProfile: profile });
        setStatus(
          `SAVED TO P${code}`,
          `FRAME ${total} / ${total}`,
          'accent',
          null,
        );
      });
    },
  };

  return actions;
}

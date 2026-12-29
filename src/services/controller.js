// SPDX-License-Identifier: GPL-2.0-or-later

import {
  generatePattern,
  hex,
  hexColor,
  histogram,
  Keyboard,
  parseColor,
  uniformColors,
  unpack,
} from '../protocol/index.js';
import { formatProfileCode } from '../state/store.js';
import {
  isAbortError,
  listFolderJsonFiles,
  loadKeypressFromHandle,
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

/**
 * Detect initial theme preference (saved choice -> system preference -> dark).
 * @returns {import('../types/domain.js').Theme}
 */
export function loadInitialTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage errors
  }
  if (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: light)').matches
  ) {
    return 'light';
  }
  return 'dark';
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
  /** @type {AbortController | null} */
  let liveAbort = null;
  let sourceSeq = 0;

  /**
   * @param {string} message
   * @param {string} [counter]
   * @param {import('../types/domain.js').LcdTone} [tone]
   * @param {number | null} [progress]
   */
  function setLcd(message, counter, tone = 'normal', progress = null) {
    const prev = store.getState().lcd;
    store.setState({
      lcd: {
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
    if (s.previewMode === 'source' && s.source.frames.length) {
      const total = String(s.source.frames.length).padStart(2, '0');
      return `FRAME 01 / ${total}`;
    }
    return '87 KEYS';
  }

  /**
   * Restore idle LCD readout reflecting connection & preview mode.
   */
  function syncIdleLcd() {
    const s = store.getState();
    if (s.connection === 'unsupported') return;
    if (s.connection !== 'connected') {
      if (s.previewMode === 'source' && s.source.frames.length) {
        setLcd('OFFLINE · SOURCE PREVIEW', defaultCounter(), 'normal', null);
      } else {
        setLcd('OFFLINE · CONNECT TO READ PROFILES', '87 KEYS', 'normal', null);
      }
      return;
    }
    if (s.previewMode === 'source') {
      if (s.source.error) {
        setLcd('SOURCE ERROR — SEE CONSOLE', '00 KEYS', 'error', null);
      } else {
        const label = s.source.fileName
          ? `READY · ${s.source.fileName.toUpperCase()}`
          : 'READY · SOURCE PREVIEW';
        setLcd(label, defaultCounter(), 'accent', null);
      }
    } else {
      const p = formatProfileCode(s.selectedProfile);
      const loaded = s.profiles[s.selectedProfile] !== null;
      setLcd(
        loaded ? `READY · PROFILE ${p} BANK` : `PROFILE ${p} · CLICK READ`,
        '87 KEYS',
        'normal',
        null,
      );
    }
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
      setLcd('OFFLINE · CONNECT TO READ PROFILES', '87 KEYS', 'normal', null);
      return;
    }
    store.setState({ busy: label });
    try {
      await fn();
    } catch (err) {
      logger.error(`${label} failed`, err);
      setLcd('FAILED — SEE CONSOLE', defaultCounter(), 'error', null);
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
    let reactive = store.getState().keypressReactive;
    try {
      const cfg = await kb.readConfig(store.getState().selectedProfile);
      reactive = cfg[12] !== 0x00;
    } catch (err) {
      logger.debug('Could not read config for reactive state', err);
    }
    store.setState({
      deviceInfo: info,
      activeProfile,
      brightness,
      keypressReactive: reactive,
    });
    logger.info(
      `Connected device: ${info.name} | FW ${info.firmware} | variant 0x${hex(info.variant)} | active P0${activeProfile} | brightness ${brightness}/255`,
    );
  }

  /**
   * Read per-key bank (`0x22`) for a single profile.
   * @param {import('../types/domain.js').ProfileId} profile
   */
  async function readSingleBank(profile) {
    if (!kb) return;
    const colors = unpack(await kb.readProfile(profile));
    logger.info(`Profile ${profile} bank:`, histogram(colors));
    store.setState(prev => ({
      profiles: { ...prev.profiles, [profile]: colors },
    }));
  }

  /** @param {HIDDevice} target */
  async function attachDevice(target) {
    if (kb) await disconnect();
    store.setState({ connection: 'connecting' });
    setLcd('CONNECTING…', '87 KEYS', 'accent', null);

    const client = new Keyboard(target);
    try {
      await client.open();
    } catch (err) {
      logger.error('Failed to open WebHID device', err);
      store.setState({ connection: 'offline' });
      setLcd('CONNECT FAILED — SEE CONSOLE', '87 KEYS', 'error', null);
      return;
    }

    kb = client;
    device = target;
    store.setState({
      connection: 'connected',
      profiles: { 1: null, 2: null, 3: null },
    });
    logger.info(
      `Opened HID ${target.productName || 'device'} (${hex(target.vendorId, 4).toUpperCase()}:${hex(target.productId, 4).toUpperCase()})`,
    );

    try {
      await refreshDeviceInfo();
      setLcd('READING PROFILES…', '01 / 03', 'accent', 0.15);
      for (const p of /** @type {const} */ ([1, 2, 3])) {
        await readSingleBank(p);
        setLcd('READING PROFILES…', `0${p} / 03`, 'accent', p / 3);
      }
      const active =
        store.getState().activeProfile ?? store.getState().selectedProfile;
      store.setState({ selectedProfile: active });
      syncIdleLcd();
    } catch (err) {
      logger.warn('Initial device read failed', err);
      setLcd('READ FAILED — SEE CONSOLE', '87 KEYS', 'error', null);
    }
  }

  async function disconnect() {
    if (liveAbort) liveAbort.abort();
    const prevKb = kb;
    kb = null;
    device = null;
    store.setState({
      connection: 'offline',
      deviceInfo: null,
      activeProfile: null,
      profiles: { 1: null, 2: null, 3: null },
      busy: null,
      live: { ...store.getState().live, running: false },
    });
    if (prevKb) {
      try {
        await prevKb.close();
      } catch (err) {
        logger.debug('Close error ignored', err);
      }
    }
    logger.info('Keyboard disconnected');
    syncIdleLcd();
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
          keypress: null,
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
          keypress: null,
          label: '',
          error: msg,
        },
      }));
    }
  }

  /**
   * Build the JSON payload representing the current source or selected bank.
   * @returns {{ suggestedName: string, data: unknown }}
   */
  function buildSavePayload() {
    const s = store.getState();
    const code = formatProfileCode(s.selectedProfile);
    if (s.previewMode === 'keyboard' && s.profiles[s.selectedProfile]) {
      return {
        suggestedName: `profile-${code}.json`,
        data: s.profiles[s.selectedProfile],
      };
    }
    if (s.source.frames.length) {
      /** @type {Record<string, unknown>} */
      const payload = {
        name: s.source.label || `profile-${code}`,
        frames: s.source.frames,
      };
      if (s.source.keypress) payload.keypress = s.source.keypress;
      return {
        suggestedName:
          s.files.activeFileName || s.source.fileName || `profile-${code}.json`,
        data: payload,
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
        setLcd(support.reason || 'WEBHID UNAVAILABLE', '—', 'error', null);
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
      syncIdleLcd();
    },

    toggleTheme() {
      const next = store.getState().theme === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        // ignore
      }
      store.setState({ theme: next });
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
        setLcd('CONNECT FAILED — SEE CONSOLE', '87 KEYS', 'error', null);
      }
    },

    /** @param {import('../types/domain.js').ProfileId} profile */
    selectProfile(profile) {
      store.setState({ selectedProfile: profile, hoverText: null });
      if (
        kb &&
        store.getState().connection === 'connected' &&
        store.getState().busy === null
      ) {
        void kb
          .readConfig(profile)
          .then(cfg => {
            if (store.getState().selectedProfile === profile) {
              store.setState({ keypressReactive: cfg[12] !== 0x00 });
            }
          })
          .catch(err => logger.debug('Config read skipped', err));
      }
      syncIdleLcd();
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
        setLcd(
          `ACTIVE · PROFILE ${formatProfileCode(active)}`,
          '87 KEYS',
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
      try {
        await kb.setBrightness(clamped);
        const got = await kb.getBrightness();
        store.setState({ brightness: got });
        logger.info(`Brightness set to ${got}/255`);
      } catch (err) {
        logger.error('Failed to set brightness', err);
        setLcd('FAILED — SEE CONSOLE', defaultCounter(), 'error', null);
      }
    },

    /** @param {import('../types/domain.js').PreviewMode} mode */
    setPreviewMode(mode) {
      store.setState({ previewMode: mode, hoverText: null });
      syncIdleLcd();
    },

    /** @param {import('../types/domain.js').DeckTab} tab */
    setDeckTab(tab) {
      store.setState({ deckTab: tab });
      if (tab === 'live') {
        const s = store.getState();
        setLcd(
          'LIVE MODE · TEMPORARY STREAM',
          `${s.live.seconds.toFixed(1).padStart(4, '0')} S`,
          'normal',
          null,
        );
      } else {
        syncIdleLcd();
      }
    },

    async readSelectedProfile() {
      const profile = store.getState().selectedProfile;
      const code = formatProfileCode(profile);
      await runDeviceAction(`Read P${code}`, async () => {
        setLcd(`READING PROFILE ${code}…`, '87 KEYS', 'accent', 0.4);
        await readSingleBank(profile);
        store.setState({ previewMode: 'keyboard' });
        setLcd(`READ · PROFILE ${code}`, '87 KEYS', 'accent', null);
      });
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
        previewMode: 'source',
        files: { ...prev.files, dirty: true },
      }));
      rebuildPatternSource();
      syncIdleLcd();
    },

    /** @param {Partial<import('../types/domain.js').UploadOptionsState>} patch */
    updateUploadOptions(patch) {
      store.setState(prev => ({
        uploadOptions: { ...prev.uploadOptions, ...patch },
      }));
    },

    /** @param {string} hexVal */
    setKeypressColor(hexVal) {
      store.setState({ keypressColor: hexVal });
    },

    /** @param {boolean} enabled */
    setKeypressReactive(enabled) {
      store.setState({ keypressReactive: enabled });
    },

    /** @param {Partial<import('../types/domain.js').LiveState>} patch */
    updateLive(patch) {
      store.setState(prev => {
        const nextLive = { ...prev.live, ...patch };
        return {
          live: nextLive,
          lcd:
            prev.deckTab === 'live' && !nextLive.running
              ? {
                  message: 'LIVE MODE · TEMPORARY STREAM',
                  counter: `${nextLive.seconds.toFixed(1).padStart(4, '0')} S`,
                  tone: 'normal',
                  progress: null,
                }
              : prev.lcd,
        };
      });
    },

    async openFile() {
      try {
        const handle = await pickJsonFile();
        if (!handle) return;
        await actions.openFileHandle(handle);
      } catch (err) {
        if (isAbortError(err)) return;
        logger.error('Open file failed', err);
        setLcd('OPEN FAILED — SEE CONSOLE', defaultCounter(), 'error', null);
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
        setLcd('FOLDER FAILED — SEE CONSOLE', defaultCounter(), 'error', null);
      }
    },

    /** @param {FileSystemFileHandle} handle */
    async openFileHandle(handle) {
      const seq = ++sourceSeq;
      try {
        const parsed = await loadPresetFromHandle(handle);
        if (seq !== sourceSeq) return;
        store.setState(prev => ({
          source: {
            ...prev.source,
            kind: 'file',
            frames: parsed.frames,
            keypress: parsed.keypress,
            label: parsed.name || parsed.fileName,
            fileName: parsed.fileName,
            error: null,
          },
          previewMode: 'source',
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
        syncIdleLcd();
      } catch (err) {
        if (seq !== sourceSeq) return;
        logger.error(`Failed to parse "${handle.name}"`, err);
        setLcd('INVALID JSON — SEE CONSOLE', '00 KEYS', 'error', null);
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
        setLcd(
          `SAVED · ${handle.name.toUpperCase()}`,
          defaultCounter(),
          'accent',
          null,
        );
        logger.info(`Saved "${handle.name}"`);
      } catch (err) {
        if (isAbortError(err)) return;
        logger.error('Save failed', err);
        setLcd('SAVE FAILED — SEE CONSOLE', defaultCounter(), 'error', null);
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
        setLcd(
          `SAVED · ${handle.name.toUpperCase()}`,
          defaultCounter(),
          'accent',
          null,
        );
        logger.info(`Saved as "${handle.name}"`);
      } catch (err) {
        if (isAbortError(err)) return;
        logger.error('Save As failed', err);
        setLcd('SAVE FAILED — SEE CONSOLE', defaultCounter(), 'error', null);
      }
    },

    async loadKeypressFromFile() {
      try {
        const handle = await pickJsonFile();
        if (!handle) return;
        const { colors, fileName } = await loadKeypressFromHandle(handle);
        const profile = store.getState().selectedProfile;
        const code = formatProfileCode(profile);
        await runDeviceAction('Apply key-press file', async () => {
          if (!kb) return;
          setLcd(`WRITING P${code} KEY-PRESS…`, '87 KEYS', 'accent', 0.5);
          const result = await kb.saveProfile(profile, colors);
          const readColors = unpack(result.got);
          store.setState(prev => ({
            profiles: { ...prev.profiles, [profile]: readColors },
            previewMode: 'keyboard',
          }));
          if (!result.exact) {
            logger.warn(
              `Key-press bank mismatch: ${countMismatchedBytes(result.want, result.got)} bytes differ`,
            );
            setLcd('MISMATCH — SEE CONSOLE', '87 KEYS', 'error', null);
          } else {
            logger.info(`Applied key-press file "${fileName}" to P${code}`);
            setLcd(
              `SAVED · ${fileName.toUpperCase()}`,
              '87 KEYS',
              'accent',
              null,
            );
          }
        });
      } catch (err) {
        if (isAbortError(err)) return;
        logger.error('Failed to load key-press file', err);
        setLcd('INVALID JSON — SEE CONSOLE', '87 KEYS', 'error', null);
      }
    },

    async runPrimaryAction() {
      const s = store.getState();
      if (s.deckTab === 'live') {
        if (s.live.running) {
          actions.stopLive();
        } else {
          await actions.startLive();
        }
        return;
      }
      if (s.deckTab === 'keypress') {
        await actions.applyKeypressSettings();
        return;
      }
      await actions.uploadSource();
    },

    async uploadSource() {
      const s = store.getState();
      const profile = s.selectedProfile;
      const code = formatProfileCode(profile);
      const { frames, keypress } = s.source;
      const { keypressMode, reactive, delayMs } = s.uploadOptions;

      if (!frames.length) {
        setLcd('NO SOURCE LOADED', '00 KEYS', 'error', null);
        return;
      }
      if (frames.length > 255) {
        setLcd('MAX 255 FRAMES', `${frames.length}`, 'error', null);
        return;
      }

      await runDeviceAction('Upload animation', async () => {
        if (!kb) return;
        const total = String(frames.length).padStart(2, '0');
        setLcd(`READING P${code} STORE…`, `00 / ${total}`, 'accent', 0.05);

        const peak = await kb.uploadAnimation(profile, frames, {
          delayMs,
          reactive,
          onProgress: p => {
            if (p.phase === 'store') {
              setLcd(`UPLOADING TO P${code}…`, `00 / ${total}`, 'accent', 0.1);
            } else {
              const cur = String(p.frame).padStart(2, '0');
              setLcd(
                `UPLOADING TO P${code}…`,
                `${cur} / ${total}`,
                'accent',
                p.frame / p.frames,
              );
            }
          },
        });
        logger.info(
          `Uploaded ${frames.length} frame(s) to P${code}, peak ${hexColor(peak)}`,
        );

        /** @type {import('../types/domain.js').Frame | null} */
        let kpColors = null;
        if (keypressMode === 'match') {
          kpColors = keypress ?? uniformColors(peak);
        } else if (keypressMode === 'clear') {
          kpColors = uniformColors([0, 0, 0]);
        }

        if (kpColors) {
          setLcd(
            `WRITING P${code} KEY-PRESS…`,
            `${total} / ${total}`,
            'accent',
            1,
          );
          const result = await kb.saveProfile(profile, kpColors);
          const gotColors = unpack(result.got);
          store.setState(prev => ({
            profiles: { ...prev.profiles, [profile]: gotColors },
          }));
          if (!result.exact) {
            logger.warn(
              `Key-press mismatch: ${countMismatchedBytes(result.want, result.got)} bytes differ`,
            );
          } else {
            logger.info(
              `Key-press layer updated on P${code} (exact read-back)`,
            );
          }
        } else {
          logger.info(`Key-press layer left unchanged on P${code}`);
          try {
            await readSingleBank(profile);
          } catch (err) {
            logger.debug('Post-upload bank refresh skipped', err);
          }
        }

        await kb.setActiveProfile(profile);
        store.setState({ activeProfile: profile, keypressReactive: reactive });
        setLcd(
          `SAVED TO P${code}`,
          `FRAME ${total} / ${total}`,
          'accent',
          null,
        );
      });
    },

    async applyKeypressSettings() {
      const s = store.getState();
      const profile = s.selectedProfile;
      const code = formatProfileCode(profile);
      let rgb;
      try {
        rgb = parseColor(s.keypressColor);
      } catch (err) {
        logger.error('Invalid keypress color', err);
        setLcd('INVALID COLOUR', '87 KEYS', 'error', null);
        return;
      }

      await runDeviceAction('Apply key-press', async () => {
        if (!kb) return;
        setLcd(`WRITING P${code} KEY-PRESS…`, '87 KEYS', 'accent', 0.4);
        const result = await kb.saveProfile(profile, uniformColors(rgb));
        const gotColors = unpack(result.got);
        store.setState(prev => ({
          profiles: { ...prev.profiles, [profile]: gotColors },
          previewMode: 'keyboard',
        }));
        if (!result.exact) {
          logger.warn(
            `Key-press mismatch: ${countMismatchedBytes(result.want, result.got)} bytes differ`,
          );
          setLcd('MISMATCH — SEE CONSOLE', '87 KEYS', 'error', null);
          return;
        }
        await kb.reactive(profile, s.keypressReactive);
        await kb.setActiveProfile(profile);
        store.setState({ activeProfile: profile });
        logger.info(
          `P${code} key-press set to ${hexColor(rgb)}, reactive ${s.keypressReactive ? 'on' : 'off'}`,
        );
        setLcd(`SAVED · P${code} KEY-PRESS`, '87 KEYS', 'accent', null);
      });
    },

    async startLive() {
      const s = store.getState();
      if (s.busy !== null) return;
      if (!kb || s.connection !== 'connected') {
        setLcd('OFFLINE · CONNECT TO STREAM', '87 KEYS', 'normal', null);
        return;
      }
      let rgb;
      try {
        rgb = parseColor(s.live.color);
      } catch (err) {
        logger.error('Invalid live color', err);
        setLcd('INVALID COLOUR', '—', 'error', null);
        return;
      }
      const seconds = Math.max(0.5, Number(s.live.seconds) || 8);
      const controller = new AbortController();
      liveAbort = controller;
      store.setState({
        busy: 'live',
        live: { ...s.live, running: true, remaining: seconds },
      });

      const started = Date.now();
      const timer = setInterval(() => {
        if (!liveAbort) return;
        const left = Math.max(0, seconds - (Date.now() - started) / 1000);
        const progress = Math.min(1, (Date.now() - started) / (seconds * 1000));
        store.setState(prev => ({
          live: { ...prev.live, remaining: left },
        }));
        setLcd(
          'STREAMING · TEMPORARY',
          `${left.toFixed(1).padStart(4, '0')} S`,
          'accent',
          progress,
        );
      }, 100);

      try {
        await kb.live(rgb, seconds, { signal: controller.signal });
        if (controller.signal.aborted) {
          logger.info('Live stream stopped');
          setLcd(
            'LIVE STREAM STOPPED',
            `${seconds.toFixed(1).padStart(4, '0')} S`,
            'normal',
            null,
          );
        } else {
          logger.info(`Live stream finished (${hexColor(rgb)}, ${seconds}s)`);
          setLcd(
            'LIVE FINISHED · REVERTED',
            `${seconds.toFixed(1).padStart(4, '0')} S`,
            'accent',
            null,
          );
        }
      } catch (err) {
        logger.error('Live stream failed', err);
        setLcd('FAILED — SEE CONSOLE', '—', 'error', null);
      } finally {
        clearInterval(timer);
        liveAbort = null;
        store.setState(prev => ({
          busy: null,
          live: { ...prev.live, running: false, remaining: seconds },
        }));
      }
    },

    stopLive() {
      if (liveAbort) {
        liveAbort.abort();
        setLcd(
          'STOPPING STREAM…',
          store.getState().lcd.counter,
          'normal',
          null,
        );
      }
    },
  };

  return actions;
}

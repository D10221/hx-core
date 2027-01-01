export const DEFAULT_SWATCHES = [
  '#000000',
  '#ffffff',
  '#ff1a00',
  '#ffaa00',
  '#a3f02e',
  '#00e676',
  '#0099ff',
  '#9900ff',
];

/**
 * Create the initial application state.
 * @param {{ theme?: import('../types/domain.js').Theme, swatches?: string[], fsSupported?: boolean, hidSupported?: boolean }} [options]
 * @returns {import('../types/domain.js').AppState}
 */
export function createInitialState({
  theme = 'auto',
  swatches = DEFAULT_SWATCHES,
  fsSupported = false,
  hidSupported = true,
} = {}) {
  return {
    theme,
    connection: hidSupported ? 'offline' : 'unsupported',
    deviceInfo: null,
    activeProfile: null,
    selectedProfile: 3,
    brightness: 204,
    deckTab: 'pattern',
    source: {
      kind: 'pattern',
      patternName: 'solid',
      patternColor: '#000000',
      patternFrames: 1,
      frames: [],
      keypress: null,
      reactive: false,
      label: '',
      error: null,
      fileName: null,
    },
    keypressAll: true,
    palette: {
      swatches: [...swatches],
      editorIndex: 4,
      keypressIndex: 0,
    },
    previewing: false,
    uploadOptions: {
      delayMs: 0,
    },
    files: {
      supported: fsSupported,
      folderName: null,
      folderHandle: null,
      entries: [],
      activeFileName: null,
      activeFileHandle: null,
      dirty: false,
    },
    status: {
      message: hidSupported
        ? 'OFFLINE'
        : 'USE CHROME OR EDGE OVER LOCALHOST OR HTTPS',
      counter: '',
      tone: hidSupported ? 'normal' : 'error',
      progress: null,
    },
    hoverText: null,
    busy: null,
    filesDrawerOpen: false,
    optionsOpen: false,
  };
}

/**
 * Minimal unidirectional state store with synchronous subscriptions.
 * @param {import('../types/domain.js').AppState} initialState
 */
export function createStore(initialState) {
  /** @type {import('../types/domain.js').AppState} */
  let state = initialState;
  /** @type {Set<(next: import('../types/domain.js').AppState, prev: import('../types/domain.js').AppState) => void>} */
  const listeners = new Set();

  return {
    /** @returns {import('../types/domain.js').AppState} */
    getState() {
      return state;
    },

    /**
     * Update state with a partial patch or updater function.
     * @param {Partial<import('../types/domain.js').AppState> | ((prev: import('../types/domain.js').AppState) => Partial<import('../types/domain.js').AppState>)} update
     */
    setState(update) {
      const prev = state;
      const patch = typeof update === 'function' ? update(prev) : update;
      if (!patch || Object.keys(patch).length === 0) return;
      state = { ...prev, ...patch };
      for (const listener of [...listeners]) {
        listener(state, prev);
      }
    },

    /**
     * Subscribe to state updates. Returns an unsubscribe function.
     * @param {(next: import('../types/domain.js').AppState, prev: import('../types/domain.js').AppState) => void} listener
     * @param {{ immediate?: boolean }} [options]
     * @returns {() => void}
     */
    subscribe(listener, { immediate = false } = {}) {
      listeners.add(listener);
      if (immediate) listener(state, state);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * Zero-padded 2-digit profile tag, e.g. `03`.
 * @param {number} profile
 * @returns {string}
 */
export function formatProfileCode(profile) {
  return String(profile).padStart(2, '0');
}

/**
 * Format brightness `0..255` as a percentage string.
 * @param {number} level
 * @returns {string}
 */
export function formatBrightnessPercent(level) {
  const clamped = Math.max(0, Math.min(255, Number(level) || 0));
  return `${Math.round((clamped / 255) * 100)}%`;
}

/**
 * Derive whether device action buttons should be interactive.
 * @param {import('../types/domain.js').AppState} state
 * @returns {boolean}
 */
export function canRunDeviceAction(state) {
  return state.connection === 'connected' && state.busy === null;
}

/**
 * Derive the primary action button label for the fixed control deck.
 * @returns {string}
 */
export function selectPrimaryActionLabel() {
  return 'UPLOAD';
}

/**
 * Derive the stage-bar source label: profile title (label) if available,
 * falling back to the filename, or 'NO SOURCE'.
 * @param {import('../types/domain.js').AppState} state
 * @returns {string}
 */
export function selectStageSourceLabel(state) {
  const title = state.source.label.trim();
  if (title) return title.toUpperCase();
  const fileName = state.source.fileName?.trim();
  if (fileName) return fileName.toUpperCase();
  return 'NO SOURCE';
}

/**
 * Derive the stage-bar activate button label and disabled state.
 * @param {import('../types/domain.js').AppState} state
 * @returns {{ label: string, disabled: boolean }}
 */
export function selectActivateButton(state) {
  const isActive =
    state.connection === 'connected' &&
    state.activeProfile === state.selectedProfile;
  return {
    label: 'ACTIVATE',
    disabled: isActive || !canRunDeviceAction(state),
  };
}

/**
 * Return whether clicking/dragging keys on the 87-key stage should paint.
 * @param {import('../types/domain.js').AppState} state
 * @returns {boolean}
 */
export function isStagePaintable(state) {
  return (
    state.deckTab === 'edit' ||
    (state.deckTab === 'keypress' && !state.keypressAll)
  );
}

/**
 * Return the active brush hex colour for `'edit'` or `'keypress'`.
 * @param {import('../types/domain.js').AppState} state
 * @param {'edit' | 'keypress'} target
 * @returns {string}
 */
export function selectActiveSwatchColor(state, target) {
  const idx =
    target === 'edit' ? state.palette.editorIndex : state.palette.keypressIndex;
  return state.palette.swatches[idx] ?? '#000000';
}

/**
 * Derive the active preview frame buffer to render on the 87-key stage.
 * @param {import('../types/domain.js').AppState} state
 * @param {number} [animIndex]
 * @returns {import('../types/domain.js').Frame | null}
 */
export function selectDisplayFrame(state, animIndex = 0) {
  if (state.deckTab === 'keypress') {
    return state.source.keypress;
  }
  if (!state.source.frames.length) return null;
  if (state.deckTab === 'edit') {
    return state.source.frames[0];
  }
  return state.source.frames[animIndex % state.source.frames.length];
}

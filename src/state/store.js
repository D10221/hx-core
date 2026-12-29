// SPDX-License-Identifier: GPL-2.0-or-later

/**
 * Create the initial application state.
 * @param {{ theme?: import('../types/domain.js').Theme, fsSupported?: boolean, hidSupported?: boolean }} [options]
 * @returns {import('../types/domain.js').AppState}
 */
export function createInitialState({
  theme = 'dark',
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
    deckTab: 'upload',
    source: {
      kind: 'pattern',
      patternName: 'solid',
      patternColor: '#000000',
      patternFrames: 1,
      frames: [],
      keypress: null,
      label: '',
      error: null,
      fileName: null,
    },
    uploadOptions: {
      keypressMode: 'match',
      reactive: true,
      delayMs: 0,
    },
    keypressColor: '#000000',
    keypressReactive: true,
    files: {
      supported: fsSupported,
      folderName: null,
      folderHandle: null,
      entries: [],
      activeFileName: null,
      activeFileHandle: null,
      dirty: false,
    },
    lcd: {
      message: hidSupported
        ? 'OFFLINE · PREVIEW ONLY'
        : 'USE CHROME OR EDGE OVER LOCALHOST OR HTTPS',
      counter: '87 KEYS',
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
 * @param {import('../types/domain.js').AppState} state
 * @returns {string}
 */
export function selectPrimaryActionLabel(state) {
  const code = formatProfileCode(state.selectedProfile);
  if (state.deckTab === 'keypress') {
    return `APPLY TO P${code}`;
  }
  return `UPLOAD TO P${code}`;
}

/**
 * Derive the stage-bar activate button label and disabled state.
 * @param {import('../types/domain.js').AppState} state
 * @returns {{ label: string, disabled: boolean }}
 */
export function selectActivateButton(state) {
  const code = formatProfileCode(state.selectedProfile);
  const isActive =
    state.connection === 'connected' &&
    state.activeProfile === state.selectedProfile;
  if (isActive) {
    return { label: `P${code} ACTIVE`, disabled: true };
  }
  return {
    label: `ACTIVATE P${code}`,
    disabled: !canRunDeviceAction(state),
  };
}

/**
 * Derive the active preview frame buffer to render on the 87-key stage.
 * @param {import('../types/domain.js').AppState} state
 * @param {number} [animIndex]
 * @returns {import('../types/domain.js').Frame | null}
 */
export function selectDisplayFrame(state, animIndex = 0) {
  if (!state.source.frames.length) return null;
  return state.source.frames[animIndex % state.source.frames.length];
}

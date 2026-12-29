// SPDX-License-Identifier: GPL-2.0-or-later

import { hexColor, parseColor } from '../protocol/index.js';
import {
  canRunDeviceAction,
  selectPrimaryActionLabel,
} from '../state/store.js';
import { qs, qsa, setDisabled, setHidden, setText } from './dom.js';

/**
 * Sync a paired `<input type="color">` and hex text input.
 * @param {HTMLInputElement} colorInput
 * @param {HTMLInputElement} hexInput
 * @param {(hex: string) => void} onChange
 */
function bindColorPair(colorInput, hexInput, onChange) {
  colorInput.addEventListener('input', () => {
    const val = colorInput.value.toLowerCase();
    hexInput.value = val.toUpperCase();
    onChange(val);
  });
  hexInput.addEventListener('change', () => {
    try {
      const normalized = hexColor(parseColor(hexInput.value));
      colorInput.value = normalized;
      hexInput.value = normalized.toUpperCase();
      onChange(normalized);
    } catch {
      hexInput.value = colorInput.value.toUpperCase();
    }
  });
}

/**
 * Band 5: Fixed-height control deck (UPLOAD / KEY-PRESS / LIVE) + fixed primary CTA.
 * @param {ReturnType<typeof import('../state/store.js').createStore>} store
 * @param {ReturnType<typeof import('../services/controller.js').createController>} actions
 */
export function mountControlDeck(store, actions) {
  const tabBtns = /** @type {HTMLButtonElement[]} */ (qsa('[data-deck-tab]'));
  const panelUpload = qs('#panel-upload');
  const panelKeypress = qs('#panel-keypress');
  const panelLive = qs('#panel-live');

  const srcPatternBtn = /** @type {HTMLButtonElement} */ (qs('#srcPatternBtn'));
  const srcFileBtn = /** @type {HTMLButtonElement} */ (qs('#srcFileBtn'));
  const patternControls = qs('#patternControls');
  const fileControls = qs('#fileControls');
  const patternName = /** @type {HTMLSelectElement} */ (qs('#patternName'));
  const patternColor = /** @type {HTMLInputElement} */ (qs('#patternColor'));
  const patternColorHex = /** @type {HTMLInputElement} */ (
    qs('#patternColorHex')
  );
  const patternFrames = /** @type {HTMLInputElement} */ (qs('#patternFrames'));
  const activeFilePill = qs('#activeFilePill');
  const quickOpenFileBtn = /** @type {HTMLButtonElement} */ (
    qs('#quickOpenFileBtn')
  );

  const keypressColor = /** @type {HTMLInputElement} */ (qs('#keypressColor'));
  const keypressColorHex = /** @type {HTMLInputElement} */ (
    qs('#keypressColorHex')
  );
  const reactiveOnBtn = /** @type {HTMLButtonElement} */ (qs('#reactiveOnBtn'));
  const reactiveOffBtn = /** @type {HTMLButtonElement} */ (
    qs('#reactiveOffBtn')
  );
  const loadKeypressFileBtn = /** @type {HTMLButtonElement} */ (
    qs('#loadKeypressFileBtn')
  );

  const liveColor = /** @type {HTMLInputElement} */ (qs('#liveColor'));
  const liveColorHex = /** @type {HTMLInputElement} */ (qs('#liveColorHex'));
  const liveSeconds = /** @type {HTMLInputElement} */ (qs('#liveSeconds'));

  const primaryBtn = /** @type {HTMLButtonElement} */ (qs('#primaryActionBtn'));

  for (const btn of tabBtns) {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.deckTab;
      if (tab === 'upload' || tab === 'keypress' || tab === 'live') {
        actions.setDeckTab(tab);
      }
    });
  }

  srcPatternBtn.addEventListener('click', () => {
    actions.updatePattern({});
  });
  srcFileBtn.addEventListener('click', () => {
    if (store.getState().source.fileName) {
      store.setState(prev => ({
        source: { ...prev.source, kind: 'file' },
        previewMode: 'source',
      }));
    } else {
      actions.setFilesDrawerOpen(true);
    }
  });

  patternName.addEventListener('change', () => {
    const val = patternName.value;
    if (val === 'solid' || val === 'breathe' || val === 'gradient') {
      actions.updatePattern({ patternName: val });
    }
  });
  bindColorPair(patternColor, patternColorHex, val => {
    actions.updatePattern({ patternColor: val });
  });
  patternFrames.addEventListener('change', () => {
    const count = Math.max(
      1,
      Math.min(255, Math.trunc(Number(patternFrames.value) || 1)),
    );
    patternFrames.value = String(count);
    actions.updatePattern({ patternFrames: count });
  });
  quickOpenFileBtn.addEventListener('click', () => {
    void actions.openFile();
  });

  bindColorPair(keypressColor, keypressColorHex, val => {
    actions.setKeypressColor(val);
  });
  reactiveOnBtn.addEventListener('click', () =>
    actions.setKeypressReactive(true),
  );
  reactiveOffBtn.addEventListener('click', () =>
    actions.setKeypressReactive(false),
  );
  loadKeypressFileBtn.addEventListener('click', () => {
    void actions.loadKeypressFromFile();
  });

  bindColorPair(liveColor, liveColorHex, val => {
    actions.updateLive({ color: val });
  });
  liveSeconds.addEventListener('change', () => {
    const sec = Math.max(0.5, Math.min(600, Number(liveSeconds.value) || 8));
    liveSeconds.value = String(sec);
    actions.updateLive({ seconds: sec });
  });

  primaryBtn.addEventListener('click', () => {
    void actions.runPrimaryAction();
  });

  return store.subscribe(
    state => {
      for (const btn of tabBtns) {
        btn.setAttribute(
          'aria-selected',
          btn.dataset.deckTab === state.deckTab ? 'true' : 'false',
        );
      }
      setHidden(panelUpload, state.deckTab !== 'upload');
      setHidden(panelKeypress, state.deckTab !== 'keypress');
      setHidden(panelLive, state.deckTab !== 'live');

      const isPattern = state.source.kind === 'pattern';
      srcPatternBtn.setAttribute('aria-pressed', isPattern ? 'true' : 'false');
      srcFileBtn.setAttribute('aria-pressed', !isPattern ? 'true' : 'false');
      setHidden(patternControls, !isPattern);
      setHidden(fileControls, isPattern);

      patternName.value = state.source.patternName;
      if (document.activeElement !== patternColorHex) {
        patternColor.value = state.source.patternColor;
        patternColorHex.value = state.source.patternColor.toUpperCase();
      }
      if (document.activeElement !== patternFrames) {
        patternFrames.value = String(state.source.patternFrames);
      }
      setText(activeFilePill, state.source.fileName || 'NO FILE OPEN');

      if (document.activeElement !== keypressColorHex) {
        keypressColor.value = state.keypressColor;
        keypressColorHex.value = state.keypressColor.toUpperCase();
      }
      reactiveOnBtn.setAttribute(
        'aria-pressed',
        state.keypressReactive ? 'true' : 'false',
      );
      reactiveOffBtn.setAttribute(
        'aria-pressed',
        !state.keypressReactive ? 'true' : 'false',
      );

      if (document.activeElement !== liveColorHex) {
        liveColor.value = state.live.color;
        liveColorHex.value = state.live.color.toUpperCase();
      }
      if (document.activeElement !== liveSeconds) {
        liveSeconds.value = String(state.live.seconds);
      }

      const canAct = canRunDeviceAction(state);
      const isStopping = state.deckTab === 'live' && state.live.running;
      setDisabled(loadKeypressFileBtn, !canAct || !state.files.supported);
      setDisabled(quickOpenFileBtn, !state.files.supported);
      setDisabled(primaryBtn, isStopping ? false : !canAct);
      setText(primaryBtn, selectPrimaryActionLabel(state));
      primaryBtn.classList.toggle('btn-danger', isStopping);
      primaryBtn.classList.toggle('btn-accent', !isStopping);
    },
    { immediate: true },
  );
}

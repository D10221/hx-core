// SPDX-License-Identifier: GPL-2.0-or-later

import { hexColor, parseColor } from '../protocol/index.js';
import {
  canRunDeviceAction,
  DEFAULT_SWATCHES,
  formatProfileCode,
  selectActiveSwatchColor,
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
 * Mount an 8-slot editable swatch rack paired with a hex input.
 * Clicking an unselected slot selects it; clicking the active slot opens the colour picker.
 * @param {Element} container
 * @param {HTMLInputElement} hexInput
 * @param {'edit' | 'keypress'} target
 * @param {ReturnType<typeof import('../state/store.js').createStore>} store
 * @param {ReturnType<typeof import('../services/controller.js').createController>} actions
 */
function mountSwatchRack(container, hexInput, target, store, actions) {
  const picker = document.createElement('input');
  picker.type = 'color';
  picker.className = 'swatch-picker';
  picker.tabIndex = -1;
  picker.setAttribute('aria-hidden', 'true');
  container.appendChild(picker);

  const getActiveIndex = () => {
    const p = store.getState().palette;
    return target === 'edit' ? p.editorIndex : p.keypressIndex;
  };

  /** @type {HTMLButtonElement[]} */
  const buttons = [];
  for (let i = 0; i < DEFAULT_SWATCHES.length; i++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch';
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => {
      if (getActiveIndex() === i) {
        picker.value = store.getState().palette.swatches[i] ?? '#000000';
        picker.click();
      } else {
        actions.selectSwatch(target, i);
      }
    });
    container.appendChild(btn);
    buttons.push(btn);
  }

  picker.addEventListener('input', () => {
    actions.updateSwatchColor(target, getActiveIndex(), picker.value);
  });

  hexInput.addEventListener('change', () => {
    const idx = getActiveIndex();
    try {
      const normalized = hexColor(parseColor(hexInput.value));
      hexInput.value = normalized.toUpperCase();
      actions.updateSwatchColor(target, idx, normalized);
    } catch {
      hexInput.value = selectActiveSwatchColor(
        store.getState(),
        target,
      ).toUpperCase();
    }
  });

  /** @param {import('../types/domain.js').AppState} state */
  return state => {
    const activeIdx =
      target === 'edit'
        ? state.palette.editorIndex
        : state.palette.keypressIndex;
    const activeHex = selectActiveSwatchColor(state, target);
    if (document.activeElement !== hexInput) {
      hexInput.value = activeHex.toUpperCase();
    }
    for (let i = 0; i < buttons.length; i++) {
      const btn = buttons[i];
      const hexVal = (state.palette.swatches[i] ?? '#000000').toLowerCase();
      const isOff = hexVal === '#000000';
      const isActive = i === activeIdx;
      const upper = hexVal.toUpperCase();
      btn.style.backgroundColor = isOff ? '' : hexVal;
      btn.classList.toggle('is-off', isOff);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      btn.title = isActive
        ? `${upper} — click again to edit colour`
        : `${upper} — click to select`;
      btn.setAttribute('aria-label', `Swatch ${i + 1}: ${upper}`);
    }
  };
}

/**
 * Band 5: Fixed-height control deck (PATTERN / KEY-PRESS / EDIT) + PREVIEW & UPLOAD CTAs.
 * @param {ReturnType<typeof import('../state/store.js').createStore>} store
 * @param {ReturnType<typeof import('../services/controller.js').createController>} actions
 */
export function mountControlDeck(store, actions) {
  const tabBtns = /** @type {HTMLButtonElement[]} */ (qsa('[data-deck-tab]'));
  const panelPattern = qs('#panel-pattern');
  const panelKeypress = qs('#panel-keypress');
  const panelEdit = qs('#panel-edit');

  const patternName = /** @type {HTMLSelectElement} */ (qs('#patternName'));
  const patternColor = /** @type {HTMLInputElement} */ (qs('#patternColor'));
  const patternColorHex = /** @type {HTMLInputElement} */ (
    qs('#patternColorHex')
  );
  const patternFrames = /** @type {HTMLInputElement} */ (qs('#patternFrames'));

  const keypressColorHex = /** @type {HTMLInputElement} */ (
    qs('#keypressColorHex')
  );
  const keypressPalette = qs('#keypressPalette');
  const keypressAll = /** @type {HTMLInputElement} */ (qs('#keypressAll'));
  const reactiveBtn = /** @type {HTMLButtonElement} */ (qs('#reactiveBtn'));

  const editorColorHex = /** @type {HTMLInputElement} */ (
    qs('#editorColorHex')
  );
  const editorPalette = qs('#editorPalette');

  const renderKeypressRack = mountSwatchRack(
    keypressPalette,
    keypressColorHex,
    'keypress',
    store,
    actions,
  );
  const renderEditorRack = mountSwatchRack(
    editorPalette,
    editorColorHex,
    'edit',
    store,
    actions,
  );

  const previewBtn = /** @type {HTMLButtonElement} */ (qs('#previewBtn'));
  const primaryBtn = /** @type {HTMLButtonElement} */ (qs('#primaryActionBtn'));

  for (const btn of tabBtns) {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.deckTab;
      if (tab === 'pattern' || tab === 'keypress' || tab === 'edit') {
        actions.setDeckTab(tab);
      }
    });
  }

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

  keypressAll.addEventListener('change', () => {
    actions.setKeypressAll(keypressAll.checked);
  });
  reactiveBtn.addEventListener('click', () => {
    actions.toggleKeypressReactive();
  });

  previewBtn.addEventListener('click', () => {
    void actions.togglePreview();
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
      setHidden(panelPattern, state.deckTab !== 'pattern');
      setHidden(panelKeypress, state.deckTab !== 'keypress');
      setHidden(panelEdit, state.deckTab !== 'edit');

      patternName.value = state.source.patternName;
      if (document.activeElement !== patternColorHex) {
        patternColor.value = state.source.patternColor;
        patternColorHex.value = state.source.patternColor.toUpperCase();
      }
      if (document.activeElement !== patternFrames) {
        patternFrames.value = String(state.source.patternFrames);
      }

      renderKeypressRack(state);
      keypressAll.checked = state.keypressAll;
      reactiveBtn.setAttribute(
        'aria-pressed',
        state.source.reactive ? 'true' : 'false',
      );

      renderEditorRack(state);

      const canAct = canRunDeviceAction(state);
      setDisabled(previewBtn, !canAct);
      previewBtn.setAttribute(
        'aria-pressed',
        state.previewing ? 'true' : 'false',
      );
      const previewHint = state.previewing
        ? 'Stop live preview on keyboard'
        : 'Temporarily preview on keyboard';
      previewBtn.title = previewHint;
      previewBtn.setAttribute('aria-label', previewHint);

      setDisabled(primaryBtn, !canAct);
      const code = formatProfileCode(state.selectedProfile);
      const primaryHint = `Upload profile to slot ${code}`;
      setText(primaryBtn, selectPrimaryActionLabel());
      primaryBtn.title = primaryHint;
      primaryBtn.setAttribute('aria-label', primaryHint);
    },
    { immediate: true },
  );
}

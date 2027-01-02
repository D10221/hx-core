import { hexColor, parseColor } from '../protocol/index.js';
import {
  canRunDeviceAction,
  DEFAULT_SWATCHES,
  formatProfileCode,
  selectActiveSwatchColor,
  selectPrimaryActionLabel,
} from '../state/store.js';
import { qs, qsa, setDisabled, setText } from './dom.js';

/**
 * Mount the shared 8-slot editable swatch rack paired with a hex input.
 * Clicking an unselected slot selects it; clicking the active slot opens the colour picker.
 * Each layer (`base` / `keypress`) remembers its own active slot index.
 * @param {Element} container
 * @param {HTMLInputElement} hexInput
 * @param {ReturnType<typeof import('../state/store.js').createStore>} store
 * @param {ReturnType<typeof import('../services/controller.js').createController>} actions
 */
function mountSwatchRack(container, hexInput, store, actions) {
  const picker = document.createElement('input');
  picker.type = 'color';
  picker.className = 'swatch-picker';
  picker.tabIndex = -1;
  picker.setAttribute('aria-hidden', 'true');
  container.appendChild(picker);

  const getActiveLayer = () => store.getState().activeLayer;
  const getActiveIndex = () => {
    const s = store.getState();
    return s.activeLayer === 'base'
      ? s.palette.editorIndex
      : s.palette.keypressIndex;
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
        actions.selectSwatch(getActiveLayer(), i);
      }
    });
    container.appendChild(btn);
    buttons.push(btn);
  }

  picker.addEventListener('input', () => {
    actions.updateSwatchColor(getActiveLayer(), getActiveIndex(), picker.value);
  });

  hexInput.addEventListener('change', () => {
    const layer = getActiveLayer();
    const idx = getActiveIndex();
    try {
      const normalized = hexColor(parseColor(hexInput.value));
      hexInput.value = normalized.toUpperCase();
      actions.updateSwatchColor(layer, idx, normalized);
    } catch {
      hexInput.value = selectActiveSwatchColor(
        store.getState(),
        layer,
      ).toUpperCase();
    }
  });

  /** @param {import('../types/domain.js').AppState} state */
  return state => {
    const layer = state.activeLayer;
    const activeIdx =
      layer === 'base'
        ? state.palette.editorIndex
        : state.palette.keypressIndex;
    const activeHex = selectActiveSwatchColor(state, layer);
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
 * Band 5: Single-row fixed control deck
 * `[BASE | KEY-PRESS] | [#HEX] [...SWATCHES] [REACTIVE] | [PREVIEW] [UPLOAD]`.
 * @param {ReturnType<typeof import('../state/store.js').createStore>} store
 * @param {ReturnType<typeof import('../services/controller.js').createController>} actions
 */
export function mountControlDeck(store, actions) {
  const layerBtns = /** @type {HTMLButtonElement[]} */ (qsa('[data-layer]'));
  const editorColorHex = /** @type {HTMLInputElement} */ (
    qs('#editorColorHex')
  );
  const editorPalette = qs('#editorPalette');
  const reactiveCheck = /** @type {HTMLInputElement} */ (qs('#reactiveCheck'));

  const renderRack = mountSwatchRack(
    editorPalette,
    editorColorHex,
    store,
    actions,
  );

  const previewBtn = /** @type {HTMLButtonElement} */ (qs('#previewBtn'));
  const primaryBtn = /** @type {HTMLButtonElement} */ (qs('#primaryActionBtn'));

  for (const btn of layerBtns) {
    btn.addEventListener('click', () => {
      const layer = btn.dataset.layer;
      if (layer === 'base' || layer === 'keypress') {
        actions.setActiveLayer(layer);
      }
    });
  }

  reactiveCheck.addEventListener('change', () => {
    actions.setReactive(reactiveCheck.checked);
  });

  previewBtn.addEventListener('click', () => {
    void actions.togglePreview();
  });
  primaryBtn.addEventListener('click', () => {
    void actions.runPrimaryAction();
  });

  return store.subscribe(
    state => {
      for (const btn of layerBtns) {
        btn.setAttribute(
          'aria-pressed',
          btn.dataset.layer === state.activeLayer ? 'true' : 'false',
        );
      }

      renderRack(state);
      reactiveCheck.checked = state.source.reactive;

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

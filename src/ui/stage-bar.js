// SPDX-License-Identifier: GPL-2.0-or-later

import { canRunDeviceAction } from '../state/store.js';
import { qs, setDisabled } from './dom.js';

/**
 * Band 2: KEYBOARD / SOURCE toggle, READ, FILES, and OPTIONS triggers.
 * @param {ReturnType<typeof import('../state/store.js').createStore>} store
 * @param {ReturnType<typeof import('../services/controller.js').createController>} actions
 */
export function mountStageBar(store, actions) {
  const modeKeyboardBtn = /** @type {HTMLButtonElement} */ (
    qs('#modeKeyboardBtn')
  );
  const modeSourceBtn = /** @type {HTMLButtonElement} */ (qs('#modeSourceBtn'));
  const readBtn = /** @type {HTMLButtonElement} */ (qs('#readBtn'));
  const filesBtn = /** @type {HTMLButtonElement} */ (qs('#filesBtn'));
  const optionsBtn = /** @type {HTMLButtonElement} */ (qs('#optionsBtn'));

  modeKeyboardBtn.addEventListener('click', () =>
    actions.setPreviewMode('keyboard'),
  );
  modeSourceBtn.addEventListener('click', () =>
    actions.setPreviewMode('source'),
  );
  readBtn.addEventListener('click', () => {
    void actions.readSelectedProfile();
  });
  filesBtn.addEventListener('click', () => actions.setFilesDrawerOpen());
  optionsBtn.addEventListener('click', () => actions.setOptionsOpen());

  return store.subscribe(
    state => {
      modeKeyboardBtn.setAttribute(
        'aria-pressed',
        state.previewMode === 'keyboard' ? 'true' : 'false',
      );
      modeSourceBtn.setAttribute(
        'aria-pressed',
        state.previewMode === 'source' ? 'true' : 'false',
      );
      setDisabled(readBtn, !canRunDeviceAction(state));
      filesBtn.setAttribute(
        'aria-expanded',
        state.filesDrawerOpen ? 'true' : 'false',
      );
      optionsBtn.setAttribute(
        'aria-expanded',
        state.optionsOpen ? 'true' : 'false',
      );
    },
    { immediate: true },
  );
}

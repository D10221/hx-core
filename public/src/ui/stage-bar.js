// SPDX-License-Identifier: GPL-2.0-or-later

import { formatProfileCode, selectActivateButton } from '../state/store.js';
import { qs, setDisabled, setText } from './dom.js';

/**
 * Band 2: Preview source label, fixed ACTIVATE slot button, FILES, and OPTIONS triggers.
 * @param {ReturnType<typeof import('../state/store.js').createStore>} store
 * @param {ReturnType<typeof import('../services/controller.js').createController>} actions
 */
export function mountStageBar(store, actions) {
  const stageSourceLabel = qs('#stageSourceLabel');
  const activateBtn = /** @type {HTMLButtonElement} */ (
    qs('#activateProfileBtn')
  );
  const filesBtn = /** @type {HTMLButtonElement} */ (qs('#filesBtn'));
  const optionsBtn = /** @type {HTMLButtonElement} */ (qs('#optionsBtn'));

  activateBtn.addEventListener('click', () => {
    void actions.activateSelectedProfile();
  });
  filesBtn.addEventListener('click', () => actions.setFilesDrawerOpen());
  optionsBtn.addEventListener('click', () => actions.setOptionsOpen());

  return store.subscribe(
    state => {
      const label = state.source.fileName
        ? state.source.fileName.toUpperCase()
        : state.source.label || 'NO SOURCE';
      setText(stageSourceLabel, label);

      const activate = selectActivateButton(state);
      const code = formatProfileCode(state.selectedProfile);
      const isActive =
        state.connection === 'connected' &&
        state.activeProfile === state.selectedProfile;
      const activateHint = isActive
        ? `Profile ${code} is active`
        : `Activate profile ${code} on keyboard`;
      setText(activateBtn, activate.label);
      setDisabled(activateBtn, activate.disabled);
      activateBtn.title = activateHint;
      activateBtn.setAttribute('aria-label', activateHint);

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

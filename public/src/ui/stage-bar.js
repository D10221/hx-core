import { selectStageSourceLabel } from '../state/store.js';
import { qs, setText } from './dom.js';

/**
 * Band 2: Preview source label, FILES, and OPTIONS triggers.
 * @param {ReturnType<typeof import('../state/store.js').createStore>} store
 * @param {ReturnType<typeof import('../services/controller.js').createController>} actions
 */
export function mountStageBar(store, actions) {
  const stageSourceLabel = qs('#stageSourceLabel');
  const filesBtn = /** @type {HTMLButtonElement} */ (qs('#filesBtn'));
  const optionsBtn = /** @type {HTMLButtonElement} */ (qs('#optionsBtn'));

  filesBtn.addEventListener('click', () => actions.setFilesDrawerOpen());
  optionsBtn.addEventListener('click', () => actions.setOptionsOpen());

  return store.subscribe(
    state => {
      setText(stageSourceLabel, selectStageSourceLabel(state));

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

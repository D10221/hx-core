import { qs, setText } from './dom.js';

/**
 * Band 4: Single-line status bar with embedded 2px progress hairline.
 * @param {ReturnType<typeof import('../state/store.js').createStore>} store
 */
export function mountStatusBar(store) {
  const bar = qs('#statusBar');
  const message = qs('#statusMessage');
  const counter = qs('#statusCounter');
  const progress = /** @type {HTMLDivElement} */ (qs('#statusProgress'));

  return store.subscribe(
    state => {
      bar.setAttribute('data-tone', state.status.tone);
      setText(message, state.status.message);
      setText(counter, state.hoverText ?? state.status.counter);

      if (state.status.progress === null) {
        progress.style.opacity = '0';
        progress.style.width = '0%';
      } else {
        const pct = Math.max(0, Math.min(100, state.status.progress * 100));
        progress.style.opacity = '1';
        progress.style.width = `${pct.toFixed(1)}%`;
      }
    },
    { immediate: true },
  );
}

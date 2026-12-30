// SPDX-License-Identifier: GPL-2.0-or-later

import { qs, setText } from './dom.js';

/**
 * Band 4: Single-line LCD readout bar with embedded 2px progress hairline.
 * @param {ReturnType<typeof import('../state/store.js').createStore>} store
 */
export function mountLcdBar(store) {
  const bar = qs('#lcdBar');
  const message = qs('#lcdMessage');
  const counter = qs('#lcdCounter');
  const progress = /** @type {HTMLDivElement} */ (qs('#lcdProgress'));

  return store.subscribe(
    state => {
      const text = state.hoverText ?? state.lcd.message;
      const tone = state.hoverText ? 'normal' : state.lcd.tone;
      bar.setAttribute('data-tone', tone);
      setText(message, text);
      setText(counter, state.lcd.counter);

      if (state.lcd.progress === null) {
        progress.style.opacity = '0';
        progress.style.width = '0%';
      } else {
        const pct = Math.max(0, Math.min(100, state.lcd.progress * 100));
        progress.style.opacity = '1';
        progress.style.width = `${pct.toFixed(1)}%`;
      }
    },
    { immediate: true },
  );
}

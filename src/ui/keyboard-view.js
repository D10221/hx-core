// SPDX-License-Identifier: GPL-2.0-or-later

import {
  TKL_KEYS,
  TKL_ROW_STEP,
  TKL_TOTAL_HEIGHT,
  TKL_TOTAL_WIDTH,
} from '../data/tkl-layout.js';
import { hexColor } from '../protocol/index.js';
import { selectDisplayFrame } from '../state/store.js';
import { qs } from './dom.js';

/**
 * Band 3: 87-key TKL physical stage with smooth source frame playback.
 * @param {ReturnType<typeof import('../state/store.js').createStore>} store
 * @param {ReturnType<typeof import('../services/controller.js').createController>} actions
 */
export function mountKeyboardView(store, actions) {
  const container = /** @type {HTMLElement} */ (qs('#keyboard'));
  container.replaceChildren();
  container.style.aspectRatio = `${TKL_TOTAL_WIDTH} / ${TKL_TOTAL_HEIGHT}`;

  /** @type {Map<number, { el: HTMLDivElement, name: string, colorHex: string }>} */
  const keyMap = new Map();

  for (const key of TKL_KEYS) {
    const el = document.createElement('div');
    el.className = 'keycap off';
    el.style.left = `${((key.x - key.w / 2) / TKL_TOTAL_WIDTH) * 100}%`;
    el.style.top = `${((key.row * TKL_ROW_STEP) / TKL_TOTAL_HEIGHT) * 100}%`;
    el.style.width = `${(key.w / TKL_TOTAL_WIDTH) * 100}%`;
    el.style.height = `${(1 / TKL_TOTAL_HEIGHT) * 100}%`;
    el.textContent = key.label;
    el.dataset.key = key.name;

    el.addEventListener('pointerenter', () => {
      const entry = keyMap.get(key.index);
      const displayLabel = key.label || 'SPACE';
      const hexVal = entry ? entry.colorHex.toUpperCase() : '#000000';
      actions.setHoverText(`KEY ${displayLabel} · ${hexVal}`);
    });
    el.addEventListener('pointerleave', () => {
      actions.setHoverText(null);
    });

    container.appendChild(el);
    keyMap.set(key.index, { el, name: key.name, colorHex: '#000000' });
  }

  /** @type {number | null} */
  let timer = null;
  let animIndex = 0;
  /** @type {import('../types/domain.js').Frame[] | null} */
  let lastFramesRef = null;
  /** @type {import('../types/domain.js').PreviewMode | null} */
  let lastMode = null;

  /** @param {import('../types/domain.js').Frame | null} frame */
  function paint(frame) {
    for (const [index, entry] of keyMap) {
      const rgb = frame && frame[index] ? frame[index] : [0, 0, 0];
      const r = rgb[0] & 0xff;
      const g = rgb[1] & 0xff;
      const b = rgb[2] & 0xff;
      const off = r + g + b === 0;
      entry.colorHex = hexColor([r, g, b]);
      entry.el.style.setProperty('--key-rgb', `${r} ${g} ${b}`);
      entry.el.classList.toggle('off', off);
      if (off) {
        entry.el.style.color = '';
      } else {
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        entry.el.style.color = lum > 135 ? '#0b0d0e' : '#f4f7f6';
      }
    }
  }

  function stopAnim() {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }

  const counterEl = qs('#lcdCounter');

  const unsub = store.subscribe(
    state => {
      const framesChanged = state.source.frames !== lastFramesRef;
      const modeChanged = state.previewMode !== lastMode;
      lastFramesRef = state.source.frames;
      lastMode = state.previewMode;

      if (framesChanged || modeChanged) {
        animIndex = 0;
        stopAnim();
      }

      paint(selectDisplayFrame(state, animIndex));

      const shouldAnimate =
        state.previewMode === 'source' &&
        state.source.frames.length > 1 &&
        !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

      if (shouldAnimate && timer === null) {
        timer = window.setInterval(() => {
          const cur = store.getState();
          if (cur.previewMode !== 'source' || cur.source.frames.length <= 1) {
            stopAnim();
            return;
          }
          animIndex = (animIndex + 1) % cur.source.frames.length;
          paint(cur.source.frames[animIndex]);
          if (!cur.hoverText && cur.busy === null) {
            const idxText = String(animIndex + 1).padStart(2, '0');
            const totalText = String(cur.source.frames.length).padStart(2, '0');
            counterEl.textContent = `FRAME ${idxText} / ${totalText}`;
          }
        }, 70);
      } else if (!shouldAnimate && timer !== null) {
        stopAnim();
      }
    },
    { immediate: true },
  );

  return () => {
    stopAnim();
    unsub();
  };
}

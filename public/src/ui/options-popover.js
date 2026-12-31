// SPDX-License-Identifier: GPL-2.0-or-later

import { qs, qsa, setText } from './dom.js';

/**
 * Sliding right-hand Options Drawer (upload key-press mode, reactive fade, delay, device info).
 * @param {ReturnType<typeof import('../state/store.js').createStore>} store
 * @param {ReturnType<typeof import('../services/controller.js').createController>} actions
 */
export function mountOptionsPopover(store, actions) {
  const popover = qs('#optionsPopover');
  const closeBtn = /** @type {HTMLButtonElement} */ (qs('#closeOptionsBtn'));
  const kpModeBtns = /** @type {HTMLButtonElement[]} */ (
    qsa('[data-kp-mode]', popover)
  );
  const reactiveBtns = /** @type {HTMLButtonElement[]} */ (
    qsa('[data-upload-reactive]', popover)
  );
  const delayInput = /** @type {HTMLInputElement} */ (
    qs('#uploadDelayInput', popover)
  );
  const themeBtns = /** @type {HTMLButtonElement[]} */ (
    qsa('[data-theme-option]', popover)
  );
  const deviceInfoLine = qs('#deviceInfoLine', popover);

  closeBtn.addEventListener('click', () => actions.setOptionsOpen(false));

  for (const btn of kpModeBtns) {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.kpMode;
      if (mode === 'match' || mode === 'clear' || mode === 'keep') {
        actions.updateUploadOptions({ keypressMode: mode });
      }
    });
  }

  for (const btn of reactiveBtns) {
    btn.addEventListener('click', () => {
      actions.updateUploadOptions({
        reactive: btn.dataset.uploadReactive === 'on',
      });
    });
  }

  delayInput.addEventListener('change', () => {
    const ms = Math.max(
      0,
      Math.min(500, Math.trunc(Number(delayInput.value) || 0)),
    );
    delayInput.value = String(ms);
    actions.updateUploadOptions({ delayMs: ms });
  });

  const systemLight = window.matchMedia?.('(prefers-color-scheme: light)');
  /** @param {import('../types/domain.js').Theme} mode */
  function applyTheme(mode) {
    const effective =
      mode === 'auto' ? (systemLight?.matches ? 'light' : 'dark') : mode;
    document.documentElement.dataset.theme = effective;
  }

  for (const btn of themeBtns) {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.themeOption;
      if (mode === 'auto' || mode === 'dark' || mode === 'light') {
        actions.setTheme(mode);
      }
    });
  }

  systemLight?.addEventListener('change', () => {
    if (store.getState().theme === 'auto') applyTheme('auto');
  });

  return store.subscribe(
    state => {
      applyTheme(state.theme);
      const open = state.optionsOpen;
      popover.classList.toggle('is-open', open);
      popover.setAttribute('aria-hidden', open ? 'false' : 'true');

      for (const btn of themeBtns) {
        btn.setAttribute(
          'aria-pressed',
          btn.dataset.themeOption === state.theme ? 'true' : 'false',
        );
      }

      for (const btn of kpModeBtns) {
        btn.setAttribute(
          'aria-pressed',
          btn.dataset.kpMode === state.uploadOptions.keypressMode
            ? 'true'
            : 'false',
        );
      }
      for (const btn of reactiveBtns) {
        const want = btn.dataset.uploadReactive === 'on';
        btn.setAttribute(
          'aria-pressed',
          state.uploadOptions.reactive === want ? 'true' : 'false',
        );
      }
      if (document.activeElement !== delayInput) {
        delayInput.value = String(state.uploadOptions.delayMs);
      }

      const info = state.deviceInfo;
      setText(
        deviceInfoLine,
        info
          ? `${info.name || 'Keyboard'} · FW ${info.firmware}`
          : 'NO KEYBOARD CONNECTED',
      );
    },
    { immediate: true },
  );
}

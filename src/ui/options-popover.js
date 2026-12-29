// SPDX-License-Identifier: GPL-2.0-or-later

import { canRunDeviceAction, formatProfileCode } from '../state/store.js';
import { qs, qsa, setDisabled, setHidden, setText } from './dom.js';

/**
 * Anchored Options Popover (upload key-press mode, reactive fade, delay, device info).
 * @param {ReturnType<typeof import('../state/store.js').createStore>} store
 * @param {ReturnType<typeof import('../services/controller.js').createController>} actions
 */
export function mountOptionsPopover(store, actions) {
  const popover = qs('#optionsPopover');
  const optionsBtn = qs('#optionsBtn');
  const kpModeBtns = /** @type {HTMLButtonElement[]} */ (
    qsa('[data-kp-mode]', popover)
  );
  const reactiveBtns = /** @type {HTMLButtonElement[]} */ (
    qsa('[data-upload-reactive]', popover)
  );
  const delayInput = /** @type {HTMLInputElement} */ (
    qs('#uploadDelayInput', popover)
  );
  const deviceInfoLine = qs('#deviceInfoLine', popover);
  const activateBtn = /** @type {HTMLButtonElement} */ (
    qs('#activateProfileBtn', popover)
  );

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

  activateBtn.addEventListener('click', () => {
    void actions.activateSelectedProfile();
  });

  document.addEventListener('pointerdown', event => {
    if (!store.getState().optionsOpen) return;
    const target = event.target;
    if (
      target instanceof Node &&
      !popover.contains(target) &&
      !optionsBtn.contains(target)
    ) {
      actions.setOptionsOpen(false);
    }
  });

  return store.subscribe(
    state => {
      setHidden(popover, !state.optionsOpen);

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
      const code = formatProfileCode(state.selectedProfile);
      setText(activateBtn, `ACTIVATE P${code}`);
      setDisabled(activateBtn, !canRunDeviceAction(state));
    },
    { immediate: true },
  );
}

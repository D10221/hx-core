// SPDX-License-Identifier: GPL-2.0-or-later

import { formatBrightnessPercent } from '../state/store.js';
import { qs, qsa, setDisabled, setText } from './dom.js';

/**
 * Band 1: wordmark, connection state badge, 01/02/03 switcher, brightness, theme, connect.
 * @param {ReturnType<typeof import('../state/store.js').createStore>} store
 * @param {ReturnType<typeof import('../services/controller.js').createController>} actions
 */
export function mountTopbar(store, actions) {
  const connBadge = qs('#connBadge');
  const profileBtns = /** @type {HTMLButtonElement[]} */ (qsa('.profile-slot'));
  const brightControl = qs('#brightControl');
  const brightLabel = qs('#brightnessLabel');
  const brightRange = /** @type {HTMLInputElement} */ (qs('#brightnessRange'));
  const themeBtn = /** @type {HTMLButtonElement} */ (qs('#themeBtn'));
  const connectBtn = /** @type {HTMLButtonElement} */ (qs('#connectBtn'));

  for (const btn of profileBtns) {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.profile);
      if (id === 1 || id === 2 || id === 3) {
        actions.selectProfile(id);
      }
    });
  }

  brightRange.addEventListener('input', () => {
    actions.setBrightnessLocal(Number(brightRange.value));
  });
  brightRange.addEventListener('change', () => {
    void actions.commitBrightness(Number(brightRange.value));
  });

  themeBtn.addEventListener('click', () => actions.toggleTheme());
  connectBtn.addEventListener('click', () => {
    void actions.toggleConnection();
  });

  return store.subscribe(
    state => {
      document.documentElement.dataset.theme = state.theme;
      setText(themeBtn, state.theme === 'dark' ? 'LIGHT' : 'DARK');

      const badgeText =
        state.connection === 'connected'
          ? 'CONNECTED'
          : state.connection === 'connecting'
            ? 'CONNECTING'
            : state.connection === 'unsupported'
              ? 'UNSUPPORTED'
              : 'OFFLINE';
      connBadge.setAttribute('data-state', state.connection);
      setText(connBadge, badgeText);

      for (const btn of profileBtns) {
        const id = Number(btn.dataset.profile);
        btn.setAttribute(
          'aria-pressed',
          state.selectedProfile === id ? 'true' : 'false',
        );
        btn.setAttribute(
          'data-hardware-active',
          state.activeProfile === id ? 'true' : 'false',
        );
      }

      const connected = state.connection === 'connected';
      const busy = state.busy !== null;
      brightControl.classList.toggle('is-disabled', !connected);
      setDisabled(brightRange, !connected || busy);
      if (document.activeElement !== brightRange) {
        brightRange.value = String(state.brightness);
      }
      setText(
        brightLabel,
        `BRIGHT ${formatBrightnessPercent(state.brightness)}`,
      );

      setDisabled(
        connectBtn,
        busy ||
          state.connection === 'unsupported' ||
          state.connection === 'connecting',
      );
      setText(connectBtn, connected ? 'DISCONNECT' : 'CONNECT');
      connectBtn.classList.toggle('btn-accent', !connected);
    },
    { immediate: true },
  );
}

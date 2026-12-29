// SPDX-License-Identifier: GPL-2.0-or-later

import { createInitialState, createStore } from './state/store.js';
import { createController, loadInitialTheme } from './services/controller.js';
import { isFsAccessSupported } from './services/files.js';
import { checkHidSupport } from './services/hid.js';
import { mountTopbar } from './ui/topbar.js';
import { mountStageBar } from './ui/stage-bar.js';
import { mountKeyboardView } from './ui/keyboard-view.js';
import { mountLcdBar } from './ui/lcd-bar.js';
import { mountControlDeck } from './ui/control-deck.js';
import { mountFilesDrawer } from './ui/files-drawer.js';
import { mountOptionsPopover } from './ui/options-popover.js';

const initialState = createInitialState({
  theme: loadInitialTheme(),
  fsSupported: isFsAccessSupported(),
  hidSupported: checkHidSupport().supported,
});

const store = createStore(initialState);
const actions = createController(store);

mountTopbar(store, actions);
mountStageBar(store, actions);
mountKeyboardView(store, actions);
mountLcdBar(store);
mountControlDeck(store, actions);
mountFilesDrawer(store, actions);
mountOptionsPopover(store, actions);

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    actions.closeOverlays();
  }
});

void actions.boot();

import {
  createController,
  loadInitialSwatches,
  loadInitialTheme,
} from './services/controller.js';
import { isFsAccessSupported } from './services/files.js';
import { checkHidSupport } from './services/hid.js';
import { logger } from './services/logger.js';
import { createInitialState, createStore } from './state/store.js';
import { mountControlDeck } from './ui/control-deck.js';
import { mountFilesDrawer } from './ui/files-drawer.js';
import { mountKeyboardView } from './ui/keyboard-view.js';
import { mountOptionsPopover } from './ui/options-popover.js';
import { mountStageBar } from './ui/stage-bar.js';
import { mountStatusBar } from './ui/status-bar.js';
import { mountTopbar } from './ui/topbar.js';

const initialState = createInitialState({
  theme: loadInitialTheme(),
  swatches: loadInitialSwatches(),
  fsSupported: isFsAccessSupported(),
  hidSupported: checkHidSupport().supported,
});

const store = createStore(initialState);
const actions = createController(store);

mountTopbar(store, actions);
mountStageBar(store, actions);
mountKeyboardView(store, actions);
mountStatusBar(store);
mountControlDeck(store, actions);
mountFilesDrawer(store, actions);
mountOptionsPopover(store, actions);

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    actions.closeOverlays();
    return;
  }
  if (
    (event.ctrlKey || event.metaKey) &&
    !event.shiftKey &&
    event.key.toLowerCase() === 'z'
  ) {
    const tag = event.target instanceof HTMLElement ? event.target.tagName : '';
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
      event.preventDefault();
      actions.undoPaint();
    }
  }
});

void actions.boot();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const wasControlled = Boolean(navigator.serviceWorker.controller);
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .then(() => {
        if (wasControlled) return;
        return navigator.serviceWorker.ready.then(reg => {
          const urls = performance
            .getEntriesByType('resource')
            .map(entry => entry.name)
            .filter(url => new URL(url).origin === location.origin);
          reg.active?.postMessage({ type: 'CACHE_URLS', urls });
        });
      })
      .catch(err => {
        logger.warn('Service worker registration failed', err);
      });
  });
}

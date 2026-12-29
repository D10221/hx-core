// SPDX-License-Identifier: GPL-2.0-or-later

import assert from 'node:assert/strict';
import test from 'node:test';
import { uniformColors } from '../src/protocol/index.js';
import {
  canRunDeviceAction,
  createInitialState,
  createStore,
  formatBrightnessPercent,
  formatProfileCode,
  selectDisplayFrame,
  selectPrimaryActionLabel,
} from '../src/state/store.js';

test('store notifies subscribers on updates and supports unsubscribe', () => {
  const store = createStore(createInitialState({ hidSupported: true }));
  const seen = [];
  const off = store.subscribe(next => seen.push(next.selectedProfile), {
    immediate: true,
  });
  assert.deepEqual(seen, [3]);

  store.setState({ selectedProfile: 1 });
  store.setState(prev => ({
    selectedProfile: prev.selectedProfile === 1 ? 2 : 3,
  }));
  assert.deepEqual(seen, [3, 1, 2]);

  off();
  store.setState({ selectedProfile: 3 });
  assert.deepEqual(seen, [3, 1, 2]);
});

test('selectors reflect profile, busy, tab, and preview mode', () => {
  const state = createInitialState({ hidSupported: true });
  assert.equal(formatProfileCode(3), '03');
  assert.equal(formatBrightnessPercent(0), '0%');
  assert.equal(formatBrightnessPercent(255), '100%');
  assert.equal(canRunDeviceAction(state), false);
  assert.equal(selectPrimaryActionLabel(state), 'UPLOAD TO P03');

  const connected = {
    ...state,
    connection: /** @type {const} */ ('connected'),
    selectedProfile: /** @type {const} */ (2),
  };
  assert.equal(canRunDeviceAction(connected), true);
  assert.equal(canRunDeviceAction({ ...connected, busy: 'upload' }), false);
  assert.equal(
    selectPrimaryActionLabel({ ...connected, deckTab: 'keypress' }),
    'APPLY TO P02',
  );
  assert.equal(
    selectPrimaryActionLabel({ ...connected, deckTab: 'live' }),
    'START LIVE',
  );
  assert.equal(
    selectPrimaryActionLabel({
      ...connected,
      deckTab: 'live',
      live: { ...connected.live, running: true },
    }),
    'STOP LIVE',
  );

  const bank = uniformColors([10, 20, 30]);
  const srcA = uniformColors([100, 0, 0]);
  const srcB = uniformColors([0, 0, 200]);
  const withData = {
    ...connected,
    profiles: { 1: null, 2: bank, 3: null },
    source: { ...connected.source, frames: [srcA, srcB] },
  };
  assert.equal(
    selectDisplayFrame({ ...withData, previewMode: 'keyboard' }),
    bank,
  );
  assert.equal(
    selectDisplayFrame({ ...withData, previewMode: 'source' }, 0),
    srcA,
  );
  assert.equal(
    selectDisplayFrame({ ...withData, previewMode: 'source' }, 1),
    srcB,
  );
  assert.equal(
    selectDisplayFrame({ ...withData, previewMode: 'source' }, 2),
    srcA,
  );
});

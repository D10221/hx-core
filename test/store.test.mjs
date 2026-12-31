// SPDX-License-Identifier: GPL-2.0-or-later

import assert from 'node:assert/strict';
import test from 'node:test';
import { uniformColors } from '../public/src/protocol/index.js';
import {
  canRunDeviceAction,
  createInitialState,
  createStore,
  formatBrightnessPercent,
  formatProfileCode,
  selectActivateButton,
  selectDisplayFrame,
  selectPrimaryActionLabel,
} from '../public/src/state/store.js';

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

test('selectors reflect profile, busy, tab, activate, and preview frames', () => {
  const state = createInitialState({ hidSupported: true });
  assert.equal(formatProfileCode(3), '03');
  assert.equal(formatBrightnessPercent(0), '0%');
  assert.equal(formatBrightnessPercent(255), '100%');
  assert.equal(canRunDeviceAction(state), false);
  assert.equal(selectPrimaryActionLabel(), 'UPLOAD');
  assert.deepEqual(selectActivateButton(state), {
    label: 'ACTIVATE',
    disabled: true,
  });

  const connected = {
    ...state,
    connection: /** @type {const} */ ('connected'),
    activeProfile: /** @type {const} */ (1),
    selectedProfile: /** @type {const} */ (2),
  };
  assert.equal(canRunDeviceAction(connected), true);
  assert.equal(canRunDeviceAction({ ...connected, busy: 'upload' }), false);
  assert.deepEqual(selectActivateButton(connected), {
    label: 'ACTIVATE',
    disabled: false,
  });
  assert.deepEqual(selectActivateButton({ ...connected, selectedProfile: 1 }), {
    label: 'ACTIVATE',
    disabled: true,
  });

  const srcA = uniformColors([100, 0, 0]);
  const srcB = uniformColors([0, 0, 200]);
  const kp = uniformColors([0, 255, 0]);
  const withData = {
    ...connected,
    source: { ...connected.source, frames: [srcA, srcB], keypress: kp },
  };
  assert.equal(selectDisplayFrame(withData, 0), srcA);
  assert.equal(selectDisplayFrame(withData, 1), srcB);
  assert.equal(selectDisplayFrame(withData, 2), srcA);
  assert.equal(
    selectDisplayFrame({ ...withData, deckTab: 'keypress' }, 0),
    kp,
  );
  assert.equal(selectPrimaryActionLabel(), 'UPLOAD');
});

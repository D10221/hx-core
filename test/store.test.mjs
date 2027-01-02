import assert from 'node:assert/strict';
import test from 'node:test';
import { uniformColors } from '../public/src/protocol/index.js';
import { createController } from '../public/src/services/controller.js';
import {
  canRunDeviceAction,
  createInitialState,
  createStore,
  DEFAULT_SWATCHES,
  formatBrightnessPercent,
  formatProfileCode,
  isStagePaintable,
  selectActiveSwatchColor,
  selectDisplayFrame,
  selectPrimaryActionLabel,
  selectStageSourceLabel,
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

test('selectors reflect profile, busy, layer, and preview frames', () => {
  const state = createInitialState({ hidSupported: true });
  assert.equal(formatProfileCode(3), '03');
  assert.equal(formatBrightnessPercent(0), '0%');
  assert.equal(formatBrightnessPercent(255), '100%');
  assert.equal(canRunDeviceAction(state), false);
  assert.equal(selectPrimaryActionLabel(), 'UPLOAD');

  const connected = {
    ...state,
    connection: /** @type {const} */ ('connected'),
    activeProfile: /** @type {const} */ (1),
    selectedProfile: /** @type {const} */ (2),
  };
  assert.equal(canRunDeviceAction(connected), true);
  assert.equal(canRunDeviceAction({ ...connected, busy: 'upload' }), false);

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
    selectDisplayFrame({ ...withData, activeLayer: 'keypress' }, 0),
    kp,
  );
  assert.equal(selectPrimaryActionLabel(), 'UPLOAD');

  assert.equal(isStagePaintable({ ...withData, activeLayer: 'base' }), true);
  assert.equal(
    isStagePaintable({ ...withData, activeLayer: 'keypress' }),
    true,
  );

  assert.equal(
    selectStageSourceLabel({
      ...state,
      source: {
        ...state.source,
        label: 'my-hx-kyb',
        fileName: 'sample-profile.json',
      },
    }),
    'MY-HX-KYB',
  );
  assert.equal(
    selectStageSourceLabel({
      ...state,
      source: {
        ...state.source,
        label: '   ',
        fileName: 'sample-profile.json',
      },
    }),
    'SAMPLE-PROFILE.JSON',
  );
  assert.equal(
    selectStageSourceLabel({
      ...state,
      source: { ...state.source, label: 'SOLID #000000', fileName: null },
    }),
    'SOLID #000000',
  );
  assert.equal(
    selectStageSourceLabel({
      ...state,
      source: { ...state.source, label: '', fileName: null },
    }),
    'NO SOURCE',
  );
});

test('shared editable swatches work across base and keypress with undo and flattening', () => {
  const store = createStore(createInitialState({ hidSupported: true }));
  const actions = createController(store);

  assert.equal(
    store.getState().palette.swatches.length,
    DEFAULT_SWATCHES.length,
  );
  assert.equal(selectActiveSwatchColor(store.getState(), 'base'), '#a3f02e');
  assert.equal(
    selectActiveSwatchColor(store.getState(), 'keypress'),
    '#000000',
  );

  // Simulate a multi-frame preset loaded into state
  const multiFrames = [
    uniformColors([0, 0, 255]),
    uniformColors([0, 0, 128]),
    uniformColors([0, 0, 64]),
    uniformColors([0, 0, 32]),
  ];
  store.setState(prev => ({
    source: { ...prev.source, frames: multiFrames },
  }));
  assert.equal(store.getState().source.frames.length, 4);

  actions.setActiveLayer('base');
  actions.updateSwatchColor('base', 2, '#ff1122');
  assert.equal(store.getState().palette.swatches[2], '#ff1122');
  assert.equal(store.getState().palette.editorIndex, 2);

  actions.beginPaintStroke();
  actions.paintKey(0);
  actions.paintKey(1);
  actions.endPaintStroke();

  const afterPaint = store.getState();
  assert.equal(afterPaint.source.frames.length, 1);
  assert.deepEqual(afterPaint.source.frames[0][0], [0xff, 0x11, 0x22]);
  assert.deepEqual(afterPaint.source.frames[0][1], [0xff, 0x11, 0x22]);
  assert.equal(afterPaint.files.dirty, true);

  // Single undo restores the whole drag stroke (including original 4 frames)
  actions.undoPaint();
  assert.equal(store.getState().source.frames.length, 4);

  // Key-press layer remembers its own active swatch and paints per key directly
  actions.setActiveLayer('keypress');
  actions.selectSwatch('keypress', 2);
  assert.equal(store.getState().palette.keypressIndex, 2);
  assert.equal(store.getState().source.keypress, null);

  actions.beginPaintStroke();
  actions.paintKey(5);
  actions.endPaintStroke();
  assert.deepEqual(store.getState().source.keypress?.[5], [0xff, 0x11, 0x22]);
  assert.deepEqual(store.getState().source.keypress?.[0], [0, 0, 0]);

  actions.undoPaint();
  assert.equal(store.getState().source.keypress, null);

  // REACTIVE checkbox setter updates reactive boolean
  assert.equal(store.getState().source.reactive, false);
  actions.setReactive(true);
  assert.equal(store.getState().source.reactive, true);
  actions.setReactive(false);
  assert.equal(store.getState().source.reactive, false);
});

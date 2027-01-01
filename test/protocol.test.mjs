// SPDX-License-Identifier: GPL-2.0-or-later

import assert from 'node:assert/strict';
import test from 'node:test';
import { TKL_KEY_BY_NAME, TKL_KEYS } from '../public/src/data/tkl-layout.js';
import {
  BUFLEN,
  brightest,
  DEAD_LEDS,
  formatPresetJson,
  frameToKeyMap,
  generatePattern,
  histogram,
  NLEDS,
  ProtocolError,
  pack,
  parseColor,
  parseKeyMap,
  parseKeypressFile,
  parsePreset,
  serializePreset,
  uniformColors,
  unpack,
} from '../public/src/protocol/index.js';

test('TKL geometry covers exactly the 87 live LEDs with unique lowercase names', () => {
  assert.equal(TKL_KEYS.length, 87);
  assert.equal(TKL_KEY_BY_NAME.size, 87);
  assert.equal(NLEDS - DEAD_LEDS.size, 87);
  const seen = new Set();
  for (const key of TKL_KEYS) {
    assert.ok(
      key.index >= 0 && key.index < NLEDS,
      `index ${key.index} out of range`,
    );
    assert.ok(
      !DEAD_LEDS.has(key.index),
      `dead LED ${key.index} should not appear`,
    );
    assert.ok(!seen.has(key.index), `duplicate index ${key.index}`);
    assert.equal(
      key.name,
      key.name.toLowerCase(),
      `key ${key.name} not lowercase`,
    );
    seen.add(key.index);
  }
  assert.ok(TKL_KEY_BY_NAME.has('lshift'));
  assert.ok(TKL_KEY_BY_NAME.has('rshift'));
  assert.ok(TKL_KEY_BY_NAME.has('/'));
  assert.ok(TKL_KEY_BY_NAME.has('\\'));
});

test('pack / unpack uses the GRB plane packing', () => {
  const colors = Array.from({ length: NLEDS }, (_, i) => [
    (i * 3) & 0xff,
    (i * 5 + 1) & 0xff,
    (i * 7 + 2) & 0xff,
  ]);
  const buf = pack(colors);
  assert.equal(buf.length, BUFLEN);
  assert.deepEqual(unpack(buf), colors);

  const probe = Array.from({ length: NLEDS }, () => [0, 0, 0]);
  probe[0] = [0x12, 0x34, 0x56];
  probe[6] = [0xab, 0xcd, 0xef];
  probe[12] = [1, 2, 3];
  const p = pack(probe);
  assert.equal(p[0], 0x34);
  assert.equal(p[16], 0x12);
  assert.equal(p[32], 0x56);
  assert.equal(p[8], 0xcd);
  assert.equal(p[24], 0xab);
  assert.equal(p[40], 0xef);
  assert.equal(p[48], 2);
  assert.equal(p[64], 1);
  assert.equal(p[80], 3);
});

test('generatePattern mirrors solid, breathe and gradient', () => {
  const solid = generatePattern('solid:ff8000', 3);
  assert.equal(solid.length, 3);
  assert.deepEqual(solid[0][0], [255, 128, 0]);
  assert.equal(solid[0].length, NLEDS);

  const breathe = generatePattern('breathe:ff0000', 5);
  assert.equal(breathe.length, 5);
  assert.deepEqual(breathe[0][0], [0, 0, 0]);
  assert.deepEqual(breathe[2][0], [255, 0, 0]);
  assert.deepEqual(breathe[4][0], [0, 0, 0]);
  assert.equal(breathe[1][0][0], Math.trunc(255 * Math.sin(Math.PI / 4)));

  const gradient = generatePattern('gradient:808080', 2);
  assert.equal(gradient.length, 2);
  assert.deepEqual(gradient[0][0], [0, 0, 0]);
  assert.deepEqual(gradient[0][47], [64, 64, 64]);
  assert.deepEqual(gradient[1][0], [64, 64, 64]);
  assert.deepEqual(gradient[1][47], [0, 0, 0]);

  assert.throws(() => generatePattern('bogus:ff0000', 1), ProtocolError);
  assert.throws(() => generatePattern('solid:nothex', 1), ProtocolError);
});

test('parseColor accepts strings and triples, rejects junk', () => {
  assert.deepEqual(parseColor('#ff8000'), [255, 128, 0]);
  assert.deepEqual(parseColor('ff8000'), [255, 128, 0]);
  assert.deepEqual(parseColor('#abc'), [170, 187, 204]);
  assert.deepEqual(parseColor([1, 2, 300]), [1, 2, 44]);
  assert.throws(() => parseColor('red'), ProtocolError);
  assert.throws(() => parseColor([1, 2]), ProtocolError);
});

test('parsePreset parses explicit key maps, defaults omitted fields to off, and rejects invalid shapes', () => {
  const escIdx = TKL_KEY_BY_NAME.get('esc').index;
  const wIdx = TKL_KEY_BY_NAME.get('w').index;
  const lshiftIdx = TKL_KEY_BY_NAME.get('lshift').index;
  const bslashIdx = TKL_KEY_BY_NAME.get('\\').index;
  const slashIdx = TKL_KEY_BY_NAME.get('/').index;
  const spaceIdx = TKL_KEY_BY_NAME.get('space').index;

  const staticPreset = parsePreset({
    name: 'coding',
    description: 'explicit test',
    reactive: true,
    base: '#102030',
    keys: {
      esc: '#ff0000',
      w: '#a3f02e',
      lshift: '#112233',
      '\\': '#445566',
      '/': '#778899',
    },
    keypress: '#222222',
  });
  assert.equal(staticPreset.name, 'coding');
  assert.equal(staticPreset.description, 'explicit test');
  assert.equal(staticPreset.reactive, true);
  assert.equal(staticPreset.frames.length, 1);
  assert.deepEqual(staticPreset.frames[0][escIdx], [0xff, 0x00, 0x00]);
  assert.deepEqual(staticPreset.frames[0][wIdx], [0xa3, 0xf0, 0x2e]);
  assert.deepEqual(staticPreset.frames[0][lshiftIdx], [0x11, 0x22, 0x33]);
  assert.deepEqual(staticPreset.frames[0][bslashIdx], [0x44, 0x55, 0x66]);
  assert.deepEqual(staticPreset.frames[0][slashIdx], [0x77, 0x88, 0x99]);
  assert.deepEqual(staticPreset.frames[0][spaceIdx], [0x10, 0x20, 0x30]);
  assert.deepEqual(staticPreset.keypress[0], [0x22, 0x22, 0x22]);

  // Omitted base, keypress, and reactive default to off
  const minimal = parsePreset({ keys: { esc: '#abcdef' } });
  assert.equal(minimal.reactive, false);
  assert.equal(minimal.keypress, null);
  assert.deepEqual(minimal.frames[0][escIdx], [0xab, 0xcd, 0xef]);
  assert.deepEqual(minimal.frames[0][spaceIdx], [0, 0, 0]);

  // Per-key keypress map + multi-frame animation
  const multi = parsePreset({
    frames: [{ base: '#010203' }, { keys: { w: '#040506' } }],
    keypress: { keys: { esc: '#ff00ff' } },
  });
  assert.equal(multi.frames.length, 2);
  assert.deepEqual(multi.frames[0][spaceIdx], [1, 2, 3]);
  assert.deepEqual(multi.frames[1][wIdx], [4, 5, 6]);
  assert.deepEqual(multi.frames[1][spaceIdx], [0, 0, 0]);
  assert.deepEqual(multi.keypress[escIdx], [0xff, 0x00, 0xff]);
  assert.deepEqual(multi.keypress[spaceIdx], [0, 0, 0]);

  // Reject legacy arrays, unknown keys, conflicting keys+frames, bad types
  assert.throws(() => parsePreset([[10, 20, 30]]), ProtocolError);
  assert.throws(
    () => parsePreset({ keys: { bogus: '#ff0000' } }),
    ProtocolError,
  );
  assert.throws(() => parsePreset({ keys: { ESC: '#ff0000' } }), ProtocolError);
  assert.throws(
    () =>
      parsePreset({ keys: { esc: '#ff0000' }, frames: [{ base: '#000000' }] }),
    ProtocolError,
  );
  assert.throws(
    () => parsePreset({ keys: {}, reactive: 'yes' }),
    ProtocolError,
  );
  assert.throws(() => parsePreset({ nope: true }), ProtocolError);
  assert.throws(() => parsePreset([]), ProtocolError);
  assert.throws(() => parseKeyMap({}), ProtocolError);

  // parseKeypressFile reads keypress field when present, else top-level keys/base
  const kpFromField = parseKeypressFile({
    keys: { esc: '#111111' },
    keypress: '#a3f02e',
  });
  assert.deepEqual(kpFromField[escIdx], [0xa3, 0xf0, 0x2e]);
  const kpFromTop = parseKeypressFile({ keys: { esc: '#112233' } });
  assert.deepEqual(kpFromTop[escIdx], [0x11, 0x22, 0x33]);
  assert.deepEqual(kpFromTop[spaceIdx], [0, 0, 0]);
});

test('serializePreset writes all 87 keys in row order and round-trips through parsePreset', () => {
  const escIdx = TKL_KEY_BY_NAME.get('esc').index;
  const frame = uniformColors([0x10, 0x20, 0x30]);
  frame[escIdx] = [0xff, 0x00, 0x00];

  const kp = uniformColors([0xa3, 0xf0, 0x2e]);
  const serialized = serializePreset({
    name: 'desk',
    frames: [frame],
    keypress: kp,
    reactive: true,
  });

  assert.equal(serialized.name, 'desk');
  assert.equal(serialized.reactive, true);
  assert.equal(serialized.keypress, '#a3f02e');
  const keysObj = /** @type {Record<string, string>} */ (serialized.keys);
  assert.equal(Object.keys(keysObj).length, 87);
  for (const key of TKL_KEYS) {
    assert.ok(key.name in keysObj, `missing key ${key.name}`);
  }
  assert.equal(keysObj.esc, '#ff0000');
  assert.equal(keysObj.space, '#102030');

  const jsonText = formatPresetJson({
    name: 'desk',
    frames: [frame],
    keypress: kp,
    reactive: true,
  });
  const keyMatches = [
    ...jsonText.matchAll(/^ {4}"([^"]+)": "#[0-9a-f]{6}"/gm),
  ].map(m => JSON.parse(`"${m[1]}"`));
  assert.deepEqual(
    keyMatches,
    TKL_KEYS.map(k => k.name),
  );

  const roundTripped = parsePreset(JSON.parse(jsonText));
  assert.equal(roundTripped.name, 'desk');
  assert.equal(roundTripped.reactive, true);
  assert.deepEqual(frameToKeyMap(roundTripped.frames[0]), keysObj);
  assert.deepEqual(roundTripped.keypress[escIdx], [0xa3, 0xf0, 0x2e]);

  // All-black keypress is omitted when serializing
  const noKp = serializePreset({
    frames: [frame],
    keypress: uniformColors([0, 0, 0]),
    reactive: false,
  });
  assert.equal('keypress' in noKp, false);
});

test('histogram and brightest', () => {
  const colors = uniformColors([255, 0, 0]);
  colors[0] = [0, 0, 255];
  assert.equal(histogram(colors), '93 x #ff0000, 1 x #0000ff');
  assert.deepEqual(
    brightest([[[1, 2, 3]], [[10, 20, 30]], [[4, 4, 4]]]),
    [10, 20, 30],
  );
});

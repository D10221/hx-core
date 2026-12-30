// SPDX-License-Identifier: GPL-2.0-or-later

import assert from 'node:assert/strict';
import test from 'node:test';
import { TKL_KEYS } from '../public/src/data/tkl-layout.js';
import {
  BUFLEN,
  brightest,
  DEAD_LEDS,
  generatePattern,
  histogram,
  NLEDS,
  ProtocolError,
  pack,
  parseColor,
  parseKeypressFile,
  parsePreset,
  uniformColors,
  unpack,
} from '../public/src/protocol/index.js';

test('TKL geometry covers exactly the 87 live LEDs', () => {
  assert.equal(TKL_KEYS.length, 87);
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
    seen.add(key.index);
  }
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

test('parsePreset and parseKeypressFile support all accepted shapes', () => {
  const full = parsePreset({
    name: 'Test preset',
    description: 'inline fixture',
    frames: [{ all: '#a3f02e' }, { colors: ['#112233', [4, 5, 6]] }],
    keypress: { all: '#222222' },
  });
  assert.equal(full.name, 'Test preset');
  assert.equal(full.description, 'inline fixture');
  assert.equal(full.frames.length, 2);
  assert.deepEqual(full.frames[0][0], [0xa3, 0xf0, 0x2e]);
  assert.deepEqual(full.frames[1][0], [0x11, 0x22, 0x33]);
  assert.deepEqual(full.frames[1][1], [4, 5, 6]);
  assert.deepEqual(full.frames[1][93], [0, 0, 0]);
  assert.deepEqual(full.keypress[0], [0x22, 0x22, 0x22]);

  const singleObj = parsePreset({ all: '#102030' });
  assert.equal(singleObj.frames.length, 1);
  assert.deepEqual(singleObj.frames[0][93], [0x10, 0x20, 0x30]);

  const bareFrames = [
    [[1, 2, 3]],
    [
      [4, 5, 6],
      [7, 8, 9],
    ],
  ];
  const parsed = parsePreset(bareFrames);
  assert.equal(parsed.frames.length, 2);
  assert.deepEqual(parsed.frames[0][0], [1, 2, 3]);
  assert.deepEqual(parsed.frames[0][93], [0, 0, 0]);

  const single = parsePreset([[10, 20, 30]]);
  assert.equal(single.frames.length, 1);
  assert.deepEqual(single.frames[0][0], [10, 20, 30]);

  const hexFrames = parsePreset([
    Array.from({ length: NLEDS }, () => '#ff0000'),
    Array.from({ length: NLEDS }, () => '#0000ff'),
  ]);
  assert.equal(hexFrames.frames.length, 2);
  assert.deepEqual(hexFrames.frames[0][0], [255, 0, 0]);
  assert.deepEqual(hexFrames.frames[1][93], [0, 0, 255]);

  const singleHex = parsePreset(Array.from({ length: NLEDS }, () => '#00ff00'));
  assert.equal(singleHex.frames.length, 1);
  assert.deepEqual(singleHex.frames[0][0], [0, 255, 0]);

  const kpWrapped = parseKeypressFile({ keypress: { all: '#ffffff' } });
  assert.deepEqual(kpWrapped[0], [255, 255, 255]);
  const kpArray = parseKeypressFile(uniformColors([12, 34, 56]));
  assert.equal(kpArray.length, NLEDS);
  assert.deepEqual(kpArray[0], [12, 34, 56]);

  assert.throws(() => parsePreset({ nope: true }), ProtocolError);
  assert.throws(() => parsePreset([]), ProtocolError);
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

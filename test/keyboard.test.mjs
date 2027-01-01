// SPDX-License-Identifier: GPL-2.0-or-later

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  bytesEqual,
  CHUNK,
  CMD_ANIM_BRACKET,
  CMD_ANIM_FRAME,
  CMD_GET_PROFILE,
  CMD_INFO,
  CMD_READ_COLOR,
  CMD_READ_STORE,
  CMD_SET_BRIGHT,
  CMD_SET_PROFILE,
  CMD_STREAM,
  CMD_WRITE_CONFIG,
  CMD_WRITE_FIVE,
  CMD_WRITE_GUID,
  CMD_WRITE_STORE,
  Keyboard,
  NLEDS,
  pack,
  REACTIVE_OFF,
  REACTIVE_ON,
  REPORT_SIZE,
  uniformColors,
  unpack,
} from '../public/src/protocol/index.js';
import { MockKeyboard, reply } from './mocks/mock-keyboard.mjs';

test('Keyboard reads info, profile, brightness and ignores notifications', async () => {
  const dev = new MockKeyboard();
  const kb = new Keyboard(dev, { timeoutMs: 30 });
  await kb.open();
  assert.ok(dev.opened);

  const notification = reply(0x73, { length: 2, payload: [0x04, 0x01] });
  dev.infoExtraNotifications = [notification];

  const info = await kb.info();
  assert.equal(info.name, 'HyperX Alloy Origins Core');
  assert.equal(info.firmware, '21.09');
  assert.equal(info.variant, 0x09);

  assert.equal(await kb.getActiveProfile(), 2);
  await kb.setActiveProfile(3);
  assert.equal(await kb.getActiveProfile(), 3);

  assert.equal(await kb.getBrightness(), 128);
  await kb.setBrightness(200);
  assert.equal(await kb.getBrightness(), 200);

  assert.ok(dev.sent.every(p => p.length === REPORT_SIZE));
  assert.ok(dev.sent.some(p => p[0] === CMD_INFO));
  assert.ok(
    dev.sent.some(p => p[0] === CMD_SET_PROFILE && p[3] === 1 && p[4] === 3),
  );
  assert.ok(dev.sent.some(p => p[0] === CMD_SET_BRIGHT && p[4] === 200));
  await kb.close();
  assert.equal(dev.opened, false);
});

test('Keyboard reports protocol errors from status payloads', async () => {
  const dev = new MockKeyboard();
  dev.handle = pkt => {
    if (pkt[0] === CMD_GET_PROFILE) {
      return [reply(CMD_GET_PROFILE, { length: 2, payload: [0xec, 0x01] })];
    }
    return [];
  };
  const kb = new Keyboard(dev, { timeoutMs: 20, retries: 1 });
  await kb.open();
  await assert.rejects(() => kb.getActiveProfile(), /bad-parameters/);
  await kb.close();
});

test('Keyboard reads stored per-key bank in seven chunks', async () => {
  const dev = new MockKeyboard();
  const colors = Array.from({ length: NLEDS }, (_, i) => [
    i,
    (i * 2) & 255,
    (i * 3) & 255,
  ]);
  dev.banks[2] = pack(colors);
  const kb = new Keyboard(dev, { timeoutMs: 30 });
  await kb.open();
  const got = unpack(await kb.readProfile(2));
  assert.deepEqual(got, colors);
  const reads = dev.sent.filter(p => p[0] === CMD_READ_COLOR);
  assert.equal(reads.length, 7);
  assert.deepEqual(
    reads.map(p => p[1]),
    [0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26],
  );
  await kb.close();
});

test('Keyboard reactive toggles config byte 12 and verifies read-back', async () => {
  const dev = new MockKeyboard();
  const kb = new Keyboard(dev, { timeoutMs: 30 });
  await kb.open();

  assert.equal(await kb.reactive(1, true), true);
  assert.equal(dev.configs[1][12], REACTIVE_ON);
  assert.equal(await kb.reactive(1, false), false);
  assert.equal(dev.configs[1][12], REACTIVE_OFF);

  const writes = dev.sent.filter(p => p[0] === CMD_WRITE_CONFIG);
  assert.equal(writes.length, 2);
  assert.ok(writes.every(p => p[3] === 0x17 && p[1] === 1));
  await kb.close();
});

test('Keyboard.readProfile ignores stale ok replies from prior commands', async () => {
  const dev = new MockKeyboard();
  const colors = uniformColors([255, 64, 0]);
  const bank = pack(colors);
  dev.banks[3] = bank;
  let injected = false;
  const origHandle = dev.handle.bind(dev);
  dev.handle = pkt => {
    if (!injected && pkt[0] === CMD_READ_COLOR && (pkt[1] & 0x0f) === 0) {
      injected = true;
      return [
        reply(0xa3, { length: 2, payload: [0xec, 0xac] }),
        ...origHandle(pkt),
      ];
    }
    return origHandle(pkt);
  };
  const kb = new Keyboard(dev, { timeoutMs: 30 });
  await kb.open();
  const got = await kb.readProfile(3);
  assert.ok(injected);
  assert.ok(bytesEqual(got, bank));
  await kb.close();
});

test('Keyboard.saveProfile streams, commits and verifies the bank', async () => {
  const dev = new MockKeyboard();
  const kb = new Keyboard(dev, { timeoutMs: 30 });
  await kb.open();
  const colors = uniformColors([10, 120, 230]);
  const result = await kb.saveProfile(3, colors);
  assert.equal(result.exact, true);
  assert.deepEqual(unpack(dev.banks[3]), colors);
  assert.ok(bytesEqual(result.want, dev.banks[3]));

  const streams = dev.sent.filter(p => p[0] === CMD_STREAM);
  assert.equal(streams.length, 7);
  assert.deepEqual(
    streams.map(p => p[1]),
    [0, 1, 2, 3, 4, 5, 6],
  );
  assert.deepEqual(
    streams.map(p => p[3]),
    [60, 60, 60, 60, 60, 60, 20],
  );
  await kb.close();
});

test('Keyboard.uploadAnimation sends the full NGENUITY-compatible sequence', async () => {
  const dev = new MockKeyboard();
  const storeBefore = dev.store.slice();
  const kb = new Keyboard(dev, { timeoutMs: 30 });
  await kb.open();

  const frames = [uniformColors([1, 2, 3]), uniformColors([200, 100, 50])];
  const progress = [];
  const peak = await kb.uploadAnimation(3, frames, {
    reactive: true,
    onProgress: p => progress.push(p),
  });
  assert.deepEqual(peak, [200, 100, 50]);

  const cmds = dev.sent.map(p => p[0]);
  assert.equal(cmds.filter(c => c === CMD_READ_STORE).length, 13);
  const readStores = dev.sent.filter(p => p[0] === CMD_READ_STORE);
  assert.deepEqual(
    readStores.map(p => p[2]),
    Array.from({ length: 13 }, (_, i) => i + 1),
  );
  assert.ok(readStores.every(p => p[1] === 3 && p[3] === CHUNK));

  const afterReads = dev.sent.slice(13);
  assert.equal(afterReads[0][0], CMD_SET_PROFILE);
  assert.equal(afterReads[0][3], 1);
  assert.equal(afterReads[0][4], 3);
  assert.equal(afterReads[1][0], CMD_WRITE_FIVE);
  assert.equal(afterReads[1][1], 3);
  assert.equal(afterReads[1][3], 5);
  assert.deepEqual([...afterReads[1].slice(4, 9)], [0, 0, 0, 0, 0]);

  const writes = afterReads.slice(2, 15);
  assert.ok(
    writes.every(p => p[0] === CMD_WRITE_STORE && p[1] === 3 && p[3] === CHUNK),
  );
  assert.deepEqual(
    writes.map(p => p[2]),
    Array.from({ length: 13 }, (_, i) => i + 1),
  );
  for (let i = 0; i < 13; i++) {
    assert.deepEqual(
      [...writes[i].slice(4, 64)],
      [...storeBefore.slice(i * 60, (i + 1) * 60)],
    );
  }

  const guid = afterReads[15];
  assert.equal(guid[0], CMD_WRITE_GUID);
  assert.equal(guid[1], 3 << 4);
  assert.equal(guid[3], 0x20);
  assert.ok(guid.slice(4, 64).every(b => b === 0));

  const bracketBegin = afterReads[16];
  assert.equal(bracketBegin[0], CMD_ANIM_BRACKET);
  assert.equal(bracketBegin[1], 3);
  assert.equal(bracketBegin[3], 2);
  assert.deepEqual([...bracketBegin.slice(4, 6)], [0x55, 2]);

  const frameReports = afterReads.slice(17, 17 + 14);
  assert.ok(frameReports.every(p => p[0] === CMD_ANIM_FRAME));
  assert.deepEqual(
    frameReports.map(p => p[2]),
    [1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2],
  );
  assert.deepEqual(
    frameReports.map(p => p[1] & 0x0f),
    [0, 1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 4, 5, 6],
  );
  assert.deepEqual(
    frameReports.map(p => p[3]),
    [60, 60, 60, 60, 60, 60, 20, 60, 60, 60, 60, 60, 60, 20],
  );
  assert.equal(dev.animFrames.length, 14);

  const endIdx = 17 + 14;
  const bracketEnd = afterReads[endIdx];
  assert.equal(bracketEnd[0], CMD_ANIM_BRACKET);
  assert.equal(bracketEnd[1], 3);
  assert.deepEqual([...bracketEnd.slice(4, 6)], [0xaa, 2]);

  const configWrite = afterReads[endIdx + 1];
  assert.equal(configWrite[0], CMD_WRITE_CONFIG);
  assert.equal(configWrite[1], 3);
  assert.equal(configWrite[3], 0x17);
  const config = configWrite.slice(4, 4 + 0x17);
  assert.equal(config[0], 0x09);
  assert.equal(config[1], 0x18);
  assert.equal(config[10], 2);
  assert.equal(config[12], REACTIVE_ON);
  assert.equal(config[15], 0x01);
  assert.deepEqual([...config.slice(16, 19)], [200, 100, 50]);

  const selectAgain = afterReads[endIdx + 2];
  assert.equal(selectAgain[0], CMD_SET_PROFILE);
  assert.equal(selectAgain[4], 3);

  assert.equal(dev.animBracket.length, 2);
  assert.deepEqual(
    progress.map(p => p.phase),
    ['store', 'frames', 'frames'],
  );
  assert.deepEqual(
    progress.filter(p => p.phase === 'frames').map(p => p.frame),
    [1, 2],
  );
  await kb.close();
});

test('Keyboard.uploadAnimation honours reactive=false and refuses on store read error', async () => {
  const dev = new MockKeyboard();
  const kb = new Keyboard(dev, { timeoutMs: 20, retries: 1 });
  await kb.open();

  await kb.uploadAnimation(1, [uniformColors([5, 6, 7])], { reactive: false });
  const config = dev.sent
    .filter(p => p[0] === CMD_WRITE_CONFIG)
    .at(-1)
    .slice(4, 4 + 0x17);
  assert.equal(config[12], REACTIVE_OFF);
  assert.equal(config[10], 1);

  const failing = new MockKeyboard();
  const before = failing.commands.length;
  failing.handle = pkt => {
    failing.commands.push({ command: pkt[0] });
    if (pkt[0] === CMD_READ_STORE) {
      return [reply(CMD_READ_STORE, { length: 2, payload: [0xec, 0x00] })];
    }
    return [];
  };
  const kb2 = new Keyboard(failing, { timeoutMs: 20, retries: 1 });
  await kb2.open();
  await assert.rejects(
    () => kb2.uploadAnimation(1, [uniformColors([1, 2, 3])]),
    /refusing to upload/,
  );
  assert.ok(
    failing.commands.slice(before).every(c => c.command === CMD_READ_STORE),
  );

  await kb.close();
  await kb2.close();
});

test('Keyboard.live stops immediately when already aborted', async () => {
  const dev = new MockKeyboard();
  const kb = new Keyboard(dev, { timeoutMs: 20 });
  await kb.open();
  const controller = new AbortController();
  controller.abort();
  await kb.live([1, 2, 3], 5, { signal: controller.signal });
  assert.equal(dev.sent.filter(p => p[0] === CMD_STREAM).length, 0);
  await kb.close();
});

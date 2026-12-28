// SPDX-License-Identifier: GPL-2.0-or-later
// Run with: npm test  (from web/)

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  NLEDS,
  BUFLEN,
  CHUNK,
  STORE_CHUNKS,
  REPORT_SIZE,
  CMD_INFO,
  CMD_GET_PROFILE,
  CMD_SET_PROFILE,
  CMD_GET_BRIGHT,
  CMD_SET_BRIGHT,
  CMD_READ_CONFIG,
  CMD_WRITE_CONFIG,
  CMD_READ_COLOR,
  CMD_READ_STORE,
  CMD_WRITE_STORE,
  CMD_WRITE_GUID,
  CMD_WRITE_FIVE,
  CMD_STREAM,
  CMD_COMMIT,
  CMD_ANIM_BRACKET,
  CMD_ANIM_FRAME,
  REACTIVE_ON,
  REACTIVE_OFF,
  ProtocolError,
  Keyboard,
  pack,
  unpack,
  generatePattern,
  parsePreset,
  parseKeypressFile,
  parseColor,
  uniformColors,
  histogram,
  brightest,
  status,
  bytesEqual,
} from '../hxoctkl.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');

function readJson(rel) {
  return JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));
}

function reply(command, { index = 0, chunk = 0, length = 0, payload = [] } = {}) {
  const rep = new Uint8Array(64);
  rep[0] = command;
  rep[1] = index;
  rep[2] = chunk;
  rep[3] = length;
  rep.set(payload, 4);
  return rep;
}

/** Minimal HIDDevice-shaped fake. Handler returns an array of 64-byte replies. */
class FakeHIDDevice {
  constructor(handler) {
    this.opened = false;
    this.listeners = new Map();
    this.handler = handler;
    this.sent = [];
    this.reportId = null;
  }

  async open() {
    this.opened = true;
  }

  async close() {
    this.opened = false;
  }

  addEventListener(type, callback) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(callback);
  }

  removeEventListener(type, callback) {
    this.listeners.get(type)?.delete(callback);
  }

  _emit(type, event) {
    for (const callback of [...(this.listeners.get(type) || [])]) callback(event);
  }

  _input(rep) {
    queueMicrotask(() => {
      this._emit('inputreport', {
        reportId: 0,
        data: new DataView(rep.buffer, rep.byteOffset, rep.byteLength),
      });
    });
  }

  async sendReport(reportId, data) {
    assert.equal(reportId, 0, 'devices in this project use report ID 0');
    assert.ok(data instanceof Uint8Array);
    assert.equal(data.length, REPORT_SIZE);
    const copy = data.slice();
    this.sent.push(copy);
    const replies = this.handler(copy) || [];
    for (const rep of replies) this._input(rep);
  }
}

/** Stateful mock of the Alloy Origins Core vendor interface. */
class MockKeyboard extends FakeHIDDevice {
  constructor() {
    super((pkt) => this.handle(pkt));
    this.name = 'HyperX Alloy Origins Core';
    this.fwMajor = 0x21;
    this.fwMinor = 0x09;
    this.variant = 0x09;
    this.profile = 2;
    this.brightness = 128;
    this.banks = {
      1: new Uint8Array(BUFLEN),
      2: new Uint8Array(BUFLEN),
      3: new Uint8Array(BUFLEN),
    };
    this.configs = {
      1: new Uint8Array(23),
      2: new Uint8Array(23),
      3: new Uint8Array(23),
    };
    this.store = new Uint8Array(STORE_CHUNKS * CHUNK);
    for (let i = 0; i < this.store.length; i++) this.store[i] = (i * 7) % 200 + 1;
    this.liveChunks = new Map();
    this.animBracket = [];
    this.animFrames = [];
    this.commands = [];
    this.infoExtraNotifications = [];
  }

  handle(pkt) {
    const [command, index, chunk, length] = pkt;
    const payload = pkt.slice(4, 4 + length);
    this.commands.push({ command, index, chunk, length, payload: pkt.slice(4) });

    switch (command) {
      case CMD_INFO: {
        const rep = reply(CMD_INFO, { length: 60 });
        const name = new TextEncoder().encode(this.name);
        rep.set(name.subarray(0, 25), 8);
        rep[4] = this.fwMajor;
        rep[5] = this.fwMinor;
        rep[56] = this.variant;
        return [...this.infoExtraNotifications, rep];
      }
      case CMD_GET_PROFILE:
        return [reply(CMD_GET_PROFILE, { length: 1, payload: [this.profile] })];
      case CMD_SET_PROFILE:
        this.profile = payload[0];
        return [reply(CMD_SET_PROFILE, { length: 2, payload: [0xec, 0xac] })];
      case CMD_GET_BRIGHT:
        return [reply(CMD_GET_BRIGHT, { length: 1, payload: [this.brightness] })];
      case CMD_SET_BRIGHT:
        this.brightness = payload[0];
        return [reply(CMD_SET_BRIGHT, { length: 2, payload: [0xec, 0xac] })];
      case CMD_READ_CONFIG: {
        return [reply(CMD_READ_CONFIG, {
          index,
          length: 0x17,
          payload: this.configs[index],
        })];
      }
      case CMD_WRITE_CONFIG: {
        this.configs[index] = payload.slice();
        return [];
      }
      case CMD_READ_COLOR: {
        const profile = index >> 4;
        const part = index & 0x0f;
        const size = Math.min(CHUNK, BUFLEN - part * CHUNK);
        const data = this.banks[profile].slice(part * CHUNK, part * CHUNK + size);
        return [reply(CMD_READ_COLOR, { index, length: 0, payload: data })];
      }
      case CMD_READ_STORE: {
        const start = (chunk - 1) * CHUNK;
        return [reply(CMD_READ_STORE, {
          index,
          chunk,
          length,
          payload: this.store.slice(start, start + CHUNK),
        })];
      }
      case CMD_WRITE_STORE:
        return [];
      case CMD_WRITE_FIVE:
      case CMD_WRITE_GUID:
        return [];
      case CMD_ANIM_BRACKET:
        this.animBracket.push([...payload]);
        return [];
      case CMD_ANIM_FRAME: {
        const profile = index >> 4;
        const part = index & 0x0f;
        const frame = chunk;
        const size = Math.min(CHUNK, BUFLEN - part * CHUNK);
        this.animFrames.push({ profile, part, frame, data: payload.slice(0, size) });
        return [];
      }
      case CMD_STREAM:
        // stream uses wire byte 1 for the chunk index, not byte 2
        this.liveChunks.set(index, payload.slice(0, length));
        if (this.liveChunks.size === 7) {
          const buf = new Uint8Array(BUFLEN);
          let offset = 0;
          for (let c = 0; c < 7; c++) {
            const part = this.liveChunks.get(c);
            buf.set(part, offset);
            offset += part.length;
          }
          this.pendingLive = buf;
          this.liveChunks.clear();
        }
        return [];
      case CMD_COMMIT: {
        const profile = index >> 4;
        assert.ok(this.pendingLive, 'stream should precede commit');
        this.banks[profile] = this.pendingLive.slice();
        return [reply(CMD_COMMIT, { index, length: 2, payload: [0xec, 0xac] })];
      }
      default:
        return [reply(command, { index, chunk, length: 2, payload: [0xec, 0x00] })];
    }
  }
}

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
  // idx 0 -> pos 0, idx 6 -> pos 8, idx 12 -> pos 48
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

test('shipped presets and dumped profile parse to 94-LED frames', () => {
  for (const name of ['gaming', 'vim', 'typing', 'wave', 'regions', 'dracula', 'gruvbox', 'rosepine', 'tokyonight']) {
    const data = readJson(`presets/${name}.json`);
    const preset = parsePreset(data);
    assert.ok(preset.frames.length >= 1, `${name} has frames`);
    if (name === 'wave') assert.equal(preset.frames.length, 36);
    for (const frame of preset.frames) {
      assert.equal(frame.length, NLEDS);
      for (const c of frame) {
        assert.equal(c.length, 3);
        for (const v of c) assert.ok(v >= 0 && v <= 255);
      }
    }
    if ('keypress' in data) {
      assert.equal(preset.keypress.length, NLEDS, `${name} carry keypress layer`);
    }
  }

  const bareFrames = [[[1, 2, 3]], [[4, 5, 6], [7, 8, 9]]];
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

  const dumped = parseKeypressFile(readJson('profiles/profile-1.json'));
  assert.equal(dumped.length, NLEDS);
  assert.equal(dumped[0].length, 3);

  const keypress = parseKeypressFile({ keypress: { all: '#ffffff' } });
  assert.deepEqual(keypress[0], [255, 255, 255]);
  assert.throws(() => parsePreset({ nope: true }), ProtocolError);
});

test('histogram and brightest', () => {
  const colors = uniformColors([255, 0, 0]);
  colors[0] = [0, 0, 255];
  assert.equal(histogram(colors), '93 x #ff0000, 1 x #0000ff');
  assert.deepEqual(brightest([[[1, 2, 3]], [[10, 20, 30]], [[4, 4, 4]]]), [10, 20, 30]);
});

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

  // info reply + notification and every request used a 64-byte report
  assert.ok(dev.sent.every((p) => p.length === REPORT_SIZE));
  assert.ok(dev.sent.some((p) => p[0] === CMD_INFO));
  assert.ok(dev.sent.some((p) => p[0] === CMD_SET_PROFILE && p[3] === 1 && p[4] === 3));
  assert.ok(dev.sent.some((p) => p[0] === CMD_SET_BRIGHT && p[4] === 200));
  await kb.close();
  assert.equal(dev.opened, false);
});

test('Keyboard reports protocol errors from status payloads', async () => {
  const dev = new MockKeyboard();
  dev.handle = (pkt) => {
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
  const colors = Array.from({ length: NLEDS }, (_, i) => [i, (i * 2) & 255, (i * 3) & 255]);
  dev.banks[2] = pack(colors);
  const kb = new Keyboard(dev, { timeoutMs: 30 });
  await kb.open();
  const got = unpack(await kb.readProfile(2));
  assert.deepEqual(got, colors);
  const reads = dev.sent.filter((p) => p[0] === CMD_READ_COLOR);
  assert.equal(reads.length, 7);
  assert.deepEqual(reads.map((p) => p[1]), [0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26]);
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

  const writes = dev.sent.filter((p) => p[0] === CMD_WRITE_CONFIG);
  assert.equal(writes.length, 2);
  assert.ok(writes.every((p) => p[3] === 0x17 && p[1] === 1));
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

  // 7 stream reports per saveProfile
  const streams = dev.sent.filter((p) => p[0] === CMD_STREAM);
  assert.equal(streams.length, 7);
  assert.deepEqual(streams.map((p) => p[1]), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(streams.map((p) => p[3]), [60, 60, 60, 60, 60, 60, 20]);
  await kb.close();
});

test('Keyboard.uploadAnimation sends the full NGENUITY-compatible sequence', async () => {
  const dev = new MockKeyboard();
  const storeBefore = dev.store.slice();
  const kb = new Keyboard(dev, { timeoutMs: 30 });
  await kb.open();

  const frames = [
    uniformColors([1, 2, 3]),
    uniformColors([200, 100, 50]),
  ];
  const progress = [];
  const peak = await kb.uploadAnimation(3, frames, {
    reactive: true,
    onProgress: (p) => progress.push(p),
  });
  assert.deepEqual(peak, [200, 100, 50]);

  const cmds = dev.sent.map((p) => p[0]);
  // 13 store reads, then the write sequence
  assert.equal(cmds.filter((c) => c === CMD_READ_STORE).length, 13);
  const readStores = dev.sent.filter((p) => p[0] === CMD_READ_STORE);
  assert.deepEqual(readStores.map((p) => p[2]), Array.from({ length: 13 }, (_, i) => i + 1));
  assert.ok(readStores.every((p) => p[1] === 3 && p[3] === CHUNK));

  const afterReads = dev.sent.slice(13);
  assert.equal(afterReads[0][0], CMD_SET_PROFILE);
  assert.equal(afterReads[0][3], 1);
  assert.equal(afterReads[0][4], 3);
  assert.equal(afterReads[1][0], CMD_WRITE_FIVE);
  assert.equal(afterReads[1][1], 3);
  assert.equal(afterReads[1][3], 5);
  assert.deepEqual([...afterReads[1].slice(4, 9)], [0, 0, 0, 0, 0]);

  const writes = afterReads.slice(2, 15);
  assert.ok(writes.every((p) => p[0] === CMD_WRITE_STORE && p[1] === 3 && p[3] === CHUNK));
  assert.deepEqual(writes.map((p) => p[2]), Array.from({ length: 13 }, (_, i) => i + 1));
  for (let i = 0; i < 13; i++) {
    assert.deepEqual([...writes[i].slice(4, 64)], [...storeBefore.slice(i * 60, (i + 1) * 60)]);
  }

  const guid = afterReads[15];
  assert.equal(guid[0], CMD_WRITE_GUID);
  assert.equal(guid[1], 3 << 4);
  assert.equal(guid[3], 0x20);
  assert.ok(guid.slice(4, 64).every((b) => b === 0));

  const bracketBegin = afterReads[16];
  assert.equal(bracketBegin[0], CMD_ANIM_BRACKET);
  assert.equal(bracketBegin[1], 3);
  assert.equal(bracketBegin[3], 2);
  assert.deepEqual([...bracketBegin.slice(4, 6)], [0x55, 2]);

  const frameReports = afterReads.slice(17, 17 + 14);
  assert.ok(frameReports.every((p) => p[0] === CMD_ANIM_FRAME));
  assert.deepEqual(frameReports.map((p) => p[2]), [1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2]);
  assert.deepEqual(frameReports.map((p) => p[1] & 0x0f), [0, 1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(frameReports.map((p) => p[3]), [60, 60, 60, 60, 60, 60, 20, 60, 60, 60, 60, 60, 60, 20]);
  assert.deepEqual(dev.animFrames.map((f) => f.frame), [1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2]);
  assert.ok(dev.animFrames.every((f) => f.profile === 3));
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
  assert.deepEqual(progress.map((p) => p.phase), ['store', 'frames', 'frames']);
  assert.deepEqual(progress.filter((p) => p.phase === 'frames').map((p) => p.frame), [1, 2]);
  await kb.close();
});

test('Keyboard.uploadAnimation honours reactive=false and refuses on store read error', async () => {
  const dev = new MockKeyboard();
  const kb = new Keyboard(dev, { timeoutMs: 20, retries: 1 });
  await kb.open();

  await kb.uploadAnimation(1, [uniformColors([5, 6, 7])], { reactive: false });
  const config = dev.sent.filter((p) => p[0] === CMD_WRITE_CONFIG).at(-1).slice(4, 4 + 0x17);
  assert.equal(config[12], REACTIVE_OFF);
  assert.equal(config[10], 1);

  const failing = new MockKeyboard();
  const before = failing.commands.length;
  failing.handle = (pkt) => {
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
  // No writes should have been sent after the failed store read.
  assert.ok(failing.commands.slice(before).every((c) => c.command === CMD_READ_STORE));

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
  assert.equal(dev.sent.filter((p) => p[0] === CMD_STREAM).length, 0);
  await kb.close();
});

// SPDX-License-Identifier: GPL-2.0-or-later

import assert from 'node:assert/strict';
import {
  BUFLEN,
  CHUNK,
  CMD_ANIM_BRACKET,
  CMD_ANIM_FRAME,
  CMD_COMMIT,
  CMD_GET_BRIGHT,
  CMD_GET_PROFILE,
  CMD_INFO,
  CMD_READ_COLOR,
  CMD_READ_CONFIG,
  CMD_READ_STORE,
  CMD_SET_BRIGHT,
  CMD_SET_PROFILE,
  CMD_STREAM,
  CMD_WRITE_CONFIG,
  CMD_WRITE_FIVE,
  CMD_WRITE_GUID,
  CMD_WRITE_STORE,
  REPORT_SIZE,
  STORE_CHUNKS,
} from '../../public/src/protocol/index.js';

export function reply(
  command,
  { index = 0, chunk = 0, length = 0, payload = [] } = {},
) {
  const rep = new Uint8Array(64);
  rep[0] = command;
  rep[1] = index;
  rep[2] = chunk;
  rep[3] = length;
  rep.set(payload, 4);
  return rep;
}

/** Minimal HIDDevice-shaped fake. Handler returns an array of 64-byte replies. */
export class FakeHIDDevice {
  constructor(handler) {
    this.opened = false;
    this.listeners = new Map();
    this.handler = handler;
    this.sent = [];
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
    for (const callback of [...(this.listeners.get(type) || [])])
      callback(event);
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
export class MockKeyboard extends FakeHIDDevice {
  constructor() {
    super(pkt => this.handle(pkt));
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
    for (let i = 0; i < this.store.length; i++)
      this.store[i] = ((i * 7) % 200) + 1;
    this.liveChunks = new Map();
    this.animBracket = [];
    this.animFrames = [];
    this.commands = [];
    this.infoExtraNotifications = [];
  }

  handle(pkt) {
    const [command, index, chunk, length] = pkt;
    const payload = pkt.slice(4, 4 + length);
    this.commands.push({
      command,
      index,
      chunk,
      length,
      payload: pkt.slice(4),
    });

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
        return [
          reply(CMD_GET_BRIGHT, { length: 1, payload: [this.brightness] }),
        ];
      case CMD_SET_BRIGHT:
        this.brightness = payload[0];
        return [reply(CMD_SET_BRIGHT, { length: 2, payload: [0xec, 0xac] })];
      case CMD_READ_CONFIG:
        return [
          reply(CMD_READ_CONFIG, {
            index,
            length: 0x17,
            payload: this.configs[index],
          }),
        ];
      case CMD_WRITE_CONFIG:
        this.configs[index] = payload.slice();
        return [];
      case CMD_READ_COLOR: {
        const profile = index >> 4;
        const part = index & 0x0f;
        const size = Math.min(CHUNK, BUFLEN - part * CHUNK);
        const data = this.banks[profile].slice(
          part * CHUNK,
          part * CHUNK + size,
        );
        return [reply(CMD_READ_COLOR, { index, length: 0, payload: data })];
      }
      case CMD_READ_STORE: {
        const start = (chunk - 1) * CHUNK;
        return [
          reply(CMD_READ_STORE, {
            index,
            chunk,
            length,
            payload: this.store.slice(start, start + CHUNK),
          }),
        ];
      }
      case CMD_WRITE_STORE:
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
        this.animFrames.push({
          profile,
          part,
          frame,
          data: payload.slice(0, size),
        });
        return [];
      }
      case CMD_STREAM:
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
        return [
          reply(command, { index, chunk, length: 2, payload: [0xec, 0x00] }),
        ];
    }
  }
}

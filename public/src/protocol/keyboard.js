// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 identityapproved

import {
  bytesEqual,
  expectOk,
  ProtocolError,
  pack,
  sleep,
  status,
  toBytes,
} from './codec.js';
import { brightest, hex, uniformColors } from './color.js';
import {
  ANIM_BEGIN,
  ANIM_END,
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
  CONFIG_LEN,
  GUID_ZERO,
  NOTIFY,
  REACTIVE_OFF,
  REACTIVE_ON,
  REPORT_SIZE,
  STORE_CHUNKS,
} from './constants.js';

/**
 * Decode ASCII bytes (non-ASCII bytes become `?`).
 * @param {Uint8Array} bytes
 * @returns {string}
 */
function decodeAscii(bytes) {
  let out = '';
  for (const b of bytes) out += b < 0x80 ? String.fromCharCode(b) : '?';
  return out;
}

/**
 * Transport-agnostic protocol client for the HyperX Alloy Origins Core.
 */
export class Keyboard {
  /**
   * @param {import('../types/domain.js').HidTransport} device
   * @param {{ timeoutMs?: number, readAttempts?: number, retries?: number }} [options]
   */
  constructor(device, { timeoutMs = 300, readAttempts = 5, retries = 3 } = {}) {
    this.device = device;
    this.timeoutMs = timeoutMs;
    this.readAttempts = readAttempts;
    this.retries = retries;
    /** @type {Uint8Array[]} */
    this._queue = [];
    /** @type {Array<() => void>} */
    this._waiters = [];
    this._open = false;
    /** @param {HIDInputReportEvent} event */
    this._onInput = event => this._handleInput(event);
  }

  get opened() {
    return this._open;
  }

  async open() {
    if (this._open) return;
    await this.device.open();
    this.device.addEventListener('inputreport', this._onInput);
    this._open = true;
  }

  async close() {
    if (!this._open) return;
    this._open = false;
    try {
      this.device.removeEventListener('inputreport', this._onInput);
    } catch {
      // ignore
    }
    this._queue.length = 0;
    this._wakeWaiters();
    try {
      await this.device.close();
    } catch {
      // already gone
    }
  }

  /** @param {HIDInputReportEvent} event */
  _handleInput(event) {
    const data = event?.data;
    if (data == null) return;
    const rep = new Uint8Array(
      data.buffer,
      data.byteOffset,
      data.byteLength,
    ).slice();
    this._push(rep);
  }

  /** @param {Uint8Array} rep */
  _push(rep) {
    this._queue.push(rep);
    if (this._queue.length > 256) this._queue.shift();
    this._wakeWaiters();
  }

  _wakeWaiters() {
    const waiters = this._waiters.splice(0);
    for (const wake of waiters) wake();
  }

  drain() {
    this._queue.length = 0;
  }

  /**
   * @param {number} [timeoutMs]
   * @returns {Promise<Uint8Array | null>}
   */
  _nextReport(timeoutMs = this.timeoutMs) {
    if (this._queue.length) {
      return Promise.resolve(this._queue.shift() ?? null);
    }
    return new Promise(resolve => {
      let settled = false;
      /** @param {Uint8Array | null} value */
      const finish = value => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const i = this._waiters.indexOf(wake);
        if (i >= 0) this._waiters.splice(i, 1);
        resolve(value);
      };
      const wake = () => {
        if (this._queue.length) finish(this._queue.shift() ?? null);
      };
      const timer = setTimeout(() => finish(null), timeoutMs);
      this._waiters.push(wake);
    });
  }

  /**
   * Send one 64-byte report; WebHID adds report ID 0 itself.
   * @param {number} command
   * @param {{ index?: number, chunk?: number, length?: number, payload?: Uint8Array | ArrayBufferView | ArrayLike<number> | null }} [opts]
   */
  async send(
    command,
    { index = 0, chunk = 0, length = 0, payload = null } = {},
  ) {
    const body = toBytes(payload);
    if (body.length > REPORT_SIZE - 4) {
      throw new ProtocolError(`payload too long: ${body.length} bytes`);
    }
    const pkt = new Uint8Array(REPORT_SIZE);
    pkt[0] = command & 0xff;
    pkt[1] = index & 0xff;
    pkt[2] = chunk & 0xff;
    pkt[3] = length & 0xff;
    pkt.set(body, 4);
    try {
      await this.device.sendReport(0, pkt);
    } catch (err) {
      throw new ProtocolError(
        `USB write failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Send one command and wait for the matching reply.
   * @param {number} command
   * @param {{ index?: number, chunk?: number, length?: number, payload?: Uint8Array | ArrayBufferView | ArrayLike<number> | null, retries?: number, strictMatch?: boolean }} [opts]
   * @returns {Promise<Uint8Array | null>}
   */
  async request(command, opts = {}) {
    const retries = opts.retries ?? this.retries;
    const strictMatch = opts.strictMatch ?? false;
    for (let attempt = 0; attempt < retries; attempt++) {
      this.drain();
      await this.send(command, opts);
      for (let i = 0; i < this.readAttempts; i++) {
        const rep = await this._nextReport(this.timeoutMs);
        if (!rep) break;
        if (rep.length === 0) continue;
        if (rep[0] === (command & 0xff)) return rep;
        if (!strictMatch && !NOTIFY.has(rep[0])) return rep;
      }
    }
    return null;
  }

  /** @returns {Promise<import('../types/domain.js').DeviceInfo>} */
  async info() {
    const rep = await this.request(CMD_INFO);
    if (!rep) throw new ProtocolError('device info: silent');
    const st = status(rep);
    if (st !== null) throw new ProtocolError(`device info: ${st}`);
    const nameBytes = rep.slice(8, 33);
    const zero = nameBytes.indexOf(0);
    const name = decodeAscii(zero >= 0 ? nameBytes.slice(0, zero) : nameBytes);
    return {
      name,
      firmware: `${hex(rep[4]).toUpperCase()}.${hex(rep[5]).toUpperCase()}`,
      firmwareMajor: rep[4],
      firmwareMinor: rep[5],
      variant: rep[56],
    };
  }

  /** @returns {Promise<number>} */
  async getActiveProfile() {
    const rep = expectOk(
      await this.request(CMD_GET_PROFILE),
      'get active profile',
    );
    if (!rep) throw new ProtocolError('get active profile: silent');
    return rep[4];
  }

  /** @param {number} profile */
  async setActiveProfile(profile) {
    expectOk(
      await this.request(CMD_SET_PROFILE, {
        length: 1,
        payload: Uint8Array.of(profile & 0xff),
      }),
      'select profile',
    );
  }

  /** @returns {Promise<number>} */
  async getBrightness() {
    const rep = expectOk(await this.request(CMD_GET_BRIGHT), 'get brightness');
    if (!rep) throw new ProtocolError('get brightness: silent');
    return rep[4];
  }

  /** @param {number} level */
  async setBrightness(level) {
    expectOk(
      await this.request(CMD_SET_BRIGHT, {
        length: 1,
        payload: Uint8Array.of(level & 0xff),
      }),
      'set brightness',
    );
  }

  /**
   * @param {number} profile
   * @returns {Promise<Uint8Array>}
   */
  async readConfig(profile) {
    const rep = await this.request(CMD_READ_CONFIG, {
      index: profile,
      length: CONFIG_LEN,
    });
    const st = status(rep);
    if (st !== null) throw new ProtocolError(`read config ${profile}: ${st}`);
    if (!rep) throw new ProtocolError(`read config ${profile}: silent`);
    return rep.slice(4, 4 + CONFIG_LEN);
  }

  /**
   * @param {number} profile
   * @param {Uint8Array | ArrayBufferView | ArrayLike<number>} config
   */
  async writeConfig(profile, config) {
    const body = toBytes(config);
    await this.send(CMD_WRITE_CONFIG, {
      index: profile,
      length: CONFIG_LEN,
      payload: body,
    });
  }

  /**
   * Toggle byte 12 (reactive fade on keypress) and verify read-back.
   * @param {number} profile
   * @param {boolean} enabled
   * @returns {Promise<boolean>}
   */
  async reactive(profile, enabled) {
    const config = await this.readConfig(profile);
    config[12] = enabled ? REACTIVE_ON : REACTIVE_OFF;
    await this.writeConfig(profile, config);
    await sleep(50);
    const got = await this.readConfig(profile);
    if (!bytesEqual(got, config)) {
      throw new ProtocolError('reactive setting did not read back as written');
    }
    return config[12] === REACTIVE_ON;
  }

  /**
   * Read the stored 380-byte per-key bank (`0x22`) in seven chunks.
   * @param {number} profile
   * @returns {Promise<Uint8Array>}
   */
  async readProfile(profile) {
    const buf = new Uint8Array(BUFLEN);
    for (let chunk = 0; chunk < 7; chunk++) {
      const size = Math.min(CHUNK, BUFLEN - chunk * CHUNK);
      const rep = await this.request(CMD_READ_COLOR, {
        index: (profile << 4) | chunk,
        strictMatch: true,
      });
      const st = status(rep);
      if (st !== null) {
        throw new ProtocolError(
          `read profile ${profile} chunk ${chunk}: ${st}`,
        );
      }
      if (!rep)
        throw new ProtocolError(
          `read profile ${profile} chunk ${chunk}: silent`,
        );
      buf.set(rep.slice(4, 4 + size), chunk * CHUNK);
    }
    return buf;
  }

  /**
   * Push the colour buffer into the live display buffer.
   * @param {Uint8Array} buf
   */
  async stream(buf) {
    let sent = 0;
    let chunk = 0;
    while (sent < buf.length) {
      const size = Math.min(CHUNK, buf.length - sent);
      const pkt = new Uint8Array(REPORT_SIZE);
      pkt[0] = CMD_STREAM;
      pkt[1] = chunk;
      pkt[3] = size;
      pkt.set(buf.subarray(sent, sent + size), 4);
      try {
        await this.device.sendReport(0, pkt);
      } catch (err) {
        throw new ProtocolError(
          `USB write failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      sent += size;
      chunk += 1;
    }
  }

  /**
   * Copy the live buffer into the given onboard profile.
   * @param {number} profile
   * @returns {Promise<Uint8Array | null>}
   */
  async commit(profile) {
    return expectOk(
      await this.request(CMD_COMMIT, { index: profile << 4 }),
      `commit to profile ${profile}`,
    );
  }

  /**
   * Save the per-key key-press bank and verify read-back.
   * @param {number} profile
   * @param {import('../types/domain.js').Frame} colors
   * @returns {Promise<import('../types/domain.js').SaveProfileResult>}
   */
  async saveProfile(profile, colors) {
    const want = pack(colors);
    await this.stream(want);
    await this.commit(profile);
    const got = await this.readProfile(profile);
    return { want, got, exact: bytesEqual(want, got) };
  }

  /**
   * Write the base keyframe animation layer for a profile.
   * Returns the brightest colour (written into the config block).
   * @param {number} profile
   * @param {import('../types/domain.js').Frame[]} frames
   * @param {{ delayMs?: number, reactive?: boolean, onProgress?: ((p: import('../types/domain.js').UploadProgress) => void) | null }} [options]
   * @returns {Promise<import('../types/domain.js').RGB>}
   */
  async uploadAnimation(
    profile,
    frames,
    { delayMs = 0, reactive = true, onProgress = null } = {},
  ) {
    const count = frames.length;
    if (count < 1 || count > 255) {
      throw new ProtocolError(`frame count ${count} out of range 1-255`);
    }

    // Read the 780-byte per-profile store and write it back unchanged.
    const store = new Uint8Array(STORE_CHUNKS * CHUNK);
    for (let chunk = 1; chunk <= STORE_CHUNKS; chunk++) {
      const rep = await this.request(CMD_READ_STORE, {
        index: profile,
        chunk,
        length: CHUNK,
      });
      const st = status(rep);
      if (st !== null) {
        throw new ProtocolError(
          'cannot read the per-profile store; refusing to upload without writing it back unchanged' +
            (st === 'silent' ? '' : ` (${st})`),
        );
      }
      if (!rep) {
        throw new ProtocolError(
          'cannot read the per-profile store; refusing to upload without writing it back unchanged',
        );
      }
      store.set(rep.slice(4, 64), (chunk - 1) * CHUNK);
    }
    if (onProgress) onProgress({ phase: 'store', frame: 0, frames: count });

    await this.send(CMD_SET_PROFILE, {
      length: 1,
      payload: Uint8Array.of(profile),
    });
    await this.send(CMD_WRITE_FIVE, {
      index: profile,
      length: 5,
      payload: new Uint8Array(5),
    });
    for (let chunk = 1; chunk <= STORE_CHUNKS; chunk++) {
      const start = (chunk - 1) * CHUNK;
      await this.send(CMD_WRITE_STORE, {
        index: profile,
        chunk,
        length: CHUNK,
        payload: store.slice(start, start + CHUNK),
      });
    }
    await this.send(CMD_WRITE_GUID, {
      index: profile << 4,
      length: 0x20,
      payload: GUID_ZERO,
    });
    await this.send(CMD_ANIM_BRACKET, {
      index: profile,
      length: 2,
      payload: Uint8Array.of(ANIM_BEGIN, count),
    });

    for (let n = 1; n <= count; n++) {
      const buf = pack(frames[n - 1]);
      for (let chunk = 0; chunk < 7; chunk++) {
        const start = chunk * CHUNK;
        const size = Math.min(CHUNK, BUFLEN - start);
        await this.send(CMD_ANIM_FRAME, {
          index: (profile << 4) | chunk,
          chunk: n,
          length: size,
          payload: buf.slice(start, start + size),
        });
        if (delayMs > 0) await sleep(delayMs);
      }
      if (onProgress) onProgress({ phase: 'frames', frame: n, frames: count });
    }

    await this.send(CMD_ANIM_BRACKET, {
      index: profile,
      length: 2,
      payload: Uint8Array.of(ANIM_END, count),
    });

    const peak = brightest(frames);
    const config = new Uint8Array(CONFIG_LEN);
    config[0] = 0x09;
    config[1] = 0x18;
    config[10] = count;
    config[12] = reactive ? REACTIVE_ON : REACTIVE_OFF;
    config[15] = 0x01;
    config[16] = peak[0];
    config[17] = peak[1];
    config[18] = peak[2];
    await this.writeConfig(profile, config);
    await this.send(CMD_SET_PROFILE, {
      length: 1,
      payload: Uint8Array.of(profile),
    });
    return peak;
  }

  /**
   * Stream a uniform colour into the live buffer for `seconds` (not persisted).
   * @param {import('../types/domain.js').RGB} rgb
   * @param {number} seconds
   * @param {{ signal?: AbortSignal | null, onFrame?: (() => void) | null }} [options]
   */
  async live(rgb, seconds, { signal = null, onFrame = null } = {}) {
    const buf = pack(uniformColors(rgb));
    const end = Date.now() + Math.max(0, Number(seconds) || 0) * 1000;
    while (Date.now() < end) {
      if (signal?.aborted) break;
      await this.stream(buf);
      if (onFrame) onFrame();
      if (signal?.aborted) break;
      await sleep(10);
    }
  }
}

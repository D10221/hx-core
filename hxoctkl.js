// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 identityapproved
//
// Browser port of hxoctkl's protocol core. Transport-agnostic: `Keyboard`
// expects a WebHID HIDDevice-shaped object (open/close/sendReport/
// addEventListener('inputreport')). See web/README.md for why this uses
// WebHID rather than WebUSB.

export const DEVICE_IDS = [
  [0x0951, 0x16e6], // HyperX Alloy Origins Core (tenkeyless)
  [0x03f0, 0x098f], // HP-branded twin
];
export const WANT_IFACE = 2;
export const VENDOR_USAGE_PAGE = 0xff13;
// WebHID reports exclude the report-ID byte that hidraw expects. The Python
// tool writes 65 bytes (report ID 0 + 64 report bytes); WebHID sends the 64.
export const REPORT_SIZE = 64;
export const BUFLEN = 380;
export const NLEDS = 94;
export const CHUNK = 60;
export const NOTIFY = new Set([0x70, 0x71, 0x73]);

export const CMD_INFO = 0x10;
export const CMD_GET_PROFILE = 0x15;
export const CMD_READ_CONFIG = 0x20;
export const CMD_READ_COLOR = 0x22;
export const CMD_GET_BRIGHT = 0x27;
export const CMD_READ_STORE = 0x30;
export const CMD_WRITE_GUID = 0x93;
export const CMD_WRITE_FIVE = 0x94;
export const CMD_SET_PROFILE = 0x95;
export const CMD_WRITE_CONFIG = 0xa0;
export const CMD_STREAM = 0xa2;
export const CMD_COMMIT = 0xa3;
export const CMD_ANIM_BRACKET = 0xa4;
export const CMD_ANIM_FRAME = 0xa5;
export const CMD_SET_BRIGHT = 0xa7;
export const CMD_WRITE_STORE = 0xb0;

export const ANIM_BEGIN = 0x55;
export const ANIM_END = 0xaa;
export const CONFIG_LEN = 0x17;
export const REACTIVE_ON = 0x04;
export const REACTIVE_OFF = 0x00;
export const STORE_CHUNKS = 13;
export const GUID_ZERO = new Uint8Array(16);
export const DEAD_LEDS = new Set([34, 44, 46, 47, 77, 83, 93]);

export class ProtocolError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ProtocolError';
  }
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function hex(value, width = 2) {
  return (Number(value) & 0xffffffff).toString(16).padStart(width, '0');
}

export function hexColor(rgb) {
  return `#${rgb.map((v) => (Number(v) & 0xff).toString(16).padStart(2, '0')).join('')}`;
}

export function bytesEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function parseColor(value) {
  if (typeof value === 'string') {
    let text = value.trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(text)) {
      text = text.split('').map((c) => c + c).join('');
    }
    if (!/^[0-9a-f]{6}$/i.test(text)) {
      throw new ProtocolError(`invalid colour ${JSON.stringify(value)}`);
    }
    const v = parseInt(text, 16);
    return [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
  }
  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    if (value.length < 3) {
      throw new ProtocolError('a colour needs three components');
    }
    return [0, 1, 2].map((i) => Number(value[i]) & 0xff);
  }
  throw new ProtocolError(`invalid colour ${JSON.stringify(value)}`);
}

export function normalizeColors(list) {
  if (!Array.isArray(list)) {
    throw new ProtocolError('expected a list of colours');
  }
  const out = new Array(NLEDS);
  for (let i = 0; i < NLEDS; i++) {
    out[i] = i < list.length ? parseColor(list[i]) : [0, 0, 0];
  }
  return out;
}

export function uniformColors(rgb) {
  return Array.from({ length: NLEDS }, () => [rgb[0], rgb[1], rgb[2]]);
}

export function parseFrameColors(frame) {
  if (frame && typeof frame === 'object' && !Array.isArray(frame)) {
    if ('all' in frame) return uniformColors(parseColor(frame.all));
    if ('colors' in frame) return normalizeColors(frame.colors);
    throw new ProtocolError('frame object must have "all" or "colors"');
  }
  if (Array.isArray(frame)) return normalizeColors(frame);
  throw new ProtocolError('frame must be an array or an object with "all"/"colors"');
}

/**
 * Parse any preset shape hxoctkl accepts: a preset object with "frames",
 * a bare list of frames of [r,g,b] triples, or a single frame of triples.
 * Returns { name, description, frames, keypress }.
 */
export function parsePreset(data) {
  if (!data || typeof data !== 'object') {
    throw new ProtocolError('preset JSON must be an object or array');
  }

  let rawFrames;
  if (Array.isArray(data)) {
    if (data.length === 0) throw new ProtocolError('preset has no frames');
    const first = data[0];
    // list of frame objects, or list of frames that are arrays of colours
    if (first && typeof first === 'object' && !Array.isArray(first)) {
      rawFrames = data;
    } else if (Array.isArray(first) && first.length
               && (Array.isArray(first[0]) || typeof first[0] === 'string')) {
      rawFrames = data;
    } else {
      rawFrames = [data];
    }
  } else if (Array.isArray(data.frames)) {
    rawFrames = data.frames;
  } else if ('all' in data || 'colors' in data) {
    rawFrames = [data];
  } else {
    throw new ProtocolError('preset JSON has no "frames" list');
  }

  if (!rawFrames.length) throw new ProtocolError('preset has no frames');
  const frames = rawFrames.map(parseFrameColors);

  let keypress = null;
  if (!Array.isArray(data) && data.keypress != null) {
    keypress = parseFrameColors(data.keypress);
  }

  return {
    name: typeof data.name === 'string' ? data.name : null,
    description: typeof data.description === 'string' ? data.description : null,
    frames,
    keypress,
  };
}

/** Parse the per-key JSON file accepted by `keypresskeys`. */
export function parseKeypressFile(data) {
  if (data && typeof data === 'object' && !Array.isArray(data) && 'keypress' in data) {
    return parseFrameColors(data.keypress);
  }
  return parseFrameColors(data);
}

/**
 * Generate solid / breathe / gradient frames exactly as the command line
 * tool does. `pattern` is "solid:RRGGBB", "breathe:RRGGBB" or
 * "gradient:RRGGBB" (a leading # is tolerated).
 */
export function generatePattern(pattern, frames = 1) {
  const count = Number(frames);
  if (!Number.isInteger(count) || count < 1) {
    throw new ProtocolError('frame count must be a positive integer');
  }
  if (typeof pattern !== 'string' || !pattern.includes(':')) {
    throw new ProtocolError('pattern must look like solid:ff0000');
  }
  const sep = pattern.indexOf(':');
  const name = pattern.slice(0, sep);
  const base = parseColor(pattern.slice(sep + 1));

  if (name === 'solid') {
    return Array.from({ length: count }, () => uniformColors(base));
  }
  if (name === 'breathe') {
    const out = [];
    for (let n = 0; n < count; n++) {
      const k = Math.sin(Math.PI * n / Math.max(count - 1, 1));
      const color = base.map((c) => Math.trunc(c * k));
      out.push(uniformColors(color));
    }
    return out;
  }
  if (name === 'gradient') {
    const out = [];
    for (let n = 0; n < count; n++) {
      const shift = n / Math.max(count, 1);
      const frame = [];
      for (let i = 0; i < NLEDS; i++) {
        const factor = (i / NLEDS + shift) % 1;
        frame.push(base.map((c) => Math.trunc(c * factor)));
      }
      out.push(frame);
    }
    return out;
  }
  throw new ProtocolError(`unknown pattern ${JSON.stringify(name)}`);
}

/** 94 (r, g, b) tuples -> the 380-byte GRB buffer. */
export function pack(colors) {
  const buf = new Uint8Array(BUFLEN);
  for (let idx = 0; idx < Math.min(colors.length, NLEDS); idx++) {
    const [r, g, b] = colors[idx];
    const pos = Math.floor(idx / 12) * 48 + (Math.floor(idx / 6) & 1) * 8 + (idx % 6);
    buf[pos] = g & 0xff;
    buf[pos + 16] = r & 0xff;
    buf[pos + 32] = b & 0xff;
  }
  return buf;
}

/** The 380-byte GRB buffer -> 94 [r, g, b] tuples. */
export function unpack(buf) {
  const out = [];
  for (let idx = 0; idx < NLEDS; idx++) {
    const pos = Math.floor(idx / 12) * 48 + (Math.floor(idx / 6) & 1) * 8 + (idx % 6);
    out.push([buf[pos + 16], buf[pos], buf[pos + 32]]);
  }
  return out;
}

export function status(rep) {
  if (rep == null) return 'silent';
  const length = rep[3];
  const body = length ? rep.slice(4, 4 + length) : new Uint8Array(0);
  if (body.length >= 2 && body[0] === 0xec) {
    if (body[1] === 0x00) return 'unsupported';
    if (body[1] === 0x01) return 'bad-parameters';
    if (body[1] === 0xac) return 'ok';
    return `ec${hex(body[1])}`;
  }
  return null;
}

export function expectOk(rep, what) {
  const st = status(rep);
  if (st !== null && st !== 'ok') {
    throw new ProtocolError(`${what} failed: ${st}`);
  }
  return rep;
}

export function brightest(frames) {
  let best = [0, 0, 0];
  let bestSum = 0;
  for (const frame of frames) {
    for (const c of frame) {
      const sum = c[0] + c[1] + c[2];
      if (sum > bestSum) {
        best = [c[0], c[1], c[2]];
        bestSum = sum;
      }
    }
  }
  return best;
}

export function histogram(colors) {
  const counts = new Map();
  for (const c of colors) {
    const key = `${c[0]},${c[1]},${c[2]}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([key, n]) => {
      const [r, g, b] = key.split(',').map(Number);
      return `${n} x #${hex(r)}${hex(g)}${hex(b)}`;
    })
    .join(', ');
}

function toBytes(payload) {
  if (payload == null) return new Uint8Array(0);
  if (payload instanceof Uint8Array) return payload;
  if (ArrayBuffer.isView(payload)) {
    return new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
  }
  return Uint8Array.from(payload, (v) => Number(v) & 0xff);
}

function decodeAscii(bytes) {
  let out = '';
  for (const b of bytes) out += b < 0x80 ? String.fromCharCode(b) : '?';
  return out;
}

export class Keyboard {
  /**
   * @param {HIDDevice} device WebHID device (or a compatible fake in tests)
   */
  constructor(device, { timeoutMs = 300, readAttempts = 5, retries = 3 } = {}) {
    this.device = device;
    this.timeoutMs = timeoutMs;
    this.readAttempts = readAttempts;
    this.retries = retries;
    this._queue = [];
    this._waiters = [];
    this._open = false;
    this._onInput = (event) => this._handleInput(event);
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
    } catch (_) {
      // ignore
    }
    this._queue.length = 0;
    this._wakeWaiters();
    try {
      await this.device.close();
    } catch (_) {
      // already gone
    }
  }

  _handleInput(event) {
    const data = event?.data;
    if (data == null) return;
    let rep;
    if (data instanceof DataView) {
      rep = new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
    } else if (ArrayBuffer.isView(data)) {
      rep = new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
    } else {
      rep = Uint8Array.from(data);
    }
    this._push(rep);
  }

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

  _nextReport(timeoutMs = this.timeoutMs) {
    if (this._queue.length) {
      return Promise.resolve(this._queue.shift());
    }
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const i = this._waiters.indexOf(wake);
        if (i >= 0) this._waiters.splice(i, 1);
        resolve(value);
      };
      const wake = () => {
        if (this._queue.length) finish(this._queue.shift());
      };
      const timer = setTimeout(() => finish(null), timeoutMs);
      this._waiters.push(wake);
    });
  }

  /** Send one 64-byte report; WebHID adds the report ID (0) itself. */
  async send(command, { index = 0, chunk = 0, length = 0, payload = null } = {}) {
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
      throw new ProtocolError(`USB write failed: ${err?.message || err}`);
    }
  }

  /** Send one command and return the reply whose echoed opcode matches. */
  async request(command, opts = {}) {
    const retries = opts.retries ?? this.retries;
    for (let attempt = 0; attempt < retries; attempt++) {
      this.drain();
      await this.send(command, opts);
      for (let i = 0; i < this.readAttempts; i++) {
        const rep = await this._nextReport(this.timeoutMs);
        if (!rep) break;
        if (rep.length === 0) continue;
        if (rep[0] === (command & 0xff)) return rep;
        if (!NOTIFY.has(rep[0])) return rep;
      }
    }
    return null;
  }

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

  async getActiveProfile() {
    const rep = expectOk(await this.request(CMD_GET_PROFILE), 'get active profile');
    if (!rep) throw new ProtocolError('get active profile: silent');
    return rep[4];
  }

  async setActiveProfile(profile) {
    expectOk(
      await this.request(CMD_SET_PROFILE, { length: 1, payload: Uint8Array.of(profile & 0xff) }),
      'select profile',
    );
  }

  async getBrightness() {
    const rep = expectOk(await this.request(CMD_GET_BRIGHT), 'get brightness');
    if (!rep) throw new ProtocolError('get brightness: silent');
    return rep[4];
  }

  async setBrightness(level) {
    expectOk(
      await this.request(CMD_SET_BRIGHT, {
        length: 1,
        payload: Uint8Array.of(level & 0xff),
      }),
      'set brightness',
    );
  }

  async readConfig(profile) {
    const rep = await this.request(CMD_READ_CONFIG, { index: profile, length: CONFIG_LEN });
    const st = status(rep);
    if (st !== null) throw new ProtocolError(`read config ${profile}: ${st}`);
    return rep.slice(4, 4 + CONFIG_LEN);
  }

  async writeConfig(profile, config) {
    const body = toBytes(config);
    await this.send(CMD_WRITE_CONFIG, { index: profile, length: CONFIG_LEN, payload: body });
  }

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

  async readProfile(profile) {
    const buf = new Uint8Array(BUFLEN);
    for (let chunk = 0; chunk < 7; chunk++) {
      const size = Math.min(CHUNK, BUFLEN - chunk * CHUNK);
      const rep = await this.request(CMD_READ_COLOR, { index: (profile << 4) | chunk });
      const st = status(rep);
      if (st !== null) {
        throw new ProtocolError(`read profile ${profile} chunk ${chunk}: ${st}`);
      }
      buf.set(rep.slice(4, 4 + size), chunk * CHUNK);
    }
    return buf;
  }

  /** Push the colour buffer into the live display buffer. */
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
        throw new ProtocolError(`USB write failed: ${err?.message || err}`);
      }
      sent += size;
      chunk += 1;
    }
  }

  /** Copy the live buffer into the given onboard profile. */
  async commit(profile) {
    return expectOk(
      await this.request(CMD_COMMIT, { index: profile << 4 }),
      `commit to profile ${profile}`,
    );
  }

  async saveProfile(profile, colors) {
    const want = pack(colors);
    await this.stream(want);
    await this.commit(profile);
    const got = await this.readProfile(profile);
    return { want, got, exact: bytesEqual(want, got) };
  }

  /**
   * Write the base layer: the keyframe animation a profile renders.
   * Returns the brightest colour (written to the config block).
   */
  async uploadAnimation(profile, frames, { delayMs = 0, reactive = true, onProgress = null } = {}) {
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
          'cannot read the per-profile store; refusing to upload without writing it back unchanged'
          + (st === 'silent' ? '' : ` (${st})`),
        );
      }
      store.set(rep.slice(4, 64), (chunk - 1) * CHUNK);
    }
    if (onProgress) onProgress({ phase: 'store', frame: 0, frames: count });

    await this.send(CMD_SET_PROFILE, { length: 1, payload: Uint8Array.of(profile) });
    await this.send(CMD_WRITE_FIVE, { index: profile, length: 5, payload: new Uint8Array(5) });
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
    await this.send(CMD_SET_PROFILE, { length: 1, payload: Uint8Array.of(profile) });
    return peak;
  }

  /** Stream a uniform colour into the live buffer for `seconds`. Not persisted. */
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

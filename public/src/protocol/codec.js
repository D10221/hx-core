// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 identityapproved

import { BUFLEN, NLEDS } from './constants.js';

export class ProtocolError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'ProtocolError';
  }
}

/**
 * Delay execution for `ms` milliseconds.
 * @param {number} ms
 * @returns {Promise<void>}
 */
export function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Byte-wise equality check for Uint8Array buffers.
 * @param {Uint8Array} a
 * @param {Uint8Array} b
 * @returns {boolean}
 */
export function bytesEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Convert an optional payload into a Uint8Array view.
 * @param {Uint8Array | ArrayBufferView | ArrayLike<number> | null | undefined} payload
 * @returns {Uint8Array}
 */
export function toBytes(payload) {
  if (payload == null) return new Uint8Array(0);
  if (payload instanceof Uint8Array) return payload;
  if (ArrayBuffer.isView(payload)) {
    return new Uint8Array(
      payload.buffer,
      payload.byteOffset,
      payload.byteLength,
    );
  }
  return Uint8Array.from(payload, v => Number(v) & 0xff);
}

/**
 * Pack 94 (r, g, b) tuples into the 380-byte GRB plane buffer.
 * @param {import('../types/domain.js').Frame} colors
 * @returns {Uint8Array}
 */
export function pack(colors) {
  const buf = new Uint8Array(BUFLEN);
  const limit = Math.min(colors.length, NLEDS);
  for (let idx = 0; idx < limit; idx++) {
    const [r, g, b] = colors[idx];
    const pos =
      Math.floor(idx / 12) * 48 + (Math.floor(idx / 6) & 1) * 8 + (idx % 6);
    buf[pos] = g & 0xff;
    buf[pos + 16] = r & 0xff;
    buf[pos + 32] = b & 0xff;
  }
  return buf;
}

/**
 * Unpack the 380-byte GRB plane buffer into 94 [r, g, b] tuples.
 * @param {Uint8Array} buf
 * @returns {import('../types/domain.js').Frame}
 */
export function unpack(buf) {
  /** @type {import('../types/domain.js').Frame} */
  const out = [];
  for (let idx = 0; idx < NLEDS; idx++) {
    const pos =
      Math.floor(idx / 12) * 48 + (Math.floor(idx / 6) & 1) * 8 + (idx % 6);
    out.push([buf[pos + 16], buf[pos], buf[pos + 32]]);
  }
  return out;
}

/**
 * Decode a firmware reply status payload (`0xEC ...`).
 * @param {Uint8Array | null} rep
 * @returns {string | null}
 */
export function status(rep) {
  if (rep == null) return 'silent';
  const length = rep[3];
  const body = length ? rep.slice(4, 4 + length) : new Uint8Array(0);
  if (body.length >= 2 && body[0] === 0xec) {
    if (body[1] === 0x00) return 'unsupported';
    if (body[1] === 0x01) return 'bad-parameters';
    if (body[1] === 0xac) return 'ok';
    return `ec${(body[1] & 0xff).toString(16).padStart(2, '0')}`;
  }
  return null;
}

/**
 * Assert that a reply did not report an error status.
 * @param {Uint8Array | null} rep
 * @param {string} what
 * @returns {Uint8Array | null}
 */
export function expectOk(rep, what) {
  const st = status(rep);
  if (st !== null && st !== 'ok') {
    throw new ProtocolError(`${what} failed: ${st}`);
  }
  return rep;
}

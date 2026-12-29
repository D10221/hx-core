// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 identityapproved

import { ProtocolError } from './codec.js';
import { NLEDS } from './constants.js';

/**
 * Format an unsigned integer as zero-padded lowercase hex.
 * @param {number} value
 * @param {number} [width]
 * @returns {string}
 */
export function hex(value, width = 2) {
  return (Number(value) & 0xffffffff).toString(16).padStart(width, '0');
}

/**
 * Format an RGB triple as `#rrggbb`.
 * @param {import('../types/domain.js').RGB} rgb
 * @returns {string}
 */
export function hexColor(rgb) {
  return `#${rgb.map(v => (Number(v) & 0xff).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Parse `#rgb`, `#rrggbb`, or a 3-element numeric array into an RGB triple.
 * @param {unknown} value
 * @returns {import('../types/domain.js').RGB}
 */
export function parseColor(value) {
  if (typeof value === 'string') {
    let text = value.trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(text)) {
      text = text
        .split('')
        .map(c => c + c)
        .join('');
    }
    if (!/^[0-9a-f]{6}$/i.test(text)) {
      throw new ProtocolError(`invalid colour ${JSON.stringify(value)}`);
    }
    const v = parseInt(text, 16);
    return [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
  }
  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    const arr = ArrayBuffer.isView(value)
      ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
      : value;
    if (arr.length < 3) {
      throw new ProtocolError('a colour needs three components');
    }
    return [
      Number(arr[0]) & 0xff,
      Number(arr[1]) & 0xff,
      Number(arr[2]) & 0xff,
    ];
  }
  throw new ProtocolError(`invalid colour ${JSON.stringify(value)}`);
}

/**
 * Normalize an arbitrary list of colors into a 94-LED frame.
 * @param {unknown} list
 * @returns {import('../types/domain.js').Frame}
 */
export function normalizeColors(list) {
  if (!Array.isArray(list)) {
    throw new ProtocolError('expected a list of colours');
  }
  /** @type {import('../types/domain.js').Frame} */
  const out = new Array(NLEDS);
  for (let i = 0; i < NLEDS; i++) {
    out[i] = i < list.length ? parseColor(list[i]) : [0, 0, 0];
  }
  return out;
}

/**
 * Create a 94-LED frame filled with a single RGB color.
 * @param {import('../types/domain.js').RGB} rgb
 * @returns {import('../types/domain.js').Frame}
 */
export function uniformColors(rgb) {
  return Array.from({ length: NLEDS }, () => [rgb[0], rgb[1], rgb[2]]);
}

/**
 * Find the brightest RGB triple across all frames (written to the config block).
 * @param {import('../types/domain.js').Frame[]} frames
 * @returns {import('../types/domain.js').RGB}
 */
export function brightest(frames) {
  /** @type {import('../types/domain.js').RGB} */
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

/**
 * Summarize the top 5 colors present in a frame (for console diagnostics).
 * @param {import('../types/domain.js').Frame} colors
 * @returns {string}
 */
export function histogram(colors) {
  /** @type {Map<string, number>} */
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

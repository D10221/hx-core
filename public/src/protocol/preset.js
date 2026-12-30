// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 identityapproved

import { ProtocolError } from './codec.js';
import { normalizeColors, parseColor, uniformColors } from './color.js';
import { NLEDS } from './constants.js';

/**
 * Parse a single frame object (`{ all }`, `{ colors }`) or color array.
 * @param {unknown} frame
 * @returns {import('../types/domain.js').Frame}
 */
export function parseFrameColors(frame) {
  if (frame && typeof frame === 'object' && !Array.isArray(frame)) {
    const obj = /** @type {Record<string, unknown>} */ (frame);
    if ('all' in obj) return uniformColors(parseColor(obj.all));
    if ('colors' in obj) return normalizeColors(obj.colors);
    throw new ProtocolError('frame object must have "all" or "colors"');
  }
  if (Array.isArray(frame)) return normalizeColors(frame);
  throw new ProtocolError(
    'frame must be an array or an object with "all"/"colors"',
  );
}

/**
 * Parse any preset shape hxoctkl accepts: a preset object with "frames",
 * a bare list of frames of [r,g,b] triples, or a single frame of triples.
 * @param {unknown} data
 * @returns {import('../types/domain.js').ParsedPreset}
 */
export function parsePreset(data) {
  if (!data || typeof data !== 'object') {
    throw new ProtocolError('preset JSON must be an object or array');
  }

  /** @type {unknown[]} */
  let rawFrames;
  /** @type {import('../types/domain.js').Frame | null} */
  let keypress = null;
  let name = null;
  let description = null;

  if (Array.isArray(data)) {
    if (data.length === 0) throw new ProtocolError('preset has no frames');
    const first = data[0];
    if (first && typeof first === 'object' && !Array.isArray(first)) {
      rawFrames = data;
    } else if (
      Array.isArray(first) &&
      first.length > 0 &&
      (Array.isArray(first[0]) || typeof first[0] === 'string')
    ) {
      rawFrames = data;
    } else {
      rawFrames = [data];
    }
  } else {
    const obj = /** @type {Record<string, unknown>} */ (data);
    if (Array.isArray(obj.frames)) {
      rawFrames = obj.frames;
    } else if ('all' in obj || 'colors' in obj) {
      rawFrames = [obj];
    } else {
      throw new ProtocolError('preset JSON has no "frames" list');
    }
    if (obj.keypress != null) {
      keypress = parseFrameColors(obj.keypress);
    }
    if (typeof obj.name === 'string') name = obj.name;
    if (typeof obj.description === 'string') description = obj.description;
  }

  if (!rawFrames.length) throw new ProtocolError('preset has no frames');
  const frames = rawFrames.map(parseFrameColors);

  return { name, description, frames, keypress };
}

/**
 * Parse a per-key key-press JSON file (either `{ keypress }` or a raw frame).
 * @param {unknown} data
 * @returns {import('../types/domain.js').Frame}
 */
export function parseKeypressFile(data) {
  if (
    data &&
    typeof data === 'object' &&
    !Array.isArray(data) &&
    'keypress' in data
  ) {
    return parseFrameColors(
      /** @type {Record<string, unknown>} */ (data).keypress,
    );
  }
  return parseFrameColors(data);
}

/**
 * Generate solid / breathe / gradient frames matching the CLI tool.
 * `pattern` is "solid:RRGGBB", "breathe:RRGGBB" or "gradient:RRGGBB".
 * @param {string} pattern
 * @param {number} [frames]
 * @returns {import('../types/domain.js').Frame[]}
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
    /** @type {import('../types/domain.js').Frame[]} */
    const out = [];
    for (let n = 0; n < count; n++) {
      const k = Math.sin((Math.PI * n) / Math.max(count - 1, 1));
      /** @type {import('../types/domain.js').RGB} */
      const color = [
        Math.trunc(base[0] * k),
        Math.trunc(base[1] * k),
        Math.trunc(base[2] * k),
      ];
      out.push(uniformColors(color));
    }
    return out;
  }
  if (name === 'gradient') {
    /** @type {import('../types/domain.js').Frame[]} */
    const out = [];
    for (let n = 0; n < count; n++) {
      const shift = n / Math.max(count, 1);
      /** @type {import('../types/domain.js').Frame} */
      const frame = [];
      for (let i = 0; i < NLEDS; i++) {
        const factor = (i / NLEDS + shift) % 1;
        frame.push([
          Math.trunc(base[0] * factor),
          Math.trunc(base[1] * factor),
          Math.trunc(base[2] * factor),
        ]);
      }
      out.push(frame);
    }
    return out;
  }
  throw new ProtocolError(`unknown pattern ${JSON.stringify(name)}`);
}

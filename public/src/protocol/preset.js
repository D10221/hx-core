// SPDX-License-Identifier: GPL-2.0-or-later

import { TKL_KEY_BY_NAME, TKL_KEYS } from '../data/tkl-layout.js';
import { ProtocolError } from './codec.js';
import { hexColor, parseColor, uniformColors } from './color.js';
import { NLEDS } from './constants.js';

/**
 * Return true if `value` is a non-null plain object (not an array).
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Parse a key-map object (`{ base?, keys? }`) into a 94-LED frame.
 * Any omitted key defaults to `base`, or `#000000` (off) if `base` is absent.
 * @param {unknown} value
 * @returns {import('../types/domain.js').Frame}
 */
export function parseKeyMap(value) {
  if (!isPlainObject(value)) {
    throw new ProtocolError('frame must be an object with "keys" or "base"');
  }
  const hasBase = 'base' in value && value.base !== undefined;
  const hasKeys = 'keys' in value && value.keys !== undefined;
  if (!hasBase && !hasKeys) {
    throw new ProtocolError('frame must have "keys" or "base"');
  }

  const baseColor = hasBase
    ? parseColor(value.base)
    : /** @type {import('../types/domain.js').RGB} */ ([0, 0, 0]);
  const frame = uniformColors(baseColor);

  if (hasKeys) {
    if (!isPlainObject(value.keys)) {
      throw new ProtocolError(
        '"keys" must be an object mapping key names to hex colours',
      );
    }
    for (const [keyName, colorVal] of Object.entries(value.keys)) {
      const key = TKL_KEY_BY_NAME.get(keyName);
      if (!key) {
        throw new ProtocolError(`unknown key ${JSON.stringify(keyName)}`);
      }
      frame[key.index] = parseColor(colorVal);
    }
  }

  return frame;
}

/**
 * Parse a human-friendly profile JSON object:
 * `{ name?, description?, reactive?, base?, keys?, frames?, keypress? }`.
 * Anything omitted defaults to off (`#000000` / `reactive: false`).
 * @param {unknown} data
 * @returns {import('../types/domain.js').ParsedPreset}
 */
export function parsePreset(data) {
  if (!isPlainObject(data)) {
    throw new ProtocolError('preset JSON must be an object');
  }

  const name = typeof data.name === 'string' ? data.name : null;
  const description =
    typeof data.description === 'string' ? data.description : null;

  let reactive = false;
  if ('reactive' in data && data.reactive !== undefined) {
    if (typeof data.reactive !== 'boolean') {
      throw new ProtocolError('"reactive" must be a boolean');
    }
    reactive = data.reactive;
  }

  const hasFrames = 'frames' in data && data.frames !== undefined;
  const hasStatic =
    ('keys' in data && data.keys !== undefined) ||
    ('base' in data && data.base !== undefined);

  if (hasFrames && hasStatic) {
    throw new ProtocolError(
      'preset JSON cannot have both "frames" and top-level "keys"/"base"',
    );
  }

  /** @type {import('../types/domain.js').Frame[]} */
  let frames;
  if (hasFrames) {
    if (!Array.isArray(data.frames) || data.frames.length === 0) {
      throw new ProtocolError('"frames" must be a non-empty array');
    }
    frames = data.frames.map(parseKeyMap);
  } else if (hasStatic) {
    frames = [parseKeyMap(data)];
  } else {
    throw new ProtocolError(
      'preset JSON must have "keys", "base", or "frames"',
    );
  }

  /** @type {import('../types/domain.js').Frame | null} */
  let keypress = null;
  if (
    'keypress' in data &&
    data.keypress !== undefined &&
    data.keypress !== null
  ) {
    if (typeof data.keypress === 'string') {
      keypress = uniformColors(parseColor(data.keypress));
    } else if (isPlainObject(data.keypress)) {
      keypress = parseKeyMap(data.keypress);
    } else {
      throw new ProtocolError(
        '"keypress" must be a hex colour string or a { base?, keys? } object',
      );
    }
  }

  return { name, description, frames, keypress, reactive };
}

/**
 * Parse a key-press color layer from a preset file (reading its `keypress`
 * field if present, otherwise its top-level `keys`/`base` map).
 * @param {unknown} data
 * @returns {import('../types/domain.js').Frame}
 */
export function parseKeypressFile(data) {
  if (!isPlainObject(data)) {
    throw new ProtocolError('key-press JSON must be an object');
  }
  if (
    'keypress' in data &&
    data.keypress !== undefined &&
    data.keypress !== null
  ) {
    if (typeof data.keypress === 'string') {
      return uniformColors(parseColor(data.keypress));
    }
    return parseKeyMap(data.keypress);
  }
  return parseKeyMap(data);
}

/**
 * Convert a 94-LED frame into an explicit row-ordered map of all 87 key names
 * to lowercase `#rrggbb` hex strings.
 * @param {import('../types/domain.js').Frame} frame
 * @returns {Record<string, string>}
 */
export function frameToKeyMap(frame) {
  /** @type {Record<string, string>} */
  const keys = {};
  for (const key of TKL_KEYS) {
    keys[key.name] = hexColor(frame[key.index] ?? [0, 0, 0]);
  }
  return keys;
}

/**
 * Serialize a profile into the explicit, human-friendly JSON shape.
 * All 87 keys are written in physical row order.
 * @param {{
 *   name?: string | null,
 *   frames: import('../types/domain.js').Frame[],
 *   keypress?: import('../types/domain.js').Frame | null,
 *   reactive?: boolean,
 * }} preset
 * @returns {Record<string, unknown>}
 */
export function serializePreset({
  name = null,
  frames,
  keypress = null,
  reactive = false,
}) {
  if (!frames.length) {
    throw new ProtocolError('cannot serialize a preset with no frames');
  }

  /** @type {Record<string, unknown>} */
  const out = {};
  if (name) out.name = name;
  out.reactive = Boolean(reactive);

  if (frames.length === 1) {
    out.keys = frameToKeyMap(frames[0]);
  } else {
    out.frames = frames.map(frame => ({ keys: frameToKeyMap(frame) }));
  }

  if (keypress) {
    const kpKeys = frameToKeyMap(keypress);
    const values = Object.values(kpKeys);
    const first = values[0];
    const allSame = values.every(v => v === first);
    if (!allSame) {
      out.keypress = { keys: kpKeys };
    } else if (first !== '#000000') {
      out.keypress = first;
    }
  }

  return out;
}

/**
 * Format a 94-LED frame as a pretty-printed JSON object literal with all 87
 * keys in exact physical row order (avoiding JS's integer-key hoisting of `0`–`9`).
 * @param {import('../types/domain.js').Frame} frame
 * @param {string} indent
 * @returns {string}
 */
function formatKeysBlock(frame, indent) {
  const inner = `${indent}  `;
  const lines = TKL_KEYS.map(
    key =>
      `${inner}${JSON.stringify(key.name)}: ${JSON.stringify(hexColor(frame[key.index] ?? [0, 0, 0]))}`,
  );
  return `{\n${lines.join(',\n')}\n${indent}}`;
}

/**
 * Format a preset as pretty-printed JSON with all 87 keys in physical row order.
 * @param {{
 *   name?: string | null,
 *   frames: import('../types/domain.js').Frame[],
 *   keypress?: import('../types/domain.js').Frame | null,
 *   reactive?: boolean,
 * }} preset
 * @returns {string}
 */
export function formatPresetJson({
  name = null,
  frames,
  keypress = null,
  reactive = false,
}) {
  if (!frames.length) {
    throw new ProtocolError('cannot serialize a preset with no frames');
  }

  /** @type {string[]} */
  const fields = [];
  if (name) fields.push(`  "name": ${JSON.stringify(name)}`);
  fields.push(`  "reactive": ${Boolean(reactive)}`);

  if (frames.length === 1) {
    fields.push(`  "keys": ${formatKeysBlock(frames[0], '  ')}`);
  } else {
    const frameBlocks = frames.map(
      frame =>
        `    {\n      "keys": ${formatKeysBlock(frame, '      ')}\n    }`,
    );
    fields.push(`  "frames": [\n${frameBlocks.join(',\n')}\n  ]`);
  }

  if (keypress) {
    const kpKeys = frameToKeyMap(keypress);
    const values = Object.values(kpKeys);
    const first = values[0];
    const allSame = values.every(v => v === first);
    if (!allSame) {
      fields.push(
        `  "keypress": {\n    "keys": ${formatKeysBlock(keypress, '    ')}\n  }`,
      );
    } else if (first !== '#000000') {
      fields.push(`  "keypress": ${JSON.stringify(first)}`);
    }
  }

  return `{\n${fields.join(',\n')}\n}\n`;
}

/**
 * Generate solid / breathe / gradient frames.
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

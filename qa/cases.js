// SPDX-License-Identifier: GPL-2.0-or-later

import {
  generatePattern,
  REACTIVE_ON,
  sleep,
  uniformColors,
} from '../public/src/protocol/index.js';

/** @typedef {'auto' | 'visual'} CaseMode */

/**
 * @typedef {object} QaContext
 * @property {import('../public/src/protocol/keyboard.js').Keyboard} kb
 * @property {HIDDevice} device
 * @property {import('./matrix.js').ModelId} modelId
 * @property {1 | 2 | 3} testSlot
 * @property {AbortSignal} signal
 * @property {(message: string) => void} log
 * @property {(device: HIDDevice) => Promise<import('../public/src/protocol/keyboard.js').Keyboard>} reopenKeyboard
 * @property {() => Promise<HIDDevice | null>} waitForManualConnect
 */

/**
 * @typedef {object} QaCaseResult
 * @property {'PASS' | 'FAIL' | 'CONFIRM'} outcome
 * @property {string} detail
 */

/**
 * @typedef {object} QaCase
 * @property {string} id
 * @property {string} flow
 * @property {CaseMode} mode
 * @property {string} description
 * @property {boolean} [includeInBatchAuto]
 * @property {(ctx: QaContext) => Promise<QaCaseResult>} run
 */

/**
 * Pick a safe alternative brightness level different from `current`.
 * @param {number} current
 * @returns {number}
 */
function pickAlternateBrightness(current) {
  if (current >= 40) return Math.max(10, current - 20);
  return Math.min(100, current + 25);
}

/**
 * Wait for a matching disconnect then connect event for the same VID:PID.
 * @param {import('./matrix.js').ModelId} modelId
 * @param {AbortSignal} signal
 * @param {(message: string) => void} log
 * @param {() => Promise<HIDDevice | null>} waitForManualConnect
 * @returns {Promise<HIDDevice>}
 */
function waitForReconnect(modelId, signal, log, waitForManualConnect) {
  const [targetVendor, targetProduct] = modelId
    .split(':')
    .map(part => Number.parseInt(part, 16));

  /** @param {HIDDevice} dev */
  const matches = dev =>
    dev.vendorId === targetVendor && dev.productId === targetProduct;

  return new Promise((resolve, reject) => {
    let sawDisconnect = false;
    let settled = false;
    const timeout = setTimeout(() => {
      finish(() => reject(new Error('Timed out waiting for reconnect (60s)')));
    }, 60_000);

    /** @param {() => void} fn */
    const finish = fn => {
      if (settled) return;
      settled = true;
      cleanup();
      fn();
    };

    const onAbort = () => {
      finish(() => reject(new Error('Cancelled')));
    };

    /** @param {HIDConnectionEvent} ev */
    const onDisconnect = ev => {
      if (!matches(ev.device)) return;
      sawDisconnect = true;
      log(
        `Disconnect detected — replug ${modelId}, then click Connect Keyboard...`,
      );
    };

    /** @param {HIDConnectionEvent} ev */
    const onConnect = ev => {
      if (!matches(ev.device)) return;
      if (!sawDisconnect) return;
      finish(() => resolve(ev.device));
    };

    const cleanup = () => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', onAbort);
      navigator.hid?.removeEventListener('disconnect', onDisconnect);
      navigator.hid?.removeEventListener('connect', onConnect);
    };

    if (signal.aborted) {
      finish(() => reject(new Error('Cancelled')));
      return;
    }

    signal.addEventListener('abort', onAbort, { once: true });
    navigator.hid?.addEventListener('disconnect', onDisconnect);
    navigator.hid?.addEventListener('connect', onConnect);
    log(`Unplug ${modelId}, replug it, then click Connect Keyboard...`);

    void waitForManualConnect().then(dev => {
      if (!dev) return;
      if (!matches(dev)) {
        finish(() =>
          reject(
            new Error(`Selected a different device instead of ${modelId}`),
          ),
        );
        return;
      }
      finish(() => resolve(dev));
    });
  });
}

/** @type {QaCase[]} */
export const QA_CASES = [
  {
    id: 'connect-info',
    flow: 'Connect & read device info / active slot',
    mode: 'auto',
    includeInBatchAuto: true,
    description: 'Reads CMD_INFO and active profile slot (expects 1..3).',
    async run(ctx) {
      ctx.log('Reading device info...');
      const info = await ctx.kb.info();
      const profile = await ctx.kb.getActiveProfile();
      const okName = typeof info.name === 'string' && info.name.length > 0;
      const okProfile = profile >= 1 && profile <= 3;
      if (!okName || !okProfile) {
        return {
          outcome: 'FAIL',
          detail: `Unexpected info/profile: name="${info.name}", profile=${profile}`,
        };
      }
      return {
        outcome: 'PASS',
        detail: `${info.name} fw ${info.firmware} · active P0${profile}`,
      };
    },
  },
  {
    id: 'upload-patterns',
    flow: 'Upload (`solid`, `breathe`, `gradient`, `.json`) to slot',
    mode: 'visual',
    description:
      'Uploads solid acid-lime (#A3F02E) pattern to the selected test slot.',
    async run(ctx) {
      ctx.log(`Uploading solid test pattern to P0${ctx.testSlot}...`);
      const frames = generatePattern('solid:a3f02e', 1);
      await ctx.kb.uploadAnimation(ctx.testSlot, frames, {
        reactive: true,
        onProgress: p => {
          ctx.log(
            p.phase === 'store'
              ? 'Read/wrote per-profile store...'
              : `Uploaded frame ${p.frame}/${p.frames}`,
          );
        },
      });
      await ctx.kb.setActiveProfile(ctx.testSlot);
      return {
        outcome: 'CONFIRM',
        detail: `Uploaded solid #A3F02E to P0${ctx.testSlot}. Confirm LEDs are acid-lime, then click PASS or FAIL.`,
      };
    },
  },
  {
    id: 'reactive-layer',
    flow: 'Reactive / key-press layer write & readback',
    mode: 'auto',
    includeInBatchAuto: true,
    description:
      'Writes key-press bank to test slot, verifies exact readback, toggles reactive byte & restores.',
    async run(ctx) {
      ctx.log(`Reading current config on P0${ctx.testSlot}...`);
      const initialConfig = await ctx.kb.readConfig(ctx.testSlot);
      const wasReactive = initialConfig[12] === REACTIVE_ON;

      ctx.log(`Writing reactive test bank to P0${ctx.testSlot}...`);
      const colors = uniformColors([255, 64, 0]);
      const saved = await ctx.kb.saveProfile(ctx.testSlot, colors);
      if (!saved.exact) {
        return {
          outcome: 'FAIL',
          detail: `Key-press bank readback mismatch on P0${ctx.testSlot}`,
        };
      }

      ctx.log(`Toggling reactive flag on P0${ctx.testSlot}...`);
      const toggled = await ctx.kb.reactive(ctx.testSlot, !wasReactive);
      await ctx.kb.reactive(ctx.testSlot, wasReactive);

      return {
        outcome: 'PASS',
        detail: `Bank exact match · reactive toggle ${wasReactive} -> ${toggled} -> ${wasReactive} OK`,
      };
    },
  },
  {
    id: 'brightness',
    flow: 'Brightness read & write',
    mode: 'auto',
    includeInBatchAuto: true,
    description:
      'Reads brightness, writes a temporary level, asserts readback, and restores original.',
    async run(ctx) {
      const original = await ctx.kb.getBrightness();
      const target = pickAlternateBrightness(original);
      ctx.log(`Setting brightness ${original} -> ${target}...`);
      await ctx.kb.setBrightness(target);
      await sleep(80);
      const readBack = await ctx.kb.getBrightness();
      await ctx.kb.setBrightness(original);
      if (readBack !== target) {
        return {
          outcome: 'FAIL',
          detail: `Expected brightness ${target}, got ${readBack} (restored ${original})`,
        };
      }
      return {
        outcome: 'PASS',
        detail: `Verified ${original} -> ${target} -> ${original}`,
      };
    },
  },
  {
    id: 'live-preview',
    flow: 'Live preview',
    mode: 'visual',
    description: 'Streams solid cyan (#00DCFF) for 3 seconds (not persisted).',
    async run(ctx) {
      ctx.log('Streaming cyan live preview for 3s...');
      let frames = 0;
      await ctx.kb.live([0, 220, 255], 3, {
        signal: ctx.signal,
        onFrame: () => {
          frames += 1;
        },
      });
      return {
        outcome: 'CONFIRM',
        detail: `Streamed ${frames} live frames (#00DCFF). Confirm LEDs flashed cyan & stopped, then click PASS or FAIL.`,
      };
    },
  },
  {
    id: 'slot-activation',
    flow: 'Slot activation (`P01–P03`)',
    mode: 'visual',
    description:
      'Switches active profile to test slot, verifies readback, waits briefly, and restores original.',
    async run(ctx) {
      const original = await ctx.kb.getActiveProfile();
      const target =
        original === ctx.testSlot
          ? /** @type {1 | 2 | 3} */ ((ctx.testSlot % 3) + 1)
          : ctx.testSlot;

      ctx.log(`Switching active slot P0${original} -> P0${target}...`);
      await ctx.kb.setActiveProfile(target);
      await sleep(100);
      const active = await ctx.kb.getActiveProfile();
      await sleep(1200);
      await ctx.kb.setActiveProfile(original);

      if (active !== target) {
        return {
          outcome: 'FAIL',
          detail: `Expected active P0${target}, got P0${active} (restored P0${original})`,
        };
      }
      return {
        outcome: 'CONFIRM',
        detail: `Switched P0${original} -> P0${target} (verified) -> P0${original}. Confirm physical LEDs switched, then click PASS or FAIL.`,
      };
    },
  },
  {
    id: 'reconnect',
    flow: 'Disconnect & reconnect recovery',
    mode: 'auto',
    includeInBatchAuto: false,
    description:
      'Guided check: unplug and replug, click Connect Keyboard (or auto-continues if Chrome fires connect), then verifies CMD_INFO.',
    async run(ctx) {
      const nextDevice = await waitForReconnect(
        ctx.modelId,
        ctx.signal,
        ctx.log,
        ctx.waitForManualConnect,
      );
      ctx.log('Reopening HID connection...');
      await sleep(300);
      const kb = await ctx.reopenKeyboard(nextDevice);
      const info = await kb.info();
      return {
        outcome: 'PASS',
        detail: `Reconnected: ${info.name} fw ${info.firmware}`,
      };
    },
  },
];

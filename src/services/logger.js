// SPDX-License-Identifier: GPL-2.0-or-later
// Diagnostics live strictly in DevTools console to keep the UI clean.

const PREFIX = '[hx-core]';

export const logger = {
  /** @param {...unknown} args */
  debug(...args) {
    console.debug(PREFIX, ...args);
  },
  /** @param {...unknown} args */
  info(...args) {
    console.info(PREFIX, ...args);
  },
  /** @param {...unknown} args */
  warn(...args) {
    console.warn(PREFIX, ...args);
  },
  /** @param {...unknown} args */
  error(...args) {
    console.error(PREFIX, ...args);
  },
};

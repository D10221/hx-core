// SPDX-License-Identifier: GPL-2.0-or-later
// Static 87-key ANSI TKL physical geometry for the HyperX Alloy Origins Core.
// Maps hardware LED indices (0..93, excluding the 7 DEAD_LEDS) to keycap coordinates.
// Derived from layout.json in hyperx-origins-core-tkl-rgb.

/** @type {Record<string, string>} */
const SHORT_LABELS = {
  esc: 'ESC',
  bksp: 'BKSP',
  caps: 'CAPS',
  enter: 'ENTER',
  lshift: 'SHFT',
  rshift: 'SHFT',
  lctrl: 'CTRL',
  rctrl: 'CTRL',
  lalt: 'ALT',
  ralt: 'ALT',
  win: 'WIN',
  fn: 'FN',
  menu: 'MENU',
  scr: 'SCR',
  prt: 'PRT',
  pau: 'PAU',
  ins: 'INS',
  del: 'DEL',
  home: 'HOME',
  end: 'END',
  pgup: 'PGUP',
  pgdn: 'PGDN',
  space: 'SPACE',
  tab: 'TAB',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
};

/** @type {ReadonlyArray<[number, string, number, number, number]>} */
const RAW_KEYS = [
  // Row 0 — function row + system cluster
  [0, 'esc', 0, 0.5, 1],
  [1, 'f1', 0, 2.5, 1],
  [2, 'f2', 0, 3.5, 1],
  [3, 'f3', 0, 4.5, 1],
  [4, 'f4', 0, 5.5, 1],
  [5, 'f5', 0, 7.0, 1],
  [6, 'f6', 0, 8.0, 1],
  [7, 'f7', 0, 9.0, 1],
  [48, 'f8', 0, 10.0, 1],
  [49, 'f9', 0, 11.5, 1],
  [50, 'f10', 0, 12.5, 1],
  [51, 'f11', 0, 13.5, 1],
  [52, 'f12', 0, 14.5, 1],
  [53, 'prt', 0, 15.75, 1],
  [54, 'scr', 0, 16.75, 1],
  [55, 'pau', 0, 17.75, 1],

  // Row 1 — number row
  [8, '`', 1, 0.5, 1],
  [9, '1', 1, 1.5, 1],
  [10, '2', 1, 2.5, 1],
  [11, '3', 1, 3.5, 1],
  [12, '4', 1, 4.5, 1],
  [13, '5', 1, 5.5, 1],
  [14, '6', 1, 6.5, 1],
  [15, '7', 1, 7.5, 1],
  [16, '8', 1, 8.5, 1],
  [56, '9', 1, 9.5, 1],
  [57, '0', 1, 10.5, 1],
  [58, '-', 1, 11.5, 1],
  [59, '=', 1, 12.5, 1],
  [60, 'bksp', 1, 14.0, 2],
  [61, 'ins', 1, 15.75, 1],
  [62, 'home', 1, 16.75, 1],
  [63, 'pgup', 1, 17.75, 1],

  // Row 2 — QWERTY row
  [17, 'tab', 2, 0.75, 1.5],
  [18, 'q', 2, 2.0, 1],
  [19, 'w', 2, 3.0, 1],
  [20, 'e', 2, 4.0, 1],
  [21, 'r', 2, 5.0, 1],
  [22, 't', 2, 6.0, 1],
  [23, 'y', 2, 7.0, 1],
  [24, 'u', 2, 8.0, 1],
  [64, 'i', 2, 9.0, 1],
  [65, 'o', 2, 10.0, 1],
  [66, 'p', 2, 11.0, 1],
  [67, '[', 2, 12.0, 1],
  [68, ']', 2, 13.0, 1],
  [69, '\\', 2, 14.25, 1.5],
  [70, 'del', 2, 15.75, 1],
  [71, 'end', 2, 16.75, 1],
  [72, 'pgdn', 2, 17.75, 1],

  // Row 3 — home row
  [25, 'caps', 3, 0.875, 1.75],
  [26, 'a', 3, 2.25, 1],
  [27, 's', 3, 3.25, 1],
  [28, 'd', 3, 4.25, 1],
  [29, 'f', 3, 5.25, 1],
  [30, 'g', 3, 6.25, 1],
  [31, 'h', 3, 7.25, 1],
  [32, 'j', 3, 8.25, 1],
  [73, 'k', 3, 9.25, 1],
  [74, 'l', 3, 10.25, 1],
  [75, ';', 3, 11.25, 1],
  [76, "'", 3, 12.25, 1],
  [78, 'enter', 3, 13.875, 2.25],

  // Row 4 — bottom alpha row + up arrow
  [33, 'lshift', 4, 1.125, 2.25],
  [35, 'z', 4, 2.75, 1],
  [36, 'x', 4, 3.75, 1],
  [37, 'c', 4, 4.75, 1],
  [38, 'v', 4, 5.75, 1],
  [39, 'b', 4, 6.75, 1],
  [40, 'n', 4, 7.75, 1],
  [79, 'm', 4, 8.75, 1],
  [80, ',', 4, 9.75, 1],
  [81, '.', 4, 10.75, 1],
  [82, '/', 4, 11.75, 1],
  [84, 'rshift', 4, 13.625, 2.75],
  [85, 'up', 4, 16.75, 1],

  // Row 5 — modifiers, spacebar, arrow cluster
  [41, 'lctrl', 5, 0.625, 1.25],
  [42, 'win', 5, 1.875, 1.25],
  [43, 'lalt', 5, 3.125, 1.25],
  [45, 'space', 5, 6.875, 6.25],
  [86, 'ralt', 5, 10.625, 1.25],
  [87, 'fn', 5, 11.875, 1.25],
  [88, 'menu', 5, 13.125, 1.25],
  [89, 'rctrl', 5, 14.375, 1.25],
  [90, 'left', 5, 15.75, 1],
  [91, 'down', 5, 16.75, 1],
  [92, 'right', 5, 17.75, 1],
];

/** @type {ReadonlyArray<import('../types/domain.js').TklKey>} */
export const TKL_KEYS = RAW_KEYS.map(([index, name, row, x, w]) => ({
  index,
  name,
  label: name in SHORT_LABELS ? SHORT_LABELS[name] : name.toUpperCase(),
  row,
  x,
  w,
}));

/** @type {ReadonlyMap<string, import('../types/domain.js').TklKey>} */
export const TKL_KEY_BY_NAME = new Map(TKL_KEYS.map(key => [key.name, key]));

export const TKL_TOTAL_WIDTH = 18.25;
export const TKL_ROW_STEP = 1.18;
export const TKL_TOTAL_HEIGHT = 5 * TKL_ROW_STEP + 1;

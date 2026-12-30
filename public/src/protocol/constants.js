// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 identityapproved

/** @type {ReadonlyArray<readonly [number, number]>} */
export const DEVICE_IDS = [
  [0x0951, 0x16e6], // HyperX Alloy Origins Core (tenkeyless)
  [0x03f0, 0x098f], // HP-branded twin
];

export const WANT_IFACE = 2;
export const VENDOR_USAGE_PAGE = 0xff13;
// WebHID reports exclude the report-ID byte that hidraw expects.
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

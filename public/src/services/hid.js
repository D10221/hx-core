// SPDX-License-Identifier: GPL-2.0-or-later

import { DEVICE_IDS, VENDOR_USAGE_PAGE } from '../protocol/index.js';

/** @type {HIDDeviceFilter[]} */
export const HID_FILTERS = DEVICE_IDS.map(([vendorId, productId]) => ({
  vendorId,
  productId,
  usagePage: VENDOR_USAGE_PAGE,
}));

/**
 * @returns {{ supported: boolean, reason: string | null }}
 */
export function checkHidSupport() {
  if (!('hid' in navigator) || !navigator.hid) {
    return {
      supported: false,
      reason: 'USE CHROME OR EDGE — WEBHID UNAVAILABLE',
    };
  }
  if (!window.isSecureContext) {
    return {
      supported: false,
      reason: 'OPEN OVER LOCALHOST OR HTTPS FOR WEBHID',
    };
  }
  return { supported: true, reason: null };
}

/**
 * @param {HIDDevice} device
 * @returns {boolean}
 */
export function isSupportedDevice(device) {
  return DEVICE_IDS.some(
    ([v, p]) => device.vendorId === v && device.productId === p,
  );
}

/**
 * @param {HIDDevice} device
 * @returns {boolean}
 */
export function hasVendorCollection(device) {
  if (!device.collections || !device.collections.length) return true;
  return device.collections.some(c => c.usagePage === VENDOR_USAGE_PAGE);
}

/**
 * @param {HIDDevice[]} devices
 * @returns {HIDDevice | null}
 */
export function findSupportedDevice(devices) {
  return (
    devices.find(d => isSupportedDevice(d) && hasVendorCollection(d)) ?? null
  );
}

/**
 * Prompt the user to select a supported keyboard via WebHID.
 * @returns {Promise<HIDDevice | null>}
 */
export async function requestKeyboardDevice() {
  if (!navigator.hid) return null;
  const devices = await navigator.hid.requestDevice({ filters: HID_FILTERS });
  if (!devices.length) return null;
  return (
    findSupportedDevice(devices) ?? devices.find(isSupportedDevice) ?? null
  );
}

/**
 * List previously authorized supported devices.
 * @returns {Promise<HIDDevice | null>}
 */
export async function getAuthorizedKeyboard() {
  if (!navigator.hid) return null;
  const granted = await navigator.hid.getDevices();
  return findSupportedDevice(granted);
}

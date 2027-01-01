// SPDX-License-Identifier: GPL-2.0-or-later

import assert from 'node:assert/strict';
import test from 'node:test';

import { DEVICE_IDS, VENDOR_USAGE_PAGE } from '../public/src/protocol/index.js';
import {
  checkHidSupport,
  findSupportedDevice,
  getAuthorizedKeyboard,
  HID_FILTERS,
  hasVendorCollection,
  isSupportedDevice,
  requestKeyboardDevice,
} from '../public/src/services/hid.js';

/**
 * Helper to create a minimal HIDDevice-like fixture.
 * @param {number} vendorId
 * @param {number} productId
 * @param {Array<{ usagePage: number }> | undefined | null} [collections]
 */
function makeDevice(vendorId, productId, collections = undefined) {
  return /** @type {HIDDevice} */ (
    /** @type {unknown} */ ({ vendorId, productId, collections })
  );
}

/**
 * Temporarily override a global property descriptor and restore it afterwards.
 * Needed because `globalThis.navigator` is getter-only in Node 20+.
 * @param {'navigator' | 'window'} key
 * @param {unknown} value
 * @returns {() => void}
 */
function stubGlobal(key, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, {
    configurable: true,
    writable: true,
    value,
  });
  return () => {
    if (original) {
      Object.defineProperty(globalThis, key, original);
    } else {
      delete (/** @type {Record<string, unknown>} */ (globalThis)[key]);
    }
  };
}

test('HID_FILTERS matches DEVICE_IDS and vendor usage page', () => {
  assert.deepEqual(
    HID_FILTERS,
    DEVICE_IDS.map(([vendorId, productId]) => ({
      vendorId,
      productId,
      usagePage: VENDOR_USAGE_PAGE,
    })),
  );
});

test('isSupportedDevice accepts only the two known VID:PID pairs', () => {
  assert.equal(isSupportedDevice(makeDevice(0x0951, 0x16e6)), true);
  assert.equal(isSupportedDevice(makeDevice(0x03f0, 0x098f)), true);
  assert.equal(isSupportedDevice(makeDevice(0x0951, 0x098f)), false);
  assert.equal(isSupportedDevice(makeDevice(0x03f0, 0x16e6)), false);
  assert.equal(isSupportedDevice(makeDevice(0x1234, 0x5678)), false);
});

test('hasVendorCollection allows missing/empty collections and checks usagePage', () => {
  assert.equal(
    hasVendorCollection(makeDevice(0x0951, 0x16e6, undefined)),
    true,
  );
  assert.equal(hasVendorCollection(makeDevice(0x0951, 0x16e6, null)), true);
  assert.equal(hasVendorCollection(makeDevice(0x0951, 0x16e6, [])), true);
  assert.equal(
    hasVendorCollection(
      makeDevice(0x0951, 0x16e6, [
        { usagePage: 0x0001 },
        { usagePage: VENDOR_USAGE_PAGE },
      ]),
    ),
    true,
  );
  assert.equal(
    hasVendorCollection(makeDevice(0x0951, 0x16e6, [{ usagePage: 0x0001 }])),
    false,
  );
});

test('findSupportedDevice selects supported device with vendor collection', () => {
  const wrongVid = makeDevice(0x1234, 0x5678, [
    { usagePage: VENDOR_USAGE_PAGE },
  ]);
  const noVendor = makeDevice(0x0951, 0x16e6, [{ usagePage: 0x0001 }]);
  const validHp = makeDevice(0x03f0, 0x098f, [
    { usagePage: VENDOR_USAGE_PAGE },
  ]);

  assert.equal(findSupportedDevice([wrongVid, noVendor, validHp]), validHp);
  assert.equal(findSupportedDevice([wrongVid, noVendor]), null);
  assert.equal(findSupportedDevice([]), null);
});

test('checkHidSupport reports missing WebHID, insecure context, and ready state', t => {
  const restoreNav = stubGlobal('navigator', {});
  const restoreWin = stubGlobal('window', { isSecureContext: true });
  t.after(() => {
    restoreNav();
    restoreWin();
  });

  assert.equal(checkHidSupport().supported, false);
  assert.match(checkHidSupport().reason ?? '', /WEBHID UNAVAILABLE/);

  stubGlobal('navigator', { hid: {} });
  stubGlobal('window', { isSecureContext: false });
  assert.equal(checkHidSupport().supported, false);
  assert.match(checkHidSupport().reason ?? '', /LOCALHOST OR HTTPS/);

  stubGlobal('window', { isSecureContext: true });
  assert.deepEqual(checkHidSupport(), { supported: true, reason: null });
});

test('requestKeyboardDevice passes filters, prefers vendor collection, and falls back', async t => {
  /** @type {HIDDeviceFilter[] | null} */
  let seenFilters = null;
  /** @type {HIDDevice[]} */
  let response = [];
  const restoreNav = stubGlobal('navigator', {
    hid: {
      async requestDevice({ filters }) {
        seenFilters = filters;
        return response;
      },
    },
  });
  t.after(restoreNav);

  // User cancels picker
  response = [];
  assert.equal(await requestKeyboardDevice(), null);
  assert.deepEqual(seenFilters, HID_FILTERS);

  // Prefers device with vendor collection over one without
  const noVendor = makeDevice(0x0951, 0x16e6, [{ usagePage: 0x0001 }]);
  const withVendor = makeDevice(0x03f0, 0x098f, [
    { usagePage: VENDOR_USAGE_PAGE },
  ]);
  response = [noVendor, withVendor];
  assert.equal(await requestKeyboardDevice(), withVendor);

  // Falls back to supported device without vendor collection
  response = [noVendor];
  assert.equal(await requestKeyboardDevice(), noVendor);

  // Ignores unsupported devices
  response = [makeDevice(0x1234, 0x5678, [{ usagePage: VENDOR_USAGE_PAGE }])];
  assert.equal(await requestKeyboardDevice(), null);

  // Handles missing navigator.hid
  stubGlobal('navigator', {});
  assert.equal(await requestKeyboardDevice(), null);
});

test('getAuthorizedKeyboard returns first authorized supported device with vendor collection', async t => {
  const noVendor = makeDevice(0x0951, 0x16e6, [{ usagePage: 0x0001 }]);
  const authorized = makeDevice(0x0951, 0x16e6, [
    { usagePage: VENDOR_USAGE_PAGE },
  ]);
  /** @type {HIDDevice[]} */
  let granted = [noVendor, authorized];

  const restoreNav = stubGlobal('navigator', {
    hid: {
      async getDevices() {
        return granted;
      },
    },
  });
  t.after(restoreNav);

  assert.equal(await getAuthorizedKeyboard(), authorized);

  granted = [noVendor];
  assert.equal(await getAuthorizedKeyboard(), null);

  stubGlobal('navigator', {});
  assert.equal(await getAuthorizedKeyboard(), null);
});

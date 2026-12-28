// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 identityapproved

import {
  DEVICE_IDS,
  VENDOR_USAGE_PAGE,
  NLEDS,
  Keyboard,
  parseColor,
  parsePreset,
  parseKeypressFile,
  generatePattern,
  uniformColors,
  unpack,
  histogram,
  hexColor,
  hex,
} from './hxoctkl.js';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const HID_FILTERS = DEVICE_IDS.map(([vendorId, productId]) => ({
  vendorId,
  productId,
  usagePage: VENDOR_USAGE_PAGE,
}));

const PRESET_NAMES = [
  'gaming', 'vim', 'typing', 'wave', 'regions',
  'dracula', 'gruvbox', 'rosepine', 'tokyonight',
];

const SHORT_NAMES = {
  escape: 'Esc', backspace: 'Bksp', capslock: 'Caps', enter: 'Enter',
  leftshift: 'LShift', rightshift: 'RShift', leftctrl: 'LCtrl', rightctrl: 'RCtrl',
  leftalt: 'LAlt', rightalt: 'RAlt', leftmeta: 'LWin', rightmeta: 'RWin',
  scrolllock: 'ScrLk', printscreen: 'PrtSc', pause: 'Pause',
  insert: 'Ins', delete: 'Del', home: 'Home', end: 'End',
  pageup: 'PgUp', pagedown: 'PgDn', space: 'Space', grave: '`',
  minus: '-', equal: '=', bracketleft: '[', bracketright: ']', backslash: '\\',
  semicolon: ';', quote: "'", comma: ',', period: '.', slash: '/',
};

const state = {
  kb: null,
  device: null,
  deviceInfo: null,
  profiles: { 1: null, 2: null, 3: null },
  targetProfile: 3,
  previewMode: 'source',
  layout: null,
  keymap: null,
  keyEls: new Map(),
  source: { frames: [], keypress: null, label: '', error: null },
  sourceFileObj: null,
  sourceSeq: 0,
  presetCache: new Map(),
  animTimer: null,
  animIndex: 0,
  live: null,
  busy: false,
};

function log(message, level = 'info') {
  const line = document.createElement('span');
  line.className = `log-line log-${level}`;
  const time = new Date().toLocaleTimeString([], { hour12: false });
  line.textContent = `[${time}] ${message}\n`;
  const el = $('#log');
  el.appendChild(line);
  el.scrollTop = el.scrollHeight;
}

function setStatus(elOrSelector, message, kind = '') {
  const el = typeof elOrSelector === 'string' ? $(elOrSelector) : elOrSelector;
  el.textContent = message;
  el.className = `status${kind ? ` status-${kind}` : ''}`;
}

async function fetchJson(url) {
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

function isSupportedDevice(device) {
  return DEVICE_IDS.some(([v, p]) => device.vendorId === v && device.productId === p);
}

function hasVendorCollection(device) {
  if (!device.collections || !device.collections.length) return true;
  return device.collections.some((c) => c.usagePage === VENDOR_USAGE_PAGE);
}

function findSupported(devices) {
  return (devices || []).find((d) => isSupportedDevice(d) && hasVendorCollection(d)) || null;
}

function shortName(name) {
  if (SHORT_NAMES[name]) return SHORT_NAMES[name];
  return name.length > 7 ? name.slice(0, 7) : name;
}

/* ------------------------------------------------------------------ */
/* Layout and keyboard preview                                         */
/* ------------------------------------------------------------------ */

function buildKeyboard() {
  const keyboard = $('#keyboard');
  keyboard.replaceChildren();
  const keys = Object.entries(state.layout).map(([index, key]) => ({ index: Number(index), ...key }));
  if (!keys.length) return;

  const maxRight = Math.max(...keys.map((k) => k.x + k.w / 2));
  const rowStep = 1.24;
  const maxRow = Math.max(...keys.map((k) => k.row)) + 1;
  const totalHeight = (maxRow - 1) * rowStep + 1;
  keyboard.style.aspectRatio = `${maxRight} / ${totalHeight}`;

  keys.sort((a, b) => a.index - b.index);
  for (const key of keys) {
    const el = document.createElement('div');
    el.className = 'keycap off';
    el.style.left = `${((key.x - key.w / 2) / maxRight) * 100}%`;
    el.style.top = `${((key.row * rowStep) / totalHeight) * 100}%`;
    el.style.width = `${(key.w / maxRight) * 100}%`;
    el.style.height = `${(1 / totalHeight) * 100}%`;
    el.dataset.index = String(key.index);

    const label = document.createElement('span');
    label.textContent = shortName(key.name);
    el.appendChild(label);
    keyboard.appendChild(el);
    state.keyEls.set(key.index, { el, name: key.name });
  }
}

function renderKeyboard(colors) {
  for (const [index, { el, name }] of state.keyEls) {
    const c = colors && colors[index] ? colors[index] : [0, 0, 0];
    const r = c[0] & 0xff;
    const g = c[1] & 0xff;
    const b = c[2] & 0xff;
    el.style.setProperty('--key-rgb', `${r} ${g} ${b}`);
    el.classList.toggle('off', r + g + b === 0);
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    el.style.color = luminance > 135 ? '#0b0d12' : '#f4f6fb';
    el.title = `LED ${index} · ${name} · ${hexColor([r, g, b])}`;
  }
}

function stopPreviewAnimation() {
  if (state.animTimer !== null) {
    clearInterval(state.animTimer);
    state.animTimer = null;
  }
}

function setPreviewMode(mode) {
  state.previewMode = String(mode);
  for (const tab of $$('#previewTabs button')) {
    const active = tab.dataset.preview === state.previewMode;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', active ? 'true' : 'false');
  }
  updatePreview();
}

function updatePreview() {
  stopPreviewAnimation();
  const previewLabel = $('#previewLabel');
  const downloadBtn = $('#downloadProfileBtn');
  const mode = state.previewMode;

  if (mode === 'source') {
    downloadBtn.disabled = true;
    const src = state.source;
    if (!src.frames.length) {
      renderKeyboard(null);
      previewLabel.textContent = src.error
        ? `Source error: ${src.error}`
        : 'No upload source selected.';
      return;
    }
    state.animIndex = 0;
    const draw = () => {
      const frames = state.source.frames;
      if (!frames.length) return;
      const idx = state.animIndex % frames.length;
      renderKeyboard(frames[idx]);
      const kp = state.source.keypress ? ' · carries a key-press layer' : '';
      previewLabel.textContent = `${state.source.label} · frame ${idx + 1}/${frames.length}${kp}`;
    };
    draw();
    if (state.source.frames.length > 1) {
      state.animTimer = setInterval(() => {
        state.animIndex += 1;
        draw();
      }, 70);
    }
    return;
  }

  const profile = Number(mode);
  const colors = state.profiles[profile];
  if (!colors) {
    renderKeyboard(null);
    previewLabel.textContent = `Profile ${profile} has not been read yet. Click “Read profile”.`;
    downloadBtn.disabled = true;
  } else {
    renderKeyboard(colors);
    previewLabel.textContent = `Profile ${profile} · ${histogram(colors)}`;
    downloadBtn.disabled = false;
  }
}

function updateProfileSummary() {
  const el = $('#profileSummary');
  const parts = [1, 2, 3].map((p) => {
    const colors = state.profiles[p];
    return colors ? `P${p}: ${histogram(colors)}` : `P${p}: not read`;
  });
  el.textContent = parts.join('  ·  ');
}

/* ------------------------------------------------------------------ */
/* Source form                                                         */
/* ------------------------------------------------------------------ */

function updateSourceGroups() {
  const kind = $('#sourceKind').value;
  $('#presetGroup').classList.toggle('hidden', kind !== 'preset');
  $('#patternGroup').classList.toggle('hidden', kind !== 'pattern');
  $('#fileGroup').classList.toggle('hidden', kind !== 'file');
}

async function buildSource() {
  const kind = $('#sourceKind').value;

  if (kind === 'preset') {
    const name = $('#presetSelect').value;
    if (!PRESET_NAMES.includes(name)) throw new Error(`Unknown preset ${name}`);
    let preset = state.presetCache.get(name);
    if (!preset) {
      const data = await fetchJson(`../presets/${name}.json`);
      const parsed = parsePreset(data);
      preset = { ...parsed, label: `Preset “${parsed.name || name}”` };
      state.presetCache.set(name, preset);
    }
    return { frames: preset.frames, keypress: preset.keypress, label: preset.label };
  }

  if (kind === 'pattern') {
    const name = $('#patternName').value;
    const color = $('#patternColor').value;
    const frameCount = Number($('#patternFrames').value);
    if (!Number.isInteger(frameCount) || frameCount < 1 || frameCount > 255) {
      throw new Error('pattern frame count must be 1-255');
    }
    const frames = generatePattern(`${name}:${color.replace(/^#/, '')}`, frameCount);
    return { frames, keypress: null, label: `${name} ${color}` };
  }

  if (kind === 'file') {
    const file = state.sourceFileObj;
    if (!file) throw new Error('Choose a JSON file first');
    const text = await file.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch (err) {
      throw new Error(`invalid JSON: ${err.message}`);
    }
    const preset = parsePreset(data);
    return {
      frames: preset.frames,
      keypress: preset.keypress,
      label: `File “${file.name}”`,
    };
  }

  throw new Error(`unknown source ${kind}`);
}

async function refreshSourcePreview() {
  const seq = ++state.sourceSeq;
  try {
    const src = await buildSource();
    if (seq !== state.sourceSeq) return;
    state.source = {
      frames: src.frames,
      keypress: src.keypress,
      label: src.label,
      error: null,
    };
  } catch (err) {
    if (seq !== state.sourceSeq) return;
    state.source = { frames: [], keypress: null, label: '', error: err.message || String(err) };
  }
  if (state.previewMode === 'source') updatePreview();
}

/* ------------------------------------------------------------------ */
/* Connection and simple device operations                             */
/* ------------------------------------------------------------------ */

function resetDeviceUI() {
  $('#infoName').textContent = '—';
  $('#infoFirmware').textContent = '—';
  $('#infoVariant').textContent = '—';
  $('#infoProfile').textContent = '—';
  $('#infoBrightness').textContent = '—';
  $('#brightnessValue').textContent = '— / 255';
  setStatus('#liveStatus', 'Idle');
  setStatus('#uploadStatus', 'Ready');
  setStatus('#keypressStatus', 'Ready');
  $('#profileSummary').textContent = 'No stored profiles read yet.';
}

function updateConnectionUI() {
  const connected = Boolean(state.kb);
  $('#connDot').classList.toggle('on', connected);
  $('#connText').textContent = connected
    ? (state.device?.productName || 'Keyboard connected')
    : 'Not connected';
  $('#connectBtn').textContent = connected ? 'Disconnect' : 'Connect keyboard';
}

function updateActiveProfileUI(profile) {
  $('#infoProfile').textContent = String(profile);
  if (['1', '2', '3'].includes(String(profile))) {
    $('#activeProfileSelect').value = String(profile);
  }
}

function updateBrightnessUI(level) {
  $('#infoBrightness').textContent = `${level} / 255`;
  $('#brightnessValue').textContent = `${level} / 255`;
  $('#brightnessRange').value = String(level);
  $('#brightnessNumber').value = String(level);
}

function updateControls() {
  const connected = Boolean(state.kb);
  for (const el of $$('[data-needs-device]')) {
    el.disabled = !connected || state.busy;
  }
  $('#connectBtn').disabled = state.busy;
  $('#stopLiveBtn').disabled = !state.live;
}

async function runAction(label, fn) {
  if (state.busy) return;
  if (!state.kb) {
    log(`${label}: connect a keyboard first.`, 'warn');
    return;
  }
  state.busy = true;
  updateControls();
  try {
    await fn();
  } catch (err) {
    log(`${label} failed: ${err?.message || err}`, 'error');
    console.error(err);
  } finally {
    state.busy = false;
    updateControls();
  }
}

async function refreshInfo(shouldLog = true) {
  const info = await state.kb.info();
  const active = await state.kb.getActiveProfile();
  const brightness = await state.kb.getBrightness();
  state.deviceInfo = info;
  $('#infoName').textContent = info.name || '—';
  $('#infoFirmware').textContent = info.firmware;
  $('#infoVariant').textContent = `variant 0x${hex(info.variant)}`;
  updateActiveProfileUI(active);
  updateBrightnessUI(brightness);
  if (shouldLog) {
    log(
      `Device info: ${info.name} · firmware ${info.firmware} · layout variant 0x${hex(info.variant)}`
      + ` · active profile ${active} · brightness ${brightness}/255`,
    );
  }
}

async function readAllProfilesInternal({ logEach = true } = {}) {
  for (const profile of [1, 2, 3]) {
    const colors = unpack(await state.kb.readProfile(profile));
    state.profiles[profile] = colors;
    if (logEach) log(`Profile ${profile}: ${histogram(colors)}`);
  }
  updateProfileSummary();
  if (state.previewMode !== 'source') updatePreview();
}

async function connectDevice(device) {
  if (state.kb) await disconnectDevice(false);
  const kb = new Keyboard(device);
  try {
    await kb.open();
  } catch (err) {
    throw new Error(`could not open device: ${err?.message || err}`);
  }
  state.kb = kb;
  state.device = device;
  state.profiles = { 1: null, 2: null, 3: null };
  updateConnectionUI();
  updatePreview();
  log(
    `Connected: ${device.productName || 'HID device'} (${hex(device.vendorId, 4).toUpperCase()}:${hex(device.productId, 4).toUpperCase()})`,
    'ok',
  );

  try {
    await refreshInfo(true);
    await readAllProfilesInternal({ logEach: false });
    log('Read stored key-press colour bank for profiles 1-3.', 'info');
  } catch (err) {
    log(`Initial read failed: ${err?.message || err}`, 'warn');
    console.error(err);
  }
}

async function disconnectDevice(shouldLog = true) {
  const kb = state.kb;
  if (!kb) return;
  if (state.live) state.live.controller.abort();
  state.kb = null;
  state.device = null;
  state.deviceInfo = null;
  state.profiles = { 1: null, 2: null, 3: null };
  try {
    await kb.close();
  } catch (_) {
    // already gone
  }
  updateConnectionUI();
  resetDeviceUI();
  updateProfileSummary();
  updatePreview();
  if (shouldLog) log('Disconnected.');
  updateControls();
}

function handleDeviceGone(message) {
  const kb = state.kb;
  if (!kb) return;
  if (state.live) state.live.controller.abort();
  state.kb = null;
  state.device = null;
  state.deviceInfo = null;
  state.profiles = { 1: null, 2: null, 3: null };
  kb.close().catch(() => {});
  updateConnectionUI();
  resetDeviceUI();
  updateProfileSummary();
  updatePreview();
  log(message, 'warn');
  updateControls();
}

function showBrowserWarning(message) {
  const banner = $('#browserWarning');
  banner.textContent = message;
  banner.classList.remove('hidden');
}

async function initHid() {
  if (!('hid' in navigator)) {
    showBrowserWarning(
      'WebHID is not available in this browser. Use desktop Chrome or Edge over '
      + 'http://localhost or HTTPS. Firefox and Safari do not implement WebHID.',
    );
    $('#connectBtn').disabled = true;
    return;
  }
  if (!window.isSecureContext) {
    showBrowserWarning(
      'WebHID requires a secure context. Open this page from http://localhost '
      + '(for example via `python3 -m http.server`) or HTTPS.',
    );
    $('#connectBtn').disabled = true;
    return;
  }

  navigator.hid.addEventListener('disconnect', (event) => {
    if (event.device === state.device) {
      handleDeviceGone('Keyboard disconnected.');
    }
  });
  navigator.hid.addEventListener('connect', (event) => {
    if (isSupportedDevice(event.device)) {
      log(
        `Keyboard plugged in (${hex(event.device.vendorId, 4).toUpperCase()}:${hex(event.device.productId, 4).toUpperCase()}). `
        + 'Click Connect keyboard.',
      );
    }
  });

  try {
    const granted = await navigator.hid.getDevices();
    const device = findSupported(granted);
    if (device) {
      log('Found a previously authorised keyboard; connecting…');
      await connectDevice(device);
    }
  } catch (err) {
    log(`Could not list authorised HID devices: ${err?.message || err}`, 'warn');
  }
  updateControls();
}

/* ------------------------------------------------------------------ */
/* Upload and key-press layer                                          */
/* ------------------------------------------------------------------ */

function describeMismatch(result) {
  let bad = 0;
  for (let i = 0; i < result.want.length; i++) {
    if (result.want[i] !== result.got[i]) bad += 1;
  }
  return `${bad} of ${result.want.length} bytes differ`;
}

async function doUpload() {
  const progress = $('#uploadProgress');
  const statusEl = $('#uploadStatus');
  try {
    const source = await buildSource();
    const profile = state.targetProfile;
    const keypressMode = $('#keypressMode').value;
    const reactive = $('#reactiveCheck').checked;
    const delayMs = Math.max(0, Number($('#uploadDelay').value) || 0);
    const count = source.frames.length;
    if (count < 1 || count > 255) {
      throw new Error(`frame count ${count} out of range 1-255`);
    }

    progress.hidden = false;
    progress.max = count;
    progress.value = 0;
    setStatus(statusEl, 'Reading per-profile store…', 'busy');

    const peak = await state.kb.uploadAnimation(profile, source.frames, {
      delayMs,
      reactive,
      onProgress: (p) => {
        if (p.phase === 'store') {
          setStatus(statusEl, 'Store read; uploading animation…', 'busy');
        } else {
          progress.value = p.frame;
          setStatus(statusEl, `Uploading frame ${p.frame}/${p.frames}…`, 'busy');
        }
      },
    });
    log(
      `Uploaded ${count} frame${count === 1 ? '' : 's'} to profile ${profile}, brightest ${hexColor(peak)}.`,
      'ok',
    );

    let keypressColors = null;
    let keypressLabel = '';
    if (keypressMode === 'match' && source.keypress) {
      keypressColors = source.keypress;
      keypressLabel = 'from preset';
    } else if (keypressMode === 'match') {
      keypressColors = uniformColors(peak);
      keypressLabel = hexColor(peak);
    } else if (keypressMode === 'black') {
      keypressColors = uniformColors([0, 0, 0]);
      keypressLabel = '#000000';
    }

    if (keypressColors) {
      setStatus(statusEl, 'Writing key-press layer…', 'busy');
      const result = await state.kb.saveProfile(profile, keypressColors);
      state.profiles[profile] = unpack(result.got);
      if (result.exact) {
        log(`Key-press layer set to ${keypressLabel} (exact).`, 'ok');
      } else {
        log(`Key-press layer ${keypressLabel} MISMATCH: ${describeMismatch(result)}.`, 'warn');
      }
    } else {
      log('Key-press layer left as-is; it keeps whatever it last held.');
      try {
        state.profiles[profile] = unpack(await state.kb.readProfile(profile));
      } catch (_) {
        // non-fatal
      }
    }

    await state.kb.setActiveProfile(profile);
    updateActiveProfileUI(profile);
    log(`Profile ${profile} selected.`, 'ok');
    updateProfileSummary();
    if (state.previewMode !== 'source') updatePreview();
    setStatus(
      statusEl,
      `Done. Profile ${profile} updated (${count} frame${count === 1 ? '' : 's'}).`,
      'ok',
    );
  } catch (err) {
    setStatus(statusEl, `Failed: ${err?.message || err}`, 'error');
    throw err;
  }
}

async function writeKeypressColors(profile, colors, description) {
  const statusEl = $('#keypressStatus');
  try {
    const result = await state.kb.saveProfile(profile, colors);
    state.profiles[profile] = unpack(result.got);
    if (result.exact) {
      log(`Key-press layer set to ${description} (exact).`, 'ok');
      setStatus(statusEl, `Profile ${profile} key-press layer set to ${description}.`, 'ok');
    } else {
      log(`Key-press layer ${description} MISMATCH: ${describeMismatch(result)}.`, 'warn');
      setStatus(statusEl, `Read-back mismatch for profile ${profile}.`, 'error');
    }
    await state.kb.setActiveProfile(profile);
    updateActiveProfileUI(profile);
    log(`Profile ${profile} selected.`, 'ok');
    updateProfileSummary();
    if (state.previewMode === String(profile)) updatePreview();
  } catch (err) {
    setStatus(statusEl, `Failed: ${err?.message || err}`, 'error');
    throw err;
  }
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

function bindEvents() {
  $('#connectBtn').addEventListener('click', async () => {
    if (state.busy) return;
    if (state.kb) {
      await disconnectDevice();
      return;
    }
    if (!navigator.hid) return;
    state.busy = true;
    updateControls();
    try {
      const devices = await navigator.hid.requestDevice({ filters: HID_FILTERS });
      if (!devices.length) {
        log('No device selected.');
        return;
      }
      const device = findSupported(devices) || devices.find(isSupportedDevice);
      if (!device) {
        log('That device is not a supported HyperX Alloy Origins Core.', 'error');
        return;
      }
      await connectDevice(device);
    } catch (err) {
      if (err?.name === 'NotFoundError') {
        log('No matching keyboard selected.');
      } else {
        log(`Connect failed: ${err?.message || err}`, 'error');
        console.error(err);
      }
    } finally {
      state.busy = false;
      updateControls();
    }
  });

  $('#refreshInfoBtn').addEventListener('click', () => {
    runAction('Refresh info', () => refreshInfo(true));
  });

  $('#setProfileBtn').addEventListener('click', () => {
    runAction('Select profile', async () => {
      const profile = Number($('#activeProfileSelect').value);
      await state.kb.setActiveProfile(profile);
      const got = await state.kb.getActiveProfile();
      updateActiveProfileUI(got);
      log(`Active profile set to ${got}.`, 'ok');
    });
  });

  $('#brightnessRange').addEventListener('input', () => {
    $('#brightnessNumber').value = $('#brightnessRange').value;
    $('#brightnessValue').textContent = `${$('#brightnessRange').value} / 255`;
  });
  $('#brightnessNumber').addEventListener('input', () => {
    const value = Number($('#brightnessNumber').value);
    if (Number.isFinite(value)) {
      $('#brightnessRange').value = String(Math.max(0, Math.min(255, value)));
      $('#brightnessValue').textContent = `${$('#brightnessRange').value} / 255`;
    }
  });
  $('#setBrightnessBtn').addEventListener('click', () => {
    runAction('Set brightness', async () => {
      const level = Math.max(0, Math.min(255, Math.trunc(Number($('#brightnessNumber').value) || 0)));
      await state.kb.setBrightness(level);
      const got = await state.kb.getBrightness();
      updateBrightnessUI(got);
      log(`Brightness set to ${got} / 255.`, 'ok');
    });
  });

  // Live colour / direct mode
  $('#liveColor').addEventListener('input', () => {
    $('#liveColorHex').value = $('#liveColor').value;
  });
  $('#liveColorHex').addEventListener('change', () => {
    try {
      const normalized = hexColor(parseColor($('#liveColorHex').value));
      $('#liveColorHex').value = normalized;
      $('#liveColor').value = normalized;
    } catch (_) {
      $('#liveColorHex').value = $('#liveColor').value;
    }
  });

  $('#startLiveBtn').addEventListener('click', async () => {
    if (state.busy) return;
    if (!state.kb) {
      log('Live: connect a keyboard first.', 'warn');
      return;
    }
    let rgb;
    try {
      rgb = parseColor($('#liveColor').value);
    } catch (err) {
      setStatus('#liveStatus', `Invalid colour: ${err.message}`, 'error');
      return;
    }
    const seconds = Number($('#liveSeconds').value);
    if (!Number.isFinite(seconds) || seconds <= 0) {
      setStatus('#liveStatus', 'Duration must be greater than zero.', 'error');
      return;
    }
    const controller = new AbortController();
    state.live = { controller };
    state.busy = true;
    updateControls();
    const statusEl = $('#liveStatus');
    const started = Date.now();
    setStatus(statusEl, `Streaming ${hexColor(rgb)} for ${seconds}s…`, 'busy');
    const timer = setInterval(() => {
      if (!state.live) return;
      const left = Math.max(0, seconds - (Date.now() - started) / 1000);
      setStatus(statusEl, `Streaming ${hexColor(rgb)}… ${left.toFixed(1)}s left`, 'busy');
    }, 100);
    try {
      await state.kb.live(rgb, seconds, { signal: controller.signal });
      if (controller.signal.aborted) {
        setStatus(statusEl, 'Stream stopped.');
        log('Live stream stopped.');
      } else {
        setStatus(statusEl, 'Finished. The keyboard reverts to its onboard profile.', 'ok');
        log(`Streamed ${hexColor(rgb)} for ${seconds}s (not persisted).`, 'ok');
      }
    } catch (err) {
      setStatus(statusEl, `Failed: ${err?.message || err}`, 'error');
      log(`Live stream failed: ${err?.message || err}`, 'error');
      console.error(err);
    } finally {
      clearInterval(timer);
      state.live = null;
      state.busy = false;
      updateControls();
    }
  });

  $('#stopLiveBtn').addEventListener('click', () => {
    if (!state.live) return;
    state.live.controller.abort();
    setStatus('#liveStatus', 'Stopping…', 'busy');
    log('Stop requested.');
  });

  // Source selection
  $('#sourceKind').addEventListener('change', () => {
    updateSourceGroups();
    refreshSourcePreview();
  });
  $('#presetSelect').addEventListener('change', refreshSourcePreview);
  $('#patternName').addEventListener('change', refreshSourcePreview);
  $('#patternColor').addEventListener('input', refreshSourcePreview);
  $('#patternFrames').addEventListener('input', refreshSourcePreview);
  $('#sourceFile').addEventListener('change', () => {
    state.sourceFileObj = $('#sourceFile').files[0] || null;
    refreshSourcePreview();
  });

  $('#targetProfile').addEventListener('change', () => {
    state.targetProfile = Number($('#targetProfile').value);
    $('#targetLabel').textContent = String(state.targetProfile);
    $('#uploadBtn').textContent = `Upload to profile ${state.targetProfile}`;
  });

  $('#previewTabs').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-preview]');
    if (!button) return;
    setPreviewMode(button.dataset.preview);
  });

  // Onboard profile actions
  $('#uploadBtn').addEventListener('click', () => {
    runAction('Upload', doUpload);
  });

  $('#readAllBtn').addEventListener('click', () => {
    runAction('Read all profiles', async () => {
      await readAllProfilesInternal({ logEach: true });
      log('Read all three stored profiles.', 'ok');
      if (state.previewMode === 'source') setPreviewMode('1');
    });
  });

  $('#readProfileBtn').addEventListener('click', () => {
    const profile = state.previewMode !== 'source'
      ? Number(state.previewMode)
      : state.targetProfile;
    runAction(`Read profile ${profile}`, async () => {
      const colors = unpack(await state.kb.readProfile(profile));
      state.profiles[profile] = colors;
      log(`Profile ${profile}: ${histogram(colors)}`);
      updateProfileSummary();
      setPreviewMode(String(profile));
    });
  });

  $('#downloadProfileBtn').addEventListener('click', () => {
    if (state.previewMode === 'source') return;
    const profile = Number(state.previewMode);
    const colors = state.profiles[profile];
    if (!colors) return;
    const blob = new Blob([`${JSON.stringify(colors, null, 2)}\n`], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `profile-${profile}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    log(`Downloaded profile-${profile}.json (${NLEDS} colours).`);
  });

  // Key-press layer
  $('#setKeypressColorBtn').addEventListener('click', () => {
    runAction('Set key-press layer', async () => {
      const rgb = parseColor($('#keypressColor').value);
      await writeKeypressColors(state.targetProfile, uniformColors(rgb), hexColor(rgb));
    });
  });

  $('#applyKeypressFileBtn').addEventListener('click', () => {
    const file = $('#keypressFile').files[0];
    if (!file) {
      setStatus('#keypressStatus', 'Choose a per-key JSON file first.', 'error');
      return;
    }
    runAction('Apply key-press JSON', async () => {
      let data;
      try {
        data = JSON.parse(await file.text());
      } catch (err) {
        throw new Error(`invalid JSON: ${err.message}`);
      }
      const colors = parseKeypressFile(data);
      await writeKeypressColors(state.targetProfile, colors, `file “${file.name}”`);
    });
  });

  $('#applyReactiveBtn').addEventListener('click', () => {
    runAction('Apply reactive setting', async () => {
      const profile = state.targetProfile;
      const enabled = $('#reactiveSelect').value === 'on';
      await state.kb.reactive(profile, enabled);
      log(`Profile ${profile} key-press effect: ${enabled ? 'on' : 'off'} (read back ok).`, 'ok');
      setStatus(
        '#keypressStatus',
        `Profile ${profile} reactive fade: ${enabled ? 'on' : 'off'} (verified).`,
        'ok',
      );
    });
  });

  $('#clearLogBtn').addEventListener('click', () => {
    $('#log').replaceChildren();
  });
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

async function init() {
  bindEvents();
  updateSourceGroups();
  $('#targetLabel').textContent = String(state.targetProfile);
  $('#uploadBtn').textContent = `Upload to profile ${state.targetProfile}`;
  for (const tab of $$('#previewTabs button')) {
    tab.setAttribute('aria-selected', tab.classList.contains('active') ? 'true' : 'false');
  }
  updateConnectionUI();
  updateControls();
  log('Ready. Click “Connect keyboard” to grant WebHID access.');

  try {
    const [layout, keymap] = await Promise.all([
      fetchJson('../layout.json'),
      fetchJson('../keymap.json'),
    ]);
    state.layout = layout;
    state.keymap = keymap;
    buildKeyboard();
  } catch (err) {
    log(`Could not load layout.json/keymap.json: ${err.message}`, 'error');
    $('#previewLabel').textContent = 'Layout unavailable (serve the repository root over HTTP).';
  }

  await refreshSourcePreview();
  await initHid();
}

init();

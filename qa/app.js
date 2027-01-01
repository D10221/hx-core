// SPDX-License-Identifier: GPL-2.0-or-later

import { Keyboard } from '../public/src/protocol/index.js';
import {
  checkHidSupport,
  requestKeyboardDevice,
} from '../public/src/services/hid.js';
import { QA_CASES } from './cases.js';
import {
  createDefaultMatrix,
  formatDate,
  formatDeviceModelId,
  isKnownModelId,
  parseMatrix,
  serializeMatrix,
  updateMatrixRow,
} from './matrix.js';

/**
 * @typedef {object} RowRunState
 * @property {'idle' | 'running' | 'pass' | 'fail' | 'confirm'} phase
 * @property {string} detail
 */

const state = {
  /** @type {Keyboard | null} */
  kb: null,
  /** @type {HIDDevice | null} */
  device: null,
  /** @type {import('./matrix.js').ModelId | null} */
  modelId: null,
  /** @type {string | null} */
  deviceLabel: null,
  /** @type {1 | 2 | 3} */
  testSlot: 3,
  /** @type {import('./matrix.js').ParsedMatrix} */
  matrix: createDefaultMatrix(QA_CASES),
  /** @type {FileSystemFileHandle | null} */
  matrixHandle: null,
  matrixName: 'Default (unsaved)',
  dirty: false,
  /** @type {string | null} */
  runningId: null,
  /** @type {AbortController | null} */
  abortController: null,
  /** @type {((device: HIDDevice | null) => void) | null} */
  manualConnectResolver: null,
  message: 'Open docs/qa-report.html and connect a keyboard to begin.',
  /** @type {Map<string, RowRunState>} */
  rowStates: new Map(),
};

/** @param {string} id */
function byId(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el;
}

const els = {
  btnConnect: /** @type {HTMLButtonElement} */ (byId('btn-connect')),
  selectSlot: /** @type {HTMLSelectElement} */ (byId('select-slot')),
  btnOpenMatrix: /** @type {HTMLButtonElement} */ (byId('btn-open-matrix')),
  btnSaveMatrix: /** @type {HTMLButtonElement} */ (byId('btn-save-matrix')),
  btnRunAuto: /** @type {HTMLButtonElement} */ (byId('btn-run-auto')),
  btnAbort: /** @type {HTMLButtonElement} */ (byId('btn-abort')),
  statusDevice: byId('status-device'),
  statusMatrix: byId('status-matrix'),
  tbody: byId('qa-tbody'),
  qaMessage: byId('qa-message'),
  modelHeaders: /** @type {NodeListOf<HTMLTableCellElement>} */ (
    document.querySelectorAll('[data-model-col]')
  ),
};

/**
 * @param {string} id
 * @returns {RowRunState}
 */
function getRowState(id) {
  return state.rowStates.get(id) ?? { phase: 'idle', detail: '' };
}

/**
 * @param {string} id
 * @param {RowRunState['phase']} phase
 * @param {string} detail
 */
function setRowState(id, phase, detail) {
  state.rowStates.set(id, { phase, detail });
}

/** @param {string} text */
function setMessage(text) {
  state.message = text;
  els.qaMessage.textContent = text;
}

/**
 * Open a Keyboard instance for `device`, closing any previous one.
 * @param {HIDDevice} device
 * @returns {Promise<Keyboard>}
 */
async function openKeyboard(device) {
  if (state.kb) {
    try {
      await state.kb.close();
    } catch {
      // ignore close errors during reconnect
    }
  }
  const kb = new Keyboard(device);
  await kb.open();
  state.device = device;
  state.kb = kb;
  return kb;
}

/**
 * Record a PASS/FAIL status for a row on the active model.
 * @param {string} id
 * @param {'PASS' | 'FAIL'} status
 * @param {string} [detail]
 */
function markRow(id, status, detail) {
  if (!state.modelId) {
    setMessage('Connect a keyboard first so results target the right model.');
    return;
  }
  const caseDef = QA_CASES.find(c => c.id === id);
  state.matrix = updateMatrixRow(state.matrix, {
    id,
    modelId: state.modelId,
    status,
    date: formatDate(),
    flow: caseDef?.flow,
  });
  state.dirty = true;
  if (detail !== undefined) {
    setRowState(id, status === 'PASS' ? 'pass' : 'fail', detail);
  } else {
    const prev = getRowState(id);
    setRowState(
      id,
      status === 'PASS' ? 'pass' : 'fail',
      prev.detail || `Marked ${status} (${formatDate()})`,
    );
  }
  render();
}

/**
 * @param {string} value
 * @returns {string}
 */
function cellClass(value) {
  if (value.startsWith('PASS')) return 'cell-pass';
  if (value.startsWith('FAIL')) return 'cell-fail';
  return '';
}

function renderStatus() {
  els.statusDevice.textContent = '';
  els.statusDevice.append('Device: ');
  const devStrong = document.createElement('strong');
  devStrong.textContent = state.deviceLabel ?? 'Not connected';
  els.statusDevice.append(devStrong);

  els.statusMatrix.textContent = '';
  els.statusMatrix.append('Matrix: ');
  const matStrong = document.createElement('strong');
  matStrong.textContent = state.dirty
    ? `${state.matrixName} *`
    : state.matrixName;
  els.statusMatrix.append(matStrong);
  els.statusMatrix.classList.toggle('is-dirty', state.dirty);

  for (const th of els.modelHeaders) {
    const colId = th.getAttribute('data-model-col');
    th.classList.toggle('is-active-model', colId === state.modelId);
  }

  const busy = state.runningId !== null;
  const awaitingManualConnect = state.manualConnectResolver !== null;
  const connected = state.kb !== null && state.modelId !== null;
  els.btnConnect.disabled = busy && !awaitingManualConnect;
  els.selectSlot.disabled = busy;
  els.btnOpenMatrix.disabled = busy;
  els.btnSaveMatrix.disabled = busy;
  els.btnRunAuto.disabled = busy || !connected;
  els.btnAbort.hidden = !busy;
  els.qaMessage.textContent = state.message;
}

function renderTable() {
  const busy = state.runningId !== null;
  const connected = state.kb !== null && state.modelId !== null;
  const rowById = new Map(state.matrix.rows.map(r => [r.id, r]));

  els.tbody.textContent = '';
  for (const caseDef of QA_CASES) {
    const row = rowById.get(caseDef.id) ?? {
      id: caseDef.id,
      flow: caseDef.flow,
      models: { '0951:16e6': '—', '03f0:098f': '—' },
      notes: '',
    };
    const runState = getRowState(caseDef.id);
    const tr = document.createElement('tr');

    // Flow column
    const tdFlow = document.createElement('td');
    const title = document.createElement('div');
    title.className = 'flow-title';
    title.textContent = caseDef.flow;
    const desc = document.createElement('div');
    desc.className = 'flow-desc';
    desc.textContent = caseDef.description;
    tdFlow.append(title, desc);

    if (runState.detail) {
      const detail = document.createElement('div');
      detail.className = 'flow-detail';
      if (runState.phase === 'fail') detail.classList.add('is-error');
      if (runState.phase === 'confirm') detail.classList.add('is-confirm');
      detail.textContent = runState.detail;
      tdFlow.append(detail);
    }
    tr.append(tdFlow);

    // Mode column
    const tdMode = document.createElement('td');
    const badge = document.createElement('span');
    badge.className = `mode-badge ${caseDef.mode === 'auto' ? 'is-auto' : 'is-visual'}`;
    badge.textContent = caseDef.mode.toUpperCase();
    tdMode.append(badge);
    tr.append(tdMode);

    // Model columns
    for (const modelId of /** @type {const} */ (['0951:16e6', '03f0:098f'])) {
      const tdModel = document.createElement('td');
      tdModel.className = 'col-model';
      if (state.modelId === modelId) tdModel.classList.add('is-active-model');
      const val = row.models[modelId] || '—';
      tdModel.textContent = val;
      const cls = cellClass(val);
      if (cls) tdModel.classList.add(cls);
      tr.append(tdModel);
    }

    // Actions column
    const tdActions = document.createElement('td');
    const actionsWrap = document.createElement('div');
    actionsWrap.className = 'row-actions';

    const btnRun = document.createElement('button');
    btnRun.type = 'button';
    btnRun.className = 'btn btn-sm';
    btnRun.textContent = state.runningId === caseDef.id ? 'Running...' : 'Run';
    btnRun.disabled = busy || !connected;
    btnRun.addEventListener('click', () => {
      void runCase(caseDef.id);
    });

    const btnPass = document.createElement('button');
    btnPass.type = 'button';
    btnPass.className =
      runState.phase === 'confirm' ? 'btn btn-sm btn-accent' : 'btn btn-sm';
    btnPass.textContent = 'Pass';
    btnPass.disabled = busy || !connected;
    btnPass.addEventListener('click', () => {
      markRow(caseDef.id, 'PASS');
      setMessage(`Marked ${caseDef.id} PASS for ${state.modelId}.`);
    });

    const btnFail = document.createElement('button');
    btnFail.type = 'button';
    btnFail.className =
      runState.phase === 'confirm' ? 'btn btn-sm btn-danger' : 'btn btn-sm';
    btnFail.textContent = 'Fail';
    btnFail.disabled = busy || !connected;
    btnFail.addEventListener('click', () => {
      markRow(caseDef.id, 'FAIL');
      setMessage(`Marked ${caseDef.id} FAIL for ${state.modelId}.`);
    });

    actionsWrap.append(btnRun, btnPass, btnFail);
    tdActions.append(actionsWrap);
    tr.append(tdActions);

    // Notes column
    const tdNotes = document.createElement('td');
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'notes-input';
    input.placeholder = 'Optional notes...';
    input.value = row.notes;
    input.disabled = busy;
    input.addEventListener('change', () => {
      state.matrix = updateMatrixRow(state.matrix, {
        id: caseDef.id,
        notes: input.value,
        flow: caseDef.flow,
      });
      state.dirty = true;
      renderStatus();
    });
    tdNotes.append(input);
    tr.append(tdNotes);

    els.tbody.append(tr);
  }
}

function render() {
  renderStatus();
  renderTable();
}

async function connectKeyboard() {
  const support = checkHidSupport();
  if (!support.supported) {
    setMessage(support.reason ?? 'WebHID is not available.');
    renderStatus();
    return;
  }

  try {
    setMessage('Select a HyperX Alloy Origins Core keyboard...');
    const device = await requestKeyboardDevice();
    if (!device) {
      setMessage('Connection cancelled.');
      renderStatus();
      return;
    }

    if (state.manualConnectResolver) {
      const resolve = state.manualConnectResolver;
      state.manualConnectResolver = null;
      resolve(device);
      renderStatus();
      return;
    }

    const rawId = formatDeviceModelId(device.vendorId, device.productId);
    if (!isKnownModelId(rawId)) {
      setMessage(`Unsupported device ID: ${rawId}`);
      renderStatus();
      return;
    }

    const kb = await openKeyboard(device);
    const info = await kb.info();
    state.modelId = rawId;
    state.deviceLabel = `${rawId} · ${info.name} (fw ${info.firmware})`;
    setMessage(`Connected to ${state.deviceLabel}.`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    setMessage(`Connect failed: ${msg}`);
  }
  render();
}

async function openMatrixFile() {
  const picker = window.showOpenFilePicker;
  if (typeof picker !== 'function') {
    setMessage(
      'File System Access API is unavailable. Use Chrome, Edge, or Brave.',
    );
    renderStatus();
    return;
  }
  try {
    const [handle] = await picker({
      multiple: false,
      types: [
        {
          description: 'HTML Matrix',
          accept: { 'text/html': ['.html'] },
        },
      ],
    });
    if (!handle) return;
    const file = await handle.getFile();
    const text = await file.text();
    state.matrix = parseMatrix(text);
    state.matrixHandle = handle;
    state.matrixName = handle.name;
    state.dirty = false;
    setMessage(`Loaded ${handle.name} (${state.matrix.rows.length} rows).`);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return;
    const msg = err instanceof Error ? err.message : String(err);
    setMessage(`Failed to open matrix: ${msg}`);
  }
  render();
}

async function saveMatrixFile() {
  const markdown = serializeMatrix(state.matrix);
  try {
    let handle = state.matrixHandle;
    if (!handle) {
      const picker = window.showSaveFilePicker;
      if (typeof picker !== 'function') {
        setMessage('File System Access API is unavailable in this browser.');
        renderStatus();
        return;
      }
      handle = await picker({
        suggestedName: 'qa-report.html',
        types: [
          {
            description: 'HTML Matrix',
            accept: { 'text/html': ['.html'] },
          },
        ],
      });
      state.matrixHandle = handle;
      state.matrixName = handle.name;
    }

    const writable = await handle.createWritable();
    await writable.write(markdown);
    await writable.close();
    state.dirty = false;
    setMessage(`Saved ${handle.name}.`);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return;
    const msg = err instanceof Error ? err.message : String(err);
    setMessage(`Save failed: ${msg}`);
  }
  render();
}

/**
 * Run a single QA case by ID.
 * @param {string} id
 */
async function runCase(id) {
  const caseDef = QA_CASES.find(c => c.id === id);
  if (!caseDef || !state.kb || !state.device || !state.modelId) return;

  const controller = new AbortController();
  state.abortController = controller;
  state.runningId = id;
  setRowState(id, 'running', 'Running...');
  setMessage(`Running ${caseDef.id}...`);
  render();

  try {
    const result = await caseDef.run({
      kb: state.kb,
      device: state.device,
      modelId: state.modelId,
      testSlot: state.testSlot,
      signal: controller.signal,
      log: msg => {
        setRowState(id, 'running', msg);
        setMessage(msg);
        renderTable();
      },
      reopenKeyboard: async dev => {
        const kb = await openKeyboard(dev);
        const info = await kb.info();
        state.deviceLabel = `${state.modelId} · ${info.name} (fw ${info.firmware})`;
        return kb;
      },
      waitForManualConnect: () =>
        new Promise(resolve => {
          state.manualConnectResolver = resolve;
          renderStatus();
        }),
    });

    if (result.outcome === 'CONFIRM') {
      setRowState(id, 'confirm', result.detail);
      setMessage(result.detail);
    } else {
      markRow(id, result.outcome, result.detail);
      setMessage(`${caseDef.id}: ${result.outcome} — ${result.detail}`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    markRow(id, 'FAIL', msg);
    setMessage(`${caseDef.id}: FAIL — ${msg}`);
  } finally {
    if (state.manualConnectResolver) {
      const resolve = state.manualConnectResolver;
      state.manualConnectResolver = null;
      resolve(null);
    }
    state.runningId = null;
    state.abortController = null;
    render();
  }
}

async function runAutoBatch() {
  if (!state.kb || !state.modelId) return;
  for (const caseDef of QA_CASES) {
    if (!caseDef.includeInBatchAuto) continue;
    await runCase(caseDef.id);
    if (!state.kb) break;
  }
  setMessage('Auto tests finished.');
  render();
}

els.btnConnect.addEventListener('click', () => {
  void connectKeyboard();
});

els.selectSlot.addEventListener('change', () => {
  const val = Number.parseInt(els.selectSlot.value, 10);
  state.testSlot = val === 1 || val === 2 || val === 3 ? val : 3;
  setMessage(`Test slot set to P0${state.testSlot}.`);
  renderStatus();
});

els.btnOpenMatrix.addEventListener('click', () => {
  void openMatrixFile();
});

els.btnSaveMatrix.addEventListener('click', () => {
  void saveMatrixFile();
});

els.btnRunAuto.addEventListener('click', () => {
  void runAutoBatch();
});

els.btnAbort.addEventListener('click', () => {
  state.abortController?.abort();
  setMessage('Stopping current test...');
  renderStatus();
});

window.addEventListener('beforeunload', event => {
  if (!state.dirty) return;
  event.preventDefault();
  event.returnValue = '';
});

render();

// SPDX-License-Identifier: GPL-2.0-or-later

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import {
  createDefaultMatrix,
  formatDeviceModelId,
  formatModelCell,
  parseMatrix,
  serializeMatrix,
  updateMatrixRow,
} from '../qa/matrix.js';

const SAMPLE_HTML = serializeMatrix({
  title: 'Hardware Verification Matrix',
  rows: [
    {
      id: 'connect-info',
      flow: 'Connect & read device info / active slot',
      models: { '0951:16e6': '—', '03f0:098f': 'PASS (2026-12-30)' },
      notes: 'Existing note',
    },
    {
      id: 'brightness',
      flow: 'Brightness read & write',
      models: { '0951:16e6': '—', '03f0:098f': '—' },
      notes: '',
    },
  ],
});

test('parseMatrix and serializeMatrix round-trip HTML rows, entities, and notes', () => {
  const parsed = parseMatrix(SAMPLE_HTML);
  assert.equal(parsed.title, 'Hardware Verification Matrix');
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].id, 'connect-info');
  assert.equal(parsed.rows[0].flow, 'Connect & read device info / active slot');
  assert.equal(parsed.rows[0].models['0951:16e6'], '—');
  assert.equal(parsed.rows[0].models['03f0:098f'], 'PASS (2026-12-30)');
  assert.equal(parsed.rows[0].notes, 'Existing note');

  const out = serializeMatrix(parsed);
  assert.equal(out, SAMPLE_HTML);
  assert.ok(!out.includes('<script'));
});

test('updateMatrixRow updates only the targeted model column', () => {
  const parsed = parseMatrix(SAMPLE_HTML);
  const updated = updateMatrixRow(parsed, {
    id: 'connect-info',
    modelId: '0951:16e6',
    status: 'PASS',
    date: '2027-01-01',
  });

  // Original is untouched
  assert.equal(parsed.rows[0].models['0951:16e6'], '—');

  // Targeted model updated, other model & notes preserved
  assert.equal(updated.rows[0].models['0951:16e6'], 'PASS (2027-01-01)');
  assert.equal(updated.rows[0].models['03f0:098f'], 'PASS (2026-12-30)');
  assert.equal(updated.rows[0].notes, 'Existing note');

  const updatedHp = updateMatrixRow(updated, {
    id: 'brightness',
    modelId: '03f0:098f',
    status: 'FAIL',
    date: '2027-01-02',
    notes: 'Readback mismatch <check>',
  });
  const html = serializeMatrix(updatedHp);
  assert.ok(html.includes('status-pass'));
  assert.ok(html.includes('status-fail'));
  assert.ok(html.includes('Readback mismatch &lt;check&gt;'));

  const reparsed = parseMatrix(html);
  assert.equal(reparsed.rows[1].models['0951:16e6'], '—');
  assert.equal(reparsed.rows[1].models['03f0:098f'], 'FAIL (2027-01-02)');
  assert.equal(reparsed.rows[1].notes, 'Readback mismatch <check>');
});

test('updateMatrixRow appends missing row gracefully', () => {
  const parsed = parseMatrix(SAMPLE_HTML);
  const updated = updateMatrixRow(parsed, {
    id: 'custom-case',
    flow: 'Custom flow',
    modelId: '0951:16e6',
    status: 'PASS',
    date: '2027-01-01',
  });
  assert.equal(updated.rows.length, 3);
  assert.deepEqual(updated.rows[2], {
    id: 'custom-case',
    flow: 'Custom flow',
    models: { '0951:16e6': 'PASS (2027-01-01)', '03f0:098f': '—' },
    notes: '',
  });
});

test('parseMatrix throws when no table exists', () => {
  assert.throws(
    () => parseMatrix('<html><body><h1>No table</h1></body></html>'),
    /Could not find verification matrix table/,
  );
});

test('format helpers produce expected strings', () => {
  assert.equal(formatDeviceModelId(0x0951, 0x16e6), '0951:16e6');
  assert.equal(formatDeviceModelId(0x03f0, 0x098f), '03f0:098f');
  assert.equal(formatModelCell('PASS', '2027-01-01'), 'PASS (2027-01-01)');
  assert.equal(formatModelCell('FAIL', '2027-01-01'), 'FAIL (2027-01-01)');
  assert.equal(formatModelCell('UNVERIFIED', '2027-01-01'), '—');
  assert.equal(
    createDefaultMatrix([{ id: 'a', flow: 'Flow A' }]).rows.length,
    1,
  );
});

test('real docs/qa-report.html parses and round-trips cleanly', async () => {
  const content = await fs.readFile(
    new URL('../docs/qa-report.html', import.meta.url),
    'utf8',
  );
  const parsed = parseMatrix(content);
  assert.equal(parsed.rows.length, 7);
  assert.equal(serializeMatrix(parsed), content);
});

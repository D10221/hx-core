// SPDX-License-Identifier: GPL-2.0-or-later

/**
 * Pure parser, updater, and serializer for docs/qa-report.html.
 * DOM-free so Node tests can import it directly.
 */

export const MODEL_IDS = /** @type {const} */ (['0951:16e6', '03f0:098f']);

/** @typedef {'0951:16e6' | '03f0:098f'} ModelId */
/** @typedef {'PASS' | 'FAIL' | 'UNVERIFIED'} VerificationStatus */

/**
 * @typedef {object} MatrixRow
 * @property {string} id
 * @property {string} flow
 * @property {Record<ModelId, string>} models
 * @property {string} notes
 */

/**
 * @typedef {object} ParsedMatrix
 * @property {string} title
 * @property {MatrixRow[]} rows
 */

export const DEFAULT_MATRIX_TITLE = 'Hardware Verification Matrix';

/**
 * Escape text for safe inclusion inside HTML elements and attributes.
 * @param {string} value
 * @returns {string}
 */
function escapeHtml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Unescape HTML entities back to plain text.
 * @param {string} value
 * @returns {string}
 */
function unescapeHtml(value) {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');
}

/**
 * Format today's local date as YYYY-MM-DD.
 * @param {Date} [now]
 * @returns {string}
 */
export function formatDate(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Format a model cell value from a status and date.
 * @param {VerificationStatus} status
 * @param {string} [date]
 * @returns {string}
 */
export function formatModelCell(status, date = formatDate()) {
  if (status === 'PASS') return `PASS (${date})`;
  if (status === 'FAIL') return `FAIL (${date})`;
  return '—';
}

/**
 * Format a VID:PID pair as lowercase 4-hex-digit string (e.g. `0951:16e6`).
 * @param {number} vendorId
 * @param {number} productId
 * @returns {string}
 */
export function formatDeviceModelId(vendorId, productId) {
  const v = vendorId.toString(16).padStart(4, '0').toLowerCase();
  const p = productId.toString(16).padStart(4, '0').toLowerCase();
  return `${v}:${p}`;
}

/**
 * Check whether a model ID is one of the two supported hardware revisions.
 * @param {string | null | undefined} value
 * @returns {value is ModelId}
 */
export function isKnownModelId(value) {
  return value === '0951:16e6' || value === '03f0:098f';
}

/**
 * Return a CSS class for a model status cell.
 * @param {string} value
 * @returns {string}
 */
function statusClass(value) {
  if (value.startsWith('PASS')) return 'status-pass';
  if (value.startsWith('FAIL')) return 'status-fail';
  return 'status-unverified';
}

/**
 * Parse a single `<td ...>...</td>` value by `data-col` name.
 * @param {string} rowHtml
 * @param {string} col
 * @returns {string | null}
 */
function readCell(rowHtml, col) {
  const escaped = col.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `<td[^>]*data-col="${escaped}"[^>]*>([\\s\\S]*?)<\\/td>`,
    'i',
  );
  const match = re.exec(rowHtml);
  if (!match) return null;
  return unescapeHtml(match[1].replace(/<[^>]+>/g, '').trim());
}

/**
 * Parse a plain HTML hardware verification matrix document.
 * @param {string} html
 * @returns {ParsedMatrix}
 */
export function parseMatrix(html) {
  const normalized = html.replaceAll('\r\n', '\n');
  const tbodyMatch = /<tbody[^>]*>([\s\S]*?)<\/tbody>/i.exec(normalized);
  if (!tbodyMatch) {
    throw new Error('Could not find verification matrix table in HTML');
  }

  const titleMatch = /<title>([\s\S]*?)<\/title>/i.exec(normalized);
  const title = titleMatch
    ? unescapeHtml(titleMatch[1].trim())
    : DEFAULT_MATRIX_TITLE;

  /** @type {MatrixRow[]} */
  const rows = [];
  const rowRe = /<tr[^>]*data-id="([^"]+)"[^>]*>([\s\S]*?)<\/tr>/gi;
  let match = rowRe.exec(tbodyMatch[1]);
  while (match !== null) {
    const id = unescapeHtml(match[1].trim());
    const rowHtml = match[2];
    if (id) {
      const flow = readCell(rowHtml, 'flow') ?? id;
      const m1 = readCell(rowHtml, '0951:16e6') ?? '—';
      const m2 = readCell(rowHtml, '03f0:098f') ?? '—';
      const notes = readCell(rowHtml, 'notes') ?? '';
      rows.push({
        id,
        flow,
        models: {
          '0951:16e6': m1 || '—',
          '03f0:098f': m2 || '—',
        },
        notes,
      });
    }
    match = rowRe.exec(tbodyMatch[1]);
  }

  if (rows.length === 0) {
    throw new Error('Could not find verification matrix rows in HTML');
  }

  return { title, rows };
}

/**
 * Return a new ParsedMatrix with one row updated.
 * Only the specified modelId column is changed; the other model is preserved.
 * @param {ParsedMatrix} matrix
 * @param {{
 *   id: string,
 *   modelId?: ModelId | null,
 *   status?: VerificationStatus,
 *   date?: string,
 *   notes?: string,
 *   flow?: string,
 * }} update
 * @returns {ParsedMatrix}
 */
export function updateMatrixRow(matrix, update) {
  const {
    id,
    modelId = null,
    status,
    date = formatDate(),
    notes,
    flow,
  } = update;
  let found = false;

  const rows = matrix.rows.map(row => {
    if (row.id !== id) return row;
    found = true;
    const nextModels = { ...row.models };
    if (modelId && status) {
      nextModels[modelId] = formatModelCell(status, date);
    }
    return {
      ...row,
      flow: flow ?? row.flow,
      models: nextModels,
      notes: notes !== undefined ? notes : row.notes,
    };
  });

  if (!found) {
    /** @type {Record<ModelId, string>} */
    const models = { '0951:16e6': '—', '03f0:098f': '—' };
    if (modelId && status) {
      models[modelId] = formatModelCell(status, date);
    }
    rows.push({
      id,
      flow: flow ?? id,
      models,
      notes: notes ?? '',
    });
  }

  return {
    ...matrix,
    rows,
  };
}

/**
 * Serialize a ParsedMatrix to a self-contained, portable plain HTML file.
 * @param {ParsedMatrix} matrix
 * @returns {string}
 */
export function serializeMatrix(matrix) {
  const title = escapeHtml(matrix.title || DEFAULT_MATRIX_TITLE);
  const rowsHtml = matrix.rows
    .map(row => {
      const m1 = row.models['0951:16e6'] || '—';
      const m2 = row.models['03f0:098f'] || '—';
      return [
        `      <tr data-id="${escapeHtml(row.id)}">`,
        `        <td data-col="id"><code>${escapeHtml(row.id)}</code></td>`,
        `        <td data-col="flow">${escapeHtml(row.flow)}</td>`,
        `        <td data-col="0951:16e6" class="status ${statusClass(m1)}">${escapeHtml(m1)}</td>`,
        `        <td data-col="03f0:098f" class="status ${statusClass(m2)}">${escapeHtml(m2)}</td>`,
        `        <td data-col="notes">${escapeHtml(row.notes)}</td>`,
        '      </tr>',
      ].join('\n');
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <style>
    :root {
      color-scheme: dark light;
      font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    }
    body {
      margin: 2rem auto;
      max-width: 980px;
      padding: 0 1rem;
      line-height: 1.45;
      color: #e6eceb;
      background: #0b0d0e;
    }
    @media (prefers-color-scheme: light) {
      body { color: #151817; background: #f3f5f2; }
      table { background: #ffffff; border-color: #bdc2bc; }
      th, td { border-color: #dce0db; }
      thead th { background: #e6e8e6; color: #4e5552; }
      .status-pass { color: #3d7a00; }
      .status-fail { color: #c62828; }
      .status-unverified { color: #6b7280; }
      code { background: #e6e8e6; }
    }
    h1 { font-size: 1.4rem; margin: 0 0 0.5rem; }
    p, ul { margin: 0.4rem 0; }
    ul { padding-left: 1.25rem; }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.9em;
      background: #161b1e;
      padding: 0.1rem 0.3rem;
      border-radius: 3px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 1.25rem;
      background: #121618;
      border: 1px solid #252d31;
    }
    th, td {
      padding: 0.65rem 0.75rem;
      border: 1px solid #252d31;
      text-align: left;
      vertical-align: top;
    }
    thead th {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.75rem;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #859196;
      background: #080a0b;
    }
    .status {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.85rem;
      text-align: center;
      white-space: nowrap;
    }
    .status-pass { color: #a3f02e; font-weight: 600; }
    .status-fail { color: #f05252; font-weight: 600; }
    .status-unverified { color: #859196; }
  </style>
</head>
<body>
  <h1>${title}</h1>
  <p>Manual verification status against physical <strong>HyperX Alloy Origins Core (TKL)</strong> hardware.</p>
  <p><strong>When to re-check:</strong></p>
  <ul>
    <li>After changes to <code>public/src/protocol/</code> or HID/device flows (re-check the affected rows).</li>
    <li>Before cutting a release (full pass on both revisions).</li>
  </ul>
  <p>Status values: <code>—</code> (unverified), <code>PASS (YYYY-MM-DD)</code>, <code>FAIL (YYYY-MM-DD)</code>.</p>
  <table>
    <thead>
      <tr>
        <th>ID</th>
        <th>Flow</th>
        <th><code>0951:16e6</code> (Kingston)</th>
        <th><code>03f0:098f</code> (HP)</th>
        <th>Notes</th>
      </tr>
    </thead>
    <tbody>
${rowsHtml}
    </tbody>
  </table>
</body>
</html>
`;
}

/**
 * Build a blank default matrix seeded with the given case definitions.
 * @param {Array<{ id: string, flow: string }>} cases
 * @returns {ParsedMatrix}
 */
export function createDefaultMatrix(cases) {
  return {
    title: DEFAULT_MATRIX_TITLE,
    rows: cases.map(c => ({
      id: c.id,
      flow: c.flow,
      models: { '0951:16e6': '—', '03f0:098f': '—' },
      notes: '',
    })),
  };
}

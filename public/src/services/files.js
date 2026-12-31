// SPDX-License-Identifier: GPL-2.0-or-later
// File System Access API only (Chromium). No IndexedDB, no bundled presets.

import { parseKeypressFile, parsePreset } from '../protocol/index.js';

/** @type {FilePickerAcceptType[]} */
const JSON_FILE_TYPES = [
  {
    description: 'JSON files',
    accept: { 'application/json': ['.json'] },
  },
];

/**
 * Check whether the File System Access API is available in this window.
 * @returns {boolean}
 */
export function isFsAccessSupported() {
  return (
    typeof window !== 'undefined' &&
    typeof window.showOpenFilePicker === 'function' &&
    typeof window.showSaveFilePicker === 'function' &&
    typeof window.showDirectoryPicker === 'function'
  );
}

/**
 * Return true if an error was caused by the user cancelling a picker.
 * @param {unknown} err
 * @returns {boolean}
 */
export function isAbortError(err) {
  return err instanceof DOMException && err.name === 'AbortError';
}

/**
 * Open a single `.json` file handle via File System Access API.
 * @returns {Promise<FileSystemFileHandle | null>}
 */
export async function pickJsonFile() {
  if (!window.showOpenFilePicker) {
    throw new Error('File System Access API is not supported in this browser');
  }
  const [handle] = await window.showOpenFilePicker({
    multiple: false,
    excludeAcceptAllOption: false,
    types: JSON_FILE_TYPES,
  });
  return handle ?? null;
}

/**
 * Open a local directory handle with read/write permission.
 * @returns {Promise<FileSystemDirectoryHandle | null>}
 */
export async function pickFolder() {
  if (!window.showDirectoryPicker) {
    throw new Error('File System Access API is not supported in this browser');
  }
  return window.showDirectoryPicker({ mode: 'readwrite' });
}

/**
 * List `.json` files inside a linked directory, sorted alphabetically.
 * @param {FileSystemDirectoryHandle} dirHandle
 * @returns {Promise<import('../types/domain.js').FolderFileEntry[]>}
 */
export async function listFolderJsonFiles(dirHandle) {
  /** @type {import('../types/domain.js').FolderFileEntry[]} */
  const entries = [];
  for await (const [name, handle] of dirHandle.entries()) {
    if (handle.kind === 'file' && name.toLowerCase().endsWith('.json')) {
      entries.push({
        name,
        handle: /** @type {FileSystemFileHandle} */ (handle),
      });
    }
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  return entries;
}

/**
 * Read and parse JSON from a FileSystemFileHandle.
 * @param {FileSystemFileHandle} fileHandle
 * @returns {Promise<unknown>}
 */
export async function readJsonFromHandle(fileHandle) {
  const file = await fileHandle.getFile();
  const text = await file.text();
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(
      `Invalid JSON in ${file.name}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/**
 * Read and validate a preset / frame source JSON file from a handle.
 * @param {FileSystemFileHandle} fileHandle
 * @returns {Promise<import('../types/domain.js').ParsedPreset & { fileName: string }>}
 */
export async function loadPresetFromHandle(fileHandle) {
  const data = await readJsonFromHandle(fileHandle);
  const parsed = parsePreset(data);
  return { ...parsed, fileName: fileHandle.name };
}

/**
 * Read and validate a per-key key-press layer from a JSON file handle.
 * @param {FileSystemFileHandle} fileHandle
 * @returns {Promise<{ colors: import('../types/domain.js').Frame, fileName: string }>}
 */
export async function loadKeypressFromHandle(fileHandle) {
  const data = await readJsonFromHandle(fileHandle);
  return { colors: parseKeypressFile(data), fileName: fileHandle.name };
}

/**
 * Write JSON content (pre-formatted string or object) directly back to an
 * existing FileSystemFileHandle.
 * @param {FileSystemFileHandle} fileHandle
 * @param {unknown} data
 */
export async function writeJsonToHandle(fileHandle, data) {
  const writable = await fileHandle.createWritable();
  const text =
    typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`;
  await writable.write(text);
  await writable.close();
}

/**
 * Prompt the user to choose a destination file and write JSON data.
 * @param {string} suggestedName
 * @param {unknown} data
 * @returns {Promise<FileSystemFileHandle>}
 */
export async function saveJsonAs(suggestedName, data) {
  if (!window.showSaveFilePicker) {
    throw new Error('File System Access API is not supported in this browser');
  }
  const handle = await window.showSaveFilePicker({
    suggestedName,
    types: JSON_FILE_TYPES,
  });
  await writeJsonToHandle(handle, data);
  return handle;
}

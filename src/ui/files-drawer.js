// SPDX-License-Identifier: GPL-2.0-or-later

import { qs, setDisabled, setText } from './dom.js';

/**
 * Sliding right-hand Files Drawer (File System Access API only).
 * @param {ReturnType<typeof import('../state/store.js').createStore>} store
 * @param {ReturnType<typeof import('../services/controller.js').createController>} actions
 */
export function mountFilesDrawer(store, actions) {
  const drawer = qs('#filesDrawer');
  const backdrop = qs('#overlayBackdrop');
  const closeBtn = /** @type {HTMLButtonElement} */ (qs('#closeFilesBtn'));
  const openFolderBtn = /** @type {HTMLButtonElement} */ (qs('#openFolderBtn'));
  const openFileBtn = /** @type {HTMLButtonElement} */ (qs('#openFileBtn'));
  const folderLabel = qs('#folderLabel');
  const folderCount = qs('#folderCount');
  const folderList = qs('#folderList');
  const saveBtn = /** @type {HTMLButtonElement} */ (qs('#saveFileBtn'));
  const saveAsBtn = /** @type {HTMLButtonElement} */ (qs('#saveFileAsBtn'));

  closeBtn.addEventListener('click', () => actions.setFilesDrawerOpen(false));
  backdrop.addEventListener('click', () => actions.closeOverlays());
  openFolderBtn.addEventListener('click', () => {
    void actions.openFolder();
  });
  openFileBtn.addEventListener('click', () => {
    void actions.openFile();
  });
  saveBtn.addEventListener('click', () => {
    void actions.saveCurrentFile();
  });
  saveAsBtn.addEventListener('click', () => {
    void actions.saveFileAs();
  });

  /** @type {import('../types/domain.js').FolderFileEntry[] | null} */
  let lastEntries = null;
  /** @type {string | null} */
  let lastActiveFile = null;
  /** @type {boolean | null} */
  let lastSupported = null;

  return store.subscribe(
    state => {
      const open = state.filesDrawerOpen;
      drawer.classList.toggle('is-open', open);
      drawer.setAttribute('aria-hidden', open ? 'false' : 'true');
      backdrop.classList.toggle('is-open', open);

      const fsOk = state.files.supported;
      setDisabled(openFolderBtn, !fsOk);
      setDisabled(openFileBtn, !fsOk);
      setDisabled(
        saveBtn,
        !fsOk ||
          (!state.files.activeFileHandle &&
            !state.source.frames.length &&
            !state.profiles[state.selectedProfile]),
      );
      setDisabled(
        saveAsBtn,
        !fsOk ||
          (!state.source.frames.length &&
            !state.profiles[state.selectedProfile]),
      );

      setText(folderLabel, state.files.folderName || 'NO FOLDER LINKED');
      setText(folderCount, String(state.files.entries.length).padStart(2, '0'));

      if (
        state.files.entries !== lastEntries ||
        state.files.activeFileName !== lastActiveFile ||
        fsOk !== lastSupported
      ) {
        lastEntries = state.files.entries;
        lastActiveFile = state.files.activeFileName;
        lastSupported = fsOk;
        folderList.replaceChildren();

        if (!fsOk) {
          const li = document.createElement('li');
          li.className = 'drawer-empty';
          li.textContent =
            'File System Access API is unavailable in this browser. Open in desktop Chrome or Edge over localhost or HTTPS.';
          folderList.appendChild(li);
        } else if (!state.files.folderName) {
          const li = document.createElement('li');
          li.className = 'drawer-empty';
          li.textContent =
            'Open a local folder to browse and overwrite JSON files directly on disk.';
          folderList.appendChild(li);
        } else if (!state.files.entries.length) {
          const li = document.createElement('li');
          li.className = 'drawer-empty';
          li.textContent =
            'No .json files found in this folder yet. Use SAVE AS… to create one.';
          folderList.appendChild(li);
        } else {
          for (const entry of state.files.entries) {
            const li = document.createElement('li');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'drawer-item';
            btn.textContent = entry.name;
            btn.setAttribute(
              'aria-current',
              entry.name === state.files.activeFileName ? 'true' : 'false',
            );
            btn.addEventListener('click', () => {
              void actions.openFileHandle(entry.handle);
            });
            li.appendChild(btn);
            folderList.appendChild(li);
          }
        }
      }
    },
    { immediate: true },
  );
}

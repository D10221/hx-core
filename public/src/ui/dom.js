// SPDX-License-Identifier: GPL-2.0-or-later

/**
 * Query a required element by selector.
 * @template {Element} T
 * @param {string} selector
 * @param {ParentNode} [root]
 * @returns {T}
 */
export function qs(selector, root = document) {
  const el = root.querySelector(selector);
  if (!el) throw new Error(`Missing element: ${selector}`);
  return /** @type {T} */ (el);
}

/**
 * Query all matching elements as an array.
 * @template {Element} T
 * @param {string} selector
 * @param {ParentNode} [root]
 * @returns {T[]}
 */
export function qsa(selector, root = document) {
  return /** @type {T[]} */ ([...root.querySelectorAll(selector)]);
}

/**
 * Update textContent only when changed.
 * @param {Element} el
 * @param {string} text
 */
export function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

/**
 * Toggle `.hidden` class.
 * @param {Element} el
 * @param {boolean} hidden
 */
export function setHidden(el, hidden) {
  el.classList.toggle('hidden', hidden);
}

/**
 * Set disabled state on a form control.
 * @param {HTMLButtonElement | HTMLInputElement | HTMLSelectElement} el
 * @param {boolean} disabled
 */
export function setDisabled(el, disabled) {
  if (el.disabled !== disabled) el.disabled = disabled;
}

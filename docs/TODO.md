# TODO

## File Safety

- [ ] Surface unsaved changes (`files.dirty`) in the UI
- [ ] Unsaved-changes guard (`beforeunload` and prompt before overwriting via open/pattern change)
- [ ] Refresh linked folder listing when files change on disk
- [ ] Create new / blank profile action
- [ ] Graceful handling for read-only or revoked file handles

## Editor

- [ ] Redo support (`Ctrl+Shift+Z` / `Ctrl+Y`) and visible undo/redo triggers
- [ ] Quick edit actions (clear / fill all keys, copy/paste between base and key-press layers, region select)
- [ ] Multi-frame editing (avoid collapsing multi-frame presets to `frames[0]` on paint)
- [ ] Animation play/pause and frame step controls

## UI / UX

- [ ] Keyboard shortcuts
- [ ] Internationalisation (keep fixed-band slot widths / status bar truncation free of layout shift)
- [ ] Hints in UI
- [ ] Share presets via URI (decide compression / single-frame limit for URL length)
- [ ] Improve UI for small screens
- [ ] Help & usage (include Chromium requirement and Linux `hidraw` udev setup)

## Accessibility

- [ ] Keyboard-operable 87-key stage (focusable/paintable keys instead of pointer-only `role="img"`)
- [ ] Focus trapping and focus restoration for `FILES` and `OPTIONS` drawers

## Hardware & Reliability

- [x] Complete initial pass of [`qa-report.html`](qa-report.html) on `0951:16e6` and `03f0:098f` using `npm run qa` (`/qa/`) — see [`qa.md`](qa.md)
- [ ] Document/support multi-slot folder backup convention (`P01`–`P03`)

## Features

- [ ] MCP (define transport: Node `hidraw`/`node-hid` reusing `src/protocol/` vs browser relay)

- [x] Service worker for offline PWA caching

- [ ] Expand `breathe` and `gradient` pattern parameters (keep `generatePattern` pure in `public/src/protocol/preset.js`, stay within the fixed-height `PATTERN` deck without layout shift):
  - `breathe`: start/end color (or min/max brightness) and a small fixed set of easing presets (`sine`, `triangle`, `ease-in-out`) instead of a freeform curve editor
  - `gradient`: two-stop color pair (`colorA` → `colorB`), direction (`left-to-right`, `right-to-left`, `radial` using physical TKL coordinates from `tkl-layout.js` instead of LED index), and seamless loop wrap (`ping-pong` / `mirror` vs `sawtooth`)
  - Frame count clamped to `1–255`; non-goals: custom Bezier/spline curve editor or multi-stop (>2) gradients

## Repo Hygiene

- [x] CI workflow running `npm test`, `npm run typecheck`, and `npm run lint`
- [x] Update `ARCHITECTURE.md` to match current editor, swatch palette, undo, and live preview

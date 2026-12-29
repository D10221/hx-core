# `hxoctkl-web` Refactor & Architecture Plan (Final)

## Locked Decisions

- **Runtime & build**: Zero runtime dependencies, no bundler, static ES modules served over HTTPS / `http://localhost`.
- **Types**: Strict JSDoc + `tsconfig.json` (`checkJs: true`, `strict: true`, `noEmit: true`) + local `.d.ts` files (`domain.d.ts`, `webhid.d.ts`, `fs-access.d.ts`).
- **File management**: **File System Access API only** (`showOpenFilePicker`, `showSaveFilePicker`, `showDirectoryPicker`, `createWritable()`). No IndexedDB, no shipped presets/themes.
- **Keyboard preview**: 87 active keys (excluding the 7 `DEAD_LEDS`). Bundle minimal 87-key TKL geometry only (no presets/colors) so the hardware renders accurately; keep an 87-slot matrix fallback if geometry isn't loaded yet.
- **Scope (v1)**: Viewer & uploader (clean separation so per-key interactive editing can drop in later).
- **UI & Design System**: Locked to the Stitch **HX-CORE** design ([Open in Stitch Canvas](https://stitch.google.com/projects/30050472277192729), `projects/30050472277192729`, `DESIGN.md`) — fixed 5-band non-shifting cockpit, cool matte dark/light themes, **tactical acid-lime accent** (`#A3F02E` dark / `#3D7A00` light), red reserved strictly for errors (`#F05252` / `#C62828`), zero status dots, single profile switcher (`01 | 02 | 03` with inverse fill + underline), sliding `FILES` drawer, anchored `OPTIONS` popover, single-line LCD readout bar, DevTools `console` for all technical telemetry (no on-screen activity log).

---

## Architecture

```mermaid
flowchart LR
  UI["UI Views (declarative render)"] -->|"action"| CTRL["Controller"]
  CTRL -->|"commands"| KB["Protocol Core (Keyboard)"]
  CTRL -->|"open / save / folder"| FS["FS Access Service"]
  CTRL -->|"setState(patch)"| STORE["Store (single source of truth)"]
  STORE -->|"subscribe(state)"| UI
  KB -->|"WebHID reports"| HID["HID Service"]
  CTRL -.->|"diagnostics"| CONSOLE["DevTools console"]
```

---

## Target File Layout

```text
hxoctkl-web/
├── index.html                  # Fixed 5-band cockpit shell + drawer/popover slots
├── package.json                # scripts: test (+ typecheck if tsc installed)
├── tsconfig.json               # checkJs: true, strict: true, noEmit: true
├── README.md                   # Standalone docs, WebHID + FS API usage, architecture
├── styles/
│   ├── tokens.css              # Dark & light semantic tokens (acid-lime, error red, typography)
│   └── app.css                 # Fixed 5-band cockpit, 87-key stage, drawer, popover, responsive
├── src/
│   ├── types/
│   │   ├── domain.d.ts         # RGB, Frame, Preset, ProfileSlot, FileEntry, AppState, TklKey
│   │   ├── webhid.d.ts         # Minimal ambient WebHID types
│   │   └── fs-access.d.ts      # Minimal ambient File System Access API types
│   ├── protocol/               # Pure ES modules, zero DOM, exact wire protocol preserved
│   │   ├── constants.js        # DEVICE_IDS, opcodes, sizes, DEAD_LEDS
│   │   ├── color.js            # parseColor, hexColor, normalizeColors, uniformColors, brightest, histogram
│   │   ├── codec.js            # pack, unpack, status, expectOk, bytesEqual, ProtocolError
│   │   ├── preset.js           # parseFrameColors, parsePreset, parseKeypressFile, generatePattern
│   │   ├── keyboard.js         # Transport-agnostic Keyboard class
│   │   └── index.js            # Public barrel export
│   ├── data/
│   │   └── tkl-layout.js       # 87-key TKL geometry only (or 87-slot fallback until real layout imported)
│   ├── state/
│   │   └── store.js            # Tiny unidirectional store (getState, setState, subscribe) + selectors
│   ├── services/
│   │   ├── hid.js              # WebHID detection, filters, request/connect/disconnect events
│   │   ├── files.js            # File System Access API: openFile, openFolder, saveFile, saveFileAs, parse/validate
│   │   ├── logger.js           # Console-only structured logger (console.debug/info/warn/error)
│   │   └── controller.js       # All workflows: connect, read, upload, keypress, reactive, live, source, files
│   ├── ui/
│   │   ├── dom.js              # Tiny helpers: qs, setHidden, setDisabled, setText, setAttr
│   │   ├── topbar.js           # Band 1: HX-CORE, 01/02/03 switcher, brightness, theme, CONNECT/DISCONNECT
│   │   ├── stage-bar.js        # Band 2: KEYBOARD/SOURCE toggle, READ, FILES, OPTIONS
│   │   ├── keyboard-view.js    # Band 3: 87-key matte TKL stage + animation playback + hover LCD readout
│   │   ├── lcd-bar.js          # Band 4: Single-line tabular readout + embedded 2px progress hairline
│   │   ├── control-deck.js     # Band 5: UPLOAD / KEY-PRESS / LIVE tabs + fixed primary action button
│   │   ├── files-drawer.js     # Right slide-over drawer for FS API folder/file workflow
│   │   └── options-popover.js  # Anchored popover (key-press mode, reactive fade, delay, device info)
│   └── main.js                 # Composition root: creates store, services, mounts views, boots
└── test/
    ├── mocks/
    │   └── mock-keyboard.mjs   # Extracted FakeHIDDevice & MockKeyboard
    ├── protocol.test.mjs       # pack/unpack, colors, inline preset/keypress fixtures, patterns
    ├── keyboard.test.mjs       # Exact HID packet sequences, store safety guard, error handling
    └── store.test.mjs          # Store transitions, selectors, state consistency
```

*(Only `localStorage` usage: saving the dark/light theme preference so it doesn't flash on reload. All files stay purely in the File System Access API.)*

---

## Phased Implementation

1. **Phase 1 — Types, Protocol Core & Baseline Tests**
   - Add `tsconfig.json` and `src/types/{domain,webhid,fs-access}.d.ts`.
   - Split [`hxoctkl.js`](../hxoctkl.js) into `src/protocol/{constants,color,codec,preset,keyboard,index}.js` with full JSDoc types and zero behavioral changes to wire packets.
   - Extract `test/mocks/mock-keyboard.mjs`; split tests into `test/protocol.test.mjs` and `test/keyboard.test.mjs` with inline fixtures (all tests green on Node 24 with zero external files).

2. **Phase 2 — Store & Services**
   - Build `src/state/store.js` and `test/store.test.mjs`.
   - Build `src/services/{logger,hid,files,controller}.js` (including stale-source sequence guard and FS Access API error/abort handling).

3. **Phase 3 — Fixed Cockpit UI & Acid-Lime Design System**
   - Implement `styles/tokens.css` and `styles/app.css` matching the locked Stitch **HX-CORE** acid-lime design (`DESIGN.md`).
   - Add `src/data/tkl-layout.js` (87-key TKL geometry — no color presets).
   - Rewrite [`index.html`](../index.html) and build all `src/ui/*` views + `src/main.js`.
   - Remove legacy root files (`hxoctkl.js`, `app.js`, `style.css`).

4. **Phase 4 — Verification & Docs**
   - Run `npm test` and typecheck (`tsc --noEmit` if available).
   - Serve locally over `http://localhost` and visually inspect Dark/Light themes, offline state, `FILES` drawer, `OPTIONS` popover, `UPLOAD`/`KEY-PRESS`/`LIVE` tabs (zero layout shift).
   - Update [`README.md`](../README.md).

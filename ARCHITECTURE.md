# Architecture

`hx-core` is a browser-native ES module app for the HyperX Alloy Origins Core (87-key tenkeyless). It talks directly to the keyboard over **WebHID** and manages local `.json` files via the **File System Access API**.

See [`DESIGN.md`](DESIGN.md) for the visual system and [`AGENTS.md`](AGENTS.md) for project invariants.

---

## High-Level Data Flow

```mermaid
flowchart LR
  UI["UI Views (src/ui/*)"] -->|"action calls"| CTRL["Controller (src/services/controller.js)"]
  CTRL -->|"HID commands"| KB["Protocol Core (src/protocol/*)"]
  CTRL -->|"read / write JSON"| FS["Files Service (src/services/files.js)"]
  CTRL -->|"setState(patch)"| STORE["Store (src/state/store.js)"]
  STORE -->|"subscribe(state, prev)"| UI
  KB -->|"sendReport / inputreport"| HID["HID Service (src/services/hid.js)"]
  CTRL -.->|"diagnostics"| LOG["Logger (src/services/logger.js)"]
```

- Views **never** talk to `Keyboard`, WebHID, or the File System Access API directly.
- Views **never** mutate state directly; every state change flows through `controller` → `store.setState(...)` → synchronous subscriber notifications.
- `src/protocol/` has **zero DOM or browser dependencies** and runs unmodified in Node (`npm test`).

---

## Directory & Module Boundaries

| Path                         | Responsibility                                                                                                                                                                 | May depend on                                           |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| `src/types/`                 | Ambient TypeScript definitions (`domain.d.ts`, `webhid.d.ts`, `fs-access.d.ts`) used by JSDoc + `checkJs`.                                                                     | —                                                       |
| `src/protocol/constants.js`  | USB IDs, usage page, opcodes, buffer lengths, `DEAD_LEDS` (7 unwired slots out of 94).                                                                                         | —                                                       |
| `src/protocol/color.js`      | Color parsing, validation, hex formatting, normalization, `uniformColors`, `brightest`, `histogram`.                                                                           | `constants.js`, `codec.js` (`ProtocolError`)            |
| `src/protocol/codec.js`      | 380-byte GRB plane `pack` / `unpack`, status decoding (`ec 00`/`01`/`ac`), `expectOk`, `bytesEqual`, `ProtocolError`.                                                          | `constants.js`                                          |
| `src/protocol/preset.js`     | Parse and serialize human-friendly key-named JSON profiles (`keys`, `base`, `frames`, `keypress`, `reactive`), generate `solid` / `breathe` / `gradient` frames.               | `constants.js`, `color.js`, `codec.js`, `tkl-layout.js` |
| `src/protocol/keyboard.js`   | Transport-agnostic `Keyboard` client wrapping a `HIDDevice`-shaped object (retries, notification filtering, read/write/commit/upload/live).                                    | `constants.js`, `color.js`, `codec.js`                  |
| `src/protocol/index.js`      | Barrel export for protocol consumers.                                                                                                                                          | `src/protocol/*`                                        |
| `src/data/tkl-layout.js`     | Static geometry for the 87 active physical keys (row, x, width, label). No colors or presets.                                                                                  | —                                                       |
| `src/state/store.js`         | `createInitialState`, minimal `createStore` (`getState`, `setState`, `subscribe`), and pure formatting/selector helpers.                                                       | `src/types/*`                                           |
| `src/services/logger.js`     | Prefixed wrapper around `console.debug` / `info` / `warn` / `error`. Keeps technical output out of the UI.                                                                     | —                                                       |
| `src/services/hid.js`        | WebHID support check, device filters, supported-device predicate, connect/disconnect event helpers.                                                                            | `src/protocol/constants.js`                             |
| `src/services/files.js`      | File System Access API wrapper: `pickJsonFile`, `pickFolder`, `listFolderJsonFiles`, read/parse/validate, write/save-as.                                                       | `src/protocol/index.js`                                 |
| `src/services/controller.js` | Orchestrates all user and hardware workflows (boot, connect, disconnect, refresh, read banks, upload, key-press, reactive, live stream, pattern/file source, theme, overlays). | `protocol`, `state`, `services/*`                       |
| `src/ui/dom.js`              | Tiny DOM helpers (`qs`, `setHidden`, `setDisabled`, `setText`, `setAttr`).                                                                                                     | —                                                       |
| `src/ui/*.js`                | One view module per layout band/overlay (`topbar`, `stage-bar`, `keyboard-view`, `status-bar`, `control-deck`, `files-drawer`, `options-popover`).                             | `dom.js`, `store.js`, `tkl-layout.js` (keyboard only)   |
| `src/main.js`                | Composition root: initializes store, creates controller, mounts views, binds global `Escape` overlay dismissal, calls `actions.boot()`.                                        | `state`, `services`, `ui`                               |

---

## Key Design Decisions

### 1. Declarative Vanilla UI (No Framework)

`createStore` uses a shallow immutable state object and synchronous listeners. Each view mounts once (`mountX(store, actions)`), binds event handlers that invoke `actions.*`, and registers one `store.subscribe((next, prev) => ...)` callback to reconcile its DOM. Because `control-deck`, `topbar`, `stage-bar`, and `status-bar` have fixed CSS dimensions (`styles/tokens.css`), switching tabs, connecting, disconnecting, or running an upload never causes layout shift.

### 2. File System Access API Only

Local `.json` files are handled via live `FileSystemFileHandle` / `FileSystemDirectoryHandle` objects in `state.files`. Saving overwrites the open handle in place via `createWritable()`. There is no IndexedDB cache and no bundled preset catalog; closing the tab drops handles cleanly with zero hidden browser state. Only the `dark`/`light` theme choice is persisted in `localStorage`.

### 3. Console-First Diagnostics

The UI displays only concise, human-readable instrument status in the single-line status bar (e.g. `READY · SOURCE PREVIEW`, `OFFLINE · CONNECT TO READ PROFILES`, `FAILED — SEE CONSOLE`). Detailed protocol errors, device metadata, histograms, and stack traces go through `logger.js` to browser DevTools.

### 4. Hardware Protocol Fidelity

The HyperX Alloy Origins Core firmware exposes:

- Readable: device info (`0x10`), active profile (`0x15`), brightness (`0x27`), 23-byte profile config (`0x20`), 94-LED key-press bank (`0x22`), opaque 780-byte per-profile store (`0x30`).
- Write-only / not readable: base keyframe animation (`0xA5`).

`Keyboard.uploadAnimation` always reads the 780-byte per-profile store first and writes it back unchanged; if reading fails, it aborts before sending any write commands. That invariant is enforced by `test/keyboard.test.mjs`.

### 5. Extension Path (Future Interactive Editor)

v1 is intentionally a viewer and uploader. Because `keyboard-view.js` already renders the 87 active keycaps with stable LED indices (`data-index`) and `store` owns both `previewMode` and `source.frames`, adding per-key painting later only requires:

- Key click/drag handlers in `keyboard-view.js` dispatching a controller action (e.g. `paintLed(index, rgb)`).
- Updating the active draft frame in `store` and marking `files.dirty = true` so the existing `SAVE` / `SAVE AS…` flow writes straight back to disk.

---

## Testing Strategy

Tests use Node's built-in test runner (`node --test test/*.test.mjs`):

- `test/mocks/mock-keyboard.mjs` — `FakeHIDDevice` and stateful `MockKeyboard` implementing the vendor interface.
- `test/protocol.test.mjs` — TKL geometry, GRB `pack`/`unpack`, colors, inline preset/keypress parsing, pattern generation.
- `test/keyboard.test.mjs` — Exact command byte sequences, notification interleaving, config read-back, store safety guard, abort handling.
- `test/store.test.mjs` — Store state transitions, subscriber notifications, and selectors.

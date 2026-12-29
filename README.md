# HX-CORE (`hxoctkl-web`)

A minimal, zero-dependency WebHID browser controller for the **HyperX Alloy Origins Core (87-key tenkeyless)** RGB mechanical keyboard — no build step, no bundled presets, no server backend.

## Requirements

- Desktop Chrome, Edge, or Brave (WebHID + File System Access API). Firefox and Safari do not support WebHID.
- A secure context: `http://localhost` / `http://127.0.0.1` or HTTPS.
- On Linux, ensure the hidraw udev rule is installed for `0951:16e6` / `03f0:098f` and replug the keyboard.

## Run

Serve this directory over HTTP:

```sh
python3 -m http.server 8080
```

Open <http://localhost:8080/> in Chrome and click **CONNECT**.

## What it does

- Reads device info, active profile, brightness, and the stored per-key key-press banks for profiles `01–03`.
- Displays the 87 active keys using the bundled TKL geometry map (no shipped color presets).
- Previews and uploads generated patterns (`solid`, `breathe`, `gradient`) or local `.json` files.
- Manages local `.json` files directly on disk using the **File System Access API** (`OPEN FOLDER`, `OPEN FILE`, `SAVE`, `SAVE AS…`) via the slide-over **FILES** drawer.
- Configures per-profile key-press layer and reactive fade-to-black behavior.
- Streams temporary live direct-mode color (not saved to flash).
- Supports dark and light themes with a fixed, non-shifting 5-band cockpit layout.
- Keeps all technical diagnostics (USB info, byte counts, histograms, stack traces) in the browser DevTools console.

> [!NOTE]
> The keyboard firmware does not expose a getter for the base animation frames (`0xA5`). `READ` and `KEYBOARD` view show the stored **key-press layer** (`0x22`).

> [!CAUTION]
> Writes to the keyboard's onboard flash. Supported hardware only: `0951:16e6` and `03f0:098f`. Provided without warranty.

## Structure

```text
index.html              Fixed 5-band cockpit shell
styles/
  tokens.css            Dark/light design tokens (tactical acid-lime accent)
  app.css               Cockpit layout, 87-key stage, drawer, popover
src/
  types/                Ambient types for domain, WebHID, and FS Access API
  protocol/             Pure ES modules: constants, color, codec, preset, Keyboard
  data/tkl-layout.js    87-key TKL physical geometry (no presets)
  state/store.js        Minimal unidirectional store + selectors
  services/             logger, hid, files (FS Access API), controller
  ui/                   Declarative view modules wired to store + controller
  main.js               Composition root
test/
  mocks/                FakeHIDDevice & MockKeyboard
  protocol.test.mjs     TKL geometry, GRB pack/unpack, colors, patterns, parsers
  keyboard.test.mjs     Exact HID packet sequences & safety guards
  store.test.mjs        Store transitions & selectors
AGENTS.md               Evergreen rules & invariants for coding agents
ARCHITECTURE.md         Module boundaries, data flow & protocol design
DESIGN.md               HX-CORE cockpit visual system & Stitch reference
```

## Checks

No dependencies; Node 20+:

```sh
npm test
```

Strict JSDoc typechecking (uses `tsconfig.json` with `checkJs: true`, `noEmit: true` if TypeScript `tsc` is installed globally):

```sh
npm run typecheck
```

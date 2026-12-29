# HX-CORE (`hx-core`)

A minimal WebHID browser controller for the **HyperX Alloy Origins Core (87-key tenkeyless)** RGB mechanical keyboard — no build step, no bundled presets, no server backend.

## Requirements

- Desktop Chrome, Edge, or Brave (WebHID + File System Access API). Firefox and Safari do not support WebHID.
- A secure context: `http://localhost` / `http://127.0.0.1` or HTTPS.
- On Linux, ensure the hidraw udev rule is installed for `0951:16e6` / `03f0:098f` and replug the keyboard.

## Run

Serve this directory over HTTP:

```sh
npm run dev
```

Open <http://localhost:3000/> in Chrome and click **CONNECT**.

## What it does

- Reads device info, active profile (`01–03`), and brightness, and lets you switch the active onboard slot directly from the stage bar (`ACTIVATE P01`–`P03`).
- Always previews your current pattern or local `.json` file on the 87 active keys using the bundled TKL geometry map (no shipped color presets).
- Uploads generated patterns (`solid`, `breathe`, `gradient`) or local `.json` files to onboard slots `01–03`, silently verifying the key-press bank write under the hood.
- Manages local `.json` files directly on disk using the **File System Access API** (`OPEN FOLDER`, `OPEN FILE`, `SAVE`, `SAVE AS…`) via the slide-over **FILES** drawer.
- Configures per-profile key-press layer and reactive fade-to-black behavior.
- Supports dark and light themes with a fixed, non-shifting 5-band cockpit layout.
- Keeps all technical diagnostics (USB info, byte counts, histograms, stack traces) in the browser DevTools console.

> [!CAUTION]
> Writes to the keyboard's onboard flash. Supported hardware only: `0951:16e6` and `03f0:098f`. Provided without warranty.

## Scope & Limitations

### Product Focus

- **Tweakable onboard backlight, not an effects suite.** `hx-core` is aimed at designing, saving, and flashing per-key backlight layouts to the keyboard's onboard profile slots (`01–03`) — closer to OpenRGB-style backlight control, without needing software running in the background.
- **Direct mode is intentionally out of scope.** Continuous direct-mode streaming makes little sense in a web app because the tab has to stay open permanently. For real-time direct-mode lighting, use OpenRGB or [`my-hx-kyb`](https://github.com/D10221/my-hx-kyb.git).
- **Local `.json` files are the source of truth.** Because the keyboard cannot report back its stored main lighting, your files hold the layout for each slot.

### Hardware & Firmware Limitations

- **Main lighting cannot be read back from the keyboard.** The HyperX Alloy Origins Core firmware does not support reading back onboard lighting/animation frames (`0xA5`) — candidate read opcodes `0x24` and `0x25` explicitly return `ec 00` (`unsupported`) on hardware, official HyperX NGENUITY on Windows has no read option either, and no firmware update is offered through the app or support page. Only the separate reactive/tap-light color bank (`0x22`) is readable.
- **Two separate lighting layers on the hardware.** Profiles store main lighting separately from reactive/tap-light colors, so a profile created in another app can show completely different colors in the readable bank than what is lit on the keys. By default, uploading from `hx-core` keeps the reactive colors matched to what you upload.
- **Browser requirements.** WebHID and the File System Access API are Chromium-only (desktop Chrome, Edge, or Brave).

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

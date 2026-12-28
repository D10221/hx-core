# hxoctkl web

A browser port of `hxoctkl` for Chrome / Chromium-based browsers, talking to the
keyboard directly over **WebHID**. No install, no daemon, no extension.

## Why WebHID and not WebUSB?

The control interface (USB interface 2) is a **HID interface** — class 3, usage
page `0xFF13`, with 64-byte input and output reports. WebUSB refuses to claim
protected interface classes (HID is one of them), so WebUSB is not an option
here. WebHID is the browser API made for exactly this: it grants access to the
vendor-defined HID collection and exposes its reports.

The only transport difference from the Python tool is that hidraw writes carry
a leading report-number byte (`0`) and WebHID excludes the report ID from both
`sendReport()` and `inputreport` data. The packet contents after that byte are
identical. Because the keyboard has no report IDs, every WebHID report is the
same 64 bytes the Python tool reads/writes behind the report-number byte.

## Requirements

- Desktop Chrome, Edge, Brave, or another Chromium browser with WebHID enabled
  (Chrome 89+). Firefox and Safari do not implement WebHID.
- A secure context: `http://localhost` / `http://127.0.0.1` counts, as does
  HTTPS.
- Linux users still need the hidraw udev rule, and Chrome must run as the user
  who has access (the `uaccess` ACL only applies on the active local seat):

  ```
  ./hxoctkl udev-rules | sudo tee /etc/udev/rules.d/60-hxoctkl.rules
  sudo udevadm control --reload-rules && sudo udevadm trigger
  ```

  Replug the keyboard after installing the rule. On Windows/macOS Chrome's
  normal HID permissions apply.

## Run

From the repository root (so the page can read `../presets`, `../layout.json`
and `../keymap.json`):

```
python3 -m http.server 8080
```

Then open <http://localhost:8080/web/> in Chrome and click **Connect keyboard**.
Pick the HyperX / HP Alloy Origins Core from the chooser.

The device filters are `0951:16e6` and `03f0:098f` with usage page `0xFF13`, so
other Alloy models are deliberately not offered. If Chrome still has a grant
for the keyboard (for example after a reload), the page reconnects
automatically; otherwise click **Connect keyboard** and pick it again. This
keyboard exposes no USB serial number, so Chrome may treat the grant as
ephemeral and drop it after unplugging or restarting the browser.

## What it does

- device info, active profile get/set, brightness get/set
- **read** the stored per-key colour banks of profiles 1–3 and download them
  as `profile-N.json` (same JSON as `hxoctkl dump`)
- **upload** animations and static colours to onboard profiles:
  - shipped presets (`gaming`, `vim`, `typing`, `wave`, `regions`, the themes)
  - generated `solid`, `breathe`, and `gradient` patterns
  - custom preset / frame JSON files
- set the key-press layer to a flat colour, a preset's key-press layer, or a
  per-key JSON file
- toggle the reactive fade-to-black behaviour per profile
- live direct-mode colour streaming (not persisted)
- visual keyboard preview built from `layout.json` / `keymap.json`, with
  animation playback for the selected upload source

`read` and the stored previews show the **key-press layer** (opcode `0x22`),
which is what the command line tool calls the stored per-key colour bank. The
base animation layer (`0xA5`) has no getter on this firmware, so it cannot be
read back; the preview can show the source you are about to upload instead.

Not ported: the CLI `selftest` command (it deliberately resets the device via
`0x30`, which drops the USB connection; refresh and reconnect to test
persistence instead). Everything else maps directly to `hxoctkl`.

> [!CAUTION]
> This writes to the keyboard's onboard flash. Supported hardware is only
> `0951:16e6` (HyperX Alloy Origins Core) and `03f0:098f` (HP-branded twin),
> and it is provided without warranty. See the root `README.md` and `LICENSE`.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | UI |
| `style.css` | styling |
| `hxoctkl.js` | protocol core: packing, presets, `Keyboard` class; no DOM/browser dependency |
| `app.js` | UI state, WebHID connection, event wiring |
| `test/hxoctkl.test.mjs` | Node tests for packing, patterns, parsing, and mocked-HID protocol sequences |

## Tests

No dependencies; Node 20+:

```
cd web
npm test
```

The tests drive `hxoctkl.js` through a fake HID device that models the
keyboard's replies, including notification interleaving, config read-back,
store write-back during animation upload, and exact packet sequences.

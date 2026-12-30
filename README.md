# HX-CORE

A barely tested, WIP, minimal WebHID browser controller for the **HyperX Alloy Origins Core (87-key tenkeyless)** RGB mechanical keyboard.

![Screenshot](./screenshots/hx-core.png)

## What does it do?

- Reads device info, active profile (`01–03`), and brightness, and lets you switch the active onboard slot directly from the stage bar (`ACTIVATE P01`–`P03`).
- Previews your current pattern or local `.json` file.
- (*WIP*) Uploads generated patterns (`solid`, `breathe`, `gradient`) or local `.json` files to onboard slots `01–03`, silently verifying the key-press bank write under the hood.
- Configures per-profile key-press layer and reactive fade-to-black behavior.
- Diagnostics (USB info, byte counts, histograms, stack traces) are sent to the browser console (F12 if you want to see them).

> [!CAUTION]
> Writes to the keyboard's onboard flash. Supported hardware only: `0951:16e6` and `03f0:098f`. Provided without warranty.

## Scope

### Focus

- **Tweakable onboard backlight, not an effects suite.** `hx-core` is aimed at designing, saving, and flashing per-key backlight layouts to the keyboard's onboard profile slots (`01–03`) — closer to OpenRGB-style backlight control, without needing software running in the background.

- **Direct mode is intentionally out of scope.** Continuous direct-mode streaming makes little sense in a web app because the tab has to stay open permanently. For real-time direct-mode lighting, use OpenRGB or [`my-hx-kyb`](https://github.com/D10221/my-hx-kyb.git).

- **Local `.json` files are the source of truth.** Because the keyboard cannot report back its stored main lighting, your files hold the layout for each slot.

- I don't care much about the effects — I just want to tweak my backlight!

### Limitations

- **Main lighting cannot be read back from the keyboard.** The HyperX Alloy Origins Core firmware does not support reading back onboard lighting/animation frames (`0xA5`) — candidate read opcodes `0x24` and `0x25` explicitly return `ec 00` (`unsupported`) on hardware, official HyperX NGENUITY on Windows has no read option either, and no firmware update is offered through the app or support page. Only the separate reactive/tap-light color bank (`0x22`) is readable.
- **Two separate lighting layers on the hardware.** Profiles store main lighting separately from reactive/tap-light colors, so a profile created in another app can show completely different colors in the readable bank than what is lit on the keys. By default, uploading from `hx-core` keeps the reactive colors matched to what you upload.
- **Browser requirements.** WebHID and the File System Access API are Chromium-only (desktop Chrome, Edge, or Brave).

## Requirements

- Desktop Chrome, Edge, or Brave (WebHID + File System Access API). Firefox and Safari do not support WebHID.
- A secure context: `http://localhost` / `http://127.0.0.1` or HTTPS.
- On Linux, ensure the hidraw udev rule is installed for `0951:16e6` / `03f0:098f` and replug the keyboard.

## Run

Serve `./public` however you like.

or see the demo [here](https://d10221.github.io/hx-core/)

It's a PWA, so you can 'install' it.

## Credits

Based on the protocol I found here: [hyperx-origins-core-tkl-rgb](https://github.com/identityapproved/hyperx-origins-core-tkl-rgb).

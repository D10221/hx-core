---

name: "HX-CORE"
description: "Minimal, industrial, retro-modern design system for the HX-CORE WebHID 87-key TKL keyboard configurator in Dark and Light themes."
---

# HX-CORE Design System

> Source of truth for UI visuals. Implemented in [`styles/tokens.css`](styles/tokens.css) and [`styles/app.css`](styles/app.css).
> Stitch reference project: [Open in Stitch Canvas](https://stitch.google.com/projects/30050472277192729) (`projects/30050472277192729`).

## Overview

HX-CORE is an industrial, retro-modern hardware instrument interface for configuring the HyperX Alloy Origins Core (87-key tenkeyless) mechanical keyboard via WebHID and the File System Access API. Inspired by Braun hardware and restrained physical instruments, it treats software as a physical desk chassis built for spatial permanence: controls stay at fixed, reachable coordinates for muscle memory instead of expanding, contracting, or reflowing across states. Flat matte surfaces, crisp `1px` hairline borders, sharp acid-lime accents, and zero decorative clutter keep the chrome quiet; red is reserved strictly for errors, and only the 87 keyboard keycaps emit full RGB color so the keyboard state stays unmistakable. Drawers, popovers, dialogs, selectors, and toggles are welcome whenever they reuse space or convey grounded, physical movement — layering cleanly over the chassis without displacing the underlying controls.

### Do's and Don'ts

- **Do** keep the 5-band layout at fixed, identical coordinates across all states and themes. Unavailable controls dim in place rather than disappearing or reflowing.
- **Do** communicate state with solid inverse fills, crisp `2px` bottom underline bars, tinted wordmark/button borders via `#topBar[data-state]`, and uppercase labels (`OFFLINE`, `READY · P03 ACTIVE`).
- **Don't** use status dots (no green, red, or pulsing dots anywhere).
- **Don't** include an activity log panel, console card, or diagnostic feed on screen.
- **Don't** display cryptic technical strings (`0xFF13`, USB VID/PIDs, raw byte counts, hex histograms, or variant codes).
- **Don't** use glowing neon, heavy drop shadows, backdrop blur, or glassmorphism.

## Colors

The palette is cool neutral matte monochrome with an early-2000s tactical acid-lime accent (`#A3F02E` in Dark, `#3D7A00` in Light) and red reserved strictly for error states (`danger`). Both Dark (default) and Light themes maintain `>= 4.5:1` text contrast.

- **Canvas & Surface (Chassis):** Outer viewport background and main instrument chassis frame.
- **Recessed Well (Surface Container):** Recessed deck for the 87-key TKL stage and the single-line status bar.
- **Borders:** Hairline `1px` structural dividers (`border`) and emphasized control/active outlines (`border-strong`).
- **Ink & Muted Ink:** Primary high-contrast labels and secondary micro-labels.
- **Inverse & Accent:** Solid inverse fill for selected profile slots and primary active states; acid-lime accent for primary upload/connect triggers, active underlines, and embedded status progress bars.
- **Danger (Errors Only):** Reserved strictly for error states and failed hardware operations — never used as a brand or action accent.

```yaml
colors:
  light:
    canvas: "#E6E8E6"
    surface: "#F3F5F2"
    on-surface: "#151817"
    surface-recessed: "#DCE0DB"
    on-surface-recessed: "#151817"
    surface-keycap-off: "#CDD1CC"
    on-surface-keycap-off: "#4E5552"
    border: "#BDC2BC"
    border-strong: "#7F867E"
    muted: "#4E5552"
    primary: "#151817"
    on-primary: "#F3F5F2"
    accent: "#3D7A00"
    on-accent: "#FFFFFF"
    danger: "#C62828"
    on-danger: "#FFFFFF"
  dark:
    canvas: "#0B0D0E"
    surface: "#121618"
    on-surface: "#E6ECEB"
    surface-recessed: "#080A0B"
    on-surface-recessed: "#C8F57A"
    surface-keycap-off: "#1B2023"
    on-surface-keycap-off: "#859196"
    border: "#252D31"
    border-strong: "#425057"
    muted: "#859196"
    primary: "#E6ECEB"
    on-primary: "#0B0D0E"
    accent: "#A3F02E"
    on-accent: "#0B0D0E"
    danger: "#F05252"
    on-danger: "#0B0D0E"
```

## Typography

**Red Hat Text** (Stitch target) / system geometric sans (local fallback in `styles/tokens.css`) provides precision for the compact wordmark and section titles. **Instrument Sans** handles functional UI labels, uppercase micro-labels with slight tracking, and drawer copy. **Source Code Pro** / system monospace with `tabular-nums` renders all status readouts, profile IDs (`01`, `02`, `03`), frame counters, durations, and hex color codes so numbers never jitter.

```yaml
typography:
  headline-md:
    fontFamily: "Red Hat Text"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.08em
  headline-sm:
    fontFamily: "Red Hat Text"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.08em
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0.01em
  body-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.01em
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.08em
  label-md:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.09em
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 12px
    letterSpacing: 0.1em
  mono-md:
    fontFamily: "Source Code Pro"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0.04em
  mono-sm:
    fontFamily: "Source Code Pro"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.06em
```

## Layout & Spacing

The interface uses a fixed-proportion 5-band vertical stack centered inside the desktop viewport on a `4px` base grid:

1. **Top Instrument Bar:** Left `HX-CORE` wordmark (colored by connection state: muted offline, ink connecting, accent connected, danger unsupported), center 3-slot profile switcher (`01 | 02 | 03`), right brightness slider and fixed-width `CONNECT` / `DISCONNECT` button (accent border + text when connected). No separate status badge or theme toggle.
2. **Stage Header Strip:** Left current source label, right sharp `16px` inline SVG line-icon buttons for `FILES` (folder) and `OPTIONS` (sliders) with `aria-label`/`title`.
3. **87-Key TKL Keyboard Stage:** Recessed matte well housing the full 87-key tenkeyless layout at fixed aspect ratio.
4. **Single-line Status Bar:** Recessed well with monospace status left (`OFFLINE`, `READY · P03 ACTIVE`), contextual readout right (hovered key `KEY ESC · #000000` or multi-frame counter `FRAME 01 / 36`, empty when idle), and an embedded `2px` hairline progress bar along the bottom edge.
5. **Fixed Control Deck:** Single inline row: layer selector (`BASE | KEY-PRESS`), hex input, 8-slot shared swatch rack, `REACTIVE` checkbox, and fixed-width `PREVIEW` / `UPLOAD` action buttons.

Overlays (`FILES` and `OPTIONS` slide-over drawers) layer cleanly above the main chassis without shifting any underlying band. `OPTIONS` houses upload defaults, a 3-way `THEME` segmented control (`AUTO | DARK | LIGHT` with live OS tracking in `AUTO`), device info, and a bottom-anchored `v0.2.0` / `SOURCE ↗` footer.

```yaml
spacing:
  unit-1: 4px
  unit-2: 8px
  unit-3: 12px
  unit-4: 16px
  unit-5: 20px
  unit-6: 24px
  unit-8: 32px
  unit-10: 40px
  unit-11: 44px
  unit-14: 56px
```

## Elevation & Depth

Hierarchy relies on **recessed tonal planes and `1px` hairline borders**, never drop shadows or blur. The chassis sits on the canvas with a `1px` border; the keyboard stage and status bar step inward into `surface-recessed` wells; floating overlays (`OPTIONS` popover and `FILES` slide-over drawer) use `surface` with `border-strong` (`1px` solid) over a subtle scrim without backdrop blur.

## Shapes

Precision-machined corners stay tight and architectural: `2px`–`4px` for keycaps, status wells, and instrument buttons; `6px` for the outer chassis and floating popovers; `0px` (sharp) for bottom underline active bars and embedded progress hairlines.

```yaml
rounded:
  none: 0px
  xs: 2px
  sm: 4px
  DEFAULT: 6px
  md: 6px
  lg: 8px
  full: 9999px
```

## Motion & Micro-interaction

Interactions feel immediate and mechanical, like detented hardware switches. State changes settle within `80ms`; drawers slide in at `200ms` with crisp deceleration. Nothing loops or pulses. Respect `@media (prefers-reduced-motion: reduce)`.

```yaml
motion:
  switch-snap:
    duration: 80ms
    delay: 0ms
    timingFunction: ease-out
  drawer-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  drawer-exit:
    duration: 140ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone:** Terse, factual, instrument-grade. No marketing fluff, no conversational filler, no exclamation marks.
- **Capitalisation:** Uppercase with slight tracking (`0.08em`–`0.1em`) for all hardware controls, layer toggles, status labels, and readouts (`OFFLINE`, `READY · P03 ACTIVE`, `KEY ESC · #000000`). Sentence case only for quiet footnotes and file names (`coding.json`).
- **Labels & Numbers:** Action buttons use concise verb-target phrases (`PREVIEW`, `UPLOAD`, `OPEN FOLDER`). Counters and metrics use zero-padded tabular figures (`01 / 36`, `08.0 S`, `80%`).

## Stitch Reference Screens

Lives in Stitch project `30050472277192729` (along with component sticker sheets `components/*.html` and screen HTML exports):

- **`01 · Connected / Upload Mode (Dark)`** — Profile `03` inverse-filled + active underline, `SOURCE` preview, `READY · SOURCE PREVIEW` / `FRAME 01 / 36` status bar, `UPLOAD` deck with `UPLOAD TO P03`.
- **`02 · Offline / Light Theme`** — Identical layout coordinates in light monochrome + `#3D7A00` accent, dimmed controls in place, matte unlit keys, `OFFLINE · CONNECT TO READ PROFILES` / `87 KEYS`.
- **`03 · Files Slide-Over Drawer (Dark)`** — Unshifted main layout behind dimmed backdrop with `360px` right-hand `FILES` drawer (`OPEN FOLDER`, `OPEN FILE`, linked folder, `.json` list, `SAVE` / `SAVE AS…`).
- **`04 · Options Popover & Live Mode (Dark)`** — Anchored `OPTIONS` popover floating over the stage + `LIVE` deck (`TEMPORARY — NOT SAVED`, `START LIVE`).
- **`05 · Connected / Upload Mode — Ice Cyan Alt (Dark)`** — Rejected comparison alt kept on canvas; tactical acid-lime (`01–04`) is locked.

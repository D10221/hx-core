# `hxoctkl-web` UI Design Plan

> Stitch project: [Open in Stitch Canvas](https://stitch.google.com/projects/30050472277192729) (`projects/30050472277192729`)

## Design Principles

1. **Instrument, not dashboard**: Inspired by industrial hardware, Braun/Teenage Engineering minimalism, early-2000s gaming LCD gear, and cockpit instruments—calm, spacious, disciplined.
2. **Fixed chassis, zero layout shift**: Every primary control occupies a permanent coordinate. Disconnecting, connecting, switching modes, or showing progress **never moves, hides, or reflows** surrounding controls. Unavailable controls stay in place and dim.
3. **Sliding / popover panes for depth**: Secondary workflows (local folder browser, upload options, reactive/brightness tuning, theme) slide or pop *over* the chassis as overlay panes—never pushing the stage down.
4. **Almost monochrome UI, color belongs to the LEDs**: Neutral cool-slate surfaces, crisp hairline rules, tabular monospace readouts, and a locked early-2000s **tactical acid-lime accent** (`#A3F02E` dark / `#3D7A00` light). Red is reserved strictly for errors (`#F05252` / `#C62828`). The 87 keyboard LEDs are the hero color on screen.
5. **No dots, no technical noise**:
   - No blinking status dots. State is communicated via **inverse fill, crisp rules, underlines, and uppercase micro-labels** (`CONNECTED`, `OFFLINE`, `ACTIVE`, `BUSY`).
   - No `0xFF13`, byte counts, hex histograms, or raw error codes in the UI. All protocol telemetry, packet traces, and detailed errors go to `console.debug` / `console.info` / `console.warn` / `console.error` (DevTools).
6. **Accessible light & dark themes**: Both themes built from semantic CSS tokens, `>= 4.5:1` text contrast, visible keyboard focus rings, `prefers-color-scheme` default with a manual toggle, and `prefers-reduced-motion` support.
7. **Viewer + uploader first** (editor-ready): Clean separation of the 87-key canvas so clicking keys to paint can be added later without redesigning the frame.

---

## Fixed Cockpit Blueprint

Every horizontal band has a fixed vertical slot—nothing jumps when state changes.

```text
┌────────────────────────────────────────────────────────────────────────┐
│ HX-CORE        [ 01 ] [ 02 ] [ 03 ]        BRIGHT 80%   THEME  CONNECT │  ← Band 1: Fixed Instrument Bar
│                                ‾‾‾‾        ──────────                  │     (underline = active on device,
│                                                                        │      inverse fill = currently viewing)
├────────────────────────────────────────────────────────────────────────┤
│  MODE:  [ KEYBOARD ] [ SOURCE ]             READ   FILES ▸   OPTIONS ▸ │  ← Band 2: Stage Strip (fixed height)
│                                                                        │
│     ┌────────────────────────────────────────────────────────────┐     │
│     │                                                            │     │
│     │                 87-KEY TKL VISUAL STAGE                    │     │  ← Band 3: Fixed-ratio Centerpiece
│     │          (monochrome chassis, true LED colours)            │     │     (empty matte deck when unloaded)
│     │                                                            │     │
│     └────────────────────────────────────────────────────────────┘     │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │ LCD  READY · SOURCE PREVIEW                        01 / 36 FRAME │  │  ← Band 4: Single-line LCD Readout
│  └──────────────────────────────────────────────────────────────────┘  │     (inline hairline progress fill)
├────────────────────────────────────────────────────────────────────────┤
│  [ UPLOAD ]  [ KEY-PRESS ]  [ LIVE ]       │                           │  ← Band 5: Fixed Control Deck
│  ──────────────────────────────────────────┤  PRIMARY ACTION (fixed)   │     (fixed min-height across all
│  Source: Pattern / File                    │  ┌─────────────────────┐  │      3 tabs so nothing shifts!)
│  [ solid ▾ ]  [ #A3F02E ]  [ 1 frame ]     │  │   UPLOAD TO P03     │  │
│                                            │  └─────────────────────┘  │
└────────────────────────────────────────────────────────────────────────┘
```

### Fixed Coordinates Across States

- **Band 1 (Top Instrument Bar — 56px)**:
  - Left: compact wordmark (`HX-CORE`).
  - Center: **one** 3-slot profile selector (`01` `02` `03`).
    - *Selected for viewing/target*: **solid inverse block** (dark text on light block, or vice versa).
    - *Currently active on the physical keyboard*: **solid crisp underline rule + subtle `ACTIVE` micro-label** (no dots).
  - Right: compact brightness readout/stepper (always present, muted when offline), light/dark toggle, primary `CONNECT` / `DISCONNECT` switch (fixed width so label change doesn't shift neighbors).
- **Band 2 (Stage Header Strip — 44px)**:
  - Left: 2-state view toggle (`KEYBOARD` = stored key-press bank from device, `SOURCE` = pending file/pattern preview).
  - Right: `READ`, `FILES ▸` (opens slide-over drawer), `OPTIONS ▸` (opens popover pane).
- **Band 3 (87-Key Stage — fixed aspect ratio)**:
  - Crisp, matte keycap silhouettes on a recessed deck with hairline borders.
  - Shows real RGB colors cleanly; when off/empty, keys sit as muted monochrome caps—calm and readable in both light and dark modes.
  - Hovering a key updates the quiet LCD readout (no floating cluttered tooltip bubbles).
- **Band 4 (LCD Readout Bar — 40px)**:
  - Single monospace status line spanning the width: concise message on the left (`READY`, `CONNECT A KEYBOARD`, `READING PROFILE 03`, `UPLOADING 14 / 36`, `SAVED TO P03`, `FAILED — SEE CONSOLE`), compact counter on the right (`FRAME 01/36`, `LIVE 04.2S`, `87 KEYS`).
  - Upload progress renders as a thin **2px hairline bar** embedded along the bottom edge of the LCD strip—zero height change.
- **Band 5 (Control Deck — fixed height, 112–128px)**:
  - Left ~70%: 3 mode switches (`UPLOAD`, `KEY-PRESS`, `LIVE`), each rendering inside the **exact same fixed-height well**:
    - `UPLOAD`: choose `PATTERN` (`solid` / `breathe` / `gradient`, color swatch, frame count) **or** currently opened file name (`OPEN FILE` trigger).
    - `KEY-PRESS`: flat color fill, `LOAD FILE`, `SAVE`, and simple `REACTIVE: ON / OFF` toggle.
    - `LIVE`: color swatch + duration (seconds). Label clearly notes `TEMPORARY`.
  - Right ~30%: **one fixed primary action button** matching the active tab (`UPLOAD TO P03`, `APPLY TO P03`, `START LIVE` / `STOP LIVE`). Fixed width, fixed position—always reachable by muscle memory.

---

## Sliding & Popover Panes (Zero Reflow)

| Pane | Trigger | Behavior | Contents |
| --- | --- | --- | --- |
| **Files Drawer** | `FILES ▸` | Slides in from the right edge over the chassis (`backdrop` click or `Esc` closes) | File System Access API workspace: `OPEN FOLDER`, `OPEN FILE`, flat list of `.json` files in the linked folder, `SAVE` (overwrite in place), `SAVE AS…`. Clear empty state explaining folder access. |
| **Options Popover** | `OPTIONS ▸` | Anchored popover under button (`Esc` closes) | Quiet rarely-used knobs: key-press write mode on upload (`Match` / `Clear` / `Keep`), reactive fade on upload (`On` / `Off`), report delay (ms), and `ACTIVATE P03` / `DEVICE INFO` (name + firmware only). |
| **Browser / Error Banner** | Non-Chromium or insecure origin | Replaces LCD readout text (does *not* shift layout) + clean centered overlay card if WebHID is completely unavailable. | Plain-language guidance (`Use Chrome or Edge over localhost or HTTPS`). |

---

## Plain-Language Copy Rules

| Old UI text | New UI text |
| --- | --- |
| `USB vendor control interface · usage page 0xFF13` | *(removed — console only)* |
| `variant 0x09` | *(console only)* |
| `P1: 94 x #000000 · P2: ...` | *(console only)* |
| `Key-press layer left as-is; it keeps whatever it last held.` | *(console only)* |
| `Failed: <raw error>` | `FAILED — SEE CONSOLE` (+ full stack/detail in `console.error`) |
| `Activity` log card | *(removed — replaced by single-line LCD readout + DevTools console)* |

*(Exception: a tiny footnote inside `OPTIONS ▸` briefly explains that the keyboard only lets us read the key-press layer, not the base animation.)*

---

## Visual System (Tokens)

### Typography
- **UI labels & buttons**: `Red Hat Text` / `Instrument Sans` / clean sans fallback (`system-ui`) — crisp, restrained uppercase micro-labels with slight tracking (`0.08em`–`0.1em`).
- **LCD readout, counters, profile IDs, hex values**: `Source Code Pro` / monospace fallback (`ui-monospace`, `Menlo`) with `font-variant-numeric: tabular-nums` so numbers never jitter.
- **Legibility floor**: `12px` minimum for micro-labels (matching Stitch `DESIGN.md`).

### Color Palettes (Locked: Tactical Acid-Lime + Error Red Only)

| Token | Dark Theme *(default)* | Light Theme | Usage |
| --- | --- | --- | --- |
| `--bg` | `#0B0D0E` | `#E6E8E6` | Page canvas (cool matte dark / neutral paper) |
| `--chassis` | `#121618` | `#F3F5F2` | Main fixed instrument frame |
| `--well` | `#080A0B` | `#DCE0DB` | Recessed keyboard deck & LCD well |
| `--line` | `#252D31` | `#BDC2BC` | Hairline borders & dividers |
| `--line-strong` | `#425057` | `#7F867E` | Active frames & underlines |
| `--ink` | `#E6ECEB` | `#151817` | Primary text & inverse blocks |
| `--ink-muted` | `#859196` | `#4E5552` | Secondary labels (WCAG AA checked) |
| `--lcd-ink` | `#C8F57A` | `#151817` | LCD readout phosphor text |
| `--accent` | `#A3F02E` | `#3D7A00` | Tactical acid-lime accent (primary CTA, active bar, LCD progress) |
| `--on-accent` | `#0B0D0E` | `#FFFFFF` | Text/icons on accent fill |
| `--danger` | `#F05252` | `#C62828` | Reserved strictly for errors |
| `--key-off` | `#1B2023` | `#CDD1CC` | Unlit matte keycap surface |

*(No neon glow, no heavy drop shadows, no backdrop blur, no rainbow chrome.)*

### Profile Selector Visual States (Zero Dots)
- **Inactive, not selected**: transparent background, `--ink-muted` text, hairline border.
- **Selected (editing/viewing target)**: solid **inverse fill** (`--ink` background, `--chassis` text).
- **Active on physical keyboard**: crisp **2px bottom accent bar** extending cleanly under the slot (works whether selected or not).

### Motion
- Subtle, mechanical transitions (`80ms` switch snap, `200ms` drawer enter, `140ms` drawer exit with `cubic-bezier(0.2, 0, 0, 1)`).
- Zero idle pulsing or bouncing animations.
- Full `@media (prefers-reduced-motion: reduce)` disablement.

---

## Stitch Reference Screens

Created in project `30050472277192729` (`1440×900`):

1. **`01 · Connected / Upload Mode (Dark)`** — Profile `03` inverse-filled + active underline, `SOURCE` preview, `READY · SOURCE PREVIEW` / `FRAME 01 / 36` LCD bar, `UPLOAD` deck with `UPLOAD TO P03`.
2. **`02 · Offline / Light Theme`** — Identical cockpit coordinates in light monochrome + `#3D7A00` accent, dimmed controls in place, matte unlit keys, `OFFLINE · CONNECT TO READ PROFILES` / `87 KEYS`.
3. **`03 · Files Slide-Over Drawer (Dark)`** — Unshifted cockpit behind dimmed backdrop with `360px` right-hand `FILES` drawer (`OPEN FOLDER`, `OPEN FILE`, `keyboard-presets`, `.json` list, `SAVE` / `SAVE AS…`).
4. **`04 · Options Popover & Live Mode (Dark)`** — Anchored `OPTIONS` popover floating over the stage (`KEY-PRESS LAYER`, `REACTIVE FADE`, `REPORT DELAY`, `HyperX Alloy Origins Core · FW 21.09`) + `LIVE` deck (`TEMPORARY — NOT SAVED`, `START LIVE`).
5. **`05 · Connected / Upload Mode — Ice Cyan Alt (Dark)`** — Comparison alt kept on canvas; **Acid-Lime (`01–04`) was chosen** as final direction.

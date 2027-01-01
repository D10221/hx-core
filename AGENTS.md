# AGENTS.md

Rules and invariants for coding agents working in `hx-core`.

For system structure and data flow, read [`ARCHITECTURE.md`](ARCHITECTURE.md).
For visual tokens, layout rules, and copy conventions, read [`DESIGN.md`](DESIGN.md).
For user setup and hardware disclaimers, read [`README.md`](README.md).

## Core Constraints

- **Pragmatic dependencies, no build step.** Plain ES modules loaded directly by `index.html` over `http://localhost` or HTTPS. Minimize shipped runtime dependencies where it keeps the app simple, but weigh owning custom code against using proven libraries — especially for dev/tooling that does not ship.
- **Strict JSDoc typing.** Keep `tsconfig.json` (`allowJs: true`, `checkJs: true`, `strict: true`, `noEmit: true`) passing. Ambient types live in `src/types/{domain,webhid,fs-access}.d.ts`.
- **Chromium-only APIs by design.** Use **WebHID** for the keyboard and **File System Access API** only for local `.json` files (`showOpenFilePicker`, `showSaveFilePicker`, `showDirectoryPicker`). Do not introduce IndexedDB or bundled color presets/themes. The only `localStorage` entries are the dark/light theme preference and the 8-slot editor swatch palette.
- **No external runtime fetches.** Do not reintroduce `fetch()` calls to `presets/`, `layout.json`, or `keymap.json`. Only the 87-key TKL geometry lives in `src/data/tkl-layout.js`.

## Hardware & Protocol Safety

- `src/protocol/` must stay **pure and DOM-free** so Node tests run directly without mocks of browser globals.
- **Preserve exact HID wire formats and packet sequences** (`src/protocol/codec.js`, `src/protocol/keyboard.js`). Never skip the `0x30` per-profile store read-before-write guard in `uploadAnimation`.
- Supported hardware IDs only: `0951:16e6` and `03f0:098f`, vendor usage page `0xFF13`, 64-byte WebHID reports (report ID `0`).
- Remember the firmware limitation: base animation frames (`0xA5`) cannot be read back (`0x24`/`0x25` return `ec 00` unsupported on hardware; NGENUITY has no read option either). `0x22` holds only the separate reactive/key-press layer.
- Product scope: focus on tweakable **onboard** backlight stored in slots `01–03` (local `.json` files as source of truth), not complex effects management or continuous direct-mode streaming (for direct mode, users should use OpenRGB or `my-hx-kyb`).

## UI & UX Invariants

- Follow [`DESIGN.md`](DESIGN.md) and use tokens from `styles/tokens.css` (tactical acid-lime accent `#A3F02E` dark / `#3D7A00` light; red reserved strictly for errors).
- **Fixed 5-band cockpit — zero layout shift.** Controls stay at fixed coordinates across offline/connected/busy/tab changes; unavailable controls dim in place instead of disappearing or reflowing.
- **Overlay panes only** for `FILES` drawer and `OPTIONS` popover — never push or resize the main stage.
- **No status dots**, **no on-screen activity log panel**, and **no cryptic technical strings** (`0xFF13`, VID/PIDs, byte counts, hex histograms, variant codes) in UI copy. Route all diagnostics through `src/services/logger.js` (DevTools `console`).
- Keep UI modules declarative: subscribe to `store` and render from state snapshots rather than mutating DOM from unrelated event handlers.

## Commands

```sh
npm test        # Node test runner (node --test test/*.test.mjs)
npm run typecheck  # tsc --noEmit (requires TypeScript installed)
npm run lint    # lints with biome
npm run lint:fix    # lints with biome and fixes errors
npm run fmt  # format with biome
```

Before finishing changes:

1. Run `npm test` (and `npm run typecheck` when `tsc` is available).
2. Keep tests self-contained using inline fixtures and `test/mocks/mock-keyboard.mjs` — never depend on external files outside this repo.
3. Update [`ARCHITECTURE.md`](ARCHITECTURE.md) when changes diverge from documented modules, state shape, or data flow.
4. Do not commit generated/scratch artifacts or modify Stitch assets without user confirmation.
5. Keep suggested commit messages concise: a conventional-commit subject plus short scannable bullets (no details already in code or docs).

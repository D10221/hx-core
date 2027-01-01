# Hardware QA Runner

Manual/semi-automated verification workflow for physical **HyperX Alloy Origins Core (TKL)** keyboards (`0951:16e6` Kingston and `03f0:098f` HP).

- **Runner:** `qa/index.html` (outside `public/`, never ships in the app)
- **Report:** [`qa-report.html`](qa-report.html) (self-contained plain HTML, no `<script>` tags)

## When to Run

- **After changes to `public/src/protocol/` or HID/device flows:** re-check the affected rows.
- **Before a release:** run a full pass on both `0951:16e6` and `03f0:098f`.
- **UI / CSS / doc-only changes:** automated checks (`npm test`, `npm run typecheck`) are enough.

## How to Run

1. Start the local server from the repo root:

   ```sh
   npm run qa
   ```
2. Open `http://127.0.0.1:3001/qa/` in Chrome, Edge, or Brave (WebHID + File System Access API required).
3. Click **Open Matrix** and select `docs/qa-report.html` so existing results for the other model are preserved.
4. Click **Connect Keyboard** and select the first keyboard (`0951:16e6` or `03f0:098f`).
5. Pick a **Test Slot** (`P03` by default). Upload and reactive tests overwrite that slot's onboard flash.
6. Click **Run Auto Tests** for automated checks, then run the visual checks and guided `reconnect` test:
   - **`reconnect`:** unplug and replug the keyboard, then click **Connect Keyboard** (auto-continues if Chrome emits a `connect` event).
7. Click **Save Matrix** to write updates straight back to `docs/qa-report.html`.
8. Repeat steps 4–7 for the second keyboard model.

## Automated Checks

```sh
npm test           # Node unit tests (includes test/qa-matrix.test.mjs)
npm run typecheck  # Strict JSDoc check across public/src/ and qa/
```

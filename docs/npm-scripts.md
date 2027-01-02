# npm Scripts

All scripts are defined in [`package.json`](../package.json). Requires Node.js `>=20`. Run `npm ci` (or `npm install`) once to install dev dependencies (`typescript`, `@biomejs/biome`).

```sh
npm run dev        # Serve public/ at http://127.0.0.1:3000
npm run qa         # Serve repo root at http://127.0.0.1:3001 (for /qa/)
npm test           # Run Node test runner (node --test test/*.test.mjs)
npm run typecheck  # Strict JSDoc typecheck (tsc --noEmit)
npm run lint       # Check formatting and lint rules (biome check .)
npm run lint:fix   # Check and auto-fix lint/format issues (biome check . --fix)
npm run fmt        # Format files with Biome (biome format --write .)
```

## Full Check (CI)

Runs the same sequence as the `check` job in GitHub Actions:

```sh
npm ci && npm test && npm run typecheck && npm run lint
```

## Local Servers

- **`npm run dev`** serves `public/` over HTTP for local development and demos. Because the service worker only caches over HTTPS, see [`sw-offline.md`](./sw-offline.md) to test offline mode locally.
- **`npm run qa`** serves the repo root so the hardware QA runner is reachable at `http://127.0.0.1:3001/qa/`. See [`qa.md`](./qa.md) for the workflow.


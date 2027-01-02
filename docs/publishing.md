# Publishing

This project is deployed to **GitHub Pages** via [`.github/workflows/pages.yml`](../.github/workflows/pages.yml).

## Triggers

- **Push to `main`:** runs checks and deploys.
- **Pull request to `main`:** runs checks only (skips deploy).
- **Manual (`workflow_dispatch`):** runs checks and deploys.

## Jobs

1. **`check`** (Node.js 22 on `ubuntu-latest`)
   - Installs dependencies (`npm ci`)
   - Runs `npm test`, `npm run typecheck`, and `npm run lint` (see [`npm-scripts.md`](./npm-scripts.md))
2. **`deploy`** (runs only after `check` succeeds, skipped on pull requests)
   - Packages only `public/` using `actions/upload-pages-artifact` (so `docs/`, `qa/`, and `test/` are never published)
   - Deploys to the `github-pages` environment with `actions/deploy-pages`

## Notes

- Concurrency is grouped under `pages` with `cancel-in-progress: true`, so newer runs cancel superseded ones.
- Because the app is served over HTTPS on GitHub Pages, the offline service worker is active there (see [`sw-offline.md`](./sw-offline.md)).


# Test the offline service worker

```bash
# 1. Install the local Certificate Authority (one-time setup)
mkcert -install

# 2. Generate a cert and key for localhost
mkdir -p ./temp
mkcert -cert-file ./temp/localhost.pem -key-file ./temp/localhost-key.pem localhost

# 3. Run serve with those files
npx --yes serve public --ssl-cert ./temp/localhost.pem --ssl-key ./temp/localhost-key.pem -l 3333
```

- Open `https://localhost:3333` in the browser (optional: confirm the service worker is active in DevTools → **Application → Service Workers**).
- Stop the server.
- Refresh the page — it should load as normal.
- To clean up afterward, unregister the service worker in DevTools → **Application → Service Workers**.


## Notes

The service worker won't cache when served from http, this is by design. 
It only caches when served from https, to prevent caching files while working in dev.
# prestononeal.com

A pure static 90s GeoCities-style personal website hosted directly on GitHub Pages (`www.prestononeal.com`), with a Cloudflare Worker + D1 backend in `worker/` powering the live hit counter and guestbook.

## Structure

- `index.html`, `404.html` — Static HTML pages
- `css/geocities.css` — 90s GeoCities styling (starfield background, beveled panels, LED hit counter, marquee, responsive layout)
- `js/config.js` — Sets the Cloudflare Worker `API_BASE_URL`
- `js/app.js` — Hit counter odometer, guestbook fetch/post, and retro WebRing
- `img/portrait.png`, `img/favicon.png`, `favicon.ico` — Pixel-art portrait and icons
- `CNAME` — Custom domain (`www.prestononeal.com`)
- `worker/` — Cloudflare Worker + D1 API for `/api/hits` and `/api/guestbook`

## Local Preview (Zero External Installs)

Run both commands from the repository root (`prestononeal.github.io/`):

1. Start the local Worker API (uses Node's built-in SQLite against `worker/src/index.js`, listens on `0.0.0.0:8787` so it also works over Tailscale/LAN):
   ```sh
   node worker/dev-server.mjs
   ```
2. In another terminal, serve the static site from the repo root:
   ```sh
   python3 -m http.server 8000
   ```
3. Open `http://127.0.0.1:8000/?api=local` (or `http://<tailscale-ip>:8000/?api=local`) in your browser.
   - `?api=local` forces the frontend to talk to your local `:8787` dev server instead of the production Cloudflare Worker configured in `js/config.js`.
   - Note: `python3 -m http.server` does not auto-serve `404.html` on missing paths; visit `/404.html` directly to preview it locally (GitHub Pages serves `404.html` automatically in production).

Run the Worker test suite anytime:
```sh
node --test worker/test/worker.test.mjs
```

## Deploying the Cloudflare Worker + D1 Backend

> **Important:** Always run `npx wrangler` commands from inside the `worker/` directory — not the repo root. The static site in the repo root is published by GitHub Pages, not Wrangler.

1. Log in to Cloudflare with Wrangler:
   ```sh
   cd worker
   npx wrangler login
   ```
2. Create the D1 database (first-time setup only):
   ```sh
   npx wrangler d1 create prestononeal-db
   ```
3. Copy the printed `database_id` into `worker/wrangler.toml`.
4. Initialize the remote D1 schema (first-time setup or after schema changes):
   ```sh
   npx wrangler d1 execute prestononeal-db --remote --file=./schema.sql
   ```
5. Deploy the Worker (on your very first deploy, Wrangler will prompt to register a free `*.workers.dev` subdomain — answer `y`):
   ```sh
   npx wrangler deploy
   ```
6. Set an admin token so you can delete spam entries via `DELETE /api/guestbook/:id` (run this after the first deploy; Wrangler will prompt you for the secret value — generate one with `openssl rand -hex 32` and save it in your password manager):
   ```sh
   npx wrangler secret put ADMIN_TOKEN
   ```
7. Copy the deployed Worker URL (`https://prestononeal-api.<subdomain>.workers.dev`) into `js/config.js` as `API_BASE_URL`, then commit and push to GitHub so GitHub Pages publishes the updated static site.

### Deleting a Guestbook Entry (Admin Moderation)

1. List guestbook entries to find the entry's `id`:
   ```sh
   curl https://prestononeal-api.prestononeal-bots.workers.dev/api/guestbook
   ```
2. Delete the entry using the `ADMIN_TOKEN` secret value you set with Wrangler:
   ```sh
   curl -X DELETE https://prestononeal-api.prestononeal-bots.workers.dev/api/guestbook/<ID> \
     -H "Authorization: Bearer <YOUR_SECRET_VALUE>"
   ```

// Configuration for the Cloudflare Worker API powering the hit counter & guestbook.
//
// After deploying `worker/` to Cloudflare (see README.md), set `API_BASE_URL`
// to your Worker URL, e.g.:
//   "https://prestononeal-api.<your-subdomain>.workers.dev"
// or a custom route like:
//   "https://api.prestononeal.com"
//
// When viewing the site on localhost / 127.0.0.1, it automatically defaults to
// "http://127.0.0.1:8787" (the local Worker dev server) unless overridden below.

window.SITE_CONFIG = {
  API_BASE_URL: "https://prestononeal-api.prestononeal-bots.workers.dev",
};

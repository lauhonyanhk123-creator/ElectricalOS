// ElectricalOS service worker
//
// Scope: makes the app installable and lets the shell (JS/CSS/fonts, plus the
// last page a user had open) keep loading with a poor or absent signal on
// site — it does NOT cache API responses. Job, certificate, quote and invoice
// data must always come from the network when it's reachable; serving stale site
// data to an electrician is worse than a slow spinner. Bump CACHE_VERSION
// whenever the caching strategy below changes so old clients drop their cache cleanly.
const CACHE_VERSION = "elos-shell-v3";
const OFFLINE_URL = "/offline.html";
// Use "/" rather than "/index.html" — Cloudflare Workers static assets
// 30x-redirect "/index.html" to "/", and browsers reject redirected cached
// responses for offline navigations.
const SHELL_URL = "/";

const PRECACHE_URLS = [
  SHELL_URL,
  OFFLINE_URL,
  "/manifest.webmanifest",
  "/icon-192.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) =>
        Promise.all(
          PRECACHE_URLS.map((url) =>
            fetch(url, { redirect: "follow" }).then((res) => {
              if (res.ok && !res.redirected) {
                return cache.put(url, res);
              }
              return undefined;
            }),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_VERSION)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Only handle same-origin GET requests. Everything else (API calls,
  // cross-origin requests, non-GET writes) passes straight through to the
  // network untouched.
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return;

  // Page navigations: try the network first (so users always get the latest
  // build and data-bearing routes), fall back to a cached copy of the same
  // page, then to the shell or offline placeholder if offline.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (
            response.ok &&
            !response.redirected &&
            response.type === "basic"
          ) {
            const copy = response.clone();
            caches
              .open(CACHE_VERSION)
              .then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(
          async () =>
            (await caches.match(request)) ||
            (await caches.match(SHELL_URL)) ||
            (await caches.match(OFFLINE_URL)),
        ),
    );
    return;
  }

  // Hashed Vite assets under /assets/ are immutable and safe to serve
  // cache-first. Unhashed files (manifest, offline.html, icons) use
  // network-first so updates land immediately.
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok && !response.redirected) {
              const copy = response.clone();
              caches
                .open(CACHE_VERSION)
                .then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok && !response.redirected && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => (await caches.match(request)) || Response.error()),
  );
});

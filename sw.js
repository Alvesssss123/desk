// Desk service worker (STEP 10, plan B). Caches the app shell only so the app opens offline and shows
// "Desk offline". Data (d/...) is never cached: always fetched fresh. Web push: N/A on plan B (Telegram only).
const SHELL = "desk-shell-v1", FILES = ["./", "index.html", "style.css", "app.js", "desk-crypto.js", "manifest.json", "icon-180.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.includes("/d/")) return;   // data: network only
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(SHELL).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request, {ignoreSearch: true})));
});

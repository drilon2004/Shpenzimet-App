/* Increment the release when changing any precached asset. */
const scope = new URL(self.registration.scope);
const prefix = "financat:" + scope.pathname + ":";
const cacheName = prefix + "4";
const files = [
  "index.html", "offline.html", "manifest.json",
  "assets/icons/mark.svg", "assets/icons/icon-192.png", "assets/icons/icon-512.png",
  "src/styles/app.css", "src/main.mjs",
  "src/crypto/envelope.mjs", "src/db/vault-repository.mjs", "src/models/vault-model.mjs",
  "src/services/vault.mjs", "src/state/store.mjs", "src/ui/components.mjs", "src/ui/strings.mjs",
  "src/models/categories.mjs", "src/services/ledger.mjs", "src/ui/finance-copy.mjs",
  "src/services/financial-plans.mjs", "src/services/recurrence.mjs", "src/ui/planning-copy.mjs",
  "src/views/planning.mjs", "src/views/planning-forms.mjs", "src/views/finance.mjs", "src/views/finance-forms.mjs", "src/utils/dates.mjs", "src/utils/errors.mjs", "src/utils/money.mjs", "src/views/screens.mjs",
  "src/services/reporting.mjs", "src/services/transaction-query.mjs", "src/ui/report-copy.mjs",
  "src/views/reports.mjs", "src/views/report-charts.mjs", "src/views/transaction-search.mjs"
];
const url = path => new URL(path, scope).href;
const allowlist = new Set(files.map(url));

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(files.map(path => new Request(url(path), { cache: "reload" })));
  })());
});

self.addEventListener("message", event => {
  if (event.data === "activate" && event.source?.url?.startsWith(scope.href)) {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const obsolete = (await caches.keys()).filter(key => key.startsWith(prefix) && key !== cacheName);
    await Promise.all(obsolete.map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const { request } = event;
  const target = new URL(request.url);
  if (request.method !== "GET" || target.origin !== scope.origin ||
      !target.pathname.startsWith(scope.pathname)) return;
  const shell = request.mode === "navigate" &&
    (target.pathname === scope.pathname || target.pathname === new URL("index.html", scope).pathname);
  if (!shell && !allowlist.has(target.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const hit = await cache.match(shell ? url("index.html") : request);
    if (hit) return hit;
    try {
      return await fetch(request);
    } catch {
      const fallback = shell && await cache.match(url("offline.html"));
      return fallback || Response.error();
    }
  })());
});

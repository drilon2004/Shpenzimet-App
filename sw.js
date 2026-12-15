/* Increment the release when changing any precached asset. */
const release = "7";
const scope = new URL(self.registration.scope);
const prefix = "financat:" + scope.pathname + ":";
const cacheName = prefix + release;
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
  "src/views/reports.mjs", "src/views/report-charts.mjs", "src/views/transaction-search.mjs",
  "src/services/pwa.mjs", "src/ui/pwa-panel.mjs",
  "src/crypto/backup.mjs", "src/services/backup-validation.mjs", "src/services/csv-export.mjs",
  "src/ui/privacy-copy.mjs", "src/views/privacy.mjs"
];
const url = path => new URL(path, scope).href;
const allowlist = new Set(files.map(url));
const index = url("index.html");
const fallback = url("offline.html");
let repairing;

function isShell(address) {
  const target = new URL(address);
  return target.origin === scope.origin &&
    (target.pathname === scope.pathname || target.pathname === new URL(index).pathname);
}

const staticRequest = address => new Request(address, {
  cache: "reload", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer"
});

async function precache() {
  const cache = await caches.open(cacheName);
  await cache.addAll([...allowlist].map(staticRequest));
  return cache;
}

async function completeCache() {
  if (!await caches.has(cacheName)) return null;
  const cache = await caches.open(cacheName);
  const keys = new Set((await cache.keys()).map(request => request.url));
  return [...allowlist].every(address => keys.has(address)) ? cache : null;
}

function repairCache() {
  if (!repairing) {
    repairing = (async () => {
      try {
        // Rebuild the entire cache only when the server still serves this release.
        const script = await fetch(staticRequest(self.location.href));
        if (!script.ok || !(await script.text()).includes("const release = " + JSON.stringify(release) + ";")) {
          return null;
        }
        return await precache();
      } catch {
        return null;
      } finally {
        repairing = undefined;
      }
    })();
  }
  return repairing;
}

self.addEventListener("install", event => {
  event.waitUntil(precache());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    const obsolete = names.filter(name => name.startsWith(prefix) && name !== cacheName &&
      /^[0-9]+$/.test(name.slice(prefix.length)));
    await Promise.all(obsolete.map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", event => {
  const port = event.ports[0];
  if (!port || !event.source?.url || !isShell(event.source.url)) return;
  if (event.data?.action === "cache-status") {
    event.waitUntil(completeCache().then(cache => port.postMessage({ ready: Boolean(cache) })));
  }
  if (event.data?.action === "activate-release") {
    event.waitUntil((async () => {
      if (!await completeCache()) return port.postMessage({ outcome: "unavailable" });
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const peers = windows.filter(client => isShell(client.url));
      if (peers.length !== 1 || peers[0].id !== event.source.id) return port.postMessage({ outcome: "otherWindows" });
      if (Date.now() > event.data.expires) return port.postMessage({ outcome: "unavailable" });
      await self.skipWaiting();
      port.postMessage({ outcome: "accepted" });
    })().catch(() => port.postMessage({ outcome: "unavailable" })));
  }
});

async function shellResponse() {
  const cache = await completeCache() ?? await repairCache();
  const shell = await cache?.match(index);
  if (shell) return shell;
  return await caches.match(fallback, { cacheName }) ?? new Response(
    '<!doctype html><html lang="sq"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pa internet · Financat e mia</title><h1>Financat e mia</h1><p>Lidhu me internetin dhe hape sërish aplikacionin për të përgatitur përdorimin pa internet.</p><a href="./">Provo përsëri</a>',
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; base-uri 'none'" } }
  );
}

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET") return;
  if (request.mode === "navigate" && isShell(request.url)) {
    event.respondWith(shellResponse());
  } else if (allowlist.has(request.url)) {
    event.respondWith((async () => {
      const cached = await caches.match(request.url, { cacheName });
      if (cached) return cached;
      const repaired = await repairCache();
      return await repaired?.match(request.url) ?? Response.error();
    })());
  }
});

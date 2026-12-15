import assert from "node:assert/strict";

export async function verifyPwa({ send, base, prefix, currentRelease, nextRelease, failedRelease,
    evaluate, go, waitFor, click, selector, screenshot, chosen, press, closed, title, submit, serveRelease, serveAvailable }) {
  const manifestResponse = await send("Page.getAppManifest");
  const manifest = JSON.parse(manifestResponse.data);
  assert.deepEqual(manifestResponse.errors ?? [], []);
  assert.equal(new URL(manifest.scope, manifestResponse.url).href, base);
  assert.equal(new URL(manifest.start_url, manifestResponse.url).href, base);
  assert.equal(new URL(manifest.id, manifestResponse.url).href, base);
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.lang, "sq");
  for (const size of [192, 512]) {
    const icon = manifest.icons.find(row => row.sizes === size + "x" + size && row.purpose.includes("maskable"));
    assert(icon);
    const response = await fetch(new URL(icon.src, base));
    assert.equal(response.status, 200);
    const png = Buffer.from(await response.arrayBuffer());
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
  const { installabilityErrors } = await send("Page.getInstallabilityErrors");
  assert.deepEqual(installabilityErrors, []);
  const cacheKey = "financat:" + prefix;
  const releaseCache = cacheKey + ":" + currentRelease;
  const nextCache = cacheKey + ":" + nextRelease;
  const oldKeys = await evaluate("caches.open(" + JSON.stringify(releaseCache) + ").then(cache=>cache.keys()).then(keys=>keys.map(k=>k.url))");
  assert(oldKeys.every(key => key.startsWith(base) && !/[?]|tests\/|\\.financat$/.test(key)));
  assert(oldKeys.includes(base + "manifest.json") && oldKeys.includes(base + "offline.html"));
  const backup = base + "fictional.financat";
  await evaluate("new Promise(resolve => { const image = new Image(); image.onload = image.onerror = () => resolve(true); image.src = " + JSON.stringify(backup) + "; })");
  assert(await evaluate("caches.match(" + JSON.stringify(backup) + ").then(hit => !hit)"));

  await go("settings", "Cilësimet");
  await waitFor(() => evaluate("document.querySelector('#offline-status')?.textContent.includes('Gati')"), "verified offline cache");
  await send("Browser.setPermission", { permission: { name: "persistent-storage" }, setting: "denied", origin: new URL(base).origin });
  await click("#request-persistence");
  await waitFor(() => evaluate("document.querySelector('#persistence-status').textContent.includes('nuk e miratoi')"), "denied persistent storage");
  await send("Browser.setPermission", { permission: { name: "persistent-storage" }, setting: "granted", origin: new URL(base).origin });
  await click("#request-persistence");
  await waitFor(() => evaluate("document.querySelector('#persistence-status').textContent.includes('e ka miratuar')"), "granted persistent storage");
  await screenshot("phase5-settings-offline-ready");

  const updateWorker = () => evaluate("navigator.serviceWorker.getRegistration().then(reg => { window.appUpdateStates = []; reg.addEventListener('updatefound', () => { const worker = reg.installing; worker.addEventListener('statechange', () => appUpdateStates.push(worker.state)); }, {once:true}); return reg.update().then(() => true, () => false); })");
  serveRelease(failedRelease);
  await updateWorker();
  await waitFor(() => evaluate("window.appUpdateStates.includes('redundant')"), "broken release fails its precache");
  assert(await evaluate("navigator.serviceWorker.getRegistration().then(reg => !!reg.active && !reg.waiting)"));
  assert(await evaluate("caches.has(" + JSON.stringify(releaseCache) + ")"));

  serveRelease(nextRelease);
  await updateWorker();
  await waitFor(() => selector("#pwa-update .update-button"), "waiting release prompts");
  await go("reports", "Pasqyra");
  await chosen("Periudha e raportit", "custom");
  await evaluate("(() => { const input = document.querySelector('.custom-period input'); input.dispatchEvent(new Event('input',{bubbles:true})); })()");
  await click(".update-button");
  assert(await evaluate("document.querySelector('.custom-period').hasAttribute('data-update-draft') && document.querySelector('#toast').textContent.includes('formularin')"));
  await evaluate("document.querySelector('.custom-period').requestSubmit()");
  await click(".quick");
  await waitFor(() => selector("dialog[open]"), "open financial sheet");
  await click(".update-button");
  assert(await selector("dialog[open]"));
  await press("Mbylle");
  await closed();

  await go("settings", "Cilësimet");
  await evaluate("(() => { const select = document.querySelector('main select'); select.value = 'dark'; select.dispatchEvent(new Event('change',{bubbles:true})); document.querySelector('.update-button').click(); if (!document.querySelector('#toast').textContent.includes('formularin')) throw Error('Update did not wait for settings write'); })()");
  await waitFor(() => evaluate("document.documentElement.dataset.theme === 'dark'"), "settings write completes");
  const { targetId: peer } = await send("Target.createTarget", { url: base, background: true });
  try {
    const { sessionId } = await send("Target.attachToTarget", { targetId: peer, flatten: true });
    await waitFor(async () => {
      const reply = await send("Runtime.evaluate", {
        expression: "document.readyState === 'complete' && Boolean(navigator.serviceWorker.controller) && Boolean(document.querySelector('form'))",
        returnByValue: true
      }, sessionId);
      return reply.result.value;
    }, "peer window is controlled and initialized");
    await send("Page.bringToFront");
    if (await selector(".credential-form")) {
      await submit(false);
      await title("Cilësimet");
    }
    await waitFor(() => selector("#pwa-update .update-button:not(:disabled)"), "first window ready for update");
    await click(".update-button");
    await waitFor(() => evaluate("document.querySelector('#toast').textContent.includes('skedat e tjera')"), "update refused with another window");
  } finally {
    await send("Target.closeTarget", { targetId: peer });
    await waitFor(async () => !(await send("Target.getTargets")).targetInfos.some(tab => tab.targetId === peer), "peer window closes");
  }

  const dbDigest = () => evaluate("new Promise((resolve,reject) => { const req = indexedDB.open(" +
    JSON.stringify(cacheKey) + "); req.onerror = reject; req.onsuccess = () => { const db = req.result; const tx = db.transaction('vault'); const get = tx.objectStore('vault').get('current'); tx.oncomplete = () => { const record = get.result; db.close(); crypto.subtle.digest('SHA-256', record.ciphertext).then(bytes => resolve([record.revision, Array.from(new Uint8Array(bytes)).join(',')]), reject); }; }; })");
  const beforeUpdate = await dbDigest();
  await evaluate("caches.open('unrelated-cache').then(() => true)");
  await send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await click(".update-button");
  await title("Hap kasafortën").catch(async error => {
    const page = await evaluate("Promise.all([navigator.serviceWorker?.getRegistration().then(reg => [reg?.active?.state, reg?.waiting?.state]), caches.keys()]).then(state => ({ heading: document.querySelector('h1')?.textContent, toast: document.querySelector('#toast')?.textContent, pending: document.querySelector('.update-button')?.disabled, state }))");
    throw new Error(error.message + " after update: " + JSON.stringify(page));
  });
  assert.deepEqual(await dbDigest(), beforeUpdate);
  assert(await evaluate("caches.keys().then(keys => keys.includes('unrelated-cache') && keys.includes(" +
    JSON.stringify(nextCache) + ") && keys.filter(key => key.startsWith(" + JSON.stringify(cacheKey + ":") + ")).length === 1)"));
  await submit(false);
  await title("Cilësimet");
  await waitFor(() => evaluate("document.querySelector('#offline-status')?.textContent.includes('Gati')"), "updated release is ready offline");

  // Page-level network emulation can leave the worker's own fetches online.
  serveAvailable(false);
  assert(await evaluate("caches.open(" + JSON.stringify(nextCache) + ").then(cache => cache.delete(" + JSON.stringify(base + "index.html") + "))"));
  await send("Page.reload");
  await title("Financat e mia");
  assert(await evaluate("document.body.textContent.includes('Provo përsëri')"));
  serveAvailable(true);
  await send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await send("Page.reload");
  await title("Hap kasafortën");
  assert.deepEqual(await dbDigest(), beforeUpdate);
  await submit(false);
  await title("Cilësimet");
  await waitFor(() => evaluate("document.querySelector('#offline-status')?.textContent.includes('Gati')"), "online repair restored the release");
  console.log("PASS: manifest installability and scope, both maskable PNGs, native prompt integration and fallback instructions, persistent storage decisions, failed precache, safe update guards, exact database preservation, cache cleanup, offline fallback and repair");
}

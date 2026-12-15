const timeout = 5000;

function askWorker(worker, data) {
  return new Promise(resolve => {
    const channel = new MessageChannel();
    const finish = result => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), timeout);
    channel.port1.onmessage = event => finish(event.data);
    try {
      worker.postMessage(data, [channel.port2]);
    } catch {
      channel.port2.close();
      finish(null);
    }
  });
}

function waitForController(workers, expected) {
  return new Promise(resolve => {
    function finish(success) {
      clearTimeout(timer);
      workers.removeEventListener("controllerchange", check);
      resolve(success);
    }
    function check() {
      if (workers.controller === expected) finish(true);
    }
    const timer = setTimeout(() => finish(false), 15_000);
    workers.addEventListener("controllerchange", check);
    check();
  });
}

export function createPwa(scope, { render, safeToUpdate, freeze, feedback }) {
  const standalone = matchMedia("(display-mode: standalone)");
  const workers = navigator.serviceWorker;
  const storage = navigator.storage;
  const status = { offline: "offlinePending", persistence: "storageChecking",
    installable: false, installed: standalone.matches, updateReady: false, applying: false };
  let registration;
  let installEvent;
  let cacheCheck = 0;
  let storageRequest = false;

  function publish(changes) {
    const changed = Object.keys(changes).some(key => status[key] !== changes[key]);
    Object.assign(status, changes);
    if (changed) render();
  }

  const persistenceSupported = typeof storage?.persisted === "function" && typeof storage?.persist === "function";

  async function checkPersistence() {
    if (!persistenceSupported) return publish({ persistence: "storageUnsupported" });
    try {
      const persisted = await storage.persisted();
      if (!storageRequest) publish({ persistence: persisted ? "storageGranted" : "storageDefault" });
    } catch {
      if (!storageRequest) publish({ persistence: "storageUnavailable" });
    }
  }

  async function requestPersistence() {
    if (!persistenceSupported || storageRequest) return;
    storageRequest = true;
    publish({ persistence: "storageChecking" });
    try {
      await storage.persist();
      const stored = await storage.persisted();
      publish({ persistence: stored ? "storageGranted" : "storageDenied" });
    } catch {
      publish({ persistence: "storageUnavailable" });
    } finally {
      storageRequest = false;
    }
  }

  async function checkCache() {
    const ticket = ++cacheCheck;
    const controller = workers?.controller;
    if (!controller) return;
    const result = await askWorker(controller, { action: "cache-status" });
    if (ticket === cacheCheck) publish({ offline: result?.ready ? "offlineReady" : "offlineError" });
  }

  function showWaiting() {
    publish({ updateReady: Boolean(registration?.waiting && workers.controller) });
  }

  function watch(worker) {
    if (!worker) return;
    worker.addEventListener("statechange", () => {
      showWaiting();
      if (worker.state === "redundant" && !workers.controller) publish({ offline: "offlineError" });
    });
  }

  async function start() {
    void checkPersistence();
    if (!workers) return publish({ offline: "offlineError" });
    try {
      workers.addEventListener("controllerchange", () => {
        showWaiting();
        void checkCache();
      });
      registration = await workers.register(new URL("sw.js", scope), { updateViaCache: "none" });
      registration.addEventListener("updatefound", () => watch(registration.installing));
      watch(registration.installing);
      showWaiting();
      void checkCache();
      window.addEventListener("online", () => {
        void registration.update().catch(() => {});
        void checkCache();
      });
    } catch {
      publish({ offline: "offlineError" });
    }
  }

  async function install() {
    if (!installEvent || status.installed) return;
    const prompt = installEvent;
    installEvent = undefined;
    try {
      // The browser prompt must be opened directly from the user's click.
      const choice = await prompt.prompt();
      publish({ installable: false, installed: status.installed || choice?.outcome === "accepted" });
    } catch {
      publish({ installable: false });
    }
  }

  async function applyUpdate() {
    if (status.applying) return;
    if (!safeToUpdate()) return feedback("updateBusy");
    const waiting = registration?.waiting;
    if (!waiting) {
      showWaiting();
      return feedback("updateUnavailable");
    }
    freeze(true);
    publish({ applying: true });
    let reloading = false;
    try {
      const result = await askWorker(waiting, { action: "activate-release", expires: Date.now() + timeout });
      if (result?.outcome === "otherWindows") return feedback("updateOtherWindows");
      if (result?.outcome !== "accepted" || !await waitForController(workers, waiting)) {
        return feedback("updateUnavailable");
      }
      reloading = true;
      location.reload();
    } finally {
      if (!reloading) {
        freeze(false);
        publish({ applying: false });
        showWaiting();
      }
    }
  }

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installEvent = event;
    publish({ installable: true });
  });
  window.addEventListener("appinstalled", () => {
    installEvent = undefined;
    publish({ installed: true, installable: false });
    void checkPersistence();
  });
  standalone.addEventListener("change", () => {
    if (standalone.matches) publish({ installed: true, installable: false });
  });

  return { status: () => ({ ...status }), start, install, requestPersistence, applyUpdate };
}

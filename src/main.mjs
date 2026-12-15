import { openRepository } from "./db/vault-repository.mjs";
import { createVaultService } from "./services/vault.mjs";
import { createStore } from "./state/store.mjs";
import { AppError, errorCode } from "./utils/errors.mjs";
import { button, el, icon, loading } from "./ui/components.mjs";
import { copy, errors, routes } from "./ui/strings.mjs";
import { credentials, screen } from "./views/screens.mjs";

import { quickFinance } from "./views/finance.mjs";
import { finance, financeErrors } from "./ui/finance-copy.mjs";
import { p, planErrors } from "./ui/planning-copy.mjs";
import { queryErrors } from "./ui/report-copy.mjs";
import { createPwa } from "./services/pwa.mjs";
import { pwaCopy, refreshPwa } from "./ui/pwa-panel.mjs";
import { privacy, privacyErrors } from "./ui/privacy-copy.mjs";
import { offsetMonth, reportingMonth, todayLocal } from "./utils/dates.mjs";

const scope = new URL("../", import.meta.url);
const main = document.querySelector("main");
const chrome = document.querySelector("#chrome");
const navigation = document.querySelector("#navigation");
const toast = document.querySelector("#toast");
const picker = document.querySelector("#backup-file-picker");
const updateRegion = document.querySelector("#pwa-update");
const tabs = ["home", "transactions", "reports", "budgets", "settings"];
const state = createStore({ phase: "loading", route: currentRoute(), revision: 0, month: todayLocal().slice(0, 7) });
const channel = typeof BroadcastChannel === "function" ?
  new BroadcastChannel("financat:" + scope.pathname) : null;
let vault;
let idleTimer;
let toastTimer;
let sheet;
let lastActivity;
let epoch = 0;
let query = "";
let reportPreference = { mode: "month" };
let backupFile;
let pickerOpen = false;
let restoreAfterUnlock = false;
let fileListener;

function currentRoute() {
  const route = location.hash.slice(2);
  return Object.hasOwn(routes, route) ? route : "home";
}

function notify(message, undo) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  if (undo) {
    const action = button(finance.undo, "secondary");
    action.addEventListener("click", undo, { once: true });
    toast.append(action);
  }
  toastTimer = setTimeout(() => { toast.textContent = ""; }, undo ? 12000 : 4500);
}

function messageFor(error) {
  const code = errorCode(error);
  if (code === "delay" || code === "failedDelay") {
    const delay = errors.delay(error.details);
    return code === "failedDelay" ? errors.credentials + " " + delay : delay;
  }
  return privacyErrors[code] ?? queryErrors[code] ?? planErrors[code] ?? financeErrors[code] ?? errors[code] ?? errors.unexpected;
}

function closeSheet() {
  if (!sheet) return;
  const closing = sheet;
  sheet = undefined;
  closing.close();
  closing.remove();
  if (history.state?.quickActions) history.replaceState(null, "");
}

function updateNavigation(route) {
  const active = ["accounts", "savings", "debts"].includes(route) ? "home" :
    route === "categories" ? "settings" : route === "recurring" ? "transactions" : route;
  for (const link of navigation.querySelectorAll("[data-route]")) {
    if (link.dataset.route === active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

let returnFocus;
let sheetBackPending = false;
function openSheet(node, trigger) {
  const { phase, status } = state.get();
  if (phase !== "open" && !(phase === "gate" && !status.exists)) return;
  if (sheetBackPending) {
    const ticket = epoch;
    window.addEventListener("popstate", () => {
      if (ticket === epoch && trigger.isConnected) openSheet(node, trigger);
    }, { once: true });
    return;
  }
  if (sheet) {
    const previous = sheet;
    sheet = undefined;
    previous.close();
    previous.remove();
  } else {
    returnFocus = trigger;
    history.pushState({ quickActions: true }, "");
  }
  sheet = node;
  main.append(node);
  node.addEventListener("close", () => {
    if (sheet !== node) return;
    sheet = undefined;
    node.remove();
    if (history.state?.quickActions) {
      sheetBackPending = true;
      history.back();
    }
    const fallback = returnFocus?.id ? document.getElementById(returnFocus.id) : null;
    const target = returnFocus?.isConnected ? returnFocus : fallback ?? main.querySelector("h1");
    target?.focus();
    returnFocus = undefined;
  });
  node.showModal();
}

function stepMonth(step) {
  const view = state.get();
  const key = view.route === "home" ? "homeMonth" : "month";
  const current = view[key] ?? reportingMonth(todayLocal(), view.settings.cycleDay);
  const shifted = offsetMonth(current, step);
  if (!shifted) return;
  state.set({ [key]: shifted });
  main.querySelector(step < 0 ? ".period-control button:first-child" : ".period-control button:last-child")?.focus();
}

function resumeRestore() {
  if (!restoreAfterUnlock || !backupFile || document.hidden) return;
  const trigger = main.querySelector("#restore-backup");
  if (!trigger) return;
  restoreAfterUnlock = false;
  trigger.click();
}

function privacyContext() {
  return {
    open: openSheet, runPrivacy, messageFor,
    discardRestore: token => vault.discardRestore(token),
    selectedBackupFile: () => backupFile,
    chooseBackupFile(listener) {
      picker.value = "";
      fileListener = listener;
      pickerOpen = true;
      picker.click();
    },
    clearBackupFile() {
      if (!pickerOpen && !restoreAfterUnlock) {
        backupFile = undefined;
        picker.value = "";
      }
    }
  };
}

picker.addEventListener("change", () => {
  pickerOpen = false;
  backupFile = picker.files[0];
  const listener = fileListener;
  fileListener = undefined;
  if (listener) listener(backupFile);
  else resumeRestore();
});
picker.addEventListener("cancel", () => {
  pickerOpen = false;
  restoreAfterUnlock = false;
  fileListener = undefined;
});

function financeContext() {
  return { ...privacyContext(), snapshot: vault.snapshot(), run: runFinance, stepMonth, processRules,
    query, setQuery: value => { query = value; }, reportPreference,
    setReportPreference: value => { reportPreference = value; } };
}

let mutationPending = false;
let processingRules = false;
let settingsPending = false;
let applyingUpdate = false;
const pwa = createPwa(scope, {
  render: () => refreshPwa(pwa, updateRegion, state.get().phase === "open"),
  safeToUpdate: () => state.get().phase === "open" && !document.hidden &&
    !sheet && !mutationPending && !processingRules && !settingsPending &&
    !document.querySelector("form[data-update-draft]:not([hidden])"),
  freeze: active => {
    applyingUpdate = active;
    for (const region of [main, chrome, navigation]) region.inert = active;
  },
  feedback: key => notify(pwaCopy[key])
});

async function processRules() {
  if (processingRules || mutationPending || settingsPending || applyingUpdate || state.get().phase !== "open") return;
  processingRules = true;
  const ticket = epoch;
  try {
    const result = await vault.processDue();
    if (ticket !== epoch) return;
    if (result.advanced) {
      state.set({ revision: state.get().revision + 1 });
      channel?.postMessage("changed");
    }
    const messages = [result.posted ? p.rulesPosted(result.posted) : "",
      result.blocked ? p.rulesBlocked : "", result.more ? p.ruleBatch : ""].filter(Boolean);
    if (messages.length) notify(messages.join(" "));
  } catch (error) {
    if (ticket === epoch && errorCode(error) === "conflict") lock();
    else if (ticket === epoch) notify(messageFor(error));
  } finally {
    processingRules = false;
    if (ticket !== epoch && state.get().phase === "open") void processRules();
  }
}

async function runFinance(command, data) {
  if (mutationPending || processingRules || settingsPending || applyingUpdate) return copy.busy;
  mutationPending = true;
  const ticket = epoch;
  try {
    await vault[command](data);
    if (ticket !== epoch) return;
    state.set({ revision: state.get().revision + 1 });
    channel?.postMessage("changed");
    recordActivity();
    if (command === "deleteTransaction") {
      notify(finance.deleted, async () => {
        const message = await runFinance("undoTransaction", data);
        if (message && ticket === epoch) notify(message);
      });
    } else if (command !== "saveFilters") notify(command === "undoTransaction" ? finance.restored : finance.saved);
  } catch (error) {
    if (ticket !== epoch) return;
    if (errorCode(error) === "conflict") lock();
    return messageFor(error);
  } finally {
    mutationPending = false;
    if (["saveRule", "setRuleState", "toggleCategory"].includes(command) || ticket !== epoch) void processRules();
  }
}

async function runPrivacy(command, data) {
  if (mutationPending || processingRules || settingsPending || applyingUpdate) throw new AppError("privacyBusy");
  mutationPending = true;
  const ticket = epoch;
  try {
    const result = await vault[command](data);
    if (ticket !== epoch) throw new AppError("interrupted");
    if (command === "restoreBackup" || command === "resetVault") {
      channel?.postMessage("changed");
      lock(false);
      const current = epoch;
      await refreshGate(current);
      if (epoch === current) notify(command === "restoreBackup" ? privacy.restored : privacy.resetDone);
    } else if (command === "changeCredential" || command === "markBackup") {
      if (command === "markBackup") state.set({ settings: result, revision: state.get().revision + 1 });
      channel?.postMessage("changed");
      if (command === "changeCredential") notify(privacy.changed);
    }
    return result;
  } catch (error) {
    if (ticket === epoch && errorCode(error) === "conflict") lock();
    throw error;
  } finally {
    mutationPending = false;
  }
}

function buildShell() {
  const lockButton = button(copy.lock, "secondary", "lock");
  lockButton.addEventListener("click", lock);
  chrome.replaceChildren(el("header", { class: "topbar" },
    el("a", { class: "brand-lockup", href: "#/home" },
      el("span", { class: "brand-symbol" }, icon("brand")), copy.app), lockButton));
  const quick = button(copy.quick, "primary", "plus");
  quick.classList.add("quick");
  quick.setAttribute("aria-label", copy.quick);
  quick.setAttribute("aria-haspopup", "dialog");
  const label = el("span", { class: "quick-label" }, copy.quick);
  quick.lastChild.replaceWith(label);
  quick.addEventListener("click", () => openSheet(quickFinance(financeContext()), quick));
  const nav = el("nav", { class: "tabs", "aria-label": copy.navigation },
    ...tabs.map(route => el("a", { href: "#/" + route, "data-route": route }, icon(route), routes[route])));
  navigation.replaceChildren(quick, nav);
}

state.subscribe((next, previous) => {
  if (next.phase === previous.phase && next.route === previous.route &&
      next.status === previous.status && next.problem === previous.problem &&
      next.revision === previous.revision && next.month === previous.month && next.homeMonth === previous.homeMonth) {
    if (next.settings) document.documentElement.dataset.theme = next.settings.theme;
    return;
  }
  const refresh = next.phase === "open" && previous.phase === "open" && next.route === previous.route;
  if (!refresh) closeSheet();
  const open = next.phase === "open";
  document.documentElement.dataset.theme = open ? next.settings.theme : "system";
  chrome.hidden = navigation.hidden = !open;
  document.body.classList.toggle("unlocked", open);
  if (open) {
    if (previous.phase !== "open") buildShell();
    updateNavigation(next.route);
    const page = screen(next.route, { ...next, ...financeContext(), update, lock, pwa });
    if (refresh) main.firstElementChild.replaceWith(page);
    else main.replaceChildren(page);
  } else {
    chrome.replaceChildren();
    navigation.replaceChildren();
    clearTimeout(toastTimer);
    toast.textContent = "";
    if (next.phase === "gate") main.replaceChildren(credentials(next.status, authenticate, privacyContext()));
    if (next.phase === "loading") main.replaceChildren(loading());
    if (next.phase === "error") {
      const retry = button(copy.reload, "secondary");
      retry.addEventListener("click", () => location.reload());
      main.replaceChildren(el("div", { class: "page" }, el("h1", { tabindex: -1 }, copy.app),
        el("p", { role: "alert" }, next.problem), retry));
    }
  }
  refreshPwa(pwa, updateRegion, open);
  if (!refresh) main.querySelector("h1")?.focus();
  resumeRestore();
});

async function refreshGate(ticket = epoch) {
  try {
    const status = await vault.status();
    if (ticket === epoch) state.set({ phase: "gate", status });
  } catch (error) {
    if (ticket === epoch) state.set({ phase: "error", problem: messageFor(error) });
  }
}

function lock(refresh = true) {
  epoch += 1;
  vault?.lock();
  if (pickerOpen || restoreAfterUnlock) {
    restoreAfterUnlock = true;
    fileListener = undefined;
  } else privacyContext().clearBackupFile();
  query = "";
  reportPreference = { mode: "month" };
  clearTimeout(idleTimer);
  returnFocus = undefined;
  lastActivity = undefined;
  state.set({ phase: "loading", settings: undefined, status: undefined, homeMonth: undefined });
  if (refresh && vault) void refreshGate();
}

async function authenticate(mode, credential, confirmation) {
  const ticket = epoch;
  const existing = state.get().status.exists;
  try {
    const settings = existing ? await vault.unlock(credential) : await vault.setup(mode, credential, confirmation);
    if (ticket !== epoch) return;
    if (document.hidden) return lock(false);
    lastActivity = undefined;
    state.set({ phase: "open", settings, status: undefined, route: currentRoute() });
    if (!existing) channel?.postMessage("changed");
    recordActivity();
    void processRules();
  } catch (error) {
    if (ticket !== epoch || errorCode(error) === "interrupted") return;
    if (errorCode(error) === "conflict") {
      lock();
      setTimeout(() => { if (state.get().phase === "gate") notify(errors.conflict); }, 150);
    }
    return messageFor(error);
  }
}

async function update(patch) {
  const ticket = epoch;
  const previous = state.get().settings;
  if (mutationPending || processingRules || settingsPending || applyingUpdate) {
    notify(copy.busy);
    return previous;
  }
  settingsPending = true;
  try {
    const settings = await vault.updateSettings(patch);
    if (ticket !== epoch) return previous;
    state.set({ settings, homeMonth: patch.cycleDay === undefined ? state.get().homeMonth : undefined });
    channel?.postMessage("changed");
    notify(copy.saved);
    recordActivity();
    return settings;
  } catch (error) {
    if (ticket !== epoch) return previous;
    if (errorCode(error) === "conflict") lock();
    else notify(messageFor(error));
    return previous;
  } finally {
    settingsPending = false;
  }
}

function enforceIdle() {
  if (state.get().phase !== "open") return;
  const remaining = lastActivity + state.get().settings.idleMinutes * 60_000 - Date.now();
  if (remaining <= 0) lock();
  else idleTimer = setTimeout(enforceIdle, remaining);
}

function recordActivity() {
  if (state.get().phase !== "open") return;
  if (lastActivity !== undefined && Date.now() - lastActivity >= state.get().settings.idleMinutes * 60_000) {
    lock();
    return;
  }
  lastActivity = Date.now();
  clearTimeout(idleTimer);
  enforceIdle();
}

async function start() {
  main.replaceChildren(loading());
  try {
    if (!isSecureContext || !crypto.subtle || self !== top) throw new AppError("secure");
    const repository = await openRepository("financat:" + scope.pathname, {
      onBlocked: () => state.set({ phase: "error", problem: errors.blocked }),
      onVersionChange: () => {
        lock(false);
        state.set({ phase: "error", problem: errors.storageVersion });
      }
    });
    vault = createVaultService(repository);
    await refreshGate();
    void pwa.start();
  } catch (error) {
    state.set({ phase: "error", problem: messageFor(error) });
  }
}

window.addEventListener("hashchange", () => state.set({ route: currentRoute() }));
window.addEventListener("popstate", () => {
  sheetBackPending = false;
  if (sheet && !history.state?.quickActions) {
    const trigger = returnFocus;
    closeSheet();
    returnFocus = undefined;
    if (trigger?.isConnected) trigger.focus();
    else main.querySelector("h1")?.focus();
  }
});
document.querySelector(".skip-link").addEventListener("click", event => {
  event.preventDefault();
  main.focus();
});
document.addEventListener("visibilitychange", () => {
  if (!vault || state.get().phase === "error") return;
  if (document.hidden) lock(false);
  else if (state.get().phase === "loading") void refreshGate();
});
window.addEventListener("pagehide", () => { if (vault) lock(false); });
window.addEventListener("pageshow", event => { if (event.persisted && vault) void refreshGate(); });
for (const event of ["pointerdown", "keydown", "input", "scroll"]) {
  document.addEventListener(event, recordActivity, { passive: true, capture: true });
}
channel?.addEventListener("message", event => {
  if (event.data === "changed" && ["open", "gate"].includes(state.get().phase)) lock();
});
if (history.state?.quickActions) history.replaceState(null, "");
void start();

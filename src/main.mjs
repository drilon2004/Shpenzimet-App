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
import { todayLocal } from "./utils/dates.mjs";

const scope = new URL("../", import.meta.url);
const main = document.querySelector("main");
const chrome = document.querySelector("#chrome");
const navigation = document.querySelector("#navigation");
const toast = document.querySelector("#toast");
const tabs = ["home", "transactions", "reports", "budgets", "settings"];
const state = createStore({ phase: "loading", route: currentRoute(), offline: "offlinePending", revision: 0, month: todayLocal().slice(0, 7) });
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
  return queryErrors[code] ?? planErrors[code] ?? financeErrors[code] ?? errors[code] ?? errors.unexpected;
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
  if (state.get().phase !== "open") return;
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
  const [year, month] = state.get().month.split("-").map(Number);
  const date = new Date(Date.UTC(2000, 0, 1));
  date.setUTCFullYear(year, month - 1 + step, 1);
  state.set({ month: date.toISOString().slice(0, 7) });
  main.querySelector(step < 0 ? ".period-control button:first-child" : ".period-control button:last-child")?.focus();
}

function financeContext() {
  return { snapshot: vault.snapshot(), open: openSheet, messageFor, run: runFinance, stepMonth, processRules,
    query, setQuery: value => { query = value; }, reportPreference,
    setReportPreference: value => { reportPreference = value; } };
}

let mutationPending = false;
let processingRules = false;

async function processRules() {
  if (processingRules || mutationPending || state.get().phase !== "open") return;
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
  if (mutationPending || processingRules) return copy.busy;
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
  if (next.offline !== previous.offline) {
    const status = document.querySelector("#offline-status");
    if (status) status.textContent = copy[next.offline];
  }
  if (next.phase === previous.phase && next.route === previous.route &&
      next.status === previous.status && next.problem === previous.problem &&
      next.revision === previous.revision && next.month === previous.month) {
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
    const page = screen(next.route, { ...next, ...financeContext(), update, lock });
    if (refresh) main.firstElementChild.replaceWith(page);
    else main.replaceChildren(page);
  } else {
    chrome.replaceChildren();
    navigation.replaceChildren();
    clearTimeout(toastTimer);
    toast.textContent = "";
    if (next.phase === "gate") main.replaceChildren(credentials(next.status, authenticate));
    if (next.phase === "loading") main.replaceChildren(loading());
    if (next.phase === "error") {
      const retry = button(copy.reload, "secondary");
      retry.addEventListener("click", () => location.reload());
      main.replaceChildren(el("div", { class: "page" }, el("h1", { tabindex: -1 }, copy.app),
        el("p", { role: "alert" }, next.problem), retry));
    }
  }
  if (!refresh) main.querySelector("h1")?.focus();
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
  query = "";
  reportPreference = { mode: "month" };
  clearTimeout(idleTimer);
  returnFocus = undefined;
  lastActivity = undefined;
  state.set({ phase: "loading", settings: undefined, status: undefined });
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
  try {
    const settings = await vault.updateSettings(patch);
    if (ticket !== epoch) return previous;
    state.set({ settings });
    channel?.postMessage("changed");
    notify(copy.saved);
    recordActivity();
    return settings;
  } catch (error) {
    if (ticket !== epoch) return previous;
    if (errorCode(error) === "conflict") lock();
    else notify(messageFor(error));
    return previous;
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

async function prepareOffline() {
  if (!("serviceWorker" in navigator)) return state.set({ offline: "offlineError" });
  try {
    const registration = await navigator.serviceWorker.register(new URL("sw.js", scope));
    const showUpdate = () => {
      if (!registration.waiting || !navigator.serviceWorker.controller ||
          chrome.querySelector(".update-button")) return;
      const updateButton = button(copy.update + " " + copy.reload, "secondary");
      updateButton.classList.add("update-button");
      updateButton.addEventListener("click", () => {
        const waiting = registration.waiting;
        if (!waiting) return location.reload();
        navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
        waiting.postMessage("activate");
      });
      chrome.append(updateButton);
    };
    const controlled = () => {
      if (navigator.serviceWorker.controller) state.set({ offline: "offlineReady" });
      showUpdate();
    };
    navigator.serviceWorker.addEventListener("controllerchange", controlled);
    registration.addEventListener("updatefound", () => {
      const worker = registration.installing;
      worker?.addEventListener("statechange", () => {
        showUpdate();
        if (worker.state === "redundant" && !navigator.serviceWorker.controller) {
          state.set({ offline: "offlineError" });
        }
      });
    });
    state.subscribe(next => { if (next.phase === "open") showUpdate(); });
    controlled();
  } catch {
    state.set({ offline: "offlineError" });
  }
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
    void prepareOffline();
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

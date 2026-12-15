import { copy, routes, themeLabels } from "../ui/strings.mjs";
import { badge, button, el, field, icon, select } from "../ui/components.mjs";
import { idleOptions } from "../models/vault-model.mjs";
import { financeScreen, periodControl } from "./finance.mjs";
import { reportsScreen } from "./reports.mjs";
import { planningScreen } from "./planning.mjs";
import { p } from "../ui/planning-copy.mjs";
import { credentialButton, privacyPanel, reminderCard, restoreButton } from "./privacy.mjs";
import { privacy } from "../ui/privacy-copy.mjs";
import { formatLocalDate } from "../utils/dates.mjs";
import { pwaCopy } from "../ui/pwa-panel.mjs";

export function credentials(status, submit, context) {
  const setup = !status.exists;
  const methods = { passphrase: copy.passphraseMethod, pin: copy.pinMethod };
  const method = select(methods, "passphrase");
  const secret = el("input", { type: "password", name: "credential", maxlength: 256,
    autocomplete: setup ? "new-password" : "current-password", "aria-describedby": "credential-help credential-error" });
  const confirmation = el("input", { type: "password", name: "confirmation", maxlength: 256,
    autocomplete: "new-password", "aria-describedby": "credential-error" });
  const secretField = field(copy.passphraseLabel, secret);
  const hint = el("p", { class: "hint", id: "credential-help" });
  const error = el("p", { class: "error", id: "credential-error", role: "alert" });
  const action = button(setup ? copy.create : copy.unlock, "primary", "lock", "submit");
  const form = el("form", { class: "credential-form", novalidate: "" },
    setup ? field(copy.method, method) : null, secretField, hint,
    setup ? field(copy.confirm, confirmation) : null, error, action);
  form.setAttribute("aria-busy", "false");

  function configure() {
    const pin = (setup ? method.value : status.mode) === "pin";
    secretField.firstChild.textContent = pin ? copy.pinLabel : copy.passphraseLabel;
    for (const input of [secret, confirmation]) {
      input.inputMode = pin ? "numeric" : "text";
      input.maxLength = pin ? 6 : 256;
      input.value = "";
    }
    hint.textContent = setup ? (pin ? copy.pinWarning : copy.passphraseHelp) : "";
    hint.classList.toggle("warning", setup && pin);
    error.textContent = "";
  }
  configure();
  method.addEventListener("change", configure);

  function busy(value) {
    for (const control of form.elements) control.disabled = value;
    form.setAttribute("aria-busy", String(value));
    action.lastChild.textContent = value ? copy.busy : setup ? copy.create : copy.unlock;
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const mode = setup ? method.value : status.mode;
    const result = submit(mode, secret.value, confirmation.value);
    secret.value = confirmation.value = "";
    error.textContent = "";
    busy(true);
    const message = await result;
    if (!form.isConnected) return;
    busy(false);
    error.textContent = message ?? "";
    if (message) secret.focus();
  });

  return el("section", { class: "gate" }, el("div", { class: "gate-art" },
    badge("brand", "brand"), el("p", { class: "gate-brand" }, copy.app)),
    el("div", { class: "gate-content" },
      el("h1", { tabindex: -1 }, setup ? copy.setup : copy.unlock),
      el("p", { class: "muted" }, setup ? copy.intro : copy.locked), form,
      el("p", { class: "recovery" }, icon("lock"), copy.recovery),
      setup ? restoreButton(context) : null,
      setup ? el("details", { class: "pwa-guide" }, el("summary", {}, pwaCopy.guide), el("div", { "data-pwa-panel": "compact" })) : null));
}

function settingsPage(context) {
  const { update, lock, settings } = context;
  const theme = select(themeLabels, settings.theme);
  const idle = select(Object.fromEntries(idleOptions.map(value => [value, copy.minutes(value)])), settings.idleMinutes);
  const date = select(Object.fromEntries(["long", "short", "iso"].map(value =>
    [value, formatLocalDate("2026-12-15", value)])), settings.dateFormat ?? "long");
  const cycle = select(Object.fromEntries(Array.from({ length: 31 }, (_, index) => [index + 1, String(index + 1)])),
    String(settings.cycleDay ?? 1));
  const controls = [theme, idle, date, cycle];
  const save = async (patch, source) => {
    for (const control of controls) control.disabled = true;
    const next = await update(patch);
    if (!source.isConnected) return;
    theme.value = next.theme;
    idle.value = next.idleMinutes;
    date.value = next.dateFormat ?? "long";
    cycle.value = String(next.cycleDay ?? 1);
    for (const control of controls) control.disabled = false;
    source.focus();
  };
  theme.addEventListener("change", () => save({ theme: theme.value }, theme));
  idle.addEventListener("change", () => save({ idleMinutes: Number(idle.value) }, idle));
  date.addEventListener("change", () => save({ dateFormat: date.value }, date));
  cycle.addEventListener("change", () => save({ cycleDay: Number(cycle.value) }, cycle));
  const lockButton = button(copy.lock, "secondary", "lock");
  lockButton.addEventListener("click", lock);
  return el("div", { class: "settings-grid" },
    el("section", { class: "card" }, el("h2", {}, copy.appearance), field(copy.theme, theme),
      el("a", { class: "button secondary", href: "#/categories" }, p.categories)),
    el("section", { class: "card" }, el("h2", {}, copy.security), field(copy.idle, idle),
      el("div", { class: "plan-actions" }, lockButton, credentialButton(context))),
    el("section", { class: "card" }, el("h2", {}, "Datat dhe raportimi"), field(privacy.dates, date),
      field(privacy.cycle, cycle), el("p", { class: "muted" }, privacy.cycleHelp)),
    privacyPanel(context),
    el("section", { class: "card install-card" }, el("h2", {}, copy.installation),
      el("div", { "data-pwa-panel": "full" })));
}

export function screen(route, options) {
  const heading = el("header", { class: "page-heading" }, el("h1", { tabindex: -1 }, routes[route]));
  const content = route === "settings" ? settingsPage(options) :
    route === "reports" ? reportsScreen(options) :
    ["budgets", "savings", "debts", "categories", "recurring"].includes(route) ?
      planningScreen(route, { ...options, periodControl, allowFuture: route === "budgets" }) :
    financeScreen(route, options);
  return el("div", { class: "page" }, heading, route === "home" ? reminderCard(options.settings) : null, content);
}

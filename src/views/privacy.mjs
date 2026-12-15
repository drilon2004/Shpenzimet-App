import { badge, button, dialog, el, field, select } from "../ui/components.mjs";
import { copy } from "../ui/strings.mjs";
import { privacy as s } from "../ui/privacy-copy.mjs";
import { filtersCopy as filterCopy } from "../ui/report-copy.mjs";
import { AppError } from "../utils/errors.mjs";
import { backupDue, formatLocalDate, todayLocal } from "../utils/dates.mjs";
import { makeCsv } from "../services/csv-export.mjs";
import { project } from "../services/ledger.mjs";
import { prepareSearch, validateFilters } from "../services/transaction-query.mjs";
import { describeTransaction } from "./finance.mjs";
import { editor } from "./finance-forms.mjs";

const password = (name, autocomplete = "off") => el("input", { name, type: "password",
  maxlength: 256, autocomplete });

function take(...controls) {
  const values = controls.map(control => control.value);
  controls.forEach(control => { control.value = ""; });
  return values;
}

function credentialFields() {
  const mode = select({ passphrase: copy.passphraseMethod, pin: copy.pinMethod }, "passphrase");
  mode.name = "credentialMode";
  const next = password("newCredential", "new-password");
  const repeat = password("confirmation", "new-password");
  const label = field(s.nextPassword, next);
  const hint = el("p", { class: "hint" });
  function paint() {
    const pin = mode.value === "pin";
    take(next, repeat);
    for (const element of [next, repeat]) {
      element.inputMode = pin ? "numeric" : "text";
      element.maxLength = pin ? 6 : 256;
    }
    label.firstChild.textContent = pin ? s.nextPin : s.nextPassword;
    hint.textContent = pin ? copy.pinWarning : copy.passphraseHelp;
    hint.classList.toggle("warning", pin);
  }
  mode.addEventListener("change", paint);
  paint();
  return {
    fields: [field(s.newMethod, mode), label, field(copy.confirm, repeat), hint, el("p", { class: "muted" }, copy.recovery)],
    values() {
      const [credential, confirmation] = take(next, repeat);
      return { mode: mode.value, credential, confirmation };
    }
  };
}

function changeEditor(context) {
  const current = password("currentCredential", "current-password");
  const credential = credentialFields();
  return editor(s.change, [field(s.current, current), ...credential.fields], async () => {
    const [old] = take(current);
    await context.runPrivacy("changeCredential", { current: old, ...credential.values() });
  }, context);
}

function downloadDialog(title, text, label, filename, type, body, afterClick) {
  const address = URL.createObjectURL(new Blob([body], { type }));
  const link = el("a", { class: "button primary", href: address, download: filename }, label);
  if (afterClick) link.addEventListener("click", afterClick, { once: true });
  const node = dialog(title, el("div", { class: "finance-detail" }, el("p", {}, text), link), "sheet");
  node.addEventListener("close", () => URL.revokeObjectURL(address), { once: true });
  return node;
}

function backupEditor(context, trigger) {
  const secret = password("backupPassword");
  const repeat = password("backupConfirmation");
  const node = editor(s.create, [el("p", {}, s.backupHelp), field(s.password, secret),
    field(s.confirmPassword, repeat)], async () => {
    const [password, confirmation] = take(secret, repeat);
    const backup = await context.runPrivacy("createBackup", { password, confirmation });
    if (!node.open || !node.isConnected) return;
    context.open(downloadDialog(s.backups, s.ready, s.download, "financat-e-mia-" + backup.date + ".json",
      "application/json", backup.body, async event => {
        const result = event.currentTarget.closest("dialog");
        const status = el("p", { role: "status" });
        result.querySelector(".finance-detail").append(status);
        try {
          await context.runPrivacy("markBackup");
          status.textContent = s.backupRecorded;
        } catch (error) {
          status.textContent = context.messageFor(error);
        }
      }), trigger);
  }, context, s.create);
  return node;
}

function confirmRestore(context, trigger, summary) {
  const credential = credentialFields();
  const saveFirst = button(s.keepCopy, "secondary");
  saveFirst.addEventListener("click", () => context.open(backupEditor(context, trigger), trigger));
  const node = editor(s.confirmRestore, [
    el("p", {}, s.verified(summary.accounts, summary.events)),
    summary.replacing ? el("p", { class: "warning" }, s.replacement) : null,
    summary.replacing ? el("div", { class: "finance-detail" }, el("p", {}, s.protectExisting), saveFirst) : null,
    el("p", { class: "muted" }, s.newVault), ...credential.fields
  ], async () => {
    await context.runPrivacy("restoreBackup", { token: summary.token, ...credential.values() });
  }, context, summary.replacing ? s.replace : s.confirmRestore);
  node.addEventListener("close", () => context.discardRestore(summary.token), { once: true });
  return node;
}

export function restoreButton(context) {
  const trigger = button(s.restore, "secondary");
  trigger.id = "restore-backup";
  trigger.addEventListener("click", () => {
    const pick = button(s.file, "secondary");
    const name = el("p", { role: "status" }, context.selectedBackupFile()?.name ?? "");
    pick.addEventListener("click", () => context.chooseBackupFile(file => { name.textContent = file?.name ?? ""; }));
    const secret = password("backupPassword");
    let advanced = false;
    const node = editor(s.restore, [pick, name, field(s.password, secret)], async () => {
      const [password] = take(secret);
      const summary = await context.runPrivacy("prepareRestore", { file: context.selectedBackupFile(), password });
      if (!node.open || !node.isConnected) {
        context.discardRestore(summary.token);
        return;
      }
      advanced = true;
      context.clearBackupFile();
      context.open(confirmRestore(context, trigger, summary), trigger);
    }, context, s.verify);
    node.addEventListener("close", () => {
      if (!advanced) context.discardRestore();
      context.clearBackupFile();
    }, { once: true });
    context.open(node, trigger);
  });
  return trigger;
}

function csvEditor(context, trigger) {
  const mode = select({ all: s.all, filtered: s.filtered, range: s.range }, "all");
  mode.name = "csvScope";
  const start = el("input", { type: "date", name: "csvStart" });
  const end = el("input", { type: "date", name: "csvEnd", max: todayLocal() });
  const dates = el("div", { class: "form-grid range-fields", hidden: "" },
    field(filterCopy.start, start), field(filterCopy.end, end));
  mode.addEventListener("change", () => { dates.hidden = mode.value !== "range"; });
  return editor(s.export, [el("p", { class: "warning" }, s.csvNotice), field(s.scope, mode), dates,
    el("p", { class: "muted" }, s.csvHelp)], () => {
    const { snapshot } = context;
    const data = project(snapshot);
    let rows = data.events;
    if (mode.value === "filtered") {
      const descriptionContext = { data, categories: new Map(snapshot.categories.map(row => [row.id, row])) };
      rows = prepareSearch(rows, data.accounts, event => describeTransaction(descriptionContext, event))(
        validateFilters(snapshot.settings.filters), context.query
      ).rows;
    }
    if (mode.value === "range") {
      if (!start.value || !end.value || end.value > todayLocal()) throw new AppError("filterDates");
      const range = validateFilters({ start: start.value, end: end.value });
      rows = rows.filter(row => row.date >= range.start && row.date <= range.end);
    }
    if (!rows.length) throw new AppError("csvEmpty");
    context.open(downloadDialog(s.export, s.csvReady(rows.length) + " " + s.csvNotice, s.downloadCsv,
      "financat-e-mia-" + todayLocal() + ".csv", "text/csv;charset=utf-8", makeCsv(snapshot, rows)), trigger);
  }, context, s.prepareCsv);
}

export function credentialButton(context) {
  const trigger = button(s.change, "secondary", "lock");
  trigger.addEventListener("click", () => context.open(changeEditor(context), trigger));
  return trigger;
}

export function privacyPanel(context) {
  const backup = button(s.create, "primary");
  const csv = button(s.export, "secondary");
  const reset = button(s.reset, "danger");
  backup.addEventListener("click", () => context.open(backupEditor(context, backup), backup));
  csv.addEventListener("click", () => context.open(csvEditor(context, csv), csv));
  reset.addEventListener("click", () => {
    const current = password("resetCredential", "current-password");
    const confirm = el("input", { type: "checkbox", name: "resetConfirmed" });
    context.open(editor(s.reset, [el("p", { class: "warning" }, s.resetWarning),
      field(s.current, current), el("label", { class: "reset-check" }, confirm, s.resetCheck)], async () => {
      const [old] = take(current);
      await context.runPrivacy("resetVault", { current: old, confirmed: confirm.checked });
    }, context, s.reset), reset);
  });
  const settings = context.snapshot.settings;
  const date = settings.lastBackupDate;
  return el("section", { class: "card privacy-card" }, el("h2", {}, s.backups),
    el("p", { class: backupDue(settings) ? "warning" : "muted" }, backupDue(settings) ? s.reminder :
      date ? s.latest + " · " + formatLocalDate(date, settings.dateFormat) : s.never),
    el("div", { class: "plan-actions" }, backup, restoreButton(context), csv, reset));
}

export function reminderCard(settings) {
  if (!backupDue(settings)) return null;
  const link = el("a", { class: "button secondary", href: "#/settings" }, s.backups);
  return el("section", { class: "card split backup-reminder" }, badge("lock"), el("p", {}, s.reminder), link);
}

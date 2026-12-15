import { badge, button, dialog, el, field, select } from "../ui/components.mjs";
import { copy } from "../ui/strings.mjs";
import { colorLabels, finance as f, iconLabels, kindLabels, quickLabels, types } from "../ui/finance-copy.mjs";
import { todayLocal } from "../utils/dates.mjs";
import { parseCents } from "../utils/money.mjs";

export function decimal(cents) {
  const magnitude = BigInt(Math.abs(cents));
  return (cents < 0 ? "-" : "") + String(magnitude / 100n) + "," + String(magnitude % 100n).padStart(2, "0");
}
export const decimalInput = (name, value = "") => el("input", {
  name, type: "text", value, inputmode: "decimal", autocomplete: "off", placeholder: f.amountHint
});
const options = rows => Object.fromEntries(rows.map(row => [row.id, row.name]));

export function editor(title, fields, action, context, submitLabel = f.save) {
  const error = el("p", { class: "error", role: "alert" });
  const submit = button(submitLabel, "primary", null, "submit");
  const form = el("form", { class: "finance-form", novalidate: "" }, ...fields, error, submit);
  const node = dialog(title, form, "sheet");
  let pending = false;
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (pending) return;
    pending = true;
    submit.disabled = true;
    error.textContent = "";
    form.setAttribute("aria-busy", "true");
    let message;
    try { message = await action(); } catch (failure) { message = context.messageFor(failure); }
    if (!node.isConnected) return;
    if (!message) return node.close();
    error.textContent = message;
    pending = false;
    submit.disabled = false;
    form.setAttribute("aria-busy", "false");
  });
  node.addEventListener("cancel", event => { if (pending) event.preventDefault(); });
  node.querySelector("header button").addEventListener("click", event => {
    if (pending) event.stopImmediatePropagation();
  }, true);
  return node;
}

export function accountEditor(context, account) {
  const name = el("input", { name: "name", maxlength: 100, value: account?.name ?? "" });
  const type = select(types, account?.type ?? "cash");
  const icon = select(iconLabels, account?.icon ?? "brand");
  const color = select(colorLabels, account?.color ?? "green");
  const banks = context.snapshot.accounts.filter(row => row.type === "bank" && !row.archived);
  const bank = select({ "": "Zgjidh llogarinë bankare", ...options(banks) }, account?.bankId ?? "");
  const opening = decimalInput("opening");
  const bankField = field(f.bank, bank);
  const openingField = field(f.opening, opening);
  const hint = el("p", { class: "hint" }, f.openingHelp);
  const preview = el("div", { class: "choice-preview" });
  const defaultIcons = { cash: "brand", bank: "accounts", card: "card" };
  type.addEventListener("change", () => { icon.value = defaultIcons[type.value]; });
  function refresh() {
    bankField.hidden = type.value !== "card";
    openingField.hidden = hint.hidden = type.value === "card";
    preview.replaceChildren(badge(icon.value, "tone-" + color.value));
  }
  type.disabled = bank.disabled = Boolean(account);
  for (const control of [type, icon, color]) control.addEventListener("change", refresh);
  refresh();
  return editor(account ? f.editAccount : f.addAccount, [
    field(f.name, name), field(f.type, type), bankField,
    ...(!account ? [openingField, hint] : []),
    el("div", { class: "form-grid" }, field(f.icon, icon), field(f.color, color)), preview
  ], () => {
    const raw = opening.value.trim().replace("−", "-");
    const openingCents = account || type.value === "card" || !raw ? 0 :
      (raw.startsWith("-") ? -parseCents(raw.slice(1)) : parseCents(raw));
    return context.run("saveAccount", { id: account?.id, name: name.value, type: type.value,
      icon: icon.value, color: color.value, bankId: type.value === "card" ? bank.value : undefined, openingCents });
  }, context);
}

export function transactionEditor(context, kind, event, defaultAccount) {
  const transfer = kind === "transfer";
  const active = context.snapshot.accounts.filter(row => !row.archived);
  const source = event?.sourceAccountId ?? event?.accountId ??
    defaultAccount ?? context.snapshot.settings.recent?.[kind]?.accountId;
  const candidates = active.filter(row => !transfer ||
    (row.bankId ?? row.id) !== (active.find(account => account.id === source)?.bankId ?? source));
  const destination = event?.destinationAccountId ?? candidates[0]?.id;
  const accountOptions = prior => ({ "": "Zgjidh llogarinë", ...options(
    context.snapshot.accounts.filter(row => !row.archived || row.id === prior)) });
  const first = select(accountOptions(source), active.some(row => row.id === source) || event ? source :
    active.length === 1 ? active[0].id : "");
  const second = select(accountOptions(destination), destination ?? "");
  const categories = context.snapshot.categories.filter(row => row.direction === kind && (!row.archived || row.id === event?.categoryId));
  const preferred = event?.categoryId ?? context.snapshot.settings.recent?.[kind]?.categoryId;
  const caption = el("span");
  const picker = el("details", { class: "category-picker" }, el("summary", {}, caption));
  const group = el("fieldset", {}, el("legend", {}, f.category));
  for (const row of categories) {
    const radio = el("input", { type: "radio", name: "category", value: row.id });
    radio.checked = row.id === preferred;
    radio.addEventListener("change", () => renderCategory(row));
    group.append(el("label", { class: "category-choice" }, radio, badge(row.icon, "tone-" + row.color), row.name));
  }
  function renderCategory(row) {
    caption.replaceChildren(...(row ? [badge(row.icon, "tone-" + row.color), row.name] : ["Zgjidh kategorinë"]));
  }
  renderCategory(categories.find(row => row.id === preferred));
  picker.append(group);
  const amount = decimalInput("amount", event ? decimal(event.amountCents) : "");
  amount.classList.add("amount-input");
  const linkedFee = context.snapshot.events.find(row => row.relatedEventId === event?.id && !row.deletedAt && row.relatedEventId);
  const fee = decimalInput("fee", linkedFee ? decimal(linkedFee.amountCents) : "");
  const date = el("input", { type: "date", name: "date", value: event?.date ?? todayLocal(), max: todayLocal() });
  const note = el("textarea", { maxlength: 500, rows: 2, name: "note" }, event?.note ?? "");
  return editor(event ? f.edit + " · " + kindLabels[kind] : quickLabels[kind], [
    field(f.amount, amount), field(transfer ? f.from : f.account, first),
    ...(transfer ? [field(f.to, second), field(f.fee, fee)] : [el("div", { class: "field" }, el("span", {}, f.category), picker)]),
    field(f.date, date), field(f.note, note)
  ], () => context.run("saveTransaction", { id: event?.id, kind, amountCents: parseCents(amount.value),
    accountId: first.value, sourceAccountId: first.value, destinationAccountId: second.value,
    categoryId: group.querySelector(":checked")?.value, feeCents: fee.value.trim() ? parseCents(fee.value) : 0,
    date: date.value, note: note.value }), context);
}

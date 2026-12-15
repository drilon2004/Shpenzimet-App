import { badge, el, field, select } from "../ui/components.mjs";
import { finance as f, colorLabels, iconLabels, kindLabels } from "../ui/finance-copy.mjs";
import { p } from "../ui/planning-copy.mjs";
import { categoryIcons } from "../services/financial-plans.mjs";
import { todayLocal } from "../utils/dates.mjs";
import { parseCents } from "../utils/money.mjs";
import { decimal, decimalInput, editor } from "./finance-forms.mjs";

const choices = rows => Object.fromEntries(rows.map(row => [row.id, row.name]));
const expenseCategories = context => context.snapshot.categories.filter(row => row.direction === "expense");
const activeAccounts = (context, prior, cashOnly) => context.snapshot.accounts.filter(
  row => (!row.archived || row.id === prior) && (!cashOnly || !row.bankId));
const money = (name, cents) => decimalInput(name, cents == null ? "" : decimal(cents));
const dateInput = (name, value = "") => el("input", { type: "date", name, value });
const textInput = (name, value = "") => el("input", { name, value, maxlength: 100 });
const notes = (value = "") => el("textarea", { name: "note", rows: 2, maxlength: 500 }, value);
const flow = { income: kindLabels.income, expense: kindLabels.expense };

function accountSelect(context, prior, cashOnly = false) {
  const rows = activeAccounts(context, prior, cashOnly);
  return select({ "": "Zgjidh llogarinë", ...choices(rows) }, prior ?? (rows.length === 1 ? rows[0].id : ""));
}

function styleControls(row, icons = iconLabels) {
  const icon = select(icons, row?.icon ?? Object.keys(icons)[0]);
  const color = select(colorLabels, row?.color ?? "blue");
  const preview = el("div", { class: "choice-preview" });
  const paint = () => preview.replaceChildren(badge(icon.value, "tone-" + color.value));
  icon.addEventListener("change", paint);
  color.addEventListener("change", paint);
  paint();
  return { icon, color, fields: [el("div", { class: "form-grid" }, field(f.icon, icon), field(f.color, color)), preview] };
}

export function goalEditor(context, row) {
  const name = textInput("name", row?.name);
  const amount = money("amount", row?.targetCents);
  const date = dateInput("targetDate", row?.targetDate);
  const { icon, color, fields } = styleControls(row);
  return editor(row ? p.editGoal : p.addGoal, [field(p.goal, name), field(p.target + " (€)", amount),
    field(p.targetDate, date), ...fields], () => context.run("saveGoal", { id: row?.id, name: name.value,
    targetCents: parseCents(amount.value), targetDate: date.value, icon: icon.value, color: color.value }), context);
}

export function savingsEditor(context, goal, kind) {
  const account = accountSelect(context, undefined, true);
  const amount = money("amount");
  const date = dateInput("date", todayLocal());
  return editor(kind === "allocation" ? p.contribute : p.withdraw,
    [field(f.account, account), field(f.amount, amount), field(f.date, date)],
    () => context.run("moveSavings", { id: goal.id, kind, accountId: account.value,
      amountCents: parseCents(amount.value), date: date.value }), context);
}

export function debtEditor(context, debt, origin) {
  const direction = select({ payable: p.payable, receivable: p.receivable }, debt?.direction ?? "payable");
  direction.disabled = Boolean(debt);
  const contact = textInput("contact", debt?.contact);
  const amount = money("amount", origin?.amountCents);
  const date = dateInput("date", origin?.date ?? todayLocal());
  const due = dateInput("dueDate", debt?.dueDate);
  const account = accountSelect(context, origin?.accountId);
  const note = notes(debt?.note);
  return editor(debt ? p.editDebt : p.newDebt, [field(f.type, direction), field(p.person, contact),
    field(p.principal + " (€)", amount), field(f.account, account), field(f.date, date), field(p.due, due), field(f.note, note)],
    () => context.run("saveDebt", { id: debt?.id, direction: direction.value, contact: contact.value,
      amountCents: parseCents(amount.value), date: date.value, dueDate: due.value,
      accountId: account.value, note: note.value }), context);
}

export function repaymentEditor(context, debt) {
  const account = accountSelect(context);
  const amount = money("amount");
  const date = dateInput("date", todayLocal());
  const interest = money("interest");
  const fee = money("fee");
  return editor(p.repay, [field(f.amount, amount), field(f.account, account), field(f.date, date),
    field(p.interestOptional, interest), field(p.feeOptional, fee)], () => context.run("repayDebt", {
    id: debt.id, amountCents: parseCents(amount.value), accountId: account.value, date: date.value,
    interestCents: interest.value.trim() ? parseCents(interest.value) : 0,
    feeCents: fee.value.trim() ? parseCents(fee.value) : 0
  }), context);
}

const categoryIconLabels = {
  ...iconLabels,
  basket: "Shportë", bus: "Autobus", fuel: "Karburant", bill: "Faturë", home: "Shtëpi",
  health: "Shëndet", shirt: "Veshje", book: "Libër", music: "Muzikë", food: "Ushqim",
  people: "Familje", tools: "Vegla", plane: "Avion", dots: "Të tjera", case: "Çantë",
  clock: "Orë", gift: "Dhuratë", plus: "Plus"
};

export function categoryEditor(context, row) {
  const icons = Object.fromEntries(categoryIcons.map(key => [key, categoryIconLabels[key]]));
  const name = textInput("name", row?.name);
  const direction = select(flow, row?.direction ?? "expense");
  direction.disabled = Boolean(row);
  const { icon, color, fields } = styleControls(row, icons);
  return editor(row ? p.editCategory : p.newCategory, [field(p.categoryName, name), field(f.type, direction), ...fields],
    () => context.run("saveCategory", { id: row?.id, name: name.value, direction: direction.value,
      icon: icon.value, color: color.value }), context);
}

export function budgetEditor(context, row) {
  const available = expenseCategories(context).filter(category => !category.archived || category.id === row?.categoryId);
  const category = select({ "": p.overall, ...choices(available) }, row?.categoryId ?? "");
  category.disabled = Boolean(row);
  const amount = money("amount", row?.limitCents);
  return editor(row ? p.editBudget : p.newBudget, [field(f.category, category), field(p.plan + " (€)", amount)],
    () => context.run("saveBudget", { month: context.month, categoryId: category.value,
      limitCents: parseCents(amount.value) }), context);
}

export function ruleEditor(context, rule) {
  const template = rule?.template;
  const direction = select(flow, template?.kind ?? "expense");
  const account = accountSelect(context, template?.accountId);
  const category = el("select");
  function fill(prior) {
    const options = context.snapshot.categories.filter(row => !row.archived && row.direction === direction.value);
    category.replaceChildren(new Option("Zgjidh kategorinë", ""), ...options.map(row => new Option(row.name, row.id)));
    category.value = options.some(row => row.id === prior) ? prior : "";
  }
  fill(template?.categoryId);
  direction.addEventListener("change", () => fill());
  const amount = money("amount", template?.amountCents);
  const start = dateInput("anchorDate", rule?.anchorDate ?? todayLocal());
  const end = dateInput("endDate", rule?.endDate);
  const cadence = select({ weekly: p.weekly, monthly: p.monthly, yearly: p.yearly }, rule?.cadence ?? "monthly");
  const note = notes(template?.note);
  return editor(rule ? p.editRule : p.newRule, [field(f.type, direction), field(f.amount, amount),
    field(f.category, category), field(f.account, account), field(p.cadence, cadence),
    field(p.start, start), field(p.end, end), field(f.note, note)],
    () => context.run("saveRule", { id: rule?.id, kind: direction.value, amountCents: parseCents(amount.value),
      accountId: account.value, categoryId: category.value, cadence: cadence.value, anchorDate: start.value,
      endDate: end.value, note: note.value }), context);
}

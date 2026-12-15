import { accountColors, accountIcons, accountMap, amount, available, fail, project, root, timestamp } from "./ledger.mjs";
import { transferFeeCategory } from "../models/categories.mjs";
import { monthPeriod, todayLocal, validDate } from "../utils/dates.mjs";
import { addCents } from "../utils/money.mjs";

function name(value) {
  const result = value.trim();
  if (!result || result.length > 100) fail("itemName");
  return result;
}

function appearance(input, icons) {
  if (!icons.includes(input.icon) || !accountColors.includes(input.color)) fail("appearance");
  return { icon: input.icon, color: input.color };
}

function postedDate(date) {
  if (!validDate(date) || date > todayLocal()) fail("transactionDate");
  return date;
}

function optionalDate(date) {
  if (date && !validDate(date)) fail("date");
  return date || undefined;
}

export function saveGoal(snapshot, input) {
  const previous = input.id && snapshot.goals.find(goal => goal.id === input.id && !goal.archived);
  if (input.id && !previous) fail("goalRequired");
  amount(input.targetCents);
  const record = { id: previous?.id ?? crypto.randomUUID(), name: name(input.name),
    targetCents: input.targetCents, targetDate: optionalDate(input.targetDate), archived: false,
    ...appearance(input, accountIcons) };
  if (previous) Object.assign(previous, record);
  else snapshot.goals.push(record);
}

export function archiveGoal(snapshot, id) {
  const goal = snapshot.goals.find(row => row.id === id && !row.archived);
  if (!goal || project(snapshot, "9999-12-31").goals.get(id).saved !== 0) fail("goalArchive");
  goal.archived = true;
}

export function moveSavings(snapshot, input) {
  const goal = snapshot.goals.find(row => row.id === input.id && !row.archived);
  if (!goal) fail("goalRequired");
  if (!["allocation", "release"].includes(input.kind)) fail("goalRequired");
  const accounts = accountMap(snapshot);
  const owner = root(accounts, available(accounts, input.accountId).id);
  available(accounts, owner);
  amount(input.amountCents);
  const now = timestamp();
  snapshot.events.push({ id: crypto.randomUUID(), kind: input.kind, amountCents: input.amountCents,
    accountId: owner, goalId: goal.id, date: postedDate(input.date), createdAt: now, updatedAt: now });
}

export function saveDebt(snapshot, input) {
  const previous = input.id && snapshot.debts.find(row => row.id === input.id && !row.archived);
  if ((input.id && !previous) || !["payable", "receivable"].includes(input.direction) ||
      (previous && previous.direction !== input.direction)) fail("debtRequired");
  amount(input.amountCents);
  const date = postedDate(input.date);
  const dueDate = optionalDate(input.dueDate);
  if (dueDate && dueDate < date) fail("debtDate");
  const note = input.note.trim();
  if (note.length > 500) fail("note");
  const contact = name(input.contact);
  const origin = previous && snapshot.events.find(row => row.id === previous.originEventId);
  const accountId = available(accountMap(snapshot), input.accountId, origin?.accountId).id;
  const now = timestamp();
  const id = previous?.id ?? crypto.randomUUID();
  const event = { id: origin?.id ?? crypto.randomUUID(), kind: "origination", note, amountCents: input.amountCents,
    accountId, date, debtId: id, createdAt: origin?.createdAt ?? now, updatedAt: now };
  if (origin) Object.assign(origin, event);
  else snapshot.events.push(event);
  const debt = { id, contact, direction: input.direction, dueDate, note, originEventId: event.id, archived: false };
  if (previous) Object.assign(previous, debt);
  else snapshot.debts.push(debt);
}

export function repayDebt(snapshot, input) {
  const debt = snapshot.debts.find(row => row.id === input.id && !row.archived);
  if (!debt) fail("debtRequired");
  amount(input.amountCents);
  const accountId = available(accountMap(snapshot), input.accountId).id;
  const date = postedDate(input.date);
  const now = timestamp();
  const event = { id: crypto.randomUUID(), kind: "repayment", amountCents: input.amountCents,
    accountId, date, debtId: debt.id, createdAt: now, updatedAt: now };
  snapshot.events.push(event);
  for (const [label, cents] of [["interest", input.interestCents], ["fee", input.feeCents]]) {
    if (!cents) continue;
    amount(cents);
    const kind = label === "interest" && debt.direction === "receivable" ? "income" : "expense";
    snapshot.events.push({ ...event, id: crypto.randomUUID(), kind, amountCents: cents, charge: label,
      relatedEventId: event.id, categoryId: kind === "income" ? "income-6" : transferFeeCategory });
  }
}

export function archiveDebt(snapshot, id) {
  const debt = snapshot.debts.find(row => row.id === id && !row.archived);
  if (!debt || project(snapshot, "9999-12-31").debts.get(id).remaining !== 0) fail("debtArchive");
  debt.archived = true;
}

export function deleteDebt(snapshot, id) {
  const debt = snapshot.debts.find(row => row.id === id && !row.archived);
  if (!debt || snapshot.events.some(row => row.debtId === id && row.id !== debt.originEventId)) fail("debtDelete");
  snapshot.events = snapshot.events.filter(row => row.id !== debt.originEventId);
  snapshot.debts = snapshot.debts.filter(row => row.id !== id);
}

export const categoryIcons = [...accountIcons, "basket", "bus", "fuel", "bill", "home", "health", "shirt",
  "book", "music", "food", "people", "tools", "plane", "dots", "case", "clock", "gift", "plus"];

export function saveCategory(snapshot, input) {
  const current = input.id && snapshot.categories.find(row => row.id === input.id);
  if (input.id && !current) fail("categoryRequired");
  if (!["income", "expense"].includes(input.direction) || (current && input.direction !== current.direction)) {
    fail("categoryRequired");
  }
  const values = { name: name(input.name), ...appearance(input, categoryIcons) };
  if (current) Object.assign(current, values);
  else snapshot.categories.push({ ...values, id: crypto.randomUUID(), direction: input.direction,
    builtIn: false, archived: false });
}

export function toggleCategory(snapshot, id) {
  const category = snapshot.categories.find(row => row.id === id);
  if (!category) fail("categoryRequired");
  category.archived = !category.archived;
}

export function shiftMonth(month, shift) {
  const date = new Date(monthPeriod(month).start + "T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + shift);
  const shifted = date.toISOString().slice(0, 7);
  monthPeriod(shifted);
  return shifted;
}

export function saveBudget(snapshot, input) {
  monthPeriod(input.month);
  amount(input.limitCents);
  const categoryId = input.categoryId || null;
  if (categoryId && !snapshot.categories.some(row => row.id === categoryId && row.direction === "expense")) {
    fail("categoryRequired");
  }
  const current = snapshot.budgets.find(row => row.month === input.month && row.categoryId === categoryId);
  if (current) current.limitCents = input.limitCents;
  else snapshot.budgets.push({ id: crypto.randomUUID(), month: input.month, categoryId, limitCents: input.limitCents });
}

export function copyBudgets(snapshot, month) {
  const next = shiftMonth(month, 1);
  const planned = snapshot.budgets.filter(row => row.month === month);
  for (const row of planned) {
    if (!snapshot.budgets.some(existing => existing.month === next && existing.categoryId === row.categoryId)) {
      snapshot.budgets.push({ ...row, id: crypto.randomUUID(), month: next });
    }
  }
}

export function budgetMetrics(row, totals, today = todayLocal()) {
  const spent = row.categoryId ? totals?.categories.get(row.categoryId) ?? 0 : totals?.expense ?? 0;
  const remaining = addCents(row.limitCents, -spent);
  const scaled = BigInt(spent) * 100n;
  const limit = BigInt(row.limitCents);
  const status = spent > row.limitCents ? "over" : spent === row.limitCents ? "full" :
    scaled >= 80n * limit ? "warning" : "normal";
  const { start, end } = monthPeriod(row.month);
  const days = today > end ? 0 : Math.round((Date.parse(end) - Date.parse(today < start ? start : today)) / 86_400_000) + 1;
  return { spent, remaining, status, percent: scaled / limit,
    daily: days && remaining > 0 ? Number(BigInt(remaining) / BigInt(days)) : 0 };
}

import { AppError } from "../utils/errors.mjs";
import { todayLocal, validDate } from "../utils/dates.mjs";
import { validCents } from "../utils/money.mjs";

export const themes = ["system", "light", "dark"];
export const idleOptions = [1, 5, 15, 30];
export const dateFormats = ["long", "short", "iso"];

export function validCredential(value, mode, setup = false) {
  if (typeof value !== "string" || value.length > 256) return false;
  return mode === "pin" ? /^[0-9]{6}$/.test(value) :
    mode === "passphrase" && value.trim().length >= (setup ? 12 : 1);
}

const text = value => typeof value === "string" && value.trim().length > 0 && value.length <= 200;
const positive = value => validCents(value) && value > 0;
const optional = (value, validate) => value == null || validate(value);
const archived = row => typeof row.archived === "boolean";
const direction = value => ["income", "expense"].includes(value);

// Repayments are ledger events linked to their debt.
const entities = {
  accounts: row => text(row.name) && text(row.type) && archived(row),
  categories: row => text(row.name) && direction(row.direction) && text(row.icon) &&
    archived(row) && typeof row.builtIn === "boolean",
  goals: row => text(row.name) && positive(row.targetCents) && optional(row.targetDate, validDate) && archived(row),
  debts: row => text(row.contact) && ["payable", "receivable"].includes(row.direction) &&
    text(row.originEventId) && optional(row.dueDate, validDate) && archived(row),
  budgets: row => optional(row.categoryId, text) && validDate(row.month + "-01") && positive(row.limitCents),
  rules: row => validDate(row.anchorDate) && optional(row.nextDueDate, validDate) &&
    optional(row.endDate, validDate) && ["weekly", "monthly", "yearly"].includes(row.cadence) &&
    ["income", "expense", "transfer"].includes(row.template?.kind) &&
    positive(row.template.amountCents) && typeof row.active === "boolean",
  events: row => ["opening", "income", "expense", "transfer", "allocation", "release",
    "origination", "repayment", "interest", "fee"].includes(row.kind) &&
    positive(row.amountCents) && validDate(row.date) && (row.kind !== "repayment" || text(row.debtId))
};

export function newSnapshot() {
  return { version: 1, settings: { theme: "system", idleMinutes: 5, dateFormat: "long", cycleDay: 1, backupReminderSince: todayLocal() },
    ...Object.fromEntries(Object.keys(entities).map(key => [key, []])) };
}

export function validateSnapshot(snapshot) {
  if (snapshot?.version !== 1) throw new AppError("payloadVersion");
  if (!themes.includes(snapshot.settings?.theme) ||
      !idleOptions.includes(snapshot.settings?.idleMinutes) ||
      !optional(snapshot.settings.dateFormat, value => dateFormats.includes(value)) ||
      !optional(snapshot.settings.cycleDay, value => Number.isInteger(value) && value >= 1 && value <= 31) ||
      !optional(snapshot.settings.lastBackupDate, validDate) ||
      !optional(snapshot.settings.backupReminderSince, validDate)) throw new AppError("corrupt");
  const ids = {};
  for (const [collection, validate] of Object.entries(entities)) {
    const rows = snapshot[collection];
    if (!Array.isArray(rows)) throw new AppError("corrupt");
    ids[collection] = new Set();
    for (const row of rows) {
      if (!row || !text(row.id) || ids[collection].has(row.id) || !validate(row)) throw new AppError("corrupt");
      ids[collection].add(row.id);
    }
  }
  for (const account of snapshot.accounts) {
    if ((account.type === "card" && !account.bankId) || (account.bankId && (account.type !== "card" ||
        !snapshot.accounts.some(bank => bank.id === account.bankId && bank.type === "bank")))) {
      throw new AppError("corrupt");
    }
  }
  const refs = { accountId: "accounts", sourceAccountId: "accounts", destinationAccountId: "accounts",
    categoryId: "categories", ruleId: "rules", goalId: "goals", debtId: "debts",
    originEventId: "events", relatedEventId: "events" };
  const linkedRows = [...snapshot.events, ...snapshot.debts, ...snapshot.budgets,
    ...snapshot.rules.map(rule => rule.template)];
  for (const row of linkedRows) {
    for (const [key, collection] of Object.entries(refs)) {
      if (!optional(row[key], id => ids[collection].has(id))) throw new AppError("corrupt");
    }
  }
  return snapshot;
}

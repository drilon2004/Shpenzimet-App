import { validateSnapshot } from "../models/vault-model.mjs";
import { AppError } from "../utils/errors.mjs";
import { validDate } from "../utils/dates.mjs";
import { accountTypes, accountColors, accountIcons, project, root } from "./ledger.mjs";
import { categoryIcons } from "./financial-plans.mjs";
import { validateFilters } from "./transaction-query.mjs";
import { nextOccurrence } from "./recurrence.mjs";

export function validateLedger(snapshot) {
  const data = project(validateSnapshot(snapshot), "9999-12-31");
  if (snapshot.accounts.some(account => account.archived && !account.bankId && data.balances.get(account.id) !== 0)) {
    throw new AppError("archiveBalance");
  }
  if (snapshot.goals.some(goal => goal.archived && data.goals.get(goal.id).saved !== 0)) throw new AppError("goalArchive");
  if (snapshot.debts.some(debt => debt.archived && data.debts.get(debt.id).remaining !== 0)) throw new AppError("debtArchive");
  return data;
}

const optional = (value, check) => value == null || check(value);
const validDescription = value => typeof value === "string" && value.length <= 500;
function utcTimestamp(value) {
  if (typeof value !== "string") return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value;
}

export function validateRestorable(snapshot) {
  try {
    validateSnapshot(snapshot);
    const byId = rows => new Map(rows.map(row => [row.id, row]));
    const accounts = byId(snapshot.accounts);
    const categories = byId(snapshot.categories);
    const events = byId(snapshot.events);
    const debts = byId(snapshot.debts);
    const goals = byId(snapshot.goals);
    const rules = byId(snapshot.rules);
    const opening = new Set();
    const occasions = new Set();
    const charges = new Set();
    const budgetKeys = new Set();

    function check(condition) {
      if (!condition) throw new AppError("backupData");
    }

    for (const row of snapshot.accounts) {
      check(accountTypes.includes(row.type) && optional(row.icon, icon => accountIcons.includes(icon)) &&
        optional(row.color, color => accountColors.includes(color)) &&
        (!row.bankId || row.archived || !accounts.get(row.bankId).archived));
    }
    for (const row of snapshot.categories) {
      check(categoryIcons.includes(row.icon) || row.icon === "plus");
      check(optional(row.color, value => accountColors.includes(value)));
    }
    for (const row of snapshot.goals) {
      check(optional(row.icon, icon => accountIcons.includes(icon)) &&
        optional(row.color, color => accountColors.includes(color)));
    }
    for (const row of snapshot.debts) {
      const origin = events.get(row.originEventId);
      check(origin?.kind === "origination" && origin.debtId === row.id && !origin.deletedAt &&
        (!row.dueDate || row.dueDate >= origin.date) && optional(row.note, validDescription));
    }
    for (const row of snapshot.budgets) {
      const key = row.month + ":" + (row.categoryId ?? "");
      check(!budgetKeys.has(key) && (!row.categoryId || categories.get(row.categoryId)?.direction === "expense"));
      budgetKeys.add(key);
    }
    for (const row of snapshot.rules) {
      const { kind, categoryId, accountId, note } = row.template;
      check(["income", "expense"].includes(kind) && categories.get(categoryId)?.direction === kind &&
        accounts.has(accountId) && optional(note, validDescription) &&
        optional(row.archived, value => typeof value === "boolean") &&
        (!row.endDate || row.endDate >= row.anchorDate) &&
        (!row.nextDueDate || nextOccurrence(row.anchorDate, row.cadence, row.nextDueDate) === row.nextDueDate));
    }

    for (const row of snapshot.events) {
      check(utcTimestamp(row.createdAt) && utcTimestamp(row.updatedAt) &&
        optional(row.deletedAt, utcTimestamp) && optional(row.note, validDescription));
      if (row.kind === "transfer") {
        check(accounts.has(row.sourceAccountId) && accounts.has(row.destinationAccountId) &&
          root(accounts, row.sourceAccountId) !== root(accounts, row.destinationAccountId));
      } else {
        check(accounts.has(row.accountId));
      }
      if (row.kind === "opening") {
        check(!row.deletedAt && !opening.has(row.accountId) && !accounts.get(row.accountId).bankId &&
          optional(row.negative, value => typeof value === "boolean"));
        opening.add(row.accountId);
      } else if (["income", "expense"].includes(row.kind)) {
        check(categories.get(row.categoryId)?.direction === row.kind);
      } else if (["allocation", "release"].includes(row.kind)) {
        check(goals.has(row.goalId) && !row.deletedAt);
      } else if (["origination", "repayment"].includes(row.kind)) {
        check(debts.has(row.debtId) && !row.deletedAt && (row.kind !== "origination" ||
          debts.get(row.debtId).originEventId === row.id));
      } else {
        check(row.kind === "transfer");
      }
      if (row.relatedEventId) {
        const parent = events.get(row.relatedEventId);
        const charge = row.relatedEventId + ":" + (row.charge ?? "fee");
        check(!charges.has(charge));
        charges.add(charge);
        check(parent && Boolean(parent.deletedAt) === Boolean(row.deletedAt) && parent.date === row.date);
        if (parent.kind === "transfer") {
          check(row.kind === "expense" && row.accountId === parent.sourceAccountId);
        } else {
          check(parent.kind === "repayment" && parent.debtId === row.debtId && parent.accountId === row.accountId &&
            (row.charge === "fee" ? row.kind === "expense" : row.charge === "interest" &&
              row.kind === (debts.get(row.debtId).direction === "receivable" ? "income" : "expense")));
        }
      }
      if (row.ruleId) {
        const key = row.ruleId + ":" + row.scheduledDate;
        check(rules.has(row.ruleId) && validDate(row.scheduledDate) && row.id === key &&
          !occasions.has(key) && ["income", "expense"].includes(row.kind));
        occasions.add(key);
      }
    }
    if (snapshot.settings.filters) validateFilters(snapshot.settings.filters);
    validateLedger(snapshot);
    return snapshot;
  } catch (error) {
    if (error.code === "payloadVersion") throw new AppError("backupVersion");
    throw new AppError("backupData");
  }
}

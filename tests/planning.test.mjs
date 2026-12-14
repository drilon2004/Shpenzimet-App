import assert from "node:assert/strict";
import test from "node:test";
import { defaultCategories } from "../src/models/categories.mjs";
import { newSnapshot, validateSnapshot } from "../src/models/vault-model.mjs";
import { changeAccount, changeTransaction, project, toggleDeletion } from "../src/services/ledger.mjs";
import { archiveDebt, archiveGoal, budgetMetrics, copyBudgets, deleteDebt, moveSavings, repayDebt, saveBudget,
  saveCategory, saveDebt, saveGoal, toggleCategory } from "../src/services/financial-plans.mjs";
import { nextOccurrence, postDue, saveRule, setRuleState } from "../src/services/recurrence.mjs";
import { todayLocal } from "../src/utils/dates.mjs";

const date = todayLocal();
const month = date.slice(0, 7);
function setup() {
  const snapshot = newSnapshot();
  snapshot.categories = structuredClone(defaultCategories);
  changeAccount(snapshot, { name: "Bank", type: "bank", color: "green", icon: "brand", openingCents: 100_000 });
  changeAccount(snapshot, { name: "Cash", type: "cash", color: "blue", icon: "brand", openingCents: 20_000 });
  return { snapshot, bank: snapshot.accounts[0].id, cash: snapshot.accounts[1].id };
}
const income = (accountId, amountCents) => ({ kind: "income", date, accountId, amountCents, categoryId: "income-0", note: "" });
const expense = (accountId, amountCents) => ({ kind: "expense", date, accountId, amountCents, categoryId: "expense-0", note: "" });

test("goals allocate real cash once, isolate accounts and reject unfunded history", () => {
  const { snapshot, bank, cash } = setup();
  saveGoal(snapshot, { name: "Holiday", targetCents: 30_000, icon: "savings", color: "blue" });
  const id = snapshot.goals[0].id;
  const input = { id, kind: "allocation", amountCents: 15_000, accountId: bank, date };
  moveSavings(snapshot, input);
  assert.equal(project(snapshot).total, 120_000);
  assert.equal(project(snapshot).spending, 105_000);
  assert.equal(project(snapshot).periods.size, 0);
  assert.throws(() => archiveGoal(snapshot, id), { code: "goalArchive" });
  const invalid = structuredClone(snapshot);
  moveSavings(invalid, { ...input, kind: "release", amountCents: 1, accountId: cash });
  assert.throws(() => project(invalid), { code: "savingsOverdraw" });
  const underfunded = structuredClone(snapshot);
  changeTransaction(underfunded, expense(bank, 90_000));
  assert.throws(() => project(underfunded), { code: "savingsBalance" });
  moveSavings(snapshot, { ...input, kind: "release" });
  assert.equal(project(snapshot).allocated, 0);
  archiveGoal(snapshot, id);
  assert.equal(project(snapshot).goals.get(id).archived, true);
});

test("mixed ledger reconciles borrowing, lending, repayment and fees", () => {
  const { snapshot, bank, cash } = setup();
  changeTransaction(snapshot, income(bank, 30_000));
  changeTransaction(snapshot, expense(bank, 10_000));
  changeTransaction(snapshot, { kind: "transfer", date, amountCents: 10_000, sourceAccountId: bank,
    destinationAccountId: cash, note: "" });
  saveGoal(snapshot, { name: "Reserve", targetCents: 20_000, icon: "savings", color: "blue" });
  moveSavings(snapshot, { id: snapshot.goals[0].id, kind: "allocation", amountCents: 15_000, date, accountId: bank });
  saveDebt(snapshot, { contact: "Lender", direction: "payable", amountCents: 20_000, date, accountId: bank, note: "" });
  saveDebt(snapshot, { contact: "Borrower", direction: "receivable", amountCents: 5000, date, accountId: bank, note: "" });
  const [loan, receivable] = snapshot.debts;
  repayDebt(snapshot, { id: loan.id, amountCents: 4000, feeCents: 500, date, accountId: bank });
  repayDebt(snapshot, { id: receivable.id, amountCents: 2000, date, accountId: bank });
  validateSnapshot(snapshot);
  const result = project(snapshot);
  assert.deepEqual([result.total, result.spending, result.allocated, result.liabilities, result.receivables],
    [152_500, 137_500, 15_000, 16_000, 3000]);
  assert.deepEqual([result.periods.get(month).income, result.periods.get(month).expense], [30_000, 10_500]);
  const invalid = structuredClone(snapshot);
  repayDebt(invalid, { id: loan.id, amountCents: 16_001, date, accountId: bank });
  assert.throws(() => project(invalid), { code: "overpayment" });
  const edited = structuredClone(snapshot);
  saveDebt(edited, { id: loan.id, contact: "Lender", direction: "payable", amountCents: 3999,
    date, accountId: bank, note: "" });
  assert.throws(() => project(edited), { code: "overpayment" });
  repayDebt(snapshot, { id: loan.id, amountCents: 16_000, date, accountId: bank });
  archiveDebt(snapshot, loan.id);
  assert.equal(project(snapshot).liabilities, 0);
  assert.equal(project(snapshot).periods.get(month).expense, 10_500);
  assert.throws(() => deleteDebt(snapshot, receivable.id), { code: "debtDelete" });
  repayDebt(snapshot, { id: receivable.id, amountCents: 3000, interestCents: 100, date, accountId: bank });
  assert.equal(project(snapshot).receivables, 0);
  assert.equal(project(snapshot).periods.get(month).income, 30_100);
  saveDebt(snapshot, { contact: "Temporary lender", direction: "payable", amountCents: 100, date, accountId: bank, note: "" });
  const beforeDelete = project(snapshot).total;
  deleteDebt(snapshot, snapshot.debts.at(-1).id);
  assert.equal(project(snapshot).total, beforeDelete - 100);
  validateSnapshot(snapshot);
});

test("archived categories remain linked, budgeting uses only expenses and exact thresholds", () => {
  const { snapshot, bank, cash } = setup();
  saveCategory(snapshot, { name: "Garden", direction: "expense", icon: "tools", color: "green" });
  const id = snapshot.categories.at(-1).id;
  const posting = { ...expense(bank, 8000), categoryId: id };
  changeTransaction(snapshot, posting);
  const event = snapshot.events.at(-1);
  toggleCategory(snapshot, id);
  assert.throws(() => changeTransaction(snapshot, posting), { code: "categoryRequired" });
  changeTransaction(snapshot, { ...posting, id: event.id, note: "Historical edit" });
  changeTransaction(snapshot, { kind: "transfer", date, amountCents: 10_000, sourceAccountId: bank,
    destinationAccountId: cash, note: "" });
  saveBudget(snapshot, { month, categoryId: id, limitCents: 10_000 });
  saveBudget(snapshot, { month, limitCents: 10_000 });
  validateSnapshot(snapshot);
  const totals = project(snapshot).periods.get(month);
  for (const budget of snapshot.budgets) {
    assert.equal(budgetMetrics(budget, totals).status, "warning");
    assert.equal(budgetMetrics(budget, totals).spent, 8000);
  }
  toggleCategory(snapshot, id);
  assert.equal(snapshot.categories.at(-1).archived, false);
  copyBudgets(snapshot, month);
  copyBudgets(snapshot, month);
  assert.equal(snapshot.budgets.length, 4);
  for (const [spent, state] of [[7999, "normal"], [8000, "warning"], [9999, "warning"],
    [10_000, "full"], [10_001, "over"]]) {
    assert.equal(budgetMetrics({ month: "2024-02", limitCents: 10_000 }, { expense: spent }, "2024-02-29").status, state);
  }
  assert.equal(budgetMetrics({ month: "2024-02", limitCents: 10_000 }, { expense: 8000 }, "2024-02-29").daily, 2000);
  assert.equal(budgetMetrics({ month: "2024-02", limitCents: 10_000 }, { expense: 8000 }, "2024-03-01").daily, 0);
});

test("recurrence clamps civil dates and deduplicates across deletion, resumption and cursor replay", () => {
  assert.equal(nextOccurrence("2024-01-31", "monthly", "2024-02-01"), "2024-02-29");
  assert.equal(nextOccurrence("2024-01-31", "monthly", "2024-03-01"), "2024-03-31");
  assert.equal(nextOccurrence("2024-02-29", "yearly", "2025-01-01"), "2025-02-28");
  assert.equal(nextOccurrence("2024-02-29", "yearly", "2028-01-01"), "2028-02-29");
  assert.equal(nextOccurrence("2024-02-26", "weekly", "2024-03-01"), "2024-03-04");
  const { snapshot, bank } = setup();
  saveRule(snapshot, { ...income(bank, 100), cadence: "monthly", anchorDate: "2024-01-31", endDate: "2024-03-31" });
  const rule = snapshot.rules[0];
  assert.deepEqual(postDue(snapshot, "2024-03-31", 2), { posted: 2, advanced: 2, blocked: 0, more: true });
  setRuleState(snapshot, { id: rule.id });
  assert.equal(postDue(snapshot, "2024-03-31").posted, 0);
  setRuleState(snapshot, { id: rule.id });
  assert.equal(postDue(snapshot, "2024-03-31").posted, 1);
  const first = snapshot.events.find(row => row.ruleId === rule.id);
  toggleDeletion(snapshot, first.id);
  rule.nextDueDate = "2024-01-31";
  assert.equal(postDue(snapshot, "2024-04-30").posted, 0);
  assert.equal(snapshot.events.filter(row => row.ruleId === rule.id).length, 3);
  assert.equal(postDue(snapshot, "2024-01-30").advanced, 0);
  validateSnapshot(snapshot);
});

test("blocked due expenses leave both ledger and cursor intact", () => {
  const { snapshot, bank } = setup();
  saveGoal(snapshot, { name: "Reserve", targetCents: 100_000, icon: "savings", color: "blue" });
  moveSavings(snapshot, { id: snapshot.goals[0].id, kind: "allocation", amountCents: 100_000, date, accountId: bank });
  saveRule(snapshot, { ...expense(bank, 100), cadence: "weekly", anchorDate: date });
  assert.deepEqual(postDue(snapshot, date), { posted: 0, advanced: 0, blocked: 1, more: false });
  assert.equal(snapshot.rules[0].nextDueDate, date);
  assert.equal(project(snapshot).periods.size, 0);
});

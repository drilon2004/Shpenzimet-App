import assert from "node:assert/strict";
import test from "node:test";
import { newSnapshot, validateSnapshot } from "../src/models/vault-model.mjs";
import { defaultCategories } from "../src/models/categories.mjs";
import { archiveAccount, changeAccount, changeTransaction, project, toggleDeletion } from "../src/services/ledger.mjs";
import { todayLocal } from "../src/utils/dates.mjs";

function setup() {
  const snapshot = newSnapshot();
  snapshot.categories = structuredClone(defaultCategories);
  const appearance = { icon: "brand", color: "green" };
  changeAccount(snapshot, { name: "Bank", type: "bank", openingCents: 100_000, ...appearance });
  changeAccount(snapshot, { name: "Cash", type: "cash", openingCents: 20_000, ...appearance });
  const [bank, cash] = snapshot.accounts;
  changeAccount(snapshot, { name: "Card", type: "card", bankId: bank.id, ...appearance });
  const card = snapshot.accounts[2];
  return { snapshot, bank, cash, card };
}

test("income, expenses, opening balances and linked cards use one cash total", () => {
  const { snapshot, bank, cash, card } = setup();
  const date = todayLocal();
  const income = { kind: "income", date, note: "", accountId: card.id, categoryId: "income-0", amountCents: 30_000 };
  changeTransaction(snapshot, income);
  const id = snapshot.events.at(-1).id;
  const createdAt = snapshot.events.at(-1).createdAt;
  changeTransaction(snapshot, { ...income, id, amountCents: 25_001 });
  assert.equal(snapshot.events.at(-1).createdAt, createdAt);
  changeTransaction(snapshot, { kind: "expense", date, note: "", accountId: cash.id,
    categoryId: "expense-0", amountCents: 9_500 });
  validateSnapshot(snapshot);
  const result = project(snapshot);
  assert.equal(result.total, 135_501);
  assert.equal(result.balances.get(bank.id), 125_001);
  assert.equal(result.balances.get(card.id), 125_001);
  const { income: earned, expense: spent, net } = result.periods.get(date.slice(0, 7));
  assert.deepEqual([earned, spent, net], [25_001, 9500, 15_501]);
});

test("transfer with fee updates both accounts and deletes and restores as one operation", () => {
  const { snapshot, bank, cash, card } = setup();
  const date = todayLocal();
  const transfer = { kind: "transfer", date, note: "", sourceAccountId: card.id,
    destinationAccountId: cash.id, amountCents: 10_000, feeCents: 125 };
  assert.throws(() => changeTransaction(snapshot, { ...transfer, destinationAccountId: bank.id }), { code: "sameAccount" });
  changeTransaction(snapshot, transfer);
  const event = snapshot.events.find(event => event.kind === "transfer");
  assert.equal(project(snapshot).balances.get(bank.id), 89_875);
  assert.equal(project(snapshot).balances.get(cash.id), 30_000);
  assert.equal(project(snapshot).total, 119_875);
  const { income, expense, net } = project(snapshot).periods.get(date.slice(0, 7));
  assert.deepEqual([income, expense, net], [0, 125, -125]);
  changeTransaction(snapshot, { ...transfer, id: event.id, amountCents: 15_000, feeCents: 75 });
  toggleDeletion(snapshot, event.id);
  assert.equal(project(snapshot).total, 120_000);
  assert.equal(project(snapshot).events.length, 2);
  toggleDeletion(snapshot, event.id, true);
  assert.equal(project(snapshot).balances.get(cash.id), 35_000);
  assert.equal(project(snapshot).total, 119_925);
});

test("invalid amounts, future dates and archival constraints", () => {
  const { snapshot, bank, card } = setup();
  const expense = { kind: "expense", date: todayLocal(), note: "", accountId: card.id, categoryId: "expense-0" };
  for (const amountCents of [0, -1, 1.2, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => changeTransaction(snapshot, { ...expense, amountCents }), { code: "amount" });
  }
  assert.throws(() => changeTransaction(snapshot, { ...expense, amountCents: 1, date: "9999-01-01" }), { code: "transactionDate" });
  assert.throws(() => archiveAccount(snapshot, bank.id), { code: "archiveBalance" });
  changeTransaction(snapshot, { ...expense, amountCents: 1 });
  archiveAccount(snapshot, card.id);
  assert.equal(project(snapshot).events.length, 3);
  assert.throws(() => changeTransaction(snapshot, { ...expense, amountCents: 1 }), { code: "accountRequired" });
});

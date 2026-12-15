import assert from "node:assert/strict";
import test from "node:test";
import { newSnapshot } from "../src/models/vault-model.mjs";
import { buildReport, comparison, reportPeriods } from "../src/services/reporting.mjs";
import { addDays } from "../src/utils/dates.mjs";
import { prepareSearch, validateFilters } from "../src/services/transaction-query.mjs";
import { formatCents } from "../src/utils/money.mjs";

function sample() {
  const snapshot = newSnapshot();
  snapshot.accounts = [
    { id: "bank", name: "Bankë", type: "bank" },
    { id: "card", name: "Kartelë", type: "card", bankId: "bank" },
    { id: "cash", name: "Para", type: "cash" }
  ];
  snapshot.goals = [{ id: "goal", name: "Ndihmë", targetCents: 6000 }];
  snapshot.debts = [{ id: "loan", direction: "payable", originEventId: "loan-open" },
    { id: "lent", direction: "receivable", originEventId: "lend" }];
  const event = (id, date, kind, amountCents, extra = {}) => ({
    id, date, kind, amountCents, accountId: "bank", ...extra
  });
  snapshot.events = [
    event("opening", "2024-01-01", "opening", 10000),
    event("prior", "2024-01-10", "expense", 500, { categoryId: "food" }),
    event("prior-late", "2024-01-31", "expense", 999, { categoryId: "food" }),
    event("income", "2024-02-10", "income", 8500, { accountId: "card" }),
    event("food", "2024-02-11", "expense", 2345, { accountId: "card", categoryId: "food", note: "Çaj E Ngrohtë" }),
    event("transfer", "2024-02-12", "transfer", 1500, { accountId: undefined, sourceAccountId: "card", destinationAccountId: "cash" }),
    event("deposit", "2024-02-13", "allocation", 3000, { goalId: "goal" }),
    event("withdraw", "2024-02-14", "release", 1000, { goalId: "goal" }),
    event("loan-open", "2024-02-15", "origination", 2000, { debtId: "loan" }),
    event("lend", "2024-02-16", "origination", 1000, { debtId: "lent" }),
    event("payment", "2024-02-17", "repayment", 400, { debtId: "loan" }),
    event("fee", "2024-02-17", "expense", 100, { categoryId: "fees" }),
    event("deleted", "2024-02-20", "expense", 555, { deletedAt: "2024-02-20" }),
    event("future", "2024-03-12", "income", 9999)
  ];
  return snapshot;
}

test("civil comparison ranges honor leap days and custom endpoints", () => {
  assert.deepEqual(reportPeriods("month", "2024-03-31").previous, { start: "2024-02-01", end: "2024-02-29" });
  assert.deepEqual(reportPeriods("previous", "2024-03-02").current, { start: "2024-02-01", end: "2024-02-29" });
  assert.deepEqual(reportPeriods("quarter", "2024-01-31").previous, { start: "2023-08-01", end: "2023-10-31" });
  assert.equal(reportPeriods("year", "2024-02-29").previous.end, "2023-02-28");
  const custom = reportPeriods("custom", "2024-03-12", { start: "2024-02-28", end: "2024-03-01" });
  assert.deepEqual(custom.previous, { start: "2024-02-25", end: "2024-02-27" });
  assert.throws(() => reportPeriods("custom", "2024-03-12", { start: "2024-01-01", end: "2024-03-13" }), { code: "reportDates" });
});

test("report reconciles period flows, chart buckets and historical closing positions", () => {
  const snapshot = sample();
  const ranges = reportPeriods("month", "2024-02-20");
  const report = buildReport(snapshot, ranges, "2024-03-12");
  assert.deepEqual(report.totals, { income: 8500n, expense: 2445n, net: 6055n });
  assert.deepEqual(report.before, { income: 0n, expense: 500n, net: -500n });
  assert.deepEqual(report.expensesByCategory, [["food", 2345n], ["fees", 100n]]);
  assert.equal(report.average, 122n);
  assert.deepEqual([report.contributed, report.withdrawn, report.closing.allocated], [3000n, 1000n, 2000]);
  assert.deepEqual([report.closing.total, report.closing.liabilities, report.closing.receivables], [15156, 1600, 1000]);
  assert.equal(report.buckets.reduce((sum, row) => sum + row.expense, 0n), report.totals.expense);
  for (let index = 1; index < report.buckets.length; index++) {
    assert.equal(report.buckets[index].start, addDays(report.buckets[index - 1].end, 1));
  }
  assert.deepEqual(comparison(10n, 0n), { difference: 10n, percent: null });
  assert.deepEqual(comparison(200n, -100n), { difference: 300n, percent: 3000n });
  assert.deepEqual(comparison(0n, 0n), { difference: 0n, percent: 0n });
  const empty = buildReport(newSnapshot(), reportPeriods("custom", "2024-02-01",
    { start: "2010-03-04", end: "2024-01-27" }));
  assert.equal(empty.average, 0n);
  assert(empty.buckets.length <= 12);
  assert.equal(empty.buckets.at(-1).end, "2024-01-27");
  assert.match(formatCents(-1n), /-.*01/);
  assert.match(formatCents(900719925474099101n), /01/);
});

test("combined query matches amount, Albanian text, bank aliases and either transfer end", () => {
  const snapshot = sample();
  const data = buildReport(snapshot, reportPeriods("month", "2024-02-20")).closing;
  const search = prepareSearch(data.events, data.accounts, event => [event.note, event.id,
    event.categoryId === "food" ? "Ushqime" : "", data.accounts.get(event.accountId)?.name].join(" "));
  assert.deepEqual(search({}, "CAJ ngrohtë").rows.map(row => row.id), ["food"]);
  assert.deepEqual(search({}, "23.45 €").rows.map(row => row.id), ["food"]);
  const filters = validateFilters({ kind: "expense", categoryId: "food", accountId: "bank", min: 0, max: 2500,
    start: "2024-02-01", end: "2024-02-20" });
  assert.deepEqual(search(filters, "USHQIME").rows.map(row => row.id), ["food"]);
  assert.equal(search(filters, "").expense, 2345n);
  assert.equal(search({ kind: "transfer", accountId: "cash" }, "").rows.length, 1);
  assert.equal(search({ kind: "transfer", accountId: "bank" }, "").rows.length, 1);
  assert.equal(search({ kind: "transfer", accountId: "bank" }, "").net, 0n);
  assert.throws(() => validateFilters({ min: 20, max: 1 }), { code: "filterAmounts" });
  assert.throws(() => validateFilters({ start: "2024-02-30" }), { code: "filterDates" });
});

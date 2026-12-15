import { transferFeeCategory } from "../models/categories.mjs";
import { todayLocal, validDate } from "../utils/dates.mjs";
import { AppError } from "../utils/errors.mjs";
import { addCents, validCents } from "../utils/money.mjs";

export const accountTypes = ["cash", "bank", "card"];
export const accountIcons = ["brand", "accounts", "card", "savings"];
export const accountColors = ["green", "blue", "amber", "purple", "red"];

export const fail = code => { throw new AppError(code); };
export const timestamp = () => new Date().toISOString();
export const root = (accounts, id) => accounts.get(id)?.bankId ?? id;
export const amount = value => { if (!validCents(value) || value <= 0) fail("amount"); };
export const available = (accounts, id, previous) => {
  const account = accounts.get(id);
  if (!account || (account.archived && id !== previous)) fail("accountRequired");
  return account;
};
export const accountMap = snapshot => new Map(snapshot.accounts.map(account => [account.id, account]));

export function addFlow(totals, event, add = addCents) {
  if (event.kind !== "income" && event.kind !== "expense") return null;
  totals[event.kind] = add(totals[event.kind], event.amountCents);
  return event.kind;
}

export function project(snapshot, today = todayLocal()) {
  const accounts = accountMap(snapshot);
  const balances = new Map(snapshot.accounts.map(account => [account.id, 0]));
  const periods = new Map();
  const events = snapshot.events.filter(event => !event.deletedAt && event.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || a.id.localeCompare(b.id));
  const debts = new Map(snapshot.debts.map(debt => [debt.id, { ...debt, principal: 0, paid: 0, remaining: 0 }]));
  const goals = new Map(snapshot.goals.map(goal => [goal.id, { ...goal, saved: 0, allocations: new Map() }]));
  const reserved = new Map();
  const affected = new Set();
  const affectedGoals = new Set();
  let date;
  function checkAllocations() {
    for (const id of affected) {
      if ((reserved.get(id) ?? 0) > Math.max(0, balances.get(id))) fail("savingsBalance");
    }
    for (const goal of affectedGoals) {
      if ([...goal.allocations.values()].some(cents => cents < 0)) fail("savingsOverdraw");
    }
    affected.clear();
    affectedGoals.clear();
  }
  function post(id, delta) {
    const owner = root(accounts, id);
    balances.set(owner, addCents(balances.get(owner), delta));
    affected.add(owner);
  }
  // An origination precedes linked repayments on its date, even after an edit or clock change.
  const origins = new Map(events.filter(row => row.kind === "origination").map(row => [row.debtId, row]));
  for (const event of events) {
    if (date !== event.date) {
      checkAllocations();
      date = event.date;
    }
    const cents = event.amountCents;
    if (event.kind === "transfer") {
      post(event.sourceAccountId, -cents);
      post(event.destinationAccountId, cents);
    } else if (event.kind === "opening") {
      post(event.accountId, event.negative ? -cents : cents);
    } else if (event.kind === "allocation" || event.kind === "release") {
      const owner = root(accounts, event.accountId);
      const goal = goals.get(event.goalId);
      if (!goal) fail("goalRequired");
      const delta = event.kind === "allocation" ? cents : -cents;
      const bucket = addCents(goal.allocations.get(owner) ?? 0, delta);
      affectedGoals.add(goal);
      goal.allocations.set(owner, bucket);
      goal.saved = addCents(goal.saved, delta);
      reserved.set(owner, addCents(reserved.get(owner) ?? 0, delta));
      affected.add(owner);
    } else if (event.kind === "origination" || event.kind === "repayment") {
      const debt = debts.get(event.debtId);
      const origin = origins.get(event.debtId);
      if (!debt || !origin || debt.originEventId !== origin.id || event.date < origin.date) fail("debtDate");
      const payable = debt.direction === "payable";
      if (event.kind === "origination") {
        if (event.id !== origin.id) fail("debtDate");
        debt.principal = cents;
        post(event.accountId, payable ? cents : -cents);
      } else {
        debt.paid = addCents(debt.paid, cents);
        if (debt.paid > origin.amountCents) fail("overpayment");
        post(event.accountId, payable ? -cents : cents);
      }
      debt.remaining = addCents(origin.amountCents, -debt.paid);
    } else if (event.kind === "income" || event.kind === "expense") {
      const month = event.date.slice(0, 7);
      const totals = periods.get(month) ?? { income: 0, expense: 0, categories: new Map() };
      addFlow(totals, event);
      if (event.kind === "expense") totals.categories.set(event.categoryId,
        addCents(totals.categories.get(event.categoryId) ?? 0, cents));
      totals.net = addCents(totals.income, -totals.expense);
      periods.set(month, totals);
      post(event.accountId, event.kind === "income" ? cents : -cents);
    }
  }
  checkAllocations();
  const total = [...balances.values()].reduce(addCents, 0);
  for (const account of accounts.values()) {
    if (account.bankId) balances.set(account.id, balances.get(account.bankId));
  }
  const allocated = [...reserved.values()].reduce(addCents, 0);
  const liabilities = [...debts.values()].filter(debt => debt.direction === "payable")
    .reduce((total, debt) => addCents(total, debt.remaining), 0);
  const receivables = [...debts.values()].filter(debt => debt.direction === "receivable")
    .reduce((total, debt) => addCents(total, debt.remaining), 0);
  return { accounts, balances, periods, total, events: events.reverse(), allocated,
    spending: addCents(total, -allocated), goals, debts, liabilities, receivables };
}

export function accountHistory(events, account) {
  return events.filter(event => [event.accountId, event.sourceAccountId, event.destinationAccountId]
    .some(id => id === account.id));
}

export function changeAccount(snapshot, input) {
  const accounts = accountMap(snapshot);
  const current = input.id ? available(accounts, input.id) : null;
  const name = input.name.trim();
  if (!name || name.length > 100) fail("accountName");
  if (!accountTypes.includes(input.type) || !accountIcons.includes(input.icon) ||
      !accountColors.includes(input.color)) fail("accountRequired");
  if (current && (current.type !== input.type || (current.bankId ?? "") !== (input.bankId ?? ""))) {
    fail("accountRequired");
  }
  const bankId = input.type === "card" ? input.bankId : undefined;
  if (bankId !== undefined && available(accounts, bankId).type !== "bank") fail("bankRequired");
  if (input.type === "card" && !bankId) fail("bankRequired");
  const opening = input.openingCents ?? 0;
  if (!validCents(opening) || (!current && bankId && opening !== 0)) fail("amount");
  const id = current?.id ?? crypto.randomUUID();
  const account = { id, name, type: input.type, icon: input.icon, color: input.color, bankId, archived: false };
  snapshot.accounts = current ? snapshot.accounts.map(row => row.id === id ? account : row) :
    [...snapshot.accounts, account];
  if (!current && opening) {
    const now = timestamp();
    snapshot.events.push({ id: crypto.randomUUID(), kind: "opening", accountId: id,
      amountCents: Math.abs(opening), negative: opening < 0, date: todayLocal(),
      createdAt: now, updatedAt: now });
  }
}

export function archiveAccount(snapshot, id) {
  const projection = project(snapshot);
  const account = available(projection.accounts, id);
  if ((!account.bankId && projection.balances.get(id) !== 0) ||
      snapshot.accounts.some(row => row.bankId === id && !row.archived)) fail("archiveBalance");
  if (snapshot.rules.some(rule => rule.active && !rule.archived && rule.template.accountId === id)) fail("ruleReference");
  account.archived = true;
}

export function changeTransaction(snapshot, input, occurrence) {
  const accounts = accountMap(snapshot);
  const old = input.id ? snapshot.events.find(row => row.id === input.id && !row.deletedAt) : null;
  if ((input.id && (!old || old.relatedEventId || old.kind !== input.kind)) ||
      !["income", "expense", "transfer"].includes(input.kind)) fail("transactionMissing");
  amount(input.amountCents);
  if (!validDate(input.date) || input.date > todayLocal()) fail("transactionDate");
  const note = input.note.trim();
  if (note.length > 500) fail("note");
  const now = timestamp();
  const event = { id: old?.id ?? occurrence?.id ?? crypto.randomUUID(), kind: input.kind, amountCents: input.amountCents,
    date: input.date, note, createdAt: old?.createdAt ?? now, updatedAt: now };
  const ruleId = occurrence?.ruleId ?? old?.ruleId;
  if (ruleId) Object.assign(event, { ruleId, scheduledDate: occurrence?.date ?? old.scheduledDate });
  const fee = input.feeCents ?? 0;
  if (event.kind === "transfer") {
    available(accounts, input.sourceAccountId, old?.sourceAccountId);
    available(accounts, input.destinationAccountId, old?.destinationAccountId);
    if (root(accounts, input.sourceAccountId) === root(accounts, input.destinationAccountId)) fail("sameAccount");
    event.sourceAccountId = input.sourceAccountId;
    event.destinationAccountId = input.destinationAccountId;
    if (fee !== 0) amount(fee);
  } else {
    available(accounts, input.accountId, old?.accountId);
    if (!snapshot.categories.some(row => row.id === input.categoryId && (!row.archived || row.id === old?.categoryId) &&
        row.direction === event.kind)) fail("categoryRequired");
    event.accountId = input.accountId;
    event.categoryId = input.categoryId;
  }
  const previousFee = snapshot.events.find(row => row.relatedEventId === event.id && !row.deletedAt);
  snapshot.events = snapshot.events.filter(row => row.id !== event.id && row.id !== previousFee?.id);
  snapshot.events.push(event);
  if (event.kind === "transfer" && fee) {
    snapshot.events.push({ id: previousFee?.id ?? crypto.randomUUID(), kind: "expense",
      relatedEventId: event.id, accountId: event.sourceAccountId, categoryId: transferFeeCategory,
      amountCents: fee, date: event.date, createdAt: previousFee?.createdAt ?? now, updatedAt: now });
  }
  if (occurrence) return;
  snapshot.settings.recent = { ...snapshot.settings.recent, [event.kind]: {
    accountId: event.accountId ?? event.sourceAccountId, categoryId: event.categoryId
  } };
}

export function toggleDeletion(snapshot, id, undo = false) {
  const event = snapshot.events.find(row => row.id === id);
  if (!event || !["income", "expense", "transfer"].includes(event.kind) || event.relatedEventId || Boolean(event.deletedAt) !== undo) {
    fail("transactionMissing");
  }
  if (undo) {
    const accounts = accountMap(snapshot);
    for (const accountId of [event.accountId, event.sourceAccountId, event.destinationAccountId].filter(Boolean)) {
      available(accounts, accountId);
    }
  }
  const now = timestamp();
  for (const row of snapshot.events) {
    if (row.id === id || row.relatedEventId === id) {
      row.deletedAt = undo ? undefined : now;
      row.updatedAt = now;
    }
  }
}

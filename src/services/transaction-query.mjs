import { addFlow, root } from "./ledger.mjs";
import { validDate } from "../utils/dates.mjs";
import { parseCents, validCents } from "../utils/money.mjs";
import { AppError } from "../utils/errors.mjs";

export const transactionKinds = ["income", "expense", "transfer", "opening", "allocation", "release",
  "origination", "repayment"];

export function validateFilters(input = {}) {
  const result = {};
  for (const key of ["kind", "categoryId", "accountId", "start", "end", "min", "max"]) {
    if (input[key] !== undefined && input[key] !== "") result[key] = input[key];
  }
  if ((result.kind && !transactionKinds.includes(result.kind)) ||
      ["categoryId", "accountId"].some(key => key in result &&
        (typeof result[key] !== "string" || result[key].length > 200))) throw new AppError("filterValue");
  if (["start", "end"].some(key => key in result && !validDate(result[key])) ||
      result.start > result.end) throw new AppError("filterDates");
  if (["min", "max"].some(key => key in result && (!validCents(result[key]) || result[key] < 0)) ||
      result.min > result.max) throw new AppError("filterAmounts");
  return result;
}

function fold(value) {
  return value.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

function numericQuery(value) {
  const match = /^[-+−]?\s*((?:[0-9]{1,3}(?:[\s.][0-9]{3})+|[0-9]+)(?:[.,][0-9]{1,2})?)\s*€?$/u.exec(value);
  if (!match) return null;
  const cleaned = match[1].replace(/\s/g, "").replace(/\.(?=[0-9]{3}(?:[.,]|$))/g, "");
  try { return parseCents(cleaned); } catch { return null; }
}

export function prepareSearch(events, accounts, describe) {
  const text = new Map();
  return (filters, query) => {
    const amount = numericQuery(query.trim());
    const words = fold(query.trim()).split(/\s+/).filter(Boolean);
    const rows = [];
    const totals = { income: 0n, expense: 0n };
    for (const event of events) {
      if ((filters.kind && filters.kind !== event.kind) ||
          (filters.categoryId && filters.categoryId !== event.categoryId) ||
          event.date < filters.start || event.date > filters.end ||
          event.amountCents < filters.min || event.amountCents > filters.max) continue;
      if (filters.accountId) {
        const matches = id => id === filters.accountId ||
          (Boolean(id) && accounts.has(filters.accountId) && !accounts.get(filters.accountId).bankId &&
            root(accounts, id) === filters.accountId);
        if (![event.accountId, event.sourceAccountId, event.destinationAccountId].some(matches)) continue;
      }
      if (words.length && amount !== event.amountCents) {
        if (!text.has(event.id)) text.set(event.id, fold(describe(event)));
        if (!words.every(word => text.get(event.id).includes(word))) continue;
      }
      rows.push(event);
      addFlow(totals, event, (total, cents) => total + BigInt(cents));
    }
    return { rows, ...totals, net: totals.income - totals.expense };
  };
}

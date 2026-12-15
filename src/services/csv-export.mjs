import { kindLabels, finance as financeCopy } from "../ui/finance-copy.mjs";
import { p } from "../ui/planning-copy.mjs";

const headers = ["Data", "Lloji", "Kategoria", "Llogaria", "Nga llogaria", "Te llogaria",
  "Shuma (EUR)", "Synimi ose personi", "Shënimi"];

export function csvText(value = "") {
  let text = String(value).replace(/\0/g, "�");
  const trimmed = text.normalize("NFKC").replace(/^[\p{White_Space}\p{Cc}\p{Cf}']*/u, "");
  if (/^[=+\-@−]/u.test(trimmed) || /^[\t\r\n]/.test(text)) text = "Tekst " + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

function numericAmount(event, direction) {
  const negative = event.kind === "expense" || event.negative ||
    (event.kind === "origination" && direction === "receivable") ||
    (event.kind === "repayment" && direction === "payable");
  const cents = BigInt(event.amountCents);
  return (negative ? "-" : "") + (cents / 100n) + "," + String(cents % 100n).padStart(2, "0");
}

export function makeCsv(snapshot, events) {
  const names = collection => new Map(snapshot[collection].map(row => [row.id, row.name]));
  const accounts = names("accounts");
  const categories = names("categories");
  const goals = names("goals");
  const debts = new Map(snapshot.debts.map(row => [row.id, row]));
  const rows = [headers.map(csvText).join(";")];
  for (const event of events) {
    const debt = debts.get(event.debtId);
    const special = { allocation: p.allocation, release: p.release,
      origination: p[debt?.direction], repayment: p.repayment };
    const label = event.charge ? p[event.charge] : event.relatedEventId ? financeCopy.feeTitle :
      special[event.kind] ?? kindLabels[event.kind] ?? event.kind;
    rows.push([
      csvText(event.date), csvText(label), csvText(categories.get(event.categoryId)),
      csvText(accounts.get(event.accountId)), csvText(accounts.get(event.sourceAccountId)),
      csvText(accounts.get(event.destinationAccountId)), numericAmount(event, debt?.direction),
      csvText(goals.get(event.goalId) ?? debt?.contact), csvText(event.note)
    ].join(";"));
  }
  return "\uFEFF" + rows.join("\r\n") + "\r\n";
}

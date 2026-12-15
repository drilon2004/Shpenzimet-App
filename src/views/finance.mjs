import { accountHistory, project } from "../services/ledger.mjs";
import { badge, button, dialog, el, empty } from "../ui/components.mjs";
import { finance as f, kindLabels, quickLabels, types } from "../ui/finance-copy.mjs";
import { copy } from "../ui/strings.mjs";
import { cyclePeriod, formatLocalDate, formatMonth, reportingMonth, todayLocal } from "../utils/dates.mjs";
import { formatCents as euros } from "../utils/money.mjs";
import { accountEditor, transactionEditor } from "./finance-forms.mjs";

import { p } from "../ui/planning-copy.mjs";
import { planningOverview, quickDebt, quickSavings } from "./planning.mjs";

import { transactionSearch } from "./transaction-search.mjs";
import { cycleTotals } from "../services/reporting.mjs";
import { transactionKinds } from "../services/transaction-query.mjs";

const typeNames = { ...kindLabels, allocation: p.allocation, release: p.release,
  origination: "Borxh i regjistruar", repayment: p.repayment };
const filterKinds = Object.fromEntries(transactionKinds.map(kind => [kind, typeNames[kind]]));

const link = (route, label) => el("a", { class: "button secondary", href: "#/" + route }, label);
const transactionAmount = event => (event.kind === "income" ? "+" :
  event.kind === "expense" || event.negative ? "−" : "") + euros(event.amountCents);
const accountName = (context, id) => context.data.accounts.get(id)?.name ?? "";

function transactionInfo(context, event) {
  const category = context.categories.get(event.categoryId);
  const special = { allocation: p.allocation, release: p.release, repayment: p.repayment,
    origination: p[context.data.debts.get(event.debtId)?.direction] };
  const type = special[event.kind] ?? kindLabels[event.kind];
  const accounts = event.kind === "transfer" ?
    accountName(context, event.sourceAccountId) + " → " + accountName(context, event.destinationAccountId) :
    accountName(context, event.accountId);
  return {
    title: (event.charge ? p[event.charge] : event.relatedEventId ? f.feeTitle : category?.name) ?? type,
    details: type + " · " + accounts,
    icon: category?.icon ?? (event.kind === "opening" ? "brand" : "transactions"),
    color: category ? "tone-" + category.color : "transactions",
    accounts
  };
}

const localDate = (context, date) => formatLocalDate(date, context.snapshot.settings.dateFormat);

export function describeTransaction(context, event) {
  const row = transactionInfo(context, event);
  return [row.title, row.details, event.note, context.categories.get(event.categoryId)?.name,
    context.data.goals.get(event.goalId)?.name, context.data.debts.get(event.debtId)?.contact].join(" ");
}

function transactionDetail(context, event) {
  const info = transactionInfo(context, event);
  const content = el("div", { class: "finance-detail" }, badge(info.icon, info.color),
    el("h3", {}, info.title), el("strong", { class: "detail-amount " + event.kind }, transactionAmount(event)),
    el("p", { class: "muted" }, info.details + " · " + localDate(context, event.date)));
  if (event.note) content.append(el("p", { class: "detail-note" }, event.note));
  const fee = context.data.events.find(row => row.relatedEventId === event.id);
  if (fee) content.append(el("p", {}, f.feeTitle + " · " + euros(fee.amountCents)));
  const node = dialog(f.detail, content, "sheet");
  const editable = event.relatedEventId ? context.data.events.find(row => row.id === event.relatedEventId) : event;
  if (editable && ["income", "expense", "transfer"].includes(editable.kind)) {
    const edit = button(f.edit, "secondary");
    edit.addEventListener("click", () => context.open(transactionEditor(context, editable.kind, editable), edit));
    content.append(edit);
    if (!event.relatedEventId) {
      const remove = button(f.remove, "danger");
      remove.addEventListener("click", async () => {
        remove.disabled = edit.disabled = true;
        const message = await context.run("deleteTransaction", event.id);
        if (!node.isConnected) return;
        if (message) {
          remove.disabled = edit.disabled = false;
          status.textContent = message;
        } else node.close();
      });
      const status = el("p", { class: "error", role: "alert" });
      content.append(remove, status);
    }
  }
  return node;
}

function transactions(context, events) {
  if (!events.length) return empty("transactions", copy.activity);
  const wrap = el("div", { class: "date-groups" });
  let day;
  let list;
  for (const event of events) {
    if (day !== event.date) {
      day = event.date;
      list = el("ul", { class: "transaction-list" });
      wrap.append(el("section", {}, el("h3", { class: "date-label" }, localDate(context, day)), list));
    }
    const info = transactionInfo(context, event);
    const row = el("button", { class: "transaction-row", type: "button" },
      badge(info.icon, info.color), el("span", {}, el("strong", {}, info.title),
        el("small", {}, info.details), event.note ? el("small", { class: "row-note" }, event.note) : null),
      el("strong", { class: "row-amount " + event.kind }, transactionAmount(event)));
    row.addEventListener("click", () => context.open(transactionDetail(context, event), row));
    list.append(el("li", {}, row));
  }
  return wrap;
}

function accountDetail(context, account) {
  const archiveError = el("p", { class: "error", role: "alert" });
  const content = el("div", { class: "finance-detail" }, el("strong", { class: "detail-amount" },
    euros(context.data.balances.get(account.id))), account.bankId ?
    el("p", {}, f.shared + " " + accountName(context, account.bankId)) : null);
  const node = dialog(account.name, content, "sheet");
  if (!account.archived) {
    const edit = button(f.edit, "secondary");
    edit.addEventListener("click", () => context.open(accountEditor(context, account), edit));
    const archive = button(f.archive, "secondary");
    archive.addEventListener("click", async () => {
      archive.disabled = edit.disabled = true;
      const message = await context.run("archiveAccount", account.id);
      if (!node.isConnected) return;
      if (message) {
        archive.disabled = edit.disabled = false;
        archiveError.textContent = message;
      } else node.close();
    });
    content.append(el("div", { class: "form-grid" }, edit, archive), archiveError);
  }
  const related = accountHistory(context.data.events, account);
  const cards = account.type === "bank" ? context.snapshot.accounts.filter(row => row.bankId === account.id) : [];
  const history = new Set([...related, ...cards.flatMap(card => accountHistory(context.data.events, card))]);
  content.append(el("h3", {}, f.history), transactions(context, context.data.events.filter(row => history.has(row))));
  return node;
}

function accountRows(context, archived = false) {
  const rows = context.snapshot.accounts.filter(account => account.archived === archived);
  if (!rows.length) return archived ? null : empty("accounts", f.noAccounts);
  return el("div", { class: "account-rows" }, ...rows.map(account => {
    const row = el("button", { class: "transaction-row", type: "button" },
      badge(account.icon ?? "accounts", "tone-" + (account.color ?? "green")),
      el("span", {}, el("strong", {}, account.name),
        el("small", {}, account.bankId ? f.shared + " " + accountName(context, account.bankId) : types[account.type])),
      el("strong", { class: "row-amount" }, euros(context.data.balances.get(account.id))));
    row.addEventListener("click", () => context.open(accountDetail(context, account), row));
    return row;
  }));
}

export function periodControl(context) {
  const previous = button("‹", "secondary");
  const next = button("›", "secondary");
  previous.setAttribute("aria-label", f.previous);
  next.setAttribute("aria-label", f.next);
  previous.disabled = context.month === "0001-01";
  next.disabled = context.allowFuture ? context.month === "9999-12" :
    context.month >= (context.reportingMonth ?? todayLocal().slice(0, 7));
  previous.addEventListener("click", () => context.stepMonth(-1));
  next.addEventListener("click", () => context.stepMonth(1));
  const label = context.cycleRange ? localDate(context, context.cycleRange.start) + " – " +
    localDate(context, context.cycleRange.end) : formatMonth(context.month);
  return el("div", { class: "period-control" }, previous, el("strong", {}, label), next);
}

function summary(context) {
  const totals = context.cycleRange ? cycleTotals(context.data.events, context.cycleRange) :
    context.data.periods.get(context.month) ?? { income: 0, expense: 0, net: 0 };
  const tile = (kind, label) => el("article", { class: "figure " + kind }, badge(kind),
    el("div", {}, el("h2", {}, label), el("strong", {}, euros(totals[kind]))));
  return el("div", { class: "period-summary" }, el("div", { class: "figures" },
    tile("income", f.income), tile("expense", f.expense)),
    el("div", { class: "card split period-net" }, el("strong", {}, f.net), el("strong", {}, euros(totals.net))));
}

export function financeScreen(route, options) {
  const context = { ...options, data: project(options.snapshot),
    categories: new Map(options.snapshot.categories.map(row => [row.id, row])) };
  if (route === "transactions") {
    return el("section", { class: "card transaction-search-card" },
      transactionSearch(context, transactions, describeTransaction, filterKinds), link("recurring", p.recurring));
  }
  if (route === "accounts") {
    const add = button(f.addAccount, "primary", "plus");
    add.addEventListener("click", () => context.open(accountEditor(context), add));
    const archived = accountRows(context, true);
    return el("div", { class: "dashboard" }, el("section", { class: "card" }, add, accountRows(context),
      archived ? el("details", { class: "archived-accounts" }, el("summary", {}, f.archived), archived) : null));
  }
  const day = options.snapshot.settings.cycleDay ?? 1;
  context.reportingMonth = reportingMonth(todayLocal(), day);
  context.month = options.homeMonth ?? context.reportingMonth;
  if (day !== 1) context.cycleRange = cyclePeriod(context.month, day);
  const controls = periodControl(context);
  const active = context.snapshot.accounts.some(row => !row.archived);
  return el("div", { class: "dashboard" }, controls,
    el("div", { class: "overview" }, el("section", { class: "balance" }, badge("brand"),
      el("h2", {}, f.total), el("strong", { class: "total" }, euros(context.data.total)),
      el("div", { class: "available" }, p.available, el("strong", {}, euros(context.data.spending)))), summary(context)),
    el("section", { class: "card" }, el("div", { class: "split" }, el("h2", {}, copy.accounts),
      link("accounts", active ? "Shiko llogaritë" : f.addAccount)), accountRows(context)),
    planningOverview(context),
    el("section", { class: "card activity" }, el("div", { class: "split" }, el("h2", {}, copy.recent),
      link("transactions", "Shiko të gjitha")), transactions(context, context.data.events.slice(0, 7))));
}

export function quickFinance(context) {
  const alive = context.snapshot.accounts.filter(row => !row.archived);
  const enough = new Set(alive.map(row => row.bankId ?? row.id)).size >= 2;
  const list = el("ul", { class: "actions" });
  const node = dialog(copy.quick, el("div", {}, list, !alive.length ?
    el("p", { class: "hint" }, f.noAccounts) : !enough ? el("p", { class: "hint" }, f.twoAccounts) : null), "sheet");
  for (const [kind, label] of Object.entries(quickLabels)) {
    const action = button(label, "secondary", kind === "transfer" ? "transactions" : kind);
    action.disabled = !alive.length || (kind === "transfer" && !enough);
    action.addEventListener("click", () => context.open(transactionEditor(context, kind), action));
    list.append(el("li", {}, action));
  }
  for (const [label, icon, build] of [["Kursim", "savings", quickSavings], ["Borxh", "debts", quickDebt]]) {
    const action = button(label, "secondary", icon);
    action.addEventListener("click", () => context.open(build(context), action));
    list.append(el("li", {}, action));
  }
  if (!alive.length) {
    const add = button(f.addAccount, "primary", "plus");
    add.addEventListener("click", () => context.open(accountEditor(context), add));
    list.append(el("li", {}, add));
  }
  return node;
}

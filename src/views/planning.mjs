import { formatCents as euros } from "../utils/money.mjs";
import { formatLocalDate, todayLocal } from "../utils/dates.mjs";
import { budgetMetrics } from "../services/financial-plans.mjs";
import { project } from "../services/ledger.mjs";
import { isDue } from "../services/recurrence.mjs";
import { badge, button, dialog, el, empty, progress } from "../ui/components.mjs";
import { finance as f, kindLabels } from "../ui/finance-copy.mjs";
import { p } from "../ui/planning-copy.mjs";
import { budgetEditor, categoryEditor, debtEditor, goalEditor, repaymentEditor, ruleEditor, savingsEditor } from "./planning-forms.mjs";

const countFormat = new Intl.NumberFormat("sq");
const percent = (value, max) => BigInt(value) * 100n / BigInt(max);
const ratioText = value => countFormat.format(value) + "%";
const jump = (route, label) => el("a", { class: "button secondary", href: "#/" + route }, label);
const dateText = (context, date) => formatLocalDate(date, context.snapshot.settings.dateFormat);

function action(label, context, build, style = "secondary") {
  const node = button(label, style);
  node.addEventListener("click", () => context.open(build(), node));
  return node;
}

function command(label, context, key, data, close) {
  const node = button(label, "secondary");
  const feedback = el("p", { class: "error", role: "alert" });
  node.addEventListener("click", async () => {
    node.disabled = true;
    const message = await context.run(key, data);
    if (!node.isConnected) return;
    node.disabled = false;
    feedback.textContent = message ?? "";
    if (!message && close) node.closest("dialog")?.close();
  });
  return el("div", { class: "plan-command" }, node, feedback);
}

function stat(label, value) {
  return el("div", {}, el("dt", {}, label), el("dd", {}, euros(value)));
}

function meter(value, max, label) {
  return progress(Math.min(value, max), max, label);
}

function history(events, context, labels) {
  if (!events.length) return empty("transactions", "Nuk ka ende veprime.");
  return el("ul", { class: "transaction-list" }, ...events.map(event =>
    el("li", { class: "transaction-row plan-history" }, badge(labels[event.kind]?.[1] ?? "transactions"),
      el("span", {}, el("strong", {}, event.charge ? p[event.charge] : labels[event.kind]?.[0] ?? kindLabels[event.kind]),
        el("small", {}, (context.data.accounts.get(event.accountId)?.name ?? "") + " · " + dateText(context, event.date))),
      el("strong", { class: "row-amount" }, euros(event.amountCents)))));
}

function goalDetails(context, goal) {
  const events = context.data.events.filter(row => row.goalId === goal.id);
  const body = el("div", { class: "finance-detail" }, el("dl", { class: "plan-stats" },
    stat(p.target, goal.targetCents), stat(p.saved, goal.saved), stat(p.remaining, Math.max(0, goal.targetCents - goal.saved))),
    goal.targetDate ? el("p", {}, p.targetDate + " · " + dateText(context, goal.targetDate)) : null);
  if (!goal.archived) {
    body.append(el("div", { class: "plan-actions" },
      action(p.contribute, context, () => savingsEditor(context, goal, "allocation"), "primary"),
      action(p.withdraw, context, () => savingsEditor(context, goal, "release")),
      action(f.edit, context, () => goalEditor(context, goal)),
      command(f.archive, context, "archiveGoal", goal.id, true)));
  }
  body.append(el("h3", {}, f.history), history(events, context, {
    allocation: [p.allocation, "savings"], release: [p.release, "transactions"]
  }));
  return dialog(goal.name, body, "sheet");
}

function goalCard(context, goal) {
  const complete = goal.saved >= goal.targetCents;
  return el("article", { class: "card goal-card" }, el("div", { class: "split" },
    badge(goal.icon ?? "savings", "tone-" + (goal.color ?? "blue")),
    el("span", { class: "plan-tag" }, complete ? p.complete : p.active)),
    el("h2", {}, goal.name),
    el("strong", { class: "plan-amount" }, euros(goal.saved)),
    meter(goal.saved, goal.targetCents, goal.name),
    el("div", { class: "split muted" }, el("span", {}, p.target + " · " + euros(goal.targetCents)),
      el("strong", {}, ratioText(percent(goal.saved, goal.targetCents)))),
    action("Shiko synimin", context, () => goalDetails(context, goal)));
}

function archived(rows, render) {
  return rows.length ? el("details", { class: "card archived-accounts" }, el("summary", {}, f.archived),
    el("div", { class: "plan-grid" }, ...rows.map(render))) : null;
}

function savings(context) {
  const goals = [...context.data.goals.values()];
  const current = goals.filter(row => !row.archived);
  return el("div", { class: "dashboard" }, el("section", { class: "plan-hero savings-hero" },
    badge("savings", "tone-blue"), el("div", {}, el("h2", {}, p.saved), el("strong", { class: "plan-amount" }, euros(context.data.allocated))),
    el("p", {}, p.available + " · " + euros(context.data.spending))),
    el("div", { class: "plan-actions" }, action(p.addGoal, context, () => goalEditor(context), "primary")),
    current.length ? el("div", { class: "plan-grid" }, ...current.map(row => goalCard(context, row))) : empty("savings", p.noGoals),
    archived(goals.filter(row => row.archived), row => goalCard(context, row)));
}

function debtDetails(context, debt) {
  const origin = context.snapshot.events.find(row => row.id === debt.originEventId);
  const body = el("div", { class: "finance-detail" }, el("dl", { class: "plan-stats" },
    stat(p.principal, debt.principal), stat(p.paid, debt.paid), stat(p.remaining, debt.remaining)),
    el("p", {}, (context.data.accounts.get(origin.accountId)?.name ?? "") + " · " + dateText(context, origin.date)),
    debt.dueDate ? el("p", {}, "Afati · " + dateText(context, debt.dueDate)) : null,
    debt.note ? el("p", { class: "detail-note" }, debt.note) : null);
  if (!debt.archived) {
    body.append(el("div", { class: "plan-actions" },
      debt.remaining ? action(p.repay, context, () => repaymentEditor(context, debt), "primary") : null,
      action(f.edit, context, () => debtEditor(context, debt, origin)),
      debt.remaining === 0 ? command(f.archive, context, "archiveDebt", debt.id, true) : null,
      debt.paid === 0 ? action(f.remove, context, () => dialog(p.deleteDebt, el("div", { class: "finance-detail" },
        el("p", {}, p.confirmDebtDelete), command(f.remove, context, "deleteDebt", debt.id, true)), "sheet"), "danger") : null));
  }
  body.append(el("h3", {}, f.history), history(context.data.events.filter(row =>
    row.debtId === debt.id && row.id !== debt.originEventId), context, { repayment: [p.repayment, "debts"] }));
  return dialog(debt.contact, body, "sheet");
}

function debtCard(context, debt) {
  const status = debt.remaining === 0 ? p.complete :
    debt.dueDate && debt.dueDate < todayLocal() ? p.overdue : p.active;
  return el("article", { class: "card debt-plan " + debt.direction },
    el("div", { class: "split" }, el("h3", {}, debt.contact), el("span", { class: "plan-tag" }, status)),
    el("dl", { class: "plan-stats" }, stat(p.paid, debt.paid), stat(p.remaining, debt.remaining)),
    meter(debt.paid, Math.max(1, debt.principal), p.paid),
    el("div", { class: "split" }, debt.dueDate ? el("small", {}, dateText(context, debt.dueDate)) : el("span"),
      action("Shiko borxhin", context, () => debtDetails(context, debt))));
}

function debts(context) {
  const rows = [...context.data.debts.values()];
  return el("div", { class: "dashboard" }, el("div", { class: "plan-actions" },
    action(p.newDebt, context, () => debtEditor(context), "primary")),
    ...["payable", "receivable"].map(direction => {
      const records = rows.filter(row => row.direction === direction && !row.archived);
      return el("section", { class: "debt-group " + direction }, el("header", { class: "split" },
        el("h2", {}, direction === "payable" ? p.liabilities : p.receivables),
        el("strong", {}, euros(direction === "payable" ? context.data.liabilities : context.data.receivables))),
        records.length ? el("div", { class: "plan-grid" }, ...records.map(row => debtCard(context, row))) : empty("debts", p.noDebts));
    }), archived(rows.filter(row => row.archived), row => debtCard(context, row)));
}

function budgetCard(context, row) {
  const metrics = budgetMetrics(row, context.data.periods.get(row.month));
  const category = context.snapshot.categories.find(item => item.id === row.categoryId);
  const label = category?.name ?? p.overall;
  return el("article", { class: "card budget-plan budget-" + metrics.status },
    el("div", { class: "split" }, el("h2", {}, label), el("span", { class: "plan-tag" }, p[metrics.status])),
    meter(metrics.spent, row.limitCents, label), el("p", { class: "budget-percent" }, ratioText(metrics.percent)),
    el("dl", { class: "plan-stats" }, stat(p.plan, row.limitCents), stat(p.spent, metrics.spent),
      stat(p.remaining, metrics.remaining), stat(p.daily, metrics.daily)),
    action(p.editBudget, context, () => budgetEditor(context, row)));
}

function budgets(context) {
  const rows = context.snapshot.budgets.filter(row => row.month === context.month)
    .sort((a, b) => Number(Boolean(a.categoryId)) - Number(Boolean(b.categoryId)));
  return el("div", { class: "dashboard" }, context.periodControl(context),
    el("div", { class: "plan-actions" }, action(p.newBudget, context, () => budgetEditor(context), "primary"),
      rows.length && context.month !== "9999-12" ? command(p.copyNext, context, "copyBudgets", context.month) : null),
    rows.length ? el("div", { class: "plan-grid" }, ...rows.map(row => budgetCard(context, row))) : empty("budgets", p.noBudget));
}

function categories(context) {
  function card(row) {
    return el("article", { class: "card category-card" },
      el("div", { class: "split" }, badge(row.icon, "tone-" + row.color), el("h3", {}, row.name)),
      el("div", { class: "plan-actions" }, action(f.edit, context, () => categoryEditor(context, row)),
        command(row.archived ? p.restore : f.archive, context, "toggleCategory", row.id)));
  }
  const ordered = [...context.snapshot.categories].sort((a, b) => Number(a.builtIn) - Number(b.builtIn));
  return el("div", { class: "dashboard" }, el("div", { class: "plan-actions" },
    action(p.newCategory, context, () => categoryEditor(context), "primary")),
    ...["income", "expense"].map(kind => el("section", {}, el("h2", {}, kind === "income" ? f.income : f.expense),
      el("div", { class: "plan-grid category-grid" }, ...ordered.filter(row => row.direction === kind && !row.archived).map(card)))),
    archived(context.snapshot.categories.filter(row => row.archived), card));
}

function recurring(context) {
  function card(rule) {
    const title = context.snapshot.categories.find(row => row.id === rule.template.categoryId)?.name ?? kindLabels[rule.template.kind];
    const next = rule.nextDueDate && (!rule.endDate || rule.nextDueDate <= rule.endDate);
    const status = !next ? p.complete : rule.active ? p.active : p.paused;
    return el("article", { class: "card rule-card" }, el("div", { class: "split" }, el("h2", {}, title),
      el("span", { class: "plan-tag" }, status)), el("strong", {}, euros(rule.template.amountCents)),
      el("p", { class: "muted" }, p[rule.cadence] + (next ? " · " + p.next + " " + dateText(context, rule.nextDueDate) : "")),
      el("p", { class: "muted" }, context.data.accounts.get(rule.template.accountId)?.name ?? ""),
      rule.archived ? null : el("div", { class: "plan-actions" },
        action(f.edit, context, () => ruleEditor(context, rule)),
        command(rule.active ? p.pause : p.resume, context, "setRuleState", { id: rule.id }),
        command(f.archive, context, "setRuleState", { id: rule.id, archive: true })));
  }
  const rows = context.snapshot.rules.filter(row => !row.archived);
  const due = rows.some(row => isDue(row, todayLocal()));
  const run = button(p.runRules, "secondary");
  run.addEventListener("click", async () => {
    run.disabled = true;
    await context.processRules();
    if (run.isConnected) run.disabled = false;
  });
  return el("div", { class: "dashboard" }, el("p", { class: "muted" }, p.ruleHelp),
    el("div", { class: "plan-actions" }, action(p.newRule, context, () => ruleEditor(context), "primary"), due ? run : null),
    rows.length ? el("div", { class: "plan-grid" }, ...rows.map(card)) : empty("transactions", p.noRules),
    archived(context.snapshot.rules.filter(row => row.archived), card));
}

const pages = { savings, debts, budgets, categories, recurring };

export function planningScreen(route, options) {
  return pages[route]({ ...options, data: project(options.snapshot) });
}

export function planningOverview(context) {
  const data = context.data;
  const month = todayLocal().slice(0, 7);
  const budgets = context.snapshot.budgets.filter(row => row.month === month);
  const overall = budgets.find(row => !row.categoryId);
  const warnings = budgets.filter(row => budgetMetrics(row, data.periods.get(month)).status !== "normal").length;
  const overdue = [...data.debts.values()].filter(row => row.remaining && row.dueDate && row.dueDate < todayLocal()).length;
  const alerts = [overdue ? p.overdueAlert(overdue) : "", warnings ? p.budgetAlert(warnings) : "",
    context.snapshot.rules.some(row => isDue(row, todayLocal())) ? p.dueRules : ""].filter(Boolean);
  const used = overall && budgetMetrics(overall, data.periods.get(month));
  return el("div", { class: "dashboard" }, alerts.length ?
    el("ul", { class: "card financial-alerts" }, ...alerts.map(text => el("li", {}, text))) : null,
    el("div", { class: "modules planning-overview" },
      el("article", { class: "card goal-card" }, badge("savings"), jump("savings", p.savings), el("dl", {}, stat(p.saved, data.allocated))),
      el("article", { class: "card debt-plan payable" }, badge("debts"), jump("debts", p.debts),
        el("dl", { class: "plan-stats" }, stat(p.liabilities, data.liabilities), stat(p.receivables, data.receivables))),
      el("article", { class: "card budget-plan" }, jump("budgets", p.budgets),
        overall ? el("div", {}, meter(used.spent, overall.limitCents, p.overall),
          el("p", {}, p.spent + " · " + euros(used.spent) + " / " + euros(overall.limitCents))) :
          el("p", { class: "muted" }, p.noBudget))));
}

export function quickSavings(context) {
  const active = context.snapshot.goals.filter(row => !row.archived);
  const body = el("div", { class: "finance-detail" }, action(p.addGoal, context, () => goalEditor(context), "primary"),
    ...active.map(goal => el("div", { class: "card" }, el("h3", {}, goal.name),
      el("div", { class: "plan-actions" },
        action(p.contribute, context, () => savingsEditor(context, goal, "allocation")),
        action(p.withdraw, context, () => savingsEditor(context, goal, "release"))))));
  return dialog(p.savings, body, "sheet");
}

export function quickDebt(context) {
  const data = project(context.snapshot);
  const rows = [...data.debts.values()].filter(row => !row.archived && row.remaining > 0);
  const body = el("div", { class: "finance-detail" }, action(p.newDebt, context, () => debtEditor(context), "primary"),
    ...rows.map(debt => el("div", { class: "card" }, el("h3", {}, debt.contact),
      el("p", {}, p.remaining + " · " + euros(debt.remaining)),
      action(p.repay, context, () => repaymentEditor(context, debt)))));
  return dialog(p.debts, body, "sheet");
}

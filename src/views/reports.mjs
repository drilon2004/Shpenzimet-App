import { buildReport, comparison, reportPeriods } from "../services/reporting.mjs";
import { badge, button, el, empty, field, select } from "../ui/components.mjs";
import { finance as f } from "../ui/finance-copy.mjs";
import { p } from "../ui/planning-copy.mjs";
import { filtersCopy as t, reportCopy as r } from "../ui/report-copy.mjs";
import { daysBetween, formatLocalDate, todayLocal } from "../utils/dates.mjs";
import { formatCents as euros } from "../utils/money.mjs";
import { comparisonTable, expenseDonut, flowBars } from "./report-charts.mjs";

const modes = { month: r.month, previous: r.previous, quarter: r.quarter, year: r.year, custom: r.custom };
const signed = cents => (cents > 0n ? "+" : "") + euros(cents);
const integers = new Intl.NumberFormat("sq");
function percentChange(value) {
  const sign = value < 0n ? "−" : value > 0n ? "+" : "";
  const absolute = value < 0n ? -value : value;
  const fraction = absolute % 10n;
  return sign + integers.format(absolute / 10n) + (fraction ? "," + fraction : "") + "%";
}

function stats(...items) {
  return el("dl", { class: "plan-stats report-stats" }, ...items.map(([label, value]) =>
    el("div", {}, el("dt", {}, label), el("dd", {}, euros(value)))));
}

function showReport(snapshot, ranges, today, dateLabel) {
  const { closing, totals, before, buckets, expensesByCategory, contributed, withdrawn, average } =
    buildReport(snapshot, ranges, today);
  const names = new Map(snapshot.categories.map(category => [category.id, category.name]));
  const categories = expensesByCategory.map(([id, cents]) => ({ name: names.get(id) ?? r.uncategorized, cents }));
  const rangeLabel = range => r.group(dateLabel(range.start), dateLabel(range.end));
  const tile = (label, value, tone) => el("article", { class: "figure " + tone }, badge(tone),
    el("div", {}, el("h2", {}, label), el("strong", {}, euros(value))));
  const summary = el("div", { class: "report-summary" }, tile(f.income, totals.income, "income"),
    tile(f.expense, totals.expense, "expense"),
    el("article", { class: "balance report-net" }, el("h2", {}, f.net), el("strong", { class: "total" }, euros(totals.net))),
    el("article", { class: "card report-average" }, el("h2", {}, r.average),
      el("strong", {}, euros(average)),
      el("small", {}, r.includedDays(daysBetween(ranges.current.start, ranges.current.end) + 1))));
  const rows = before && [["income", f.income], ["expense", f.expense], ["net", f.net]].map(([key, label]) => {
    const delta = comparison(totals[key], before[key]);
    return [label, euros(totals[key]), euros(before[key]), signed(delta.difference),
      delta.percent === null ? r.noBaseline : percentChange(delta.percent)];
  });
  const activity = new Set();
  for (const event of closing.events) {
    for (const id of [event.accountId, event.sourceAccountId, event.destinationAccountId]) {
      if (id) activity.add(closing.accounts.get(id)?.bankId ?? id);
    }
  }
  const accounts = [...closing.accounts.values()].filter(row => !row.bankId &&
    (activity.has(row.id) || (ranges.current.end === today && !row.archived)));
  const accountList = accounts.length ? el("dl", { class: "report-accounts" }, ...accounts.map(account =>
    el("div", { class: "split" }, el("dt", {}, account.name), el("dd", {}, euros(closing.balances.get(account.id)))))) :
    empty("accounts", r.noAccounts);
  const top = categories.length ? el("ol", { class: "report-top" }, ...categories.slice(0, 5).map(category =>
    el("li", {}, el("span", {}, category.name), el("strong", {}, euros(category.cents))))) :
    empty("budgets", r.noExpenses);

  return el("div", { class: "dashboard report-content" }, el("p", { class: "report-range" }, rangeLabel(ranges.current)), summary,
    el("div", { class: "report-charts" }, expenseDonut(categories, totals.expense), flowBars(buckets, totals, dateLabel)),
    el("section", { class: "card chart-card" }, el("h2", {}, r.compare),
      rows ? el("div", {}, el("p", { class: "muted" }, rangeLabel(ranges.previous)), comparisonTable(rows)) :
        el("p", { class: "muted" }, r.noComparison)),
    el("div", { class: "report-charts" }, el("section", { class: "card chart-card" }, el("h2", {}, r.closing),
      stats([f.total, closing.total], [p.available, closing.spending], [p.liabilities, closing.liabilities],
        [p.receivables, closing.receivables]), el("h3", {}, r.accounts), accountList),
    el("section", { class: "card chart-card" }, el("h2", {}, r.savings), stats([r.contributed, contributed],
      [r.withdrawn, withdrawn], [p.saved, closing.allocated]), el("h3", {}, r.top), top)));
}

export function reportsScreen(context) {
  const today = todayLocal();
  const dateLabel = date => formatLocalDate(date, context.snapshot.settings.dateFormat);
  const cycleDay = context.snapshot.settings.cycleDay ?? 1;
  const preference = context.reportPreference;
  const option = select(modes, preference.mode);
  const start = el("input", { type: "date", max: today, value: preference.start ?? today.slice(0, 7) + "-01" });
  const end = el("input", { type: "date", max: today, value: preference.end ?? today });
  const form = el("form", { class: "custom-period", novalidate: "", hidden: preference.mode === "custom" ? undefined : "" },
    el("div", { class: "form-grid range-fields" }, field(t.start, start), field(t.end, end)),
    button(r.applyDates, "primary", null, "submit"));
  const error = el("p", { class: "error", role: "alert" });
  const status = el("p", { class: "report-announcement", role: "status", "aria-atomic": "true" });
  const body = el("div");
  function update(next, save) {
    try {
      const periods = reportPeriods(next.mode, today, next, cycleDay);
      body.replaceChildren(showReport(context.snapshot, periods, today, dateLabel));
      if (save) {
        context.setReportPreference(next);
        status.textContent = r.group(dateLabel(periods.current.start), dateLabel(periods.current.end));
      }
      error.textContent = "";
    } catch (failure) {
      error.textContent = context.messageFor(failure);
    }
  }
  form.addEventListener("input", () => { form.dataset.updateDraft = ""; });
  form.addEventListener("change", () => { form.dataset.updateDraft = ""; });
  option.addEventListener("change", () => {
    form.hidden = option.value !== "custom";
    if (form.hidden) {
      delete form.dataset.updateDraft;
      update({ mode: option.value }, true);
    }
    else start.focus();
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    update({ mode: "custom", start: start.value, end: end.value }, true);
    if (!error.textContent) delete form.dataset.updateDraft;
  });
  update(preference, false);
  return el("div", { class: "dashboard" }, el("section", { class: "card report-controls" },
    field(r.period, option), form, error, status), body);
}

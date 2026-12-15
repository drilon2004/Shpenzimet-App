import { button, el, empty, field, select } from "../ui/components.mjs";
import { finance as f } from "../ui/finance-copy.mjs";
import { filtersCopy as t } from "../ui/report-copy.mjs";
import { prepareSearch, validateFilters } from "../services/transaction-query.mjs";
import { formatLocalDate } from "../utils/dates.mjs";
import { formatCents, parseCents } from "../utils/money.mjs";
import { decimal, decimalInput, editor } from "./finance-forms.mjs";

const pageSize = 40;
const choices = rows => Object.fromEntries(rows.map(row => [row.id, row.name]));
const names = new Intl.Collator("sq");
const sorted = rows => [...rows].sort((a, b) => names.compare(a.name, b.name));

function filterEditor(context, filters, labels) {
  const makeSelect = (options, value) => select({ "": t.any, ...options }, value ?? "");
  const kind = makeSelect(labels, filters.kind);
  const category = makeSelect(choices(sorted(context.snapshot.categories)), filters.categoryId);
  const account = makeSelect(choices(sorted(context.snapshot.accounts)), filters.accountId);
  const start = el("input", { type: "date", name: "start", value: filters.start ?? "" });
  const end = el("input", { type: "date", name: "end", value: filters.end ?? "" });
  const min = decimalInput("min", filters.min === undefined ? "" : decimal(filters.min));
  const max = decimalInput("max", filters.max === undefined ? "" : decimal(filters.max));
  const amount = element => element.value.trim() ? parseCents(element.value) : undefined;
  return editor(t.heading, [field(f.type, kind), field(f.category, category), field(f.account, account),
    el("div", { class: "form-grid range-fields" }, field(t.start, start), field(t.end, end)),
    el("div", { class: "form-grid range-fields" }, field(t.min, min), field(t.max, max))],
  () => context.run("saveFilters", validateFilters({ kind: kind.value, categoryId: category.value,
    accountId: account.value, start: start.value, end: end.value, min: amount(min), max: amount(max) })),
  context, t.apply);
}

export function transactionSearch(context, renderRows, describe, labels) {
  const filters = validateFilters(context.snapshot.settings.filters);
  const execute = prepareSearch(context.data.events, context.data.accounts, event => describe(context, event));
  const search = el("input", { type: "search", name: "transaction-search", autocomplete: "off", maxlength: 200,
    placeholder: t.placeholder, value: context.query });
  const status = el("p", { class: "query-status", role: "status", "aria-atomic": "true", tabindex: -1 });
  const results = el("div", { class: "query-results" });
  const selected = Object.keys(filters);
  const active = Number(Boolean(filters.kind)) + Number(Boolean(filters.categoryId)) +
    Number(Boolean(filters.accountId)) + Number(Boolean(filters.start || filters.end)) +
    Number(filters.min !== undefined || filters.max !== undefined);
  const open = button(t.heading + (active ? " · " + active : ""), "secondary", "settings");
  if (active) open.setAttribute("aria-label", t.heading + " · " + t.active(active));
  open.id = "transaction-filters";
  open.setAttribute("aria-haspopup", "dialog");
  open.addEventListener("click", () => context.open(filterEditor(context, filters, labels), open));
  const reset = button(t.reset, "secondary");
  const save = async (patch, trigger) => {
    trigger.disabled = true;
    const message = await context.run("saveFilters", patch);
    if (trigger.isConnected) trigger.disabled = false;
    if (message) status.textContent = message;
    else document.getElementById(open.id)?.focus();
  };
  reset.addEventListener("click", () => save({}, reset));
  const titles = { kind: labels[filters.kind], categoryId: context.categories.get(filters.categoryId)?.name,
    accountId: context.data.accounts.get(filters.accountId)?.name,
    start: filters.start && t.start + " " + formatLocalDate(filters.start, context.snapshot.settings.dateFormat),
    end: filters.end && t.end + " " + formatLocalDate(filters.end, context.snapshot.settings.dateFormat),
    min: filters.min !== undefined && "≥ " + formatCents(filters.min),
    max: filters.max !== undefined && "≤ " + formatCents(filters.max) };
  const chips = selected.map(key => {
    const label = titles[key] || f[key] || f.category;
    const chip = button(label, "secondary", "close");
    chip.setAttribute("aria-label", t.remove(label));
    chip.addEventListener("click", () => {
      const next = { ...filters };
      delete next[key];
      void save(next, chip);
    });
    return chip;
  });
  const clear = button(t.resetSearch, "secondary");
  clear.addEventListener("click", () => {
    search.value = "";
    context.setQuery("");
    refresh();
    if (active) void save({}, clear);
    else search.focus();
  });

  let selection;
  let page;
  function show(focus) {
    const { rows, income, expense, net } = selection;
    const pages = Math.max(1, Math.ceil(rows.length / pageSize));
    status.textContent = t.count(rows.length) + (pages > 1 ? " · " + t.page(page, pages) : "");
    const metric = (label, value) => el("div", {}, el("dt", {}, label), el("dd", {}, formatCents(value)));
    const totals = el("dl", { class: "query-totals", "aria-label": t.totals },
      metric(f.income, income), metric(f.expense, expense), metric(f.net, net));
    const prev = button("‹", "secondary");
    const next = button("›", "secondary");
    prev.setAttribute("aria-label", t.previous);
    next.setAttribute("aria-label", t.next);
    prev.disabled = page <= 1;
    next.disabled = page >= pages;
    prev.addEventListener("click", () => { page--; show(true); });
    next.addEventListener("click", () => { page++; show(true); });
    const pager = pages > 1 ? el("div", { class: "period-control" }, prev, el("strong", {}, t.page(page, pages)), next) : null;
    results.replaceChildren(totals, rows.length ?
      renderRows(context, rows.slice((page - 1) * pageSize, page * pageSize)) :
      context.data.events.length ? empty("transactions", t.noResults) : renderRows(context, []),
    !rows.length && (active || search.value) ? clear : null, pager);
    if (focus) status.focus();
  }
  function refresh() {
    selection = execute(filters, search.value);
    page = 1;
    show(false);
  }
  search.addEventListener("input", () => {
    context.setQuery(search.value);
    refresh();
  });
  refresh();
  return el("div", { class: "query-view" }, field(t.search, search),
    el("div", { class: "plan-actions" }, open, active ? reset : null),
    active ? el("div", { class: "filter-chips", "aria-label": t.active(active) }, ...chips) : null, status, results);
}

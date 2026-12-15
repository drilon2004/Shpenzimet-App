import { button, el, empty } from "../ui/components.mjs";
import { finance as f } from "../ui/finance-copy.mjs";
import { reportCopy as r } from "../ui/report-copy.mjs";
import { formatCents as euros } from "../utils/money.mjs";
import { daysBetween, formatLocalDate } from "../utils/dates.mjs";

const ns = "http://www.w3.org/2000/svg";
function svg(tag, attrs) {
  const node = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

function table(headers, rows) {
  return el("div", { class: "chart-table-wrap", tabindex: 0, role: "region", "aria-label": headers.join(", ") }, el("table", { class: "report-table" },
    el("thead", {}, el("tr", {}, ...headers.map(label => el("th", { scope: "col" }, label)))),
    el("tbody", {}, ...rows.map(([label, ...cells]) => el("tr", {},
      el("th", { scope: "row" }, label), ...cells.map(cell => el("td", {}, cell)))))));
}

export function dataTable(headers, rows) {
  return el("details", { class: "chart-data" }, el("summary", {}, r.showTable), table(headers, rows));
}

const percentFormat = new Intl.NumberFormat("sq", { style: "percent", maximumFractionDigits: 1 });
const percent = (cents, total) => percentFormat.format(Number(cents) / Number(total)).replace(".", ",");

export function expenseDonut(categories, total) {
  if (!categories.length) return el("section", { class: "card chart-card" },
    el("h2", {}, r.expenseChart), empty("budgets", r.noExpenses));
  const slices = categories.slice(0, 5);
  if (categories.length > 5) slices.push({
    name: r.other, cents: categories.slice(5).reduce((sum, category) => sum + category.cents, 0n)
  });
  const graph = svg("svg", { class: "expense-donut", viewBox: "0 0 120 120", "aria-hidden": "true" });
  const circle = attrs => svg("circle", { cx: 60, cy: 60, r: 44, fill: "none", ...attrs });
  graph.append(circle({ class: "donut-track" }));
  const legend = el("ul", { class: "chart-legend" });
  const output = el("p", { class: "chart-readout", role: "status", "aria-atomic": "true" });
  const buttons = [];
  const shapes = [];
  let active = -1;
  function highlight(index) {
    active = active === index ? -1 : index;
    for (let i = 0; i < shapes.length; i++) {
      buttons[i].setAttribute("aria-pressed", String(i === active));
      shapes[i].classList.toggle("dimmed", active !== -1 && active !== i);
    }
    const choice = slices[active];
    output.textContent = choice ? choice.name + " · " + euros(choice.cents) + " · " + percent(choice.cents, total) :
      r.categorySummary(categories.length, euros(total));
  }
  let offset = 0;
  for (const [index, category] of slices.entries()) {
    const length = 100 * Number(category.cents) / Number(total);
    const shape = circle({ class: "donut-slice chart-color-" + index, pathLength: 100,
      "stroke-dasharray": length + " " + (100 - length), "stroke-dashoffset": -offset,
      transform: "rotate(-90 60 60)" });
    offset += length;
    graph.append(shape);
    const key = button("", "chart-key");
    key.setAttribute("aria-pressed", "false");
    key.append(el("span", { class: "chart-dot chart-color-" + index, "aria-hidden": "true" }),
      el("span", {}, category.name), el("strong", {}, euros(category.cents)));
    key.addEventListener("click", () => highlight(index));
    shape.addEventListener("click", () => highlight(index));
    buttons.push(key);
    shapes.push(shape);
    legend.append(el("li", {}, key));
  }
  output.textContent = r.categorySummary(categories.length, euros(total));
  return el("section", { class: "card chart-card" }, el("h2", {}, r.expenseChart),
    el("div", { class: "donut-layout" }, el("div", { class: "donut-graphic" }, graph,
      el("strong", {}, euros(total))), legend), output,
    dataTable([f.category, f.expense, r.share], categories.map(item => [item.name, euros(item.cents), percent(item.cents, total)])));
}

export function flowBars(buckets, totals) {
  const maximum = buckets.reduce((high, bucket) => {
    const largest = bucket.income > bucket.expense ? bucket.income : bucket.expense;
    return high > largest ? high : largest;
  }, 0n);
  const heading = el("h2", {}, r.timeChart);
  if (maximum === 0n) return el("section", { class: "card chart-card" }, heading, empty("reports", r.noFlows));
  const graph = svg("svg", { class: "flow-graph", viewBox: "0 0 360 154", "aria-hidden": "true" });
  for (const level of [10, 68, 126]) {
    graph.append(svg("line", { x1: 2, x2: 358, y1: level, y2: level, class: "chart-guide" }));
  }
  const intervalDays = daysBetween(buckets[0].start, buckets.at(-1).end) + 1;
  const slot = 356 / buckets.length;
  const width = Math.min(32, slot * .32);
  for (const [index, bucket] of buckets.entries()) {
    const center = 2 + (index + .5) * slot;
    for (const [kind, x] of [["income", center - width - 2], ["expense", center + 2]]) {
      const height = 116 * Number(bucket[kind]) / Number(maximum);
      if (height > 0) graph.append(svg("rect", { class: "flow-" + kind, x, y: 126 - height,
        width, height, rx: 2 }));
    }
    const label = svg("text", { x: center, y: 147, class: "chart-tick", "text-anchor": "middle" });
    label.textContent = intervalDays <= 31 ? bucket.start.slice(8) + "." + bucket.start.slice(5, 7) :
      intervalDays <= 730 ? bucket.start.slice(5, 7) + "/" + bucket.start.slice(2, 4) : bucket.start.slice(0, 4);
    graph.append(label);
  }
  const key = (name, text) => el("span", {}, el("i", { class: "chart-dot flow-" + name, "aria-hidden": "true" }), text);
  const rows = buckets.map(bucket => [
    r.group(formatLocalDate(bucket.start), formatLocalDate(bucket.end)),
    euros(bucket.income), euros(bucket.expense)
  ]);
  return el("section", { class: "card chart-card" }, heading,
    el("div", { class: "flow-key" }, key("income", f.income), key("expense", f.expense)),
    el("small", { class: "muted" }, r.scale(euros(maximum))), graph,
    el("p", { class: "chart-readout" }, r.flowSummary(euros(totals.income), euros(totals.expense))),
    dataTable([r.period, f.income, f.expense], rows));
}

export function comparisonTable(rows) {
  return table([r.metric, r.current, r.before, r.change, r.percent], rows);
}

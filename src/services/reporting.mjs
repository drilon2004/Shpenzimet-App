import { addFlow, project } from "./ledger.mjs";
import { addDays, cyclePeriod, daysBetween, monthPeriod, offsetMonth, reportingMonth, todayLocal, validDate } from "../utils/dates.mjs";
import { AppError } from "../utils/errors.mjs";

const earliest = "0001-01-01";
const zero = () => ({ income: 0n, expense: 0n });
const addWide = (total, cents) => total + BigInt(cents);

function sameDay(month, day) {
  const end = monthPeriod(month).end;
  return month + "-" + (day < end.slice(8) ? day : end.slice(8));
}

export function reportPeriods(mode, today = todayLocal(), custom = {}, day = 1) {
  const calendarMonth = today.slice(0, 7);
  const month = reportingMonth(today, day);
  const year = calendarMonth.slice(0, 4);
  let start;
  let end = today;
  let previous;
  const cycle = selected => cyclePeriod(selected, day);
  function elapsedMatch(selected, elapsed) {
    const period = cycle(selected);
    return addDays(period.start, Math.min(elapsed, daysBetween(period.start, period.end)));
  }
  if (mode === "month" || mode === "previous") {
    const selected = mode === "month" ? month : offsetMonth(month, -1);
    if (!selected) return { current: { start: earliest, end: earliest }, previous: null };
    ({ start, end } = cycle(selected));
    if (mode === "month") end = today;
    const before = offsetMonth(selected, -1);
    if (before) previous = { start: cycle(before).start,
      end: mode === "month" ? elapsedMatch(before, daysBetween(start, today)) : cycle(before).end };
  } else if (mode === "quarter") {
    start = cycle(offsetMonth(month, -2) ?? "0001-01").start;
    const before = offsetMonth(month, -5);
    if (before) previous = { start: cycle(before).start,
      end: elapsedMatch(offsetMonth(month, -3), daysBetween(cycle(month).start, today)) };
  } else if (mode === "year") {
    start = year + "-01-01";
    if (year !== "0001") {
      const before = String(Number(year) - 1).padStart(4, "0");
      previous = { start: before + "-01-01", end: sameDay(before + calendarMonth.slice(4), today.slice(8)) };
    }
  } else if (mode === "custom") {
    ({ start, end } = custom);
    if (!validDate(start) || !validDate(end) || start > end || end > today) throw new AppError("reportDates");
    const length = daysBetween(start, end) + 1;
    if (daysBetween(earliest, start) >= length) previous = { start: addDays(start, -length), end: addDays(start, -1) };
  } else throw new AppError("reportDates");
  return { current: { start, end }, previous: previous ?? null };
}

const monthIndex = date => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));

function chartBuckets({ start, end }) {
  const length = daysBetween(start, end) + 1;
  const useDays = length <= 31;
  const stride = Math.ceil((useDays ? length : monthIndex(end) - monthIndex(start) + 1) / 12);
  const rows = [];
  for (let first = start; first <= end;) {
    const last = useDays ? addDays(first, Math.min(stride - 1, daysBetween(first, end))) :
      monthPeriod(offsetMonth(first.slice(0, 7), Math.min(stride - 1, monthIndex(end) - monthIndex(first)))).end;
    rows.push({ ...zero(), start: first, end: last < end ? last : end });
    if (last >= end) break;
    first = addDays(last, 1);
  }
  return rows;
}

export function buildReport(snapshot, ranges, today = todayLocal()) {
  const { current, previous } = ranges;
  const closing = project(snapshot, current.end < today ? current.end : today);
  const totals = zero();
  const before = zero();
  const categories = new Map();
  const buckets = chartBuckets(current);
  let bucket = 0;
  let contributed = 0n;
  let withdrawn = 0n;
  for (let index = closing.events.length - 1; index >= 0; index--) {
    const event = closing.events[index];
    if (event.date < current.start) {
      if (previous && event.date >= previous.start && event.date <= previous.end) addFlow(before, event, addWide);
      continue;
    }
    const cents = BigInt(event.amountCents);
    const kind = addFlow(totals, event, addWide);
    if (kind) {
      while (event.date > buckets[bucket].end) bucket++;
      addFlow(buckets[bucket], event, addWide);
      if (kind === "expense") categories.set(event.categoryId, (categories.get(event.categoryId) ?? 0n) + cents);
    }
    if (event.kind === "allocation") contributed += cents;
    if (event.kind === "release") withdrawn += cents;
  }
  const days = BigInt(daysBetween(current.start, current.end) + 1);
  const withNet = item => ({ ...item, net: item.income - item.expense });
  return { closing, totals: withNet(totals), before: previous ? withNet(before) : null, buckets,
    expensesByCategory: [...categories].sort((a, b) => a[1] > b[1] ? -1 : a[1] < b[1] ? 1 : 0),
    contributed, withdrawn, average: (totals.expense + days / 2n) / days };
}

export function comparison(current, previous) {
  const difference = current - previous;
  const magnitude = previous < 0n ? -previous : previous;
  if (!magnitude) return { difference, percent: difference === 0n ? 0n : null };
  const absolute = difference < 0n ? -difference : difference;
  const rounded = (absolute * 1000n + magnitude / 2n) / magnitude;
  return { difference, percent: difference < 0n ? -rounded : rounded };
}


export function cycleTotals(events, period) {
  const totals = zero();
  for (const row of events) {
    if (row.date >= period.start && row.date <= period.end) addFlow(totals, row, addWide);
  }
  return { ...totals, net: totals.income - totals.expense };
}

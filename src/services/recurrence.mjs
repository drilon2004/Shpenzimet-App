import { accountMap, amount, available, changeTransaction, fail, project } from "./ledger.mjs";
import { todayLocal, validDate, monthPeriod } from "../utils/dates.mjs";

const frequencies = ["weekly", "monthly", "yearly"];
const dayMs = 86_400_000;

function occurrence(anchor, cadence, index) {
  const date = new Date(anchor + "T00:00:00Z");
  if (cadence === "weekly") date.setUTCDate(date.getUTCDate() + 7 * index);
  else {
    const day = date.getUTCDate();
    date.setUTCDate(1);
    if (cadence === "monthly") date.setUTCMonth(date.getUTCMonth() + index);
    else date.setUTCFullYear(date.getUTCFullYear() + index);
    if (date.getUTCFullYear() > 9999) return null;
    const last = Number(monthPeriod(date.toISOString().slice(0, 7)).end.slice(8));
    date.setUTCDate(Math.min(day, last));
  }
  return date.getUTCFullYear() > 9999 ? null : date.toISOString().slice(0, 10);
}

export function nextOccurrence(anchor, cadence, from) {
  if (!validDate(anchor) || !validDate(from) || !frequencies.includes(cadence)) fail("ruleDate");
  if (from <= anchor) return anchor;
  const years = Number(from.slice(0, 4)) - Number(anchor.slice(0, 4));
  const months = years * 12 + Number(from.slice(5, 7)) - Number(anchor.slice(5, 7));
  const index = cadence === "weekly" ? Math.floor((Date.parse(from) - Date.parse(anchor)) / (7 * dayMs)) :
    cadence === "monthly" ? months : years;
  const candidate = occurrence(anchor, cadence, index);
  return candidate && candidate < from ? occurrence(anchor, cadence, index + 1) : candidate;
}

export function saveRule(snapshot, input) {
  const current = input.id && snapshot.rules.find(row => row.id === input.id && !row.archived);
  if ((input.id && !current) || !["income", "expense"].includes(input.kind) || !frequencies.includes(input.cadence)) fail("ruleRequired");
  if (!validDate(input.anchorDate) || (input.endDate && (!validDate(input.endDate) || input.endDate < input.anchorDate))) fail("ruleDate");
  amount(input.amountCents);
  const accountId = available(accountMap(snapshot), input.accountId).id;
  if (!snapshot.categories.some(row => row.id === input.categoryId && !row.archived && row.direction === input.kind)) fail("categoryRequired");
  const note = input.note.trim();
  if (note.length > 500) fail("note");
  const from = current && !current.nextDueDate ? null : current?.nextDueDate ?? input.anchorDate;
  const rule = { id: current?.id ?? crypto.randomUUID(), cadence: input.cadence, anchorDate: input.anchorDate,
    endDate: input.endDate || undefined, active: current?.active ?? true, archived: false,
    nextDueDate: from && nextOccurrence(input.anchorDate, input.cadence, from),
    template: { kind: input.kind, amountCents: input.amountCents, accountId, categoryId: input.categoryId, note } };
  if (current) Object.assign(current, rule);
  else snapshot.rules.push(rule);
}

export function setRuleState(snapshot, { id, archive }) {
  const rule = snapshot.rules.find(row => row.id === id && !row.archived);
  if (!rule) fail("ruleRequired");
  rule.archived = Boolean(archive);
  rule.active = !archive && !rule.active;
}

export const isDue = (rule, today) => rule.active && !rule.archived && rule.nextDueDate &&
  rule.nextDueDate <= today && (!rule.endDate || rule.nextDueDate <= rule.endDate);

export function postDue(snapshot, today = todayLocal(), limit = 64) {
  let posted = 0;
  let advanced = 0;
  const seen = new Set(snapshot.events.filter(row => row.ruleId && row.scheduledDate)
    .map(row => row.ruleId + ":" + row.scheduledDate));
  const blocked = new Set();
  while (advanced < limit) {
    const rule = snapshot.rules.filter(row => !blocked.has(row.id) && isDue(row, today))
      .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate) || a.id.localeCompare(b.id))[0];
    if (!rule) break;
    const date = rule.nextDueDate;
    const previous = snapshot.events;
    const id = rule.id + ":" + date;
    if (!seen.has(id)) {
      try {
        changeTransaction(snapshot, { ...rule.template, date }, { id, ruleId: rule.id, date });
        project(snapshot, "9999-12-31");
        posted++;
        seen.add(id);
      } catch (error) {
        snapshot.events = previous;
        if (!error.code) throw error;
        blocked.add(rule.id);
        continue;
      }
    }
    advanced++;
    rule.nextDueDate = date === "9999-12-31" ? null :
      nextOccurrence(rule.anchorDate, rule.cadence, new Date(Date.parse(date) + dayMs).toISOString().slice(0, 10));
  }
  return { posted, advanced, blocked: blocked.size, more: snapshot.rules.some(row => isDue(row, today) && !blocked.has(row.id)) };
}

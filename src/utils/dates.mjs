import { AppError } from "./errors.mjs";

export function todayLocal(now = new Date()) {
  return [String(now.getFullYear()).padStart(4, "0"), now.getMonth() + 1, now.getDate()]
    .map(part => String(part).padStart(2, "0")).join("-");
}

export function validDate(value) {
  if (typeof value !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) ||
      value.startsWith("0000")) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function monthPeriod(month) {
  if (!validDate(month + "-01")) throw new AppError("date");
  const end = new Date(month + "-01T00:00:00Z");
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return { start: month + "-01", end: end.toISOString().slice(0, 10) };
}

const monthFormat = new Intl.DateTimeFormat("sq", {
  month: "long", year: "numeric", timeZone: "UTC"
});

const monthNames = ["janar", "shkurt", "mars", "prill", "maj", "qershor",
  "korrik", "gusht", "shtator", "tetor", "nëntor", "dhjetor"];

export function formatMonth(month) {
  const date = new Date(monthPeriod(month).start + "T00:00:00Z");
  if (monthFormat.resolvedOptions().locale.startsWith("sq")) return monthFormat.format(date);
  return monthNames[date.getUTCMonth()] + " " + month.slice(0, 4);
}


const dayMs = 86_400_000;

export function daysBetween(start, end) {
  return (Date.parse(end + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / dayMs;
}

export function addDays(date, days) {
  return new Date(Date.parse(date + "T00:00:00Z") + days * dayMs).toISOString().slice(0, 10);
}

export function formatLocalDate(date, format = "long") {
  if (format === "iso") return date;
  if (format === "short") return date.split("-").reverse().join("/");
  return Number(date.slice(8)) + " " + formatMonth(date.slice(0, 7));
}

export function offsetMonth(month, offset) {
  const date = new Date(month + "-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + offset);
  if (date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) return null;
  return date.toISOString().slice(0, 7);
}

function cycleStart(month, day) {
  const end = monthPeriod(month).end;
  return month + "-" + String(Math.min(day, Number(end.slice(8)))).padStart(2, "0");
}

export function reportingMonth(date, day = 1) {
  const month = date.slice(0, 7);
  return date < cycleStart(month, day) ? offsetMonth(month, -1) ?? month : month;
}

export function cyclePeriod(month, day = 1) {
  const next = offsetMonth(month, 1);
  return { start: cycleStart(month, day), end: next ? addDays(cycleStart(next, day), -1) : "9999-12-31" };
}

export function backupDue(settings, today = todayLocal()) {
  const latest = settings.lastBackupDate ?? settings.backupReminderSince;
  return Boolean(latest && daysBetween(latest, today) >= 30);
}

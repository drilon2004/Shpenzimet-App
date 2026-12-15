import { AppError } from "./errors.mjs";

export const validCents = Number.isSafeInteger;

export function addCents(left, right) {
  if (![left, right, left + right].every(validCents)) throw new AppError("amount");
  return left + right;
}

export function parseCents(input) {
  const match = /^([0-9]{1,16})(?:[.,]([0-9]{1,2}))?$/.exec(input.trim());
  if (!match) throw new AppError("amount");
  const cents = Number(match[1] + (match[2] ?? "").padEnd(2, "0"));
  if (!validCents(cents)) throw new AppError("amount");
  return cents;
}

const euros = new Intl.NumberFormat("sq", { style: "currency", currency: "EUR" });
const fallback = new Intl.NumberFormat("en", { useGrouping: true });

export function formatCents(value) {
  if (typeof value !== "bigint" && !validCents(value)) throw new AppError("amount");
  const cents = BigInt(value);
  const magnitude = cents < 0n ? -cents : cents;
  const whole = magnitude / 100n;
  const fraction = String(magnitude % 100n).padStart(2, "0");
  if (!euros.resolvedOptions().locale.startsWith("sq")) {
    const grouped = fallback.formatToParts(whole)
      .map(part => part.type === "group" ? "\u00a0" : part.value).join("");
    return (value < 0 ? "-" : "") + grouped + "," + fraction + "\u00a0€";
  }
  return euros.formatToParts(cents < 0n ? (whole === 0n ? -0 : -whole) : whole)
    .map(part => part.type === "fraction" ? fraction : part.value).join("");
}

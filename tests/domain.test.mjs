import assert from "node:assert/strict";
import test from "node:test";
import { addCents, formatCents, parseCents } from "../src/utils/money.mjs";
import { formatMonth, monthPeriod, todayLocal, validDate } from "../src/utils/dates.mjs";
import { newSnapshot, validateSnapshot, validCredential } from "../src/models/vault-model.mjs";
import { deriveKey, iterations, newEnvelope, seal, unseal } from "../src/crypto/envelope.mjs";

test("decimal input and exact cent limits", () => {
  assert.equal(parseCents(" 12,34 "), 1234);
  assert.equal(parseCents("0.1"), 10);
  assert.equal(parseCents("90071992547409,91"), Number.MAX_SAFE_INTEGER);
  for (const input of ["1.2.3", "1 000", "2e3", "-1", "0.001", "90071992547409,92"]) {
    assert.throws(() => parseCents(input), { code: "amount" });
  }
  assert.throws(() => addCents(Number.MAX_SAFE_INTEGER, 1), { code: "amount" });
  assert.match(formatCents(-1), /-.*01/u);
  assert.match(formatCents(Number.MAX_SAFE_INTEGER), /91/u);
});

test("local civil dates, validation and period boundaries", () => {
  assert.equal(todayLocal(new Date(2024, 1, 29, 23, 30)), "2024-02-29");
  assert.equal(validDate("2023-02-29"), false);
  assert.equal(validDate("2024-02-29"), true);
  assert.equal(validDate("0000-01-01"), false);
  assert.deepEqual(monthPeriod("2024-02"), { start: "2024-02-01", end: "2024-02-29" });
  assert.deepEqual(monthPeriod("9999-12"), { start: "9999-12-01", end: "9999-12-31" });
  assert.equal(formatMonth("2026-12"), "dhjetor 2026");
  assert.throws(() => monthPeriod("2024-13"), { code: "date" });
});

test("credential formats and vault schema versions", () => {
  assert.equal(validCredential("003281", "pin", true), true);
  assert.equal(validCredential("12345", "pin", true), false);
  assert.equal(validCredential(" too short ", "passphrase", true), false);
  assert.equal(validCredential("sample phrase for testing", "passphrase", true), true);
  assert.equal(validateSnapshot(newSnapshot()).version, 1);
  assert.throws(() => validateSnapshot({ ...newSnapshot(), version: 2 }), { code: "payloadVersion" });
  const snapshot = newSnapshot();
  snapshot.events.push({ id: "test", kind: "repayment", amountCents: 100,
    date: "2025-01-01", debtId: "missing" });
  assert.throws(() => validateSnapshot(snapshot), { code: "corrupt" });
});

test("versioned AES-GCM round trips with fresh IVs and authenticates metadata", async () => {
  const envelope = newEnvelope("passphrase");
  const key = await deriveKey("sample phrase for testing", envelope);
  assert.equal(iterations, 600_000);
  assert.equal(key.extractable, false);
  assert.equal(key.algorithm.length, 256);
  assert.equal(envelope.salt.length, 16);
  const records = await Promise.all(Array.from({ length: 24 }, () => seal(key, envelope, newSnapshot())));
  assert.equal(new Set(records.map(record => Array.from(record.iv).join(","))).size, records.length);
  const [record] = records;
  assert.equal(record.iv.length, 12);
  assert.deepEqual(await unseal(key, record), newSnapshot());
  await assert.rejects(unseal(key, { ...record, revision: 2 }), { code: "credentials" });
  await assert.rejects(unseal(key, { ...record, mode: "pin" }), { code: "credentials" });
  const wrong = await deriveKey("another fictional phrase", envelope);
  await assert.rejects(unseal(wrong, record), { code: "credentials" });
  new Uint8Array(record.ciphertext)[0] ^= 1;
  await assert.rejects(unseal(key, record), { code: "credentials" });
});

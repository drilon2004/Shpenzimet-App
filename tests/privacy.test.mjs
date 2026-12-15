import assert from "node:assert/strict";
import test from "node:test";
import { decryptBackup, encryptBackup } from "../src/crypto/backup.mjs";
import { deriveKey, newEnvelope, unseal } from "../src/crypto/envelope.mjs";
import { createVaultService } from "../src/services/vault.mjs";
import { makeCsv, csvText } from "../src/services/csv-export.mjs";
import { reportPeriods } from "../src/services/reporting.mjs";
import { backupDue, cyclePeriod, formatLocalDate, reportingMonth } from "../src/utils/dates.mjs";
import { AppError } from "../src/utils/errors.mjs";

function repository() {
  let record;
  return {
    read: async () => ({ record: structuredClone(record), attempts: { until: 0 } }),
    create: async next => { assert(!record); record = structuredClone(next); },
    replace: async (expected, next) => {
      if (record?.vaultId !== expected.vaultId || record.revision !== expected.revision) throw new AppError("conflict");
      record = structuredClone(next);
    },
    verify: async () => ({ until: 0 })
  };
}
const phrase = "fictional unlock phrase";
const backupPassword = "fictional backup secret";
const day = "2026-12-15";
const clock = () => new Date(2026, 11, 15, 10).getTime();
const file = body => new Blob([body]);

test("rotating password to PIN re-encrypts the vault and preserves financial data", async () => {
  const db = repository();
  const vault = createVaultService(db, clock);
  await vault.setup("passphrase", phrase, phrase);
  await vault.saveAccount({ name: "Llogari provë", type: "cash", icon: "brand", color: "green", openingCents: 4500 });
  const snapshot = vault.snapshot();
  const before = (await db.read()).record;
  await assert.rejects(vault.changeCredential({ current: "wrong", mode: "pin", credential: "047108", confirmation: "047108" }), { code: "credentials" });
  assert.deepEqual((await db.read()).record, before);
  await vault.changeCredential({ current: phrase, mode: "pin", credential: "047108", confirmation: "047108" });
  const changed = (await db.read()).record;
  assert.notDeepEqual(changed.salt, before.salt);
  assert.equal(changed.revision, before.revision + 1);
  vault.lock();
  await assert.rejects(vault.unlock(phrase), { code: "credentials" });
  await vault.unlock("047108");
  assert.deepEqual(vault.snapshot(), JSON.parse(JSON.stringify(snapshot)));
});

test("backup verification and confirmation are separate and restore commits once", async () => {
  const db = repository();
  const vault = createVaultService(db, clock);
  await vault.setup("passphrase", phrase, phrase);
  await vault.updateSettings({ cycleDay: 27, dateFormat: "short" });
  await vault.saveAccount({ name: "Fictional private note", type: "cash", icon: "brand", color: "green", openingCents: 2200 });
  const baseline = vault.snapshot();
  const backup = await vault.createBackup({ password: backupPassword, confirmation: backupPassword });
  assert(!backup.body.includes(baseline.accounts[0].name));
  const decoded = await decryptBackup(backup.body, backupPassword);
  assert.equal(decoded.settings.lastBackupDate, day);
  const stored = (await db.read()).record;
  const meta = JSON.parse(backup.body);
  const standalone = { ...newEnvelope("passphrase"), vaultId: meta.vaultId,
    salt: Uint8Array.from(atob(meta.salt), c => c.charCodeAt(0)),
    iv: Uint8Array.from(atob(meta.iv), c => c.charCodeAt(0)),
    ciphertext: Uint8Array.from(atob(meta.ciphertext), c => c.charCodeAt(0)).buffer };
  await assert.rejects(unseal(await deriveKey(backupPassword, standalone), standalone), { code: "credentials" });
  await assert.rejects(vault.prepareRestore({ file: file(backup.body), password: "wrong secret" }), { code: "backupPassword" });
  const tampered = { ...meta, ciphertext: (meta.ciphertext[0] === "A" ? "B" : "A") + meta.ciphertext.slice(1) };
  await assert.rejects(vault.prepareRestore({ file: file(JSON.stringify(tampered)), password: backupPassword }), { code: "backupPassword" });
  await assert.rejects(vault.prepareRestore({ file: file(JSON.stringify({ ...meta, version: 2 })), password: backupPassword }), { code: "backupVersion" });
  const forged = structuredClone(decoded);
  forged.events[0].amountCents = -10;
  const invalid = await encryptBackup(forged, backupPassword, backupPassword);
  await assert.rejects(vault.prepareRestore({ file: file(invalid), password: backupPassword }), { code: "backupData" });
  assert.deepEqual((await db.read()).record, stored);
  const candidate = await vault.prepareRestore({ file: file(backup.body), password: backupPassword });
  assert.deepEqual((await db.read()).record, stored);
  vault.discardRestore(candidate.token);
  await assert.rejects(vault.restoreBackup({ token: candidate.token, mode: "passphrase", credential: phrase, confirmation: phrase }),
    { code: "interrupted" });
  const fresh = createVaultService(repository(), clock);
  const pending = await fresh.prepareRestore({ file: file(backup.body), password: backupPassword });
  await fresh.restoreBackup({ token: pending.token, mode: "passphrase", credential: phrase, confirmation: phrase });
  assert.deepEqual(fresh.snapshot(), decoded);
  const next = await vault.prepareRestore({ file: file(backup.body), password: backupPassword });
  const originalReplace = db.replace;
  db.replace = async () => { throw new DOMException("quota", "QuotaExceededError"); };
  await assert.rejects(vault.restoreBackup({ token: next.token, mode: "passphrase", credential: phrase, confirmation: phrase }),
    { name: "QuotaExceededError" });
  assert.deepEqual((await db.read()).record, stored);
  db.replace = originalReplace;
  await vault.restoreBackup({ token: next.token, mode: "passphrase", credential: phrase, confirmation: phrase });
  assert.notEqual((await db.read()).record.vaultId, stored.vaultId);
  assert.deepEqual(vault.snapshot(), decoded);
});

test("CSV includes Albanian headers and neutralizes formulas without changing numeric amounts", () => {
  const snapshot = { accounts: [{ id: "bank", name: " \t=1+2;\"extra\"" }], categories: [{ id: "food", name: "Ushqime" }],
    debts: [], goals: [] };
  const csv = makeCsv(snapshot, [{ date: day, kind: "expense", amountCents: 1234,
    accountId: "bank", categoryId: "food", note: "Rresht 1\nRresht 2" }]);
  assert(csv.startsWith('\uFEFF"Data";"Lloji";"Kategoria"'));
  assert(csv.includes('"Tekst  \t=1+2;""extra"""'));
  assert(csv.includes(';-12,34;"";"Rresht 1\nRresht 2"'));
  for (const input of ["\r\n@SUM()", "\u200b＋1", "-4", "@1", "'\tfoo"]) {
    if (input[0] !== "'") assert(csvText(input).startsWith('"Tekst '));
  }
});

test("reporting cycles clamp at short months and backups become due after 30 local days", () => {
  assert.deepEqual(cyclePeriod("2024-02", 31), { start: "2024-02-29", end: "2024-03-30" });
  assert.equal(reportingMonth("2024-02-28", 31), "2024-01");
  assert.equal(reportPeriods("month", "2024-03-01", {}, 25).current.start, "2024-02-25");
  assert.equal(reportPeriods("custom", "2024-03-04", { start: "2024-02-22", end: "2024-03-01" }, 25).current.start, "2024-02-22");
  assert.equal(formatLocalDate(day, "short"), "15/12/2026");
  assert.equal(formatLocalDate(day, "iso"), day);
  assert.equal(backupDue({ backupReminderSince: "2024-02-01" }, "2024-03-01"), false);
  assert.equal(backupDue({ backupReminderSince: "2024-02-01" }, "2024-03-02"), true);
  assert.equal(backupDue({ backupReminderSince: "2024-02-01", lastBackupDate: "2024-03-02" }, "2024-03-02"), false);
});

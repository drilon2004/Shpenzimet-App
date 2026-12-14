import { openRepository } from "../src/db/vault-repository.mjs";
import { createVaultService } from "../src/services/vault.mjs";
import { deriveKey, newEnvelope, seal } from "../src/crypto/envelope.mjs";
import { newSnapshot } from "../src/models/vault-model.mjs";

function check(value, name) {
  if (!value) throw new Error(name);
}

async function rejects(promise, code) {
  try { await promise; } catch (error) { check(error.code === code, "Expected " + code + ", got " + error.code); return; }
  throw new Error("Expected rejection " + code);
}

function versionOne(name, record) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("vault", { keyPath: "id" }).add(record);
    request.onsuccess = () => { request.result.close(); resolve(); };
    request.onerror = () => reject(request.error);
  });
}

export async function verifyIndexedDB() {
  const name = "test:" + crypto.randomUUID();
  const phrase = "fictional browser test phrase";
  const envelope = newEnvelope("passphrase");
  const key = await deriveKey(phrase, envelope);
  const record = await seal(key, envelope, newSnapshot());
  await versionOne(name, record);
  let database = await openRepository(name);
  let now = 100_000;
  let vault = createVaultService(database, () => now);
  try {
    check((await database.read()).record.vaultId === record.vaultId, "Migration preserved vault");
    const freshName = "test:" + crypto.randomUUID();
    const fresh = await openRepository(freshName);
    try {
      const pinVault = createVaultService(fresh);
      check(!(await pinVault.status()).exists, "Fresh database initialization");
      await rejects(pinVault.setup("pin", "003281", "111111"), "confirmation");
      await pinVault.setup("pin", "003281", "003281");
      pinVault.lock();
      check((await pinVault.unlock("003281")).theme === "system", "PIN unlock");
    } finally {
      fresh.close();
      indexedDB.deleteDatabase(freshName);
    }
    for (let index = 0; index < 4; index++) await rejects(vault.unlock("wrong"), "credentials");
    await rejects(vault.unlock("wrong"), "failedDelay");
    check((await database.read()).attempts.until === now + 5000, "Fifth failure starts delay");
    database.close();
    database = await openRepository(name);
    vault = createVaultService(database, () => now);
    await rejects(vault.unlock(phrase), "delay");
    now += 5000;
    await rejects(vault.unlock("wrong"), "failedDelay");
    check((await vault.status()).until === now + 10000, "Sixth failure doubles delay");
    now += 10000;
    await vault.unlock(phrase);
    check((await database.read()).attempts.failures === 0, "Successful unlock clears delay");
    const other = createVaultService(database, () => now);
    await other.unlock(phrase);
    await vault.updateSettings({ theme: "dark" });
    await rejects(other.updateSettings({ theme: "light" }), "conflict");
    const latest = (await database.read()).record;
    check(latest.revision === 2 && !Object.hasOwn(latest, "settings") &&
      latest.ciphertext instanceof ArrayBuffer, "Conflict rolled back; data is encrypted");
    vault.lock();
    await rejects(vault.updateSettings({ theme: "light" }), "interrupted");
    const pending = vault.unlock(phrase);
    vault.lock();
    await rejects(pending, "interrupted");
    check((await vault.unlock(phrase)).theme === "dark", "Encrypted settings survived reload");
    await vault.saveAccount({ name: "Fictional account", type: "cash", icon: "brand", color: "green", openingCents: 1000 });
    const accountId = vault.snapshot().accounts.at(-1).id;
    await vault.saveGoal({ name: "Fictional savings", targetCents: 1000, icon: "savings", color: "blue" });
    const date = new Date();
    const today = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, "0")).join("-");
    await vault.moveSavings({ id: vault.snapshot().goals[0].id, kind: "allocation", accountId, amountCents: 1000, date: today });
    const funded = (await database.read()).record;
    await rejects(vault.saveTransaction({ kind: "expense", accountId, amountCents: 1,
      categoryId: "expense-0", date: today, note: "" }), "savingsBalance");
    check((await database.read()).record.revision === funded.revision && vault.snapshot().events.length === 2,
      "Underfunding savings does not replace the encrypted snapshot");
    await vault.saveRule({ kind: "income", amountCents: 100, accountId, categoryId: "income-0", note: "",
      cadence: "monthly", anchorDate: today });
    const secondSession = createVaultService(database);
    await secondSession.unlock(phrase);
    const outcomes = await Promise.allSettled([vault.processDue(), secondSession.processDue()]);
    check(outcomes.filter(result => result.status === "fulfilled").length === 1 &&
      outcomes.some(result => result.reason?.code === "conflict"), "Only one concurrent recurrence batch commits");
    vault.lock();
    await vault.unlock(phrase);
    check(vault.snapshot().events.filter(event => event.ruleId).length === 1, "One encrypted occurrence survives");
    const latestVault = (await database.read()).record;
    const damaged = structuredClone(latestVault);
    new Uint8Array(damaged.ciphertext)[0] ^= 1;
    await database.replace(latestVault, damaged);
    vault.lock();
    await rejects(vault.unlock(phrase), "credentials");
    return "PASS: fresh IndexedDB, v1-to-v2 migration, PIN, persisted backoff, atomic conflict, savings rollback, recurring race, encryption, tampering and interrupted unlock";
  } finally {
    database.close();
    indexedDB.deleteDatabase(name);
  }
}

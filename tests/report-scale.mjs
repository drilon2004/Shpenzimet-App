import { openRepository } from "../src/db/vault-repository.mjs";
import { deriveKey, seal, unseal } from "../src/crypto/envelope.mjs";
import { todayLocal } from "../src/utils/dates.mjs";

export async function seedReportScale(credential) {
  const repository = await openRepository("financat:" + new URL("../", import.meta.url).pathname);
  try {
    const { record } = await repository.read();
    const key = await deriveKey(credential, record);
    const snapshot = await unseal(key, record);
    const accountId = snapshot.accounts.find(row => row.type === "bank").id;
    const stamp = new Date().toISOString();
    const day = todayLocal();
    for (let index = 0; index < 10000; index++) {
      snapshot.events.push({ id: crypto.randomUUID(), accountId, date: day, createdAt: stamp, updatedAt: stamp,
        kind: index % 2 ? "income" : "expense", categoryId: index % 2 ? "income-0" : "expense-0",
        amountCents: 1 + index % 99, note: "Matje e provës " + index });
    }
    await repository.replace(record, await seal(key, { ...record, revision: record.revision + 1 }, snapshot));
  } finally {
    repository.close();
  }
}

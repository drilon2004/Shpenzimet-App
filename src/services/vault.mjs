import { deriveKey, newEnvelope, seal, unseal, validateEnvelope } from "../crypto/envelope.mjs";
import { newSnapshot, validCredential, validateSnapshot } from "../models/vault-model.mjs";
import { decryptBackup, encryptBackup, maxBackupBytes } from "../crypto/backup.mjs";
import { todayLocal } from "../utils/dates.mjs";
import { validateLedger, validateRestorable } from "./backup-validation.mjs";
import { defaultCategories } from "../models/categories.mjs";
import { archiveAccount, changeAccount, changeTransaction, toggleDeletion } from "./ledger.mjs";
import { archiveDebt, archiveGoal, copyBudgets, deleteDebt, moveSavings, repayDebt, saveBudget, saveCategory,
  saveDebt, saveGoal, toggleCategory } from "./financial-plans.mjs";
import { postDue, saveRule, setRuleState } from "./recurrence.mjs";
import { validateFilters } from "./transaction-query.mjs";
import { AppError } from "../utils/errors.mjs";

export function createVaultService(repository, clock = Date.now) {
  let active;
  let generation = 0;
  let preview;
  let previewRevision = 0;
  const localDay = () => todayLocal(new Date(clock()));

  function discardRestore() {
    preview = undefined;
    previewRevision++;
  }

  function checkNewCredential(mode, credential, confirmation) {
    if (!validCredential(credential, mode, true)) throw new AppError(mode === "pin" ? "pin" : "passphrase");
    if (credential !== confirmation) throw new AppError("confirmation");
  }

  async function saveNew(record) {
    try {
      await repository.create(record);
    } catch (error) {
      if (error.name === "ConstraintError") throw new AppError("conflict");
      throw error;
    }
  }
  function assertActive(ticket) {
    if (generation !== ticket) throw new AppError("interrupted");
  }

  async function verifyCurrent(current, record, ticket) {
    const { attempts } = await repository.read();
    assertActive(ticket);
    if (attempts.until > clock()) throw new AppError("delay", attempts.until);
    try {
      if (!validCredential(current, record.mode)) throw new AppError("credentials");
      await unseal(await deriveKey(current, record), record);
    } catch (error) {
      assertActive(ticket);
      if (error.code !== "credentials") throw error;
      const failed = await repository.verify(record, false, clock());
      assertActive(ticket);
      if (failed.until) throw new AppError("failedDelay", failed.until);
      throw error;
    }
    assertActive(ticket);
  }

  async function commit(change) {
    if (!active) throw new AppError("interrupted");
    const ticket = generation;
    const { record, key, snapshot } = active;
    const next = structuredClone(snapshot);
    if (change(next) === false) return { ...snapshot.settings };
    validateLedger(next);
    const replacement = await seal(key, { ...record, revision: record.revision + 1 }, next);
    assertActive(ticket);
    await repository.replace(record, replacement);
    assertActive(ticket);
    active = { record: replacement, key, snapshot: next };
    return { ...next.settings };
  }

  function seed(snapshot) {
    const existing = new Set(snapshot.categories.map(category => category.id));
    snapshot.categories.push(...structuredClone(defaultCategories.filter(category => !existing.has(category.id))));
    return snapshot;
  }

  return {
    async status() {
      const { record, attempts } = await repository.read();
      if (record) validateEnvelope(record);
      return { exists: Boolean(record), mode: record?.mode, until: attempts.until };
    },
    lock() {
      generation += 1;
      active = undefined;
      discardRestore();
    },
    async setup(mode, credential, confirmation) {
      checkNewCredential(mode, credential, confirmation);
      const ticket = generation;
      const snapshot = seed(newSnapshot());
      snapshot.settings.backupReminderSince = localDay();
      const envelope = newEnvelope(mode);
      const key = await deriveKey(credential, envelope);
      assertActive(ticket);
      const record = await seal(key, envelope, snapshot);
      assertActive(ticket);
      await saveNew(record);
      assertActive(ticket);
      active = { record, key, snapshot };
      return { ...snapshot.settings };
    },
    async unlock(credential) {
      const ticket = generation;
      const { record, attempts } = await repository.read();
      assertActive(ticket);
      if (attempts.until > clock()) throw new AppError("delay", attempts.until);
      if (!record) throw new AppError("conflict");
      validateEnvelope(record);
      let key;
      let snapshot;
      try {
        if (!validCredential(credential, record.mode)) throw new AppError("credentials");
        key = await deriveKey(credential, record);
        assertActive(ticket);
        snapshot = seed(validateSnapshot(await unseal(key, record)));
      } catch (error) {
        assertActive(ticket);
        if (error.code !== "credentials") throw error;
        const failed = await repository.verify(record, false, clock());
        assertActive(ticket);
        if (failed.until) throw new AppError("failedDelay", failed.until);
        throw error;
      }
      assertActive(ticket);
      await repository.verify(record, true, clock());
      assertActive(ticket);
      if (!snapshot.settings.backupReminderSince) {
        snapshot.settings.backupReminderSince = localDay();
        const migrated = await seal(key, { ...record, revision: record.revision + 1 }, snapshot);
        assertActive(ticket);
        await repository.replace(record, migrated);
        assertActive(ticket);
        active = { record: migrated, key, snapshot };
      } else active = { record, key, snapshot };
      return { ...snapshot.settings };
    },
    async changeCredential({ current, mode, credential, confirmation }) {
      if (!active) throw new AppError("interrupted");
      checkNewCredential(mode, credential, confirmation);
      const ticket = generation;
      const { record, snapshot } = active;
      await verifyCurrent(current, record, ticket);
      if (mode === record.mode && current === credential) throw new AppError("credentialUnchanged");
      const envelope = { ...newEnvelope(mode), vaultId: record.vaultId, revision: record.revision + 1 };
      const key = await deriveKey(credential, envelope);
      assertActive(ticket);
      const encrypted = await seal(key, envelope, snapshot);
      assertActive(ticket);
      await repository.replace(record, encrypted, true);
      assertActive(ticket);
      discardRestore();
      active = { record: encrypted, key, snapshot };
    },
    async resetVault({ current, confirmed }) {
      if (!active) throw new AppError("interrupted");
      if (confirmed !== true) throw new AppError("resetConfirmation");
      const ticket = generation;
      const { record } = active;
      await verifyCurrent(current, record, ticket);
      await repository.reset(record);
      assertActive(ticket);
      active = undefined;
      discardRestore();
    },
    async createBackup({ password, confirmation }) {
      if (!active) throw new AppError("interrupted");
      const ticket = generation;
      const date = localDay();
      const snapshot = structuredClone(active.snapshot);
      snapshot.settings.lastBackupDate = date;
      const body = await encryptBackup(snapshot, password, confirmation);
      assertActive(ticket);
      return { body, date };
    },
    markBackup: () => commit(next => { next.settings.lastBackupDate = localDay(); }),
    async prepareRestore({ file, password }) {
      discardRestore();
      const token = previewRevision;
      const ticket = generation;
      if (!file || typeof file.text !== "function" || !file.size) throw new AppError("backupFile");
      if (file.size > maxBackupBytes) throw new AppError("backupSize");
      const { record } = await repository.read();
      if (record && !active) throw new AppError("restoreLocked");
      if (record && (record.vaultId !== active.record.vaultId || record.revision !== active.record.revision)) {
        throw new AppError("conflict");
      }
      assertActive(ticket);
      const snapshot = validateRestorable(await decryptBackup(await file.text(), password));
      assertActive(ticket);
      if (token !== previewRevision) throw new AppError("interrupted");
      if (!snapshot.settings.backupReminderSince) snapshot.settings.backupReminderSince = localDay();
      preview = { token, record, snapshot: seed(snapshot) };
      return { token, accounts: snapshot.accounts.length, events: snapshot.events.filter(row => !row.deletedAt).length,
        replacing: Boolean(record) };
    },
    discardRestore(token) {
      if (token === undefined || preview?.token === token) discardRestore();
    },
    async restoreBackup({ token, mode, credential, confirmation }) {
      if (!preview || preview.token !== token) throw new AppError("interrupted");
      checkNewCredential(mode, credential, confirmation);
      const ticket = generation;
      const { record, snapshot } = preview;
      const envelope = newEnvelope(mode);
      const key = await deriveKey(credential, envelope);
      assertActive(ticket);
      if (preview?.token !== token) throw new AppError("interrupted");
      const encrypted = await seal(key, envelope, snapshot);
      assertActive(ticket);
      if (preview?.token !== token) throw new AppError("interrupted");
      if (record) await repository.replace(record, encrypted, true);
      else await saveNew(encrypted);
      assertActive(ticket);
      discardRestore();
      active = { record: encrypted, key, snapshot };
      return { ...snapshot.settings };
    },
    snapshot() {
      if (!active) throw new AppError("interrupted");
      return structuredClone(active.snapshot);
    },
    saveFilters: input => commit(next => { next.settings.filters = validateFilters(input); }),
    updateSettings: settings => commit(next => { Object.assign(next.settings, settings); }),
    saveAccount: input => commit(next => changeAccount(next, input)),
    archiveAccount: id => commit(next => archiveAccount(next, id)),
    saveTransaction: input => commit(next => changeTransaction(next, input)),
    deleteTransaction: id => commit(next => toggleDeletion(next, id)),
    undoTransaction: id => commit(next => toggleDeletion(next, id, true)),
    archiveDebt: input => commit(next => archiveDebt(next, input)),
    archiveGoal: input => commit(next => archiveGoal(next, input)),
    copyBudgets: input => commit(next => copyBudgets(next, input)),
    deleteDebt: input => commit(next => deleteDebt(next, input)),
    moveSavings: input => commit(next => moveSavings(next, input)),
    repayDebt: input => commit(next => repayDebt(next, input)),
    saveBudget: input => commit(next => saveBudget(next, input)),
    saveCategory: input => commit(next => saveCategory(next, input)),
    saveDebt: input => commit(next => saveDebt(next, input)),
    saveGoal: input => commit(next => saveGoal(next, input)),
    toggleCategory: input => commit(next => toggleCategory(next, input)),
    saveRule: input => commit(next => saveRule(next, input)),
    setRuleState: input => commit(next => setRuleState(next, input)),
    async processDue() {
      let result;
      await commit(next => {
        result = postDue(next);
        return result.advanced > 0;
      });
      return result;
    }
  };
}

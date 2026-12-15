import { deriveKey, newEnvelope, seal, unseal, validateEnvelope } from "../crypto/envelope.mjs";
import { newSnapshot, validCredential, validateSnapshot } from "../models/vault-model.mjs";
import { defaultCategories } from "../models/categories.mjs";
import { archiveAccount, changeAccount, changeTransaction, project, toggleDeletion } from "./ledger.mjs";
import { archiveDebt, archiveGoal, copyBudgets, deleteDebt, moveSavings, repayDebt, saveBudget, saveCategory,
  saveDebt, saveGoal, toggleCategory } from "./financial-plans.mjs";
import { postDue, saveRule, setRuleState } from "./recurrence.mjs";
import { validateFilters } from "./transaction-query.mjs";
import { AppError } from "../utils/errors.mjs";

export function createVaultService(repository, clock = Date.now) {
  let active;
  let generation = 0;
  function assertActive(ticket) {
    if (generation !== ticket) throw new AppError("interrupted");
  }

  async function commit(change) {
    if (!active) throw new AppError("interrupted");
    const ticket = generation;
    const { record, key, snapshot } = active;
    const next = structuredClone(snapshot);
    if (change(next) === false) return { ...snapshot.settings };
    validateSnapshot(next);
    const projection = project(next, "9999-12-31");
    if (next.accounts.some(account => account.archived && !account.bankId &&
        projection.balances.get(account.id) !== 0)) throw new AppError("archiveBalance");
    if (next.goals.some(goal => goal.archived && projection.goals.get(goal.id).saved !== 0)) {
      throw new AppError("goalArchive");
    }
    if (next.debts.some(debt => debt.archived && projection.debts.get(debt.id).remaining !== 0)) {
      throw new AppError("debtArchive");
    }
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
    },
    async setup(mode, credential, confirmation) {
      if (!validCredential(credential, mode, true)) throw new AppError(mode === "pin" ? "pin" : "passphrase");
      if (credential !== confirmation) throw new AppError("confirmation");
      const ticket = generation;
      const snapshot = seed(newSnapshot());
      const envelope = newEnvelope(mode);
      const key = await deriveKey(credential, envelope);
      assertActive(ticket);
      const record = await seal(key, envelope, snapshot);
      assertActive(ticket);
      try {
        await repository.create(record);
      } catch (error) {
        if (error.name === "ConstraintError") throw new AppError("conflict");
        throw error;
      }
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
      active = { record, key, snapshot };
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

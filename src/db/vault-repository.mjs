import { AppError } from "../utils/errors.mjs";

export const databaseVersion = 2;
const stores = ["vault", "attempts"];
const id = "current";
const emptyAttempts = Object.freeze({ id, failures: 0, until: 0 });

export function openRepository(name, { onBlocked = () => {}, onVersionChange = () => {} } = {}) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, databaseVersion);
    request.onupgradeneeded = event => {
      if (event.oldVersion < 1) request.result.createObjectStore("vault", { keyPath: "id" });
      if (event.oldVersion < 2) request.result.createObjectStore("attempts", { keyPath: "id" });
    };
    request.onblocked = onBlocked;
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); onVersionChange(); };
      db.onclose = onVersionChange;
      resolve({
        close: () => db.close(),
        read: () => run(db, "readonly", () => undefined),
        create: record => run(db, "readwrite", (_state, vault) => vault.add(record)),
        replace: (expected, next, resetAttempts = false) => run(db, "readwrite", (state, vault, attempts) => {
          requireCurrent(state, expected);
          vault.put(next);
          if (resetAttempts) attempts.delete(id);
        }),
        reset: expected => run(db, "readwrite", (state, vault, attempts) => {
          requireCurrent(state, expected);
          vault.delete(id);
          attempts.delete(id);
        }),
        verify: (expected, success, now) => run(db, "readwrite", (state, _vault, attempts) => {
          requireCurrent(state, expected);
          if (state.attempts.until > now) throw new AppError("delay", state.attempts.until);
          if (success) {
            attempts.delete(id);
            return emptyAttempts;
          }
          const failures = Math.min(20, state.attempts.failures + 1);
          const seconds = failures < 5 ? 0 : Math.min(300, 5 * 2 ** (failures - 5));
          const next = { id, failures, until: seconds ? now + seconds * 1000 : 0 };
          attempts.put(next);
          return next;
        })
      });
    };
  });
}

function requireCurrent(state, expected) {
  if (!state.record || state.record.vaultId !== expected.vaultId ||
      state.record.revision !== expected.revision) throw new AppError("conflict");
}

function run(db, mode, operation) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(stores, mode);
    const vault = transaction.objectStore("vault");
    const attempts = transaction.objectStore("attempts");
    const vaultRequest = vault.get(id);
    const attemptsRequest = attempts.get(id);
    let result;
    let failure;
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(failure ?? transaction.error ?? new AppError("storage"));
    attemptsRequest.onsuccess = () => {
      const state = { record: vaultRequest.result, attempts: attemptsRequest.result ?? emptyAttempts };
      try {
        const response = operation(state, vault, attempts);
        result = mode === "readonly" ? state : response;
      } catch (error) {
        failure = error;
        transaction.abort();
      }
    };
  });
}

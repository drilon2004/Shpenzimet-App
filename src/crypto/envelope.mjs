import { AppError } from "../utils/errors.mjs";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
export const iterations = 600_000;

export function newEnvelope(mode) {
  return { id: "current", version: 1, vaultId: crypto.randomUUID(), revision: 1,
    mode, kdf: "PBKDF2-SHA256", iterations, salt: crypto.getRandomValues(new Uint8Array(16)) };
}

function validMetadata(record) {
  return record?.id === "current" && record.version === 1 &&
    typeof record.vaultId === "string" &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(record.vaultId) &&
    Number.isSafeInteger(record.revision) && record.revision > 0 &&
    ["passphrase", "pin"].includes(record.mode) && record.kdf === "PBKDF2-SHA256" &&
    record.iterations === iterations && record.salt instanceof Uint8Array && record.salt.length === 16;
}

export function validateEnvelope(record) {
  if (record?.version !== 1) throw new AppError("envelopeVersion");
  if (!validMetadata(record) || !(record.iv instanceof Uint8Array) ||
      record.iv.length !== 12 || !(record.ciphertext instanceof ArrayBuffer) ||
      record.ciphertext.byteLength <= 16) throw new AppError("corrupt");
}

function parameters(record, purpose) {
  const fields = [purpose, record.id, record.version, record.vaultId, record.revision,
    record.mode, record.kdf, record.iterations, [...record.salt]];
  return { name: "AES-GCM", iv: record.iv, tagLength: 128,
    additionalData: encoder.encode(JSON.stringify(fields)) };
}

export async function deriveKey(credential, record) {
  if (!validMetadata(record)) throw new AppError("corrupt");
  const bytes = encoder.encode(credential);
  try {
    const secret = await crypto.subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveKey"]);
    return await crypto.subtle.deriveKey({
      name: "PBKDF2", hash: "SHA-256", salt: record.salt, iterations: record.iterations
    }, secret, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  } finally {
    bytes.fill(0);
  }
}

export async function seal(key, metadata, payload, purpose = "local-vault") {
  if (!validMetadata(metadata)) throw new AppError("corrupt");
  const record = { ...metadata, iv: crypto.getRandomValues(new Uint8Array(12)) };
  const bytes = encoder.encode(JSON.stringify(payload));
  try {
    record.ciphertext = await crypto.subtle.encrypt(parameters(record, purpose), key, bytes);
    return record;
  } finally {
    bytes.fill(0);
  }
}

export async function unseal(key, record, purpose = "local-vault") {
  validateEnvelope(record);
  let bytes;
  try {
    bytes = new Uint8Array(await crypto.subtle.decrypt(parameters(record, purpose), key, record.ciphertext));
  } catch (error) {
    if (error.name === "OperationError") throw new AppError("credentials");
    throw error;
  }
  try {
    return JSON.parse(decoder.decode(bytes));
  } catch {
    throw new AppError("corrupt");
  } finally {
    bytes.fill(0);
  }
}

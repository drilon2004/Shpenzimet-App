import { deriveKey, newEnvelope, seal, unseal, validateEnvelope } from "./envelope.mjs";
import { validCredential } from "../models/vault-model.mjs";
import { AppError } from "../utils/errors.mjs";

const format = "financat-e-mia-backup";
const purpose = format + "-v1";
export const maxBackupBytes = 32 * 1024 * 1024;

function encode(bytes) {
  let base64 = "";
  // Each full chunk contains a multiple of three bytes.
  for (let offset = 0; offset < bytes.length; offset += 24576) {
    base64 += btoa(String.fromCharCode(...bytes.subarray(offset, offset + 24576)));
  }
  return base64;
}

function decode(data, size) {
  if (typeof data !== "string" || data.length > Math.ceil((size ?? maxBackupBytes) / 3) * 4 ||
      data.length % 4 || /[^A-Za-z0-9+/=]/.test(data)) throw new AppError("backupFile");
  let bytes;
  try {
    bytes = Uint8Array.from(atob(data), character => character.charCodeAt(0));
  } catch {
    throw new AppError("backupFile");
  }
  if (size !== undefined && bytes.length !== size) throw new AppError("backupFile");
  return bytes;
}

export async function encryptBackup(snapshot, password, confirmation) {
  if (!validCredential(password, "passphrase", true)) throw new AppError("passphrase");
  if (password !== confirmation) throw new AppError("confirmation");
  const meta = newEnvelope("passphrase");
  const key = await deriveKey(password, meta);
  const record = await seal(key, meta, snapshot, purpose);
  if (record.ciphertext.byteLength > Math.floor(maxBackupBytes * .75) - 1024) throw new AppError("backupSize");
  return JSON.stringify({ format, version: 1, vaultId: record.vaultId,
    kdf: record.kdf, iterations: record.iterations, salt: encode(record.salt),
    iv: encode(record.iv), ciphertext: encode(new Uint8Array(record.ciphertext)) });
}

export async function decryptBackup(body, password) {
  if (typeof body !== "string" || body.length > maxBackupBytes) throw new AppError("backupSize");
  let file;
  try { file = JSON.parse(body); } catch { throw new AppError("backupFile"); }
  if (file?.format !== format) throw new AppError("backupFile");
  if (file.version !== 1) throw new AppError("backupVersion");
  const record = { id: "current", version: file.version, vaultId: file.vaultId, revision: 1,
    mode: "passphrase", kdf: file.kdf, iterations: file.iterations, salt: decode(file.salt, 16),
    iv: decode(file.iv, 12), ciphertext: decode(file.ciphertext).buffer };
  try {
    validateEnvelope(record);
  } catch {
    throw new AppError("backupFile");
  }
  if (!validCredential(password, "passphrase")) throw new AppError("backupPassword");
  try {
    return await unseal(await deriveKey(password, record), record, purpose);
  } catch (error) {
    if (error.code === "credentials") throw new AppError("backupPassword");
    throw error;
  }
}

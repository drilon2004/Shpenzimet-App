export class AppError extends Error {
  constructor(code, details) {
    super(code);
    this.code = code;
    this.details = details;
  }
}

export function errorCode(error) {
  if (error instanceof AppError) return error.code;
  if (error?.name === "QuotaExceededError") return "quota";
  if (error?.name === "VersionError") return "storageVersion";
  return "unexpected";
}

/**
 * Errors carry a stable code (+ params) instead of a sentence, so the UI can show them in the
 * user's language. `message` is an English fallback for logs.
 */
export class AppError extends Error {
  constructor(
    public code: string,
    public params: Record<string, string | number> = {},
    public status = 400,
  ) {
    super(`${code} ${JSON.stringify(params)}`);
  }
}
export const policy = (code: string, params: Record<string, string | number> = {}) => new AppError(code, params, 403);

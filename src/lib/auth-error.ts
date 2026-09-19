import type { LoginErrorCode } from "./types";

/** Authentication failure carrying enough context to render a specific blocked screen. */
export class AuthError extends Error {
  readonly code: LoginErrorCode;
  readonly reason: string | null;
  readonly since: string | null;

  constructor(code: LoginErrorCode, message: string, reason: string | null = null, since: string | null = null) {
    super(message);
    this.name = "AuthError";
    this.code = code;
    this.reason = reason;
    this.since = since;
  }
}

export const isAuthError = (e: unknown): e is AuthError => e instanceof AuthError;

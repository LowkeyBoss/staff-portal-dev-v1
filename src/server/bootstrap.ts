import "server-only";
import { authorizationFor, impersonatedUser } from "@/server/authorization";
import type { LoginErrorCode } from "@/lib/types";
import {
  publicUser,
  readTokenCookie,
  resolveOrRenewSession,
  type PublicUser,
  type RenewedSession,
  type ImpersonationMode,
} from "./auth";
import { safeReturnPath } from "./oauth-state";

/**
 * Server-authoritative session bootstrap (Phase 2).
 *
 * Protected routes resolve the session at request time — before any HTML is streamed —
 * instead of rendering a client-side "loading" state and re-validating after hydration.
 * This removes the initial authentication flicker WITHOUT weakening authentication:
 * the server verifies signature, expiry, token version, session row, idle window and
 * account status itself, and only bootstraps the client when the session is genuine.
 */

export interface AuthBootstrapData {
  user: PublicUser;
  impersonating: PublicUser | null;
  impersonationMode: ImpersonationMode | null;
  impersonationId: string | null;
}

export type ProtectedBootstrap =
  | { kind: "authenticated"; data: AuthBootstrapData; renewed?: RenewedSession }
  | { kind: "redirect"; to: string };

const REASON_BY_CODE: Partial<Record<LoginErrorCode, string>> = {
  token_expired: "expired",
  token_version: "token_version",
  account_disabled: "account_disabled",
  account_terminated: "account_terminated",
};

function loginRedirect(code: LoginErrorCode | undefined, _nextPath: string): string {
  // Sign-in lives at "/". Only the failure reason rides along; the deep link is
  // intentionally not preserved (no open-redirect surface in normal sign-in).
  const reason = code ? REASON_BY_CODE[code] : undefined;
  const params = new URLSearchParams();
  if (reason) params.set("reason", reason);
  const query = params.toString();
  return `/${query ? `?${query}` : ""}`;
}

/**
 * Validates the current request's session for a protected page.
 *  - valid → bootstrap payload (plus a renewed token when the old one lapsed),
 *  - anything else → redirect to /login preserving the deep link.
 */
export async function bootstrapProtectedSession(cookieHeader: string | null, currentPath: string): Promise<ProtectedBootstrap> {
  const token = readTokenCookie(cookieHeader);
  const resolved = await resolveOrRenewSession(token);
  if (!resolved.ok || !resolved.account || !resolved.session || !resolved.claims) {
    return { kind: "redirect", to: loginRedirect(resolved.code, currentPath) };
  }

  const account = resolved.account;
  const tokenExpiresAt = resolved.renewed
    ? resolved.renewed.tokenExpiresAt
    : new Date(resolved.claims.exp * 1000);

  const authorization = await authorizationFor(account, cookieHeader);
  const impersonating = impersonatedUser(authorization);

  return {
    kind: "authenticated",
    renewed: resolved.renewed,
    data: {
      user: publicUser(account, {
        sessionId: resolved.session.id,
        sessionExpiresAt: resolved.session.expiresAt,
        tokenExpiresAt,
      }),
      impersonating,
      impersonationMode: authorization.impersonationMode ?? null,
      impersonationId: authorization.impersonationId ?? null,
    },
  };
}

/**
 * Used by public pages (login): returns the bootstrap payload when the visitor is
 * already authenticated, otherwise null. Never redirects on its own.
 */
export async function bootstrapIfAuthenticated(cookieHeader: string | null): Promise<{ data: AuthBootstrapData; renewed?: RenewedSession } | null> {
  const boot = await bootstrapProtectedSession(cookieHeader, "/dashboard");
  return boot.kind === "authenticated" ? { data: boot.data, renewed: boot.renewed } : null;
}

/** Max-Age for a renewed token cookie: never outlives the session's absolute expiry. */
export function renewedCookieMaxAgeSeconds(renewed: RenewedSession): number {
  return Math.max(60, Math.round((renewed.sessionExpiresAt.getTime() - Date.now()) / 1000));
}

import { APP_CONFIG } from "@/config/app.config";
import type { AccountStatus, SessionInfo } from "@/lib/types";
import { AuthError } from "@/lib/auth-error";
import type { SessionService } from "../types";
import { mockSessionService } from "../mock/governance";

const base = APP_CONFIG.api.baseUrl;

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${base}${path}`, { ...init, credentials: "same-origin", headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const text = await res.text();
  const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!res.ok) {
    throw new AuthError(
      (data.code as never) ?? "server_error",
      String(data.error ?? "Request failed."),
      (data.reason as string | null) ?? null,
      (data.since as string | null) ?? null,
    );
  }
  return data as T;
}

/**
 * Production account/session administration. The server re-validates the caller's
 * session and rank on every call and scopes actions authoritatively; ids passed from
 * the UI are inputs, never authorization.
 */
export const apiSessionService: SessionService = {
  async list(_userId) {
    // Server returns the authenticated caller's own sessions regardless of the argument.
    const data = await call<{ sessions: SessionInfo[] }>("/auth/sessions");
    return data.sessions;
  },

  async revoke(sessionId, _actorId) {
    await call<{ ok: boolean }>("/auth/sessions", { method: "POST", body: JSON.stringify({ sessionId }) });
  },

  async revokeOthers(_userId, _actorId) {
    await call<{ ok: boolean }>("/auth/sessions", { method: "POST", body: JSON.stringify({ others: true }) });
  },

  async rotateTokenVersion(staffId, _actorId) {
    const data = await call<{ ok: boolean; tokenVersion: number }>("/auth/sessions", { method: "PATCH", body: JSON.stringify({ staffId, rotateToken: true }) });
    return data.tokenVersion;
  },

  async setAccountStatus(staffId, status: AccountStatus, reason, actorId) {
    // Authoritative change: enforced server-side (session, rank ceiling, target lookup).
    await call<{ ok: boolean }>("/auth/sessions", { method: "PATCH", body: JSON.stringify({ staffId, status, reason }) });
    // The staff directory is still mock-backed; mirror the authoritative status into the
    // local projection so the management UI stays consistent until /api/staff exists.
    return mockSessionService.setAccountStatus(staffId, status, reason, actorId);
  },
};

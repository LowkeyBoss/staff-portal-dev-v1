import { APP_CONFIG } from "@/config/app.config";
import type { AccountStatus, SessionInfo } from "@/lib/types";
import { AuthError } from "@/lib/auth-error";
import type { AdminSessionsSnapshot, LoginHistoryPage, LoginHistoryQuery, LoginHistoryService, SessionService } from "../types";
import { identityFromUser, type ApiUser } from "./auth";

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

  async setAccountStatus(staffId, status: AccountStatus, reason) {
    const data = await call<{ ok: boolean; user: ApiUser }>("/auth/sessions", { method: "PATCH", body: JSON.stringify({ staffId, status, reason }) });
    return identityFromUser(data.user);
  },

  /* ---- Administrative surface (all accounts the caller may see) ---- */
  async listAll() {
    return call<AdminSessionsSnapshot>("/admin/sessions");
  },

  async revokeForAccount(sessionId) {
    await call<{ ok: boolean }>("/admin/sessions", { method: "POST", body: JSON.stringify({ action: "revoke", sessionId }) });
  },

  async revokeAccountSessions(staffId) {
    const data = await call<{ ok: boolean; revoked: number }>("/admin/sessions", { method: "POST", body: JSON.stringify({ action: "revoke_account", staffId }) });
    return data.revoked;
  },
};

/**
 * Login History. Server-enforced: the endpoint requires `view:login_history`,
 * applies the rank ceiling per account and only includes IP data for holders of
 * `view:ip_details`.
 */
export const apiLoginHistoryService: LoginHistoryService = {
  async listAccounts() {
    return call("/admin/login-history");
  },
  async history(query: LoginHistoryQuery) {
    const params = new URLSearchParams({ staffId: query.staffId });
    if (query.limit !== undefined) params.set("limit", String(query.limit));
    if (query.offset !== undefined) params.set("offset", String(query.offset));
    if (query.outcome && query.outcome !== "all") params.set("outcome", query.outcome);
    if (query.q) params.set("q", query.q);
    if (query.order) params.set("order", query.order);
    return call<LoginHistoryPage>(`/admin/login-history?${params.toString()}`);
  },
};

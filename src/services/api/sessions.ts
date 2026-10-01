import type { AccountStatus, SessionInfo } from "@/lib/types";
import type { AdminSessionsSnapshot, LoginHistoryPage, LoginHistoryQuery, LoginHistoryService, SessionService } from "../types";
import { apiRequest, apiRequestOk, ApiError, requireApiEntityArray } from "./client";
import { fetchStaffIdentity } from "./auth";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Session and login-history requests use the same cookie-authenticated API client. */
export const apiSessionService: SessionService = {
  async list(_userId) {
    return requireApiEntityArray<SessionInfo>(await apiRequest<unknown>("/auth/sessions"), "sessions", "Session service");
  },

  async revoke(sessionId, _actorId) {
    await apiRequestOk("/auth/sessions", { method: "POST", body: JSON.stringify({ sessionId }) });
  },

  async revokeOthers(_userId, _actorId) {
    await apiRequestOk("/auth/sessions", { method: "POST", body: JSON.stringify({ others: true }) });
  },

  async rotateTokenVersion(staffId, _actorId) {
    const data = await apiRequest<unknown>("/auth/sessions", { method: "PATCH", body: JSON.stringify({ staffId, rotateToken: true }) });
    if (!isRecord(data) || data.ok !== true || typeof data.tokenVersion !== "number" || !Number.isFinite(data.tokenVersion)) {
      throw new ApiError(502, "The backend did not confirm token-version rotation.", "invalid_response");
    }
    return data.tokenVersion;
  },

  async setAccountStatus(staffId, status: AccountStatus, reason) {
    const data = await apiRequest<unknown>("/auth/sessions", { method: "PATCH", body: JSON.stringify({ staffId, status, reason }) });
    if (!isRecord(data) || data.ok !== true) throw new ApiError(502, "The backend did not confirm the account-status change.", "invalid_response");
    return fetchStaffIdentity(staffId);
  },

  async listAll() {
    const data = await apiRequest<unknown>("/admin/sessions");
    if (!isRecord(data) || !Array.isArray(data.accounts) || !Array.isArray(data.sessions)
      || data.accounts.some((account) => !isRecord(account) || typeof account.id !== "string" || !account.id)
      || data.sessions.some((session) => !isRecord(session) || typeof session.id !== "string" || !session.id)
      || typeof data.canManage !== "boolean" || typeof data.canViewIp !== "boolean") {
      throw new ApiError(502, "The administration session service returned an unexpected response.", "invalid_response");
    }
    return data as unknown as AdminSessionsSnapshot;
  },

  async revokeForAccount(sessionId) {
    await apiRequestOk("/admin/sessions", { method: "POST", body: JSON.stringify({ action: "revoke", sessionId }) });
  },

  async revokeAccountSessions(staffId) {
    const data = await apiRequest<unknown>("/admin/sessions", { method: "POST", body: JSON.stringify({ action: "revoke_account", staffId }) });
    if (!isRecord(data) || data.ok !== true || typeof data.revoked !== "number" || !Number.isFinite(data.revoked)) {
      throw new ApiError(502, "The backend did not confirm session revocation.", "invalid_response");
    }
    return data.revoked;
  },
};

export const apiLoginHistoryService: LoginHistoryService = {
  async listAccounts() {
    const data = await apiRequest<unknown>("/admin/login-history");
    if (!isRecord(data) || !Array.isArray(data.accounts)
      || data.accounts.some((account) => !isRecord(account) || typeof account.id !== "string" || !account.id)
      || typeof data.canViewIp !== "boolean") {
      throw new ApiError(502, "The login-history service returned an unexpected account index.", "invalid_response");
    }
    return data as unknown as Awaited<ReturnType<LoginHistoryService["listAccounts"]>>;
  },
  async history(query: LoginHistoryQuery) {
    const params = new URLSearchParams({ staffId: query.staffId });
    if (query.limit !== undefined) params.set("limit", String(query.limit));
    if (query.offset !== undefined) params.set("offset", String(query.offset));
    if (query.outcome && query.outcome !== "all") params.set("outcome", query.outcome);
    if (query.q) params.set("q", query.q);
    if (query.order) params.set("order", query.order);
    const data = await apiRequest<unknown>(`/admin/login-history?${params.toString()}`);
    if (!isRecord(data) || !isRecord(data.account) || !Array.isArray(data.records)
      || data.records.some((record) => !isRecord(record) || typeof record.id !== "string" || !record.id)
      || typeof data.total !== "number" || typeof data.limit !== "number" || typeof data.offset !== "number"
      || typeof data.canViewIp !== "boolean") {
      throw new ApiError(502, "The login-history service returned an unexpected page.", "invalid_response");
    }
    return data as unknown as LoginHistoryPage;
  },
};

import type { Role, Session, SessionInfo, StaffMember } from "@/lib/types";
import { AuthError } from "@/lib/auth-error";
import type { AuthService, NewStaffInput } from "../types";
import { APP_CONFIG } from "@/config/app.config";
import { apiRequest, apiRequestOk, ApiError, requireApiEntityArray } from "./client";

/** Expected session-identity claim shape for the candidate external adapter; not live-verified. */
export interface ApiUser {
  id: string;
  modId?: string;
  username?: string;
  discordUsername?: string | null;
  discordId?: string | null;
  displayName?: string;
  avatar?: string | null;
  banner?: string | null;
  rank?: Role;
  birthday?: string | null;
  accountStatus?: string;
  mustChangePassword?: boolean;
  tokenVersion?: number;
  sessionId?: string | null;
  sessionExpiresAt?: string | null;
  tokenExpiresAt?: string | null;
}

type SessionResponse = (
  | { authenticated: false; user: null }
  | { authenticated: true; user: unknown }
) & {
  impersonating?: unknown;
  mustChangePassword?: boolean;
  expiresAt?: string;
  sessionExpiresAt?: string;
  tokenExpiresAt?: string;
  tokenVersion?: number;
};

const ROLES: readonly Role[] = ["junior_mod", "moderator", "senior_mod", "admin", "owner"];
const STAFF_STATUSES = ["active", "away", "on_leave", "inactive"] as const;
const ACCOUNT_STATUSES = ["active", "disabled", "terminated"] as const;
const STANDINGS = ["outstanding", "good", "satisfactory", "needs_improvement", "probation", "unsatisfactory"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isText(value: unknown): value is string { return typeof value === "string"; }
function isNullableText(value: unknown): value is string | null { return value === null || isText(value); }
function isFiniteNumber(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value); }
function isRole(value: unknown): value is Role { return typeof value === "string" && ROLES.includes(value as Role); }

function isStaffMember(value: unknown): value is StaffMember {
  if (!isRecord(value) || !isRecord(value.account) || !isRecord(value.statistics)) return false;
  const statistics = value.statistics;
  const account = value.account;
  const numbers = [
    statistics.reportsHandled, statistics.ticketsHandled, statistics.moderations,
    statistics.messages30d, statistics.voiceHours30d, statistics.activityScore,
    statistics.avgResponseMinutes,
  ];
  return isText(value.id)
    && isText(value.modId)
    && isText(value.username)
    && isText(value.displayName)
    && isText(value.email)
    && isNullableText(value.avatar)
    && isNullableText(value.banner)
    && isText(value.pronouns)
    && isRole(value.role)
    && typeof value.status === "string" && STAFF_STATUSES.includes(value.status as (typeof STAFF_STATUSES)[number])
    && isText(value.staffSince)
    && isText(value.birthday)
    && (value.birthYear === null || isFiniteNumber(value.birthYear))
    && typeof value.birthdayVisible === "boolean"
    && isText(value.timezone)
    && isText(value.bio)
    && (value.standing === null || (typeof value.standing === "string" && STANDINGS.includes(value.standing as (typeof STANDINGS)[number])) )
    && (value.standingScore === null || isFiniteNumber(value.standingScore))
    && Array.isArray(value.standingHistory)
    && numbers.every(isFiniteNumber)
    && Array.isArray(statistics.activityTrend) && statistics.activityTrend.every(isFiniteNumber)
    && isRecord(statistics.actionMix)
    && [statistics.actionMix.warnings, statistics.actionMix.mutes, statistics.actionMix.kicks, statistics.actionMix.bans].every(isFiniteNumber)
    && Array.isArray(statistics.hourly) && statistics.hourly.every(isFiniteNumber)
    && isFiniteNumber(value.trainingProgress)
    && typeof account.status === "string" && ACCOUNT_STATUSES.includes(account.status as (typeof ACCOUNT_STATUSES)[number])
    && (account.statusReason === null || isText(account.statusReason))
    && (account.statusSince === null || isText(account.statusSince))
    && isFiniteNumber(account.tokenVersion)
    && typeof account.mustChangePassword === "boolean"
    && isText(value.createdAt)
    && isText(value.updatedAt);
}

function parseApiUser(value: unknown): ApiUser {
  if (!isRecord(value) || !isText(value.id) || !value.id.trim()) {
    throw new ApiError(502, "The service returned an incomplete session identity.", "invalid_response");
  }
  const rankValue = value.rank ?? value.role;
  const rank = isRole(rankValue) ? rankValue : undefined;
  const stringOrUndefined = (input: unknown) => isText(input) ? input : undefined;
  const nullableString = (input: unknown) => isNullableText(input) ? input : undefined;
  return {
    id: value.id,
    modId: stringOrUndefined(value.modId),
    username: stringOrUndefined(value.username),
    discordUsername: nullableString(value.discordUsername),
    discordId: nullableString(value.discordId),
    displayName: stringOrUndefined(value.displayName),
    avatar: nullableString(value.avatar),
    banner: nullableString(value.banner),
    rank,
    birthday: nullableString(value.birthday),
    accountStatus: stringOrUndefined(value.accountStatus),
    mustChangePassword: typeof value.mustChangePassword === "boolean" ? value.mustChangePassword : undefined,
    tokenVersion: isFiniteNumber(value.tokenVersion) ? value.tokenVersion : undefined,
    sessionId: nullableString(value.sessionId),
    sessionExpiresAt: stringOrUndefined(value.sessionExpiresAt),
    tokenExpiresAt: stringOrUndefined(value.tokenExpiresAt),
  };
}

function parseSessionResponse(value: unknown): SessionResponse {
  if (!isRecord(value) || typeof value.authenticated !== "boolean") {
    throw new ApiError(502, "The session service returned an unsupported response.", "invalid_response");
  }
  if (value.mustChangePassword !== undefined && typeof value.mustChangePassword !== "boolean") {
    throw new ApiError(502, "The session password state could not be verified.", "invalid_response");
  }
  if (value.authenticated === false && value.user !== null) {
    throw new ApiError(502, "The session service did not return the expected unauthenticated response.", "invalid_response");
  }
  if (value.authenticated === true && (!isRecord(value.user) || !isText(value.user.id))) {
    throw new ApiError(502, "The session service did not return an authenticated identity.", "invalid_response");
  }
  return value as unknown as SessionResponse;
}

function validDate(value: string | null | undefined): string | null {
  return value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
}

/**
 * In-memory session metadata only. The candidate integration expects the
 * backend to own a protected cookie; this function never stores or exposes a token.
 */
let sessionMeta: Session | null = null;
export function setSessionMeta(next: Session | null): void { sessionMeta = next; }

function rememberSession(
  user: Pick<ApiUser, "id" | "tokenVersion" | "tokenExpiresAt" | "sessionExpiresAt">,
  fallbackExpiry?: string,
  remember: boolean | null = null,
): Session | null {
  const expiries = [validDate(user.tokenExpiresAt), validDate(user.sessionExpiresAt), validDate(fallbackExpiry)]
    .filter((value): value is string => !!value)
    .sort();
  const expiresAt = expiries[0];
  if (!expiresAt || user.tokenVersion === undefined) {
    setSessionMeta(null);
    return null;
  }
  const meta: Session = {
    userId: user.id,
    token: null,
    issuedAt: null,
    expiresAt,
    tokenVersion: user.tokenVersion,
    remember,
  };
  setSessionMeta(meta);
  return meta;
}

/** Removes stale client-side token/impersonation artifacts left by pre-HttpOnly builds. */
export function clearLegacyClientAuthStorage(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(APP_CONFIG.storage.session);
    window.localStorage.removeItem(APP_CONFIG.storage.impersonation);
    window.sessionStorage.removeItem(APP_CONFIG.storage.session);
    window.localStorage.removeItem(APP_CONFIG.storage.demoRole);
  } catch {
    /* Storage can be disabled by the browser. */
  }
}

function sessionUser(payload: SessionResponse): ApiUser {
  return parseApiUser(payload.user);
}

function staffFromPayload(payload: unknown, expectedId: string): StaffMember {
  const candidate = isRecord(payload) && "staff" in payload ? payload.staff : payload;
  if (!isStaffMember(candidate) || candidate.id !== expectedId) {
    throw new ApiError(502, "The service did not return a complete staff profile. The profile workflow is unavailable until the API returns its staff record.", "invalid_response");
  }
  return candidate;
}

/** Reads a persisted profile; the API, not the browser's session claims, is authoritative. */
export async function fetchStaffIdentity(staffId: string): Promise<StaffMember> {
  const payload = await apiRequest<unknown>(`/staff/${encodeURIComponent(staffId)}`);
  return staffFromPayload(payload, staffId);
}

function authErrorFromApi(error: ApiError, login = false): AuthError {
  const known = new Set([
    "invalid_credentials", "account_disabled", "account_terminated", "token_expired",
    "token_version", "rate_limited", "password_change_required", "impersonation_read_only", "forbidden",
  ]);
  let code = known.has(error.code) ? error.code : "server_error";
  if (login && error.status === 401 && (error.code === "unauthorized" || code === "server_error")) code = "invalid_credentials";
  return new AuthError(code as AuthError["code"], error.message, error.reason, error.since);
}

function asAuthError(error: unknown, login = false): never {
  if (error instanceof ApiError) throw authErrorFromApi(error, login);
  throw error;
}

async function apiCall<T>(path: string, init?: RequestInit): Promise<T> {
  return apiRequest<T>(path, init);
}

/**
 * The candidate integration expects the backend to own session and authorization.
 * This adapter sends only credentials/operation inputs and confirms the resulting
 * identity through the candidate /auth/session route. Neither contract is live-verified.
 */
export const apiAuthService: AuthService = {
  async login(identifier, password, remember) {
    let response: unknown;
    try {
      // Local staff accounts use the assigned username, not an email or Discord name.
      response = await apiCall<unknown>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: identifier.trim(), password, remember }),
      });
    } catch (error) {
      return asAuthError(error, true);
    }
    // A successful session read is the authority. Login responses may have no
    // body; optional expiry hints are used only when they are valid strings.
    const user = await apiAuthService.getCurrentUser();
    if (!user) {
      setSessionMeta(null);
      throw new AuthError("server_error", "The service accepted the sign-in request but did not establish a valid session.");
    }
    const session = apiAuthService.getSession();
    const metadata = isRecord(response) ? response : {};
    if ((isRecord(metadata.user) && typeof metadata.user.id === "string" && metadata.user.id !== user.id)
      || (metadata.mustChangePassword === true && !("kind" in user))) {
      setSessionMeta(null);
      throw new AuthError("server_error", "The sign-in and session identities did not match. Sign in again.");
    }
    if (!session && typeof metadata.expiresAt === "string") {
      rememberSession({
        id: user.id,
        tokenVersion: "kind" in user ? user.tokenVersion : user.account.tokenVersion,
        tokenExpiresAt: typeof metadata.tokenExpiresAt === "string" ? metadata.tokenExpiresAt : undefined,
        sessionExpiresAt: typeof metadata.sessionExpiresAt === "string" ? metadata.sessionExpiresAt : undefined,
      }, metadata.expiresAt, remember);
    }
    return user;
  },

  async logout() {
    try {
      await apiRequestOk("/auth/logout", { method: "POST" });
    } catch (error) {
      // An already-expired session is no longer authorized and is therefore logged out.
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
      setSessionMeta(null);
      clearLegacyClientAuthStorage();
      return;
    }

    // Verify the backend's session endpoint no longer identifies an account.
    // A successful HTTP response from logout alone is not proof that the cookie
    // was cleared or the session revoked.
    try {
      const after = await apiCall<unknown>("/auth/session");
      if (!isRecord(after) || after.authenticated !== false || after.user !== null) {
        throw new ApiError(502, "The backend confirmed sign-out but still reports an active or unverified session.", "invalid_response");
      }
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
    }
    setSessionMeta(null);
    clearLegacyClientAuthStorage();
  },

  getSession() { return sessionMeta; },

  async getCurrentUser() {
    let response: unknown;
    try {
      response = await apiCall<unknown>("/auth/session");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSessionMeta(null);
        if (error.code === "account_disabled" || error.code === "account_terminated") asAuthError(error);
        return null;
      }
      asAuthError(error);
    }
    const payload = parseSessionResponse(response);
    if (payload.authenticated === false) {
      setSessionMeta(null);
      return null;
    }
    const claims = sessionUser(payload);
    const fullProfile = isStaffMember(payload.user) ? payload.user : null;
    if (fullProfile && fullProfile.id !== claims.id) throw new ApiError(502, "The service returned a mismatched staff identity.", "invalid_response");
    const timing = {
      ...claims,
      tokenExpiresAt: claims.tokenExpiresAt ?? payload.tokenExpiresAt,
      sessionExpiresAt: claims.sessionExpiresAt ?? payload.sessionExpiresAt,
      tokenVersion: payload.tokenVersion ?? claims.tokenVersion ?? fullProfile?.account.tokenVersion,
    };
    // Check the session flag BEFORE the partial-identity fallback. A password-only
    // identity is deliberately not a profile and cannot request /staff/:id.
    const pending = payload.mustChangePassword === true || (!payload.impersonating &&
      (claims.mustChangePassword === true || fullProfile?.account.mustChangePassword === true));
    if (pending) {
      const status = claims.accountStatus ?? fullProfile?.account.status;
      if (!claims.rank || status !== "active" || !isFiniteNumber(timing.tokenVersion)) {
        setSessionMeta(null);
        throw new ApiError(502, "The temporary staff session could not be verified.", "invalid_response");
      }
      rememberSession(timing, payload.expiresAt);
      return { kind: "password_change_required", id: claims.id, tokenVersion: timing.tokenVersion };
    }
    const profile = fullProfile ?? await fetchStaffIdentity(claims.id);
    if (profile.account.status !== "active" || !profile.id.trim()) {
      setSessionMeta(null);
      throw new ApiError(502, "The session did not identify an active staff member.", "invalid_response");
    }
    rememberSession({ ...timing, tokenVersion: timing.tokenVersion ?? profile.account.tokenVersion }, payload.expiresAt);
    if (!payload.impersonating && profile.account.mustChangePassword) {
      return { kind: "password_change_required", id: profile.id, tokenVersion: profile.account.tokenVersion };
    }
    return profile;
  },

  async updateProfile(userId, patch) {
    const payload = await apiCall<unknown>(`/staff/${encodeURIComponent(userId)}`, { method: "PATCH", body: JSON.stringify(patch) });
    return staffFromPayload(payload, userId);
  },

  async changePassword(_userId, current, next) {
    await apiRequestOk("/auth/password", { method: "POST", body: JSON.stringify({ current, next }) });
  },

  getDemoRole: () => null,
  async setDemoRole() {
    throw new Error("Role switching is available only in a local development fixture and is disabled for authenticated accounts.");
  },

  async listSessions(_userId) {
    return requireApiEntityArray<SessionInfo>(await apiCall<unknown>("/auth/sessions"), "sessions", "Session service");
  },
  async revokeSession(sessionId, _userId) {
    await apiRequestOk("/auth/sessions", { method: "POST", body: JSON.stringify({ sessionId }) });
  },
  async revokeOtherSessions(_userId) {
    await apiRequestOk("/auth/sessions", { method: "POST", body: JSON.stringify({ others: true }) });
  },
  async getLoginHistory() {
    type LoginHistoryApiRow = {
      id: string; at: string; success: boolean; action: string; summary: string;
      method?: string | null; device?: string | null; location?: string | null;
    };
    const data = await apiCall<unknown>("/auth/login-history");
    if (!isRecord(data) || !Array.isArray(data.records) || data.records.some((record) =>
      !isRecord(record) || !isText(record.id) || !isText(record.at) || typeof record.success !== "boolean")) {
      throw new ApiError(502, "The login-history service returned an unexpected response.", "invalid_response");
    }
    return (data.records as LoginHistoryApiRow[]).map((record) => ({
      id: record.id,
      device: record.device ?? "Not recorded",
      location: record.location ?? "Not recorded",
      success: record.success,
      at: record.at,
    }));
  },
  async extendSession() {
    try {
      const data = await apiCall<{ ok?: boolean; user?: unknown; expiresAt?: string; tokenExpiresAt?: string; sessionExpiresAt?: string; tokenVersion?: number }>("/auth/session/renew", { method: "POST" });
      if (data.ok !== true) throw new ApiError(502, "The backend did not confirm session renewal.", "invalid_response");
      const current = await apiAuthService.getCurrentUser();
      if (!current) throw new AuthError("token_expired", "This session can no longer be extended. Please sign in again.");
      const user = data.user ? parseApiUser(data.user) : parseApiUser({ id: current.id, tokenVersion: data.tokenVersion });
      const renewed = rememberSession({
        ...user,
        tokenExpiresAt: data.tokenExpiresAt ?? user.tokenExpiresAt,
        sessionExpiresAt: data.sessionExpiresAt ?? user.sessionExpiresAt,
        tokenVersion: data.tokenVersion ?? user.tokenVersion,
      }, data.expiresAt);
      if (!renewed) throw new AuthError("server_error", "The service did not return a renewed session expiry.");
      return renewed;
    } catch (error) {
      if (error instanceof AuthError) throw error;
      asAuthError(error);
    }
  },
  async loginWithDiscord(next) {
    if (typeof window === "undefined") return;
    const safeNext = next && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : "/dashboard";
    const params = `?next=${encodeURIComponent(safeNext)}`;
    // A full browser navigation to the backend is required for its OAuth handshake.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- This is the configured external API host, not an internal Next.js route.
    window.location.assign(`${APP_CONFIG.api.baseUrl}/auth/discord${params}`);
  },
};

/** Starts server-authorized impersonation and retrieves the persisted target profile. */
export async function apiStartImpersonation(staffId: string, mode: "read_only" | "master" = "read_only"): Promise<StaffMember> {
  const result = await apiCall<unknown>("/auth/impersonation", {
    method: "POST",
    body: JSON.stringify({ staffId, mode }),
  });
  if (!isRecord(result) || result.ok !== true || !isRecord(result.impersonating) || result.impersonating.id !== staffId) {
    throw new ApiError(502, "The backend did not confirm impersonation of the requested account.", "invalid_response");
  }
  return fetchStaffIdentity(staffId);
}

/** Ends impersonation; the backend clears its own session marker. */
export async function apiStopImpersonation(): Promise<void> {
  await apiRequestOk("/auth/impersonation", { method: "DELETE" });
}

/** No profile defaults are fabricated: incomplete session claims are not a staff record. */
export function identityFromUser(user: ApiUser): StaffMember {
  if (isStaffMember(user)) return user;
  throw new ApiError(502, "The service returned identity claims without the required staff profile.", "invalid_response");
}

export type { NewStaffInput };

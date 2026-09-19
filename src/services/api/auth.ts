import { APP_CONFIG } from "@/config/app.config";
import type { Role, Session, SessionInfo, StaffMember } from "@/lib/types";
import { AuthError } from "@/lib/auth-error";
import type { AuthService, NewStaffInput } from "../types";
import { mockStaffService } from "../mock/staff";
import { mockAuthService } from "../mock/auth";

const base = APP_CONFIG.api.baseUrl;

/** Server-provided identity payload (subset of the staff account + session state). */
export interface ApiUser {
  id: string;
  modId: string;
  username: string;
  discordUsername: string | null;
  discordId: string | null;
  displayName: string;
  avatar: string | null;
  banner: string | null;
  rank: Role;
  birthday: string | null;
  mustChangePassword?: boolean;
  tokenVersion?: number;
  sessionId?: string | null;
  sessionExpiresAt?: string | null;
  tokenExpiresAt?: string | null;
}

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
 * In-memory session metadata for production. The signed token itself lives ONLY in the
 * HttpOnly cookie — the client never sees or stores it (Phase 2 replaced the Phase 1
 * practice of caching a session blob with a fake token in localStorage).
 */
let sessionMeta: Session | null = null;

export function setSessionMeta(next: Session | null): void {
  sessionMeta = next;
}

/** Removes stale Phase 1 client-side session/impersonation artifacts, if any. */
export function clearLegacyClientAuthStorage(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(APP_CONFIG.storage.session);
    window.localStorage.removeItem(APP_CONFIG.storage.impersonation);
    window.sessionStorage.removeItem(APP_CONFIG.storage.session);
  } catch {
    /* storage unavailable */
  }
}

function rememberSession(user: ApiUser): Session {
  const meta: Session = {
    userId: user.id,
    token: "", // The real token is HttpOnly-only; the client holds metadata only.
    issuedAt: new Date().toISOString(),
    expiresAt: user.tokenExpiresAt ?? user.sessionExpiresAt ?? new Date(Date.now() + APP_CONFIG.auth.accessTokenTtlMinutes * 60_000).toISOString(),
    tokenVersion: user.tokenVersion ?? 1,
    remember: true,
  };
  setSessionMeta(meta);
  return meta;
}

/**
 * Production auth service. Talks to the Next.js API routes, which validate credentials
 * against PostgreSQL and issue signed, expiring access tokens bound to a session row.
 * Authentication is server-authoritative: the cookie is the credential, and every state
 * change comes back from the API (never from local storage).
 *
 * Profile data (statistics, standing, training) still comes from the mock staff service
 * until `/api/staff` exists — the token identity is authoritative and merged on top.
 */
export const apiAuthService: AuthService = {
  async login(identifier, password, remember) {
    const data = await call<{ user: ApiUser; expiresAt: string }>("/auth/login", { method: "POST", body: JSON.stringify({ identifier, password, remember }) });
    rememberSession(data.user);
    const profile = (await mockStaffService.list({ includeTerminated: true })).find((s) => s.id === data.user.id);
    return mergeProfile(profile ?? null, data.user, data.expiresAt);
  },

  async logout() {
    await call<{ ok: boolean }>("/auth/logout", { method: "POST" }).catch(() => undefined);
    setSessionMeta(null);
    clearLegacyClientAuthStorage();
  },

  getSession() {
    return sessionMeta;
  },

  async getCurrentUser() {
    let data: { user: ApiUser; impersonating?: ApiUser | null };
    try {
      data = await call<{ user: ApiUser; impersonating?: ApiUser | null }>("/auth/session");
    } catch (e) {
      if (e instanceof AuthError && (e.code === "token_expired" || e.code === "token_version" || e.code === "invalid_credentials")) {
        setSessionMeta(null);
        return null;
      }
      throw e;
    }
    rememberSession(data.user);
    const profile = (await mockStaffService.list({ includeTerminated: true })).find((s) => s.id === data.user.id);
    return mergeProfile(profile ?? null, data.user, data.user.tokenExpiresAt ?? null);
  },

  async updateProfile(userId, patch) {
    // Profile writes remain on the mock layer until /api/staff exists.
    return mockAuthService.updateProfile(userId, patch);
  },

  async changePassword(_userId, current, next) {
    await call<{ ok: boolean }>("/auth/password", { method: "POST", body: JSON.stringify({ current, next }) });
  },

  getDemoRole: () => null,
  async setDemoRole() {
    /* not available in production */
  },

  async listSessions(_userId) {
    // Server scopes this to the authenticated caller; the argument is not trusted.
    const data = await call<{ sessions: SessionInfo[] }>("/auth/sessions");
    return data.sessions;
  },
  async revokeSession(sessionId, _userId) {
    await call<{ ok: boolean }>("/auth/sessions", { method: "POST", body: JSON.stringify({ sessionId }) });
  },
  async revokeOtherSessions(_userId) {
    await call<{ ok: boolean }>("/auth/sessions", { method: "POST", body: JSON.stringify({ others: true }) });
  },
  async getLoginHistory(userId) {
    return mockAuthService.getLoginHistory(userId);
  },
  async extendSession() {
    try {
      const data = await call<{ ok: boolean; user: ApiUser; tokenExpiresAt: string; sessionExpiresAt: string; tokenVersion: number }>("/auth/session/renew", { method: "POST" });
      return rememberSession({ ...data.user, tokenExpiresAt: data.tokenExpiresAt, sessionExpiresAt: data.sessionExpiresAt, tokenVersion: data.tokenVersion });
    } catch (e) {
      if (e instanceof AuthError) return null;
      throw e;
    }
  },
  loginWithDiscord: async (next) => {
    if (typeof window === "undefined") return;
    const params = next && next.startsWith("/") && !next.startsWith("//") ? `?next=${encodeURIComponent(next)}` : "";
    window.location.href = `${base}/auth/discord${params}`;
  },
};

/* ------------------------------------------------------------------ */
/*  Read-only impersonation (production)                               */
/* ------------------------------------------------------------------ */

/** Starts server-side read-only impersonation; the server enforces rank + audit. */
export async function apiStartImpersonation(staffId: string): Promise<ApiUser> {
  const data = await call<{ ok: boolean; impersonating: ApiUser }>("/auth/impersonation", { method: "POST", body: JSON.stringify({ staffId }) });
  return data.impersonating;
}

/** Ends impersonation (clears the signed server marker cookie). */
export async function apiStopImpersonation(): Promise<void> {
  await call<{ ok: boolean }>("/auth/impersonation", { method: "DELETE" });
}

/**
 * Merges the server-authoritative identity on top of the local (mock) staff profile.
 * Exported so the server-bootstrap path in the auth provider can reuse the exact same
 * mapping as login/session responses.
 */
export function mergeProfile(profile: StaffMember | null, user: ApiUser, expiresAt: string | null): StaffMember {
  if (profile) {
    return {
      ...profile,
      id: user.id,
      modId: user.modId,
      username: user.username,
      displayName: user.displayName,
      discordId: user.discordId ?? profile.discordId,
      discordUsername: user.discordUsername ?? profile.discordUsername,
      avatar: user.avatar ?? profile.avatar,
      banner: user.banner ?? profile.banner,
      role: user.rank,
      birthday: user.birthday ?? profile.birthday,
      account: { ...profile.account, tokenVersion: user.tokenVersion ?? profile.account.tokenVersion, mustChangePassword: user.mustChangePassword ?? false },
    };
  }
  void expiresAt;
  // No local profile yet — build a minimal record straight from the validated token claims.
  return {
    id: user.id,
    modId: user.modId,
    discordId: user.discordId ?? "",
    discordUsername: user.discordUsername ?? user.username,
    username: user.username,
    displayName: user.displayName,
    email: `${user.username}@pridehaven.gg`,
    avatar: user.avatar,
    banner: user.banner,
    pronouns: "",
    role: user.rank,
    status: "active",
    staffSince: new Date().toISOString(),
    birthday: user.birthday ?? "01-01",
    birthYear: null,
    birthdayVisible: false,
    timezone: "UTC",
    bio: "",
    standing: "good",
    standingScore: 8,
    standingHistory: [{ date: new Date().toISOString(), score: 8 }],
    statistics: { reportsHandled: 0, ticketsHandled: 0, moderations: 0, messages30d: 0, voiceHours30d: 0, activityScore: 0, activityTrend: [0, 0, 0, 0, 0, 0, 0, 0], actionMix: { warnings: 0, mutes: 0, kicks: 0, bans: 0 }, avgResponseMinutes: 0, hourly: Array.from({ length: 24 }, () => 0) },
    trainingProgress: 0,
    mentorId: null,
    account: { status: "active", statusReason: null, statusSince: null, tokenVersion: user.tokenVersion ?? 1, mustChangePassword: user.mustChangePassword ?? false },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  } satisfies StaffMember & { expiresAt?: string | null } as StaffMember;
}

export type { NewStaffInput };

import { APP_CONFIG } from "@/config/app.config";
import type { Role, Session, SessionInfo, StaffMember } from "@/lib/types";
import { AuthError } from "@/lib/auth-error";
import type { AuthService, NewStaffInput } from "../types";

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
  accountStatus?: string;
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
    // A fresh access token cannot extend the absolute server session lifetime.
    expiresAt: [user.tokenExpiresAt, user.sessionExpiresAt].filter((value): value is string => !!value).sort()[0] ?? new Date(Date.now() + APP_CONFIG.auth.accessTokenTtlMinutes * 60_000).toISOString(),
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
 * Only authoritative identity is used. Unmigrated business services fail closed.
 * Empty structural fields below are not persisted staff profile records.
 */
export const apiAuthService: AuthService = {
  async login(identifier, password, remember) {
    const data = await call<{ user: ApiUser; expiresAt: string }>("/auth/login", { method: "POST", body: JSON.stringify({ identifier, password, remember }) });
    rememberSession(data.user);
    return identityFromUser(data.user);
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
    return identityFromUser(data.user);
  },

  async updateProfile(userId, patch) {
    const { staff } = await call<{ staff: StaffMember }>(`/staff/${encodeURIComponent(userId)}`, { method: "PATCH", body: JSON.stringify(patch) });
    return staff;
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
  async getLoginHistory() {
    // User's own login history — requires view:login_history (Owner by default), enforced server-side.
    const data = await call<{ records: Array<{ id: string; at: string; device?: string; location?: string; success: boolean; action: string; summary: string; detail?: string | null; method?: string | null; sessionId?: string | null; ip?: string | null }> }>("/auth/login-history");
    // Map to legacy shape expected by settings page (device/location derived from summary if not present)
    return data.records.map((r) => ({
      id: r.id,
      device: (r as any).device ?? r.method ?? r.action,
      location: (r as any).location ?? r.summary,
      success: r.success,
      at: r.at,
    })) as any;
  },
  async extendSession() {
    const data = await call<{ ok: boolean; user: ApiUser; tokenExpiresAt: string; sessionExpiresAt: string; tokenVersion: number }>("/auth/session/renew", { method: "POST" });
    if (!data.ok) throw new AuthError("server_error", "The session could not be extended.");
    return rememberSession({ ...data.user, tokenExpiresAt: data.tokenExpiresAt, sessionExpiresAt: data.sessionExpiresAt, tokenVersion: data.tokenVersion });
  },
  loginWithDiscord: async (next) => {
    if (typeof window === "undefined") return;
    const params = next && next.startsWith("/") && !next.startsWith("//") ? `?next=${encodeURIComponent(next)}` : "";
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- OAuth initiation requires a full browser navigation, not a client-side route.
    window.location.href = `${base}/auth/discord${params}`;
  },
};

/* ------------------------------------------------------------------ */
/*  Read-only impersonation (production)                               */
/* ------------------------------------------------------------------ */

/** Starts server-side impersonation; the server enforces rank + permission + audit. */
export async function apiStartImpersonation(staffId: string, mode: "read_only" | "master" = "read_only"): Promise<ApiUser> {
  const data = await call<{ ok: boolean; impersonating: ApiUser; mode: string; impersonationId: string }>("/auth/impersonation", { method: "POST", body: JSON.stringify({ staffId, mode }) });
  return data.impersonating;
}

/** Ends impersonation (clears the signed server marker cookie). */
export async function apiStopImpersonation(): Promise<void> {
  await call<{ ok: boolean }>("/auth/impersonation", { method: "DELETE" });
}

/** Minimal UI identity projection. There is deliberately no mock-profile merge.
 * Legacy StaffMember requires business fields; empty structural placeholders are
 * not records and must not be shown as real performance/profile data. Those
 * production pages remain unavailable until their persistent slice is approved.
 */
export function identityFromUser(user: ApiUser): StaffMember {
  // No local profile yet — build a minimal record straight from the validated token claims.
  return {
    id: user.id,
    modId: user.modId,
    discordId: user.discordId ?? "",
    discordUsername: user.discordUsername ?? user.username,
    username: user.username,
    displayName: user.displayName,
    email: "",
    avatar: user.avatar,
    banner: user.banner,
    pronouns: "",
    role: user.rank,
    status: "active",
    staffSince: "",
    birthday: user.birthday ?? "",
    birthYear: null,
    birthdayVisible: false,
    timezone: "",
    bio: "",
    standing: "good",
    standingScore: 0,
    standingHistory: [],
    statistics: { reportsHandled: 0, ticketsHandled: 0, moderations: 0, messages30d: 0, voiceHours30d: 0, activityScore: 0, activityTrend: [0, 0, 0, 0, 0, 0, 0, 0], actionMix: { warnings: 0, mutes: 0, kicks: 0, bans: 0 }, avgResponseMinutes: 0, hourly: Array.from({ length: 24 }, () => 0) },
    trainingProgress: 0,
    account: { status: user.accountStatus === "disabled" || user.accountStatus === "terminated" ? user.accountStatus : "active", statusReason: null, statusSince: null, tokenVersion: user.tokenVersion ?? 1, mustChangePassword: user.mustChangePassword ?? false },
    createdAt: "",
    updatedAt: "",
  } satisfies StaffMember;
}

export type { NewStaffInput };

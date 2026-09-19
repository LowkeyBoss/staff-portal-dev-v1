import { APP_CONFIG } from "@/config/app.config";
import type { Role, Session, SessionInfo, StaffMember } from "@/lib/types";
import { AuthError } from "@/lib/auth-error";
import type { AuthService, NewStaffInput } from "../types";
import { mockStaffService } from "../mock/staff";
import { mockAuthService } from "../mock/auth";

const base = APP_CONFIG.api.baseUrl;

interface ApiUser {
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
 * Production auth service. Talks to the Next.js API routes, which validate credentials
 * against PostgreSQL and issue signed, expiring access tokens bound to a session row.
 *
 * Profile data (statistics, standing, training) still comes from the mock staff service
 * until `/api/staff` exists — the token identity is authoritative and merged on top.
 */
export const apiAuthService: AuthService = {
  async login(identifier, password, remember) {
    const data = await call<{ user: ApiUser; expiresAt: string }>("/auth/login", { method: "POST", body: JSON.stringify({ identifier, password, remember }) });
    const profile = (await mockStaffService.list({ includeTerminated: true })).find((s) => s.id === data.user.id);
    return mergeProfile(profile ?? null, data.user, data.expiresAt);
  },

  async logout() {
    await call<{ ok: boolean }>("/auth/logout", { method: "POST" }).catch(() => undefined);
    if (typeof window !== "undefined") window.localStorage.removeItem(APP_CONFIG.storage.session);
  },

  getSession(): Session | null {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem(APP_CONFIG.storage.session);
      return raw ? (JSON.parse(raw) as Session) : null;
    } catch {
      return null;
    }
  },

  async getCurrentUser() {
    let data: { user: ApiUser };
    try {
      data = await call<{ user: ApiUser }>("/auth/session");
    } catch (e) {
      if (e instanceof AuthError && (e.code === "token_expired" || e.code === "token_version" || e.code === "invalid_credentials")) return null;
      throw e;
    }
    const profile = (await mockStaffService.list({ includeTerminated: true })).find((s) => s.id === data.user.id);
    const merged = mergeProfile(profile ?? null, data.user, data.user.tokenExpiresAt ?? null);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(
        APP_CONFIG.storage.session,
        JSON.stringify({ userId: merged.id, token: data.user.sessionId ?? "", issuedAt: new Date().toISOString(), expiresAt: data.user.tokenExpiresAt ?? new Date(Date.now() + 3_600_000).toISOString(), tokenVersion: merged.account.tokenVersion, remember: true } satisfies Session),
      );
    }
    return merged;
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

  async listSessions(userId) {
    const data = await call<{ sessions: SessionInfo[] }>("/auth/sessions");
    return data.sessions;
  },
  async revokeSession(sessionId, userId) {
    await call<{ ok: boolean }>("/auth/sessions", { method: "POST", body: JSON.stringify({ sessionId }) });
  },
  async revokeOtherSessions(userId) {
    await call<{ ok: boolean }>("/auth/sessions", { method: "POST", body: JSON.stringify({ others: true }) });
  },
  async getLoginHistory(userId) {
    return mockAuthService.getLoginHistory(userId);
  },
  async extendSession() {
    return mockAuthService.extendSession();
  },
  loginWithDiscord: async () => {
    if (typeof window !== "undefined") window.location.href = `${base}/auth/discord`;
  },
};

function mergeProfile(profile: StaffMember | null, user: ApiUser, expiresAt: string | null): StaffMember {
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

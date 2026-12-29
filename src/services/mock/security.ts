import type { SessionInfo } from "@/lib/types";
import { canManageRole, evaluatePermission, isRole, PERMISSION_KEYS, roleRank, type Permission } from "@/lib/permissions";
import type { Role } from "@/lib/types";
import { APP_CONFIG } from "@/config/app.config";
import type {
  AdminSessionAccount,
  AdminSessionRow,
  AdminSessionsSnapshot,
  LoginHistoryAccount,
  LoginHistoryPage,
  LoginHistoryQuery,
  LoginHistoryService,
} from "../types";
import { clone, commit, delay, findStaff, getState, pushAudit } from "./store";

/**
 * Demo-mode implementations of the administrative security surfaces.
 *
 * These deliberately re-run the same authorization rules the production API
 * enforces — permission check, rank ceiling, IP redaction — rather than
 * trusting the caller, so the demo exercises the real failure paths (a
 * 403-equivalent rejection) instead of only hiding buttons.
 */

const LOGIN_ACTIONS = new Set([
  "auth.login",
  "auth.login_failed",
  "auth.logout",
  "auth.session_revoked",
  "auth.token_rotated",
  "auth.password_changed",
  "auth.impersonate",
]);

export class DemoAccessError extends Error {
  constructor(message: string, public code = "forbidden") {
    super(message);
    this.name = "DemoAccessError";
  }
}

/** The demo's effective identity: the signed-in seed account plus any rank override. */
function actor(): { id: string; role: Role; status: string } {
  const stored = (() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem(APP_CONFIG.storage.session) ?? window.sessionStorage.getItem(APP_CONFIG.storage.session);
      return raw ? (JSON.parse(raw) as { userId: string }).userId : null;
    } catch {
      return null;
    }
  })();
  const id = stored ?? APP_CONFIG.demoUser.id;
  const member = findStaff(id);
  const override = typeof window === "undefined" ? null : window.localStorage.getItem(APP_CONFIG.storage.demoRole);
  const role = (isRole(override) ? override : id === APP_CONFIG.demoUser.id ? APP_CONFIG.demoUser.role : member?.role) ?? "junior_mod";
  return { id, role: role as Role, status: member?.account.status ?? "active" };
}

export function can(permission: Permission): boolean {
  const me = actor();
  const overrides = getState().overrides;
  const actorAllowed = evaluatePermission(me, permission, overrides);
  if (!isDemoImpersonating()) return actorAllowed;
  if (!permission.startsWith("view:") || permission === "view:impersonation" || permission === "view:ip_details" || permission === "view:staff_records") return false;
  const targetId = typeof window === "undefined" ? null : window.localStorage.getItem(APP_CONFIG.storage.impersonation);
  const target = targetId ? findStaff(targetId) : null;
  if (!target) return false;
  return actorAllowed && evaluatePermission({ id: target.id, role: target.role, status: target.account.status }, permission, overrides);
}

/**
 * Shared guard for the demo services, so an unauthorized call fails the same
 * way it would against the API rather than silently succeeding.
 *
 * Deliberately not named `require`: that identifier is shadowed by the
 * CommonJS `require` when this module is transpiled, which breaks its imports.
 */
export function isDemoImpersonating(): boolean {
  if (typeof window === "undefined") return false;
  return !!window.localStorage.getItem(APP_CONFIG.storage.impersonation);
}

export function requireDemoNotImpersonating(): void {
  if (isDemoImpersonating()) throw new DemoAccessError("Changes are blocked in read-only impersonation.");
}

export function requireDemoPermission(permission: Permission): void {
  if (!can(permission)) throw new DemoAccessError("You do not have access to this operation.");
  if (isDemoImpersonating() && !permission.startsWith("view:")) requireDemoNotImpersonating();
}

/** Passes when the actor holds ANY of the listed permissions (fail closed),
 * mirroring the production `requireAnyPermission` helper. */
export function requireDemoPermissionAny(...permissions: Permission[]): void {
  if (!permissions.some((permission) => can(permission))) {
    throw new DemoAccessError("You do not have access to this operation.");
  }
}

/**
 * The current demo actor with their effective permission set, so ownership-aware
 * document rules (author vs collaborator vs manager) can be evaluated in the
 * demo exactly the way `documents-service` evaluates them in production.
 */
export function demoActor(): { id: string; role: Role; status: string; permissions: Permission[] } {
  const me = actor();
  return { ...me, permissions: PERMISSION_KEYS.filter((permission) => can(permission)) };
}

/** Accounts within the caller's rank ceiling (plus their own account). */
function permittedAccounts() {
  const me = actor();
  return getState().staff.filter((s) => s.id === me.id || canManageRole(me.role, s.role));
}

function assertCeiling(staffId: string): void {
  const me = actor();
  const target = findStaff(staffId);
  if (!target) throw new DemoAccessError("Account not found.");
  if (target.id !== me.id && !canManageRole(me.role, target.role)) {
    throw new DemoAccessError("You can't administer an account at or above your own rank.");
  }
}

/** Exported ceiling check for demo services: self-or-below only, exactly the
 * rule the production `assertCeiling` enforces (via `canManageRole`). */
export function assertDemoCeiling(staffId: string, what = "administer"): void {
  const me = actor();
  const target = findStaff(staffId);
  if (!target) throw new DemoAccessError("Account not found.");
  if (target.id !== me.id && !canManageRole(me.role, target.role)) {
    throw new DemoAccessError(`You can't ${what} an account at or above your own rank.`);
  }
}

/** Mentor-level ceiling for warnings: the actor must outrank the subject.
 * Owner is exempt. Mirrors the production `assertStrictlyAbove` helper. */
export function assertDemoStrictlyAbove(staffId: string, what: string): void {
  const me = actor();
  if (me.role === "owner") return;
  const target = findStaff(staffId);
  if (!target) throw new DemoAccessError("Account not found.");
  if (!isRole(target.role) || !isRole(me.role) || roleRank(me.role) <= roleRank(target.role)) {
    throw new DemoAccessError(`You can't ${what} a member at or above your own rank.`);
  }
}

/** Sessions belong to `userId`; legacy demo rows without one belong to the demo account. */
export const sessionOwner = (s: SessionInfo) => s.userId ?? APP_CONFIG.demoUser.id;
const ownerOf = sessionOwner;

/** IP fields are only ever included for holders of the explicit permission. */
function stripIp<T extends Record<string, unknown>>(row: T): T {
  if (can("view:ip_details")) return row;
  const { ip: _ip, ...rest } = row as T & { ip?: unknown };
  return rest as T;
}

export const mockAdminSessions = {
  async listAll(): Promise<AdminSessionsSnapshot> {
    await delay(0.5);
    requireDemoPermission("view:admin_sessions");
    const state = getState();
    const accounts = permittedAccounts();
    const me = actor();
    const ids = new Set(accounts.map((a) => a.id));
    const sessions: AdminSessionRow[] = state.sessions
      .filter((s) => ids.has(ownerOf(s)))
      .map((s) => {
        const account = findStaff(ownerOf(s));
        return stripIp({
          id: s.id,
          userId: ownerOf(s),
          device: s.device,
          location: s.location,
          issuedAt: s.issuedAt,
          lastActive: s.lastActive,
          expiresAt: s.expiresAt,
          current: s.current,
          tokenVersion: s.tokenVersion,
          stale: s.tokenVersion < (account?.account.tokenVersion ?? s.tokenVersion),
          ip: s.ip ?? null,
        }) as AdminSessionRow;
      })
      .sort((a, b) => b.lastActive.localeCompare(a.lastActive));
    return {
      accounts: accounts.map(
        (a): AdminSessionAccount => ({
          id: a.id,
          modId: a.modId,
          username: a.username,
          displayName: a.displayName,
          avatar: a.avatar,
          rank: a.role,
          status: a.account.status,
          tokenVersion: a.account.tokenVersion,
          self: a.id === me.id,
          manageable: a.id === me.id || canManageRole(me.role, a.role),
        }),
      ),
      sessions: clone(sessions),
      canManage: can("manage:admin_sessions"),
      canViewIp: can("view:ip_details"),
    };
  },

  async revokeForAccount(sessionId: string): Promise<void> {
    await delay();
    requireDemoPermission("manage:admin_sessions");
    const state = getState();
    const target = state.sessions.find((s) => s.id === sessionId);
    if (!target) throw new DemoAccessError("Session not found.");
    assertCeiling(ownerOf(target));
    if (target.current) throw new DemoAccessError("You can't revoke the session you're currently using.");
    state.sessions = state.sessions.filter((s) => s.id !== sessionId);
    pushAudit({
      actorId: actor().id,
      action: "auth.session_revoked",
      targetType: "session",
      targetId: sessionId,
      severity: "warning",
      summary: `Revoked a session for ${findStaff(ownerOf(target))?.displayName ?? ownerOf(target)}`,
      detail: target.device,
    });
    commit();
  },

  async revokeAccountSessions(staffId: string): Promise<number> {
    await delay();
    requireDemoPermission("manage:admin_sessions");
    assertCeiling(staffId);
    const state = getState();
    const doomed = state.sessions.filter((s) => ownerOf(s) === staffId && !s.current);
    state.sessions = state.sessions.filter((s) => !doomed.includes(s));
    pushAudit({
      actorId: actor().id,
      action: "auth.session_revoked",
      targetType: "staff",
      targetId: staffId,
      severity: "warning",
      summary: `Revoked ${doomed.length} session(s) for ${findStaff(staffId)?.displayName ?? staffId}`,
    });
    commit();
    return doomed.length;
  },
};

export const mockLoginHistoryService: LoginHistoryService = {
  async listAccounts() {
    await delay(0.5);
    requireDemoPermission("view:login_history");
    const audit = getState().audit.filter((a) => LOGIN_ACTIONS.has(a.action));
    const accounts = permittedAccounts().map((a): LoginHistoryAccount => {
      const rows = audit.filter((r) => r.actorId === a.id);
      return {
        id: a.id,
        modId: a.modId,
        username: a.username,
        displayName: a.displayName,
        avatar: a.avatar,
        rank: a.role,
        status: a.account.status,
        records: rows.length,
        lastAt: rows[0]?.at ?? null,
      };
    });
    return { accounts, canViewIp: can("view:ip_details") };
  },

  async history(query: LoginHistoryQuery): Promise<LoginHistoryPage> {
    await delay(0.4);
    requireDemoPermission("view:login_history");
    const account = permittedAccounts().find((a) => a.id === query.staffId);
    // Same response for "unknown" and "not permitted" — no account enumeration.
    if (!account) throw new DemoAccessError("No login history is available for that account.");
    const limit = Math.min(100, Math.max(1, query.limit ?? 25));
    const offset = Math.max(0, query.offset ?? 0);
    const needle = (query.q ?? "").trim().toLowerCase();
    let rows = getState().audit.filter((r) => r.actorId === account.id && LOGIN_ACTIONS.has(r.action));
    if (query.outcome === "success") rows = rows.filter((r) => r.action === "auth.login");
    if (query.outcome === "failure") rows = rows.filter((r) => r.action === "auth.login_failed");
    if (needle) rows = rows.filter((r) => `${r.summary} ${r.detail ?? ""} ${r.action}`.toLowerCase().includes(needle));
    rows = [...rows].sort((a, b) => (query.order === "asc" ? a.at.localeCompare(b.at) : b.at.localeCompare(a.at)));
    const page = rows.slice(offset, offset + limit).map((r) =>
      stripIp({
        id: r.id,
        at: r.at,
        action: r.action,
        severity: r.severity,
        summary: r.summary,
        detail: r.detail,
        success: r.action !== "auth.login_failed",
        method: /discord/i.test(r.summary) ? "Discord OAuth" : /username and password/i.test(r.summary) ? "Password" : null,
        sessionId: r.targetType === "session" ? r.targetId : null,
        ip: r.ip,
      }),
    );
    return {
      account: {
        id: account.id,
        modId: account.modId,
        username: account.username,
        displayName: account.displayName,
        avatar: account.avatar,
        rank: account.role,
        status: account.account.status,
      },
      records: clone(page) as LoginHistoryPage["records"],
      total: rows.length,
      limit,
      offset,
      canViewIp: can("view:ip_details"),
    };
  },
};

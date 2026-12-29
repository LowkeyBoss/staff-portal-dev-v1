import { APP_CONFIG } from "@/config/app.config";
import type { Role, Session, SessionInfo, StaffMember } from "@/lib/types";
import { uid } from "@/lib/utils";
import {canonicalDate,dayKey} from "@/lib/dates";
import {requireDemoNotImpersonating,demoActor,assertDemoStrictlyAbove,requireDemoPermission} from "./security";
import { AuthError } from "@/lib/auth-error";
import type { AuthService } from "../types";
import { clone, commit, delay, findStaff, getState, nowIso, pushAudit } from "./store";

const isBrowser = () => typeof window !== "undefined";
const ttlMs = () => APP_CONFIG.auth.accessTokenTtlMinutes * 60_000;

function readSession(): Session | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(APP_CONFIG.storage.session) ?? window.sessionStorage.getItem(APP_CONFIG.storage.session);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

function writeSession(session: Session | null): void {
  if (!isBrowser()) return;
  window.localStorage.removeItem(APP_CONFIG.storage.session);
  window.sessionStorage.removeItem(APP_CONFIG.storage.session);
  if (session) (session.remember ? window.localStorage : window.sessionStorage).setItem(APP_CONFIG.storage.session, JSON.stringify(session));
}

function withRole(user: StaffMember): StaffMember {
  const copy = clone(user);
  const override = mockAuthService.getDemoRole();
  if (override) copy.role = override;
  else if (copy.id === APP_CONFIG.demoUser.id) copy.role = APP_CONFIG.demoUser.role;
  return copy;
}

/** Enforces expiry + token version + account status exactly like the production API does. */
function validate(session: Session | null): { user: StaffMember; session: Session } | null {
  if (!session) return null;
  const user = findStaff(session.userId);
  if (!user) return null;
  if (new Date(session.expiresAt).getTime() < Date.now()) {
    writeSession(null);
    throw new AuthError("token_expired", "Your session expired. Please sign in again.");
  }
  if (session.tokenVersion !== user.account.tokenVersion) {
    writeSession(null);
    throw new AuthError("token_version", "Your session was invalidated by an administrator. Please sign in again.");
  }
  if (user.account.status === "disabled") {
    writeSession(null);
    throw new AuthError("account_disabled", "This account has been temporarily disabled.", user.account.statusReason, user.account.statusSince);
  }
  if (user.account.status === "terminated") {
    writeSession(null);
    throw new AuthError("account_terminated", "This account has been terminated.", user.account.statusReason, user.account.statusSince);
  }
  return { user, session };
}

function deviceLabel(): string {
  if (!isBrowser()) return "Unknown device";
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "Unknown OS";
  return `This device · ${browser} · ${os}`;
}

export const mockAuthService: AuthService = {
  async login(identifier, password, remember) {
    await delay(1.4);
    const needle = identifier.trim().toLowerCase();
    const user = getState().staff.find((s) => s.username === needle || s.email === needle || s.modId.toLowerCase() === needle || s.displayName.toLowerCase() === needle);

    if (!user || password !== APP_CONFIG.auth.demoPassword) {
      getState().counters.failedLogins += 1;
      pushAudit({ actorId: user?.id ?? null, action: "auth.login_failed", severity: "warning", summary: `Failed sign-in attempt for “${identifier.trim()}”`, detail: user ? "Incorrect password" : "Unknown username" });
      commit();
      throw new AuthError("invalid_credentials", "Incorrect username or password.");
    }
    if (user.account.status === "disabled") {
      pushAudit({ actorId: user.id, action: "auth.login_failed", severity: "warning", summary: `Sign-in blocked — account disabled for ${user.displayName}`, detail: user.account.statusReason });
      commit();
      throw new AuthError("account_disabled", "Your account has been temporarily disabled.", user.account.statusReason, user.account.statusSince);
    }
    if (user.account.status === "terminated") {
      pushAudit({ actorId: user.id, action: "auth.login_failed", severity: "critical", summary: `Sign-in blocked — account terminated for ${user.displayName}`, detail: user.account.statusReason });
      commit();
      throw new AuthError("account_terminated", "Your staff account has been terminated.", user.account.statusReason, user.account.statusSince);
    }

    const issuedAt = nowIso();
    const session: Session = { userId: user.id, token: uid("tok"), issuedAt, expiresAt: new Date(Date.now() + ttlMs()).toISOString(), tokenVersion: user.account.tokenVersion, remember };
    writeSession(session);
    const s = getState();
    s.sessions = [{ id: "ses-current", device: deviceLabel(), location: user.timezone.split("/").pop()?.replace(/_/g, " ") ?? "Unknown", issuedAt, lastActive: issuedAt, expiresAt: session.expiresAt, current: true, tokenVersion: session.tokenVersion }, ...s.sessions.filter((x) => !x.current)];
    pushAudit({ actorId: user.id, action: "auth.login", targetType: "session", targetId: "ses-current", severity: "info", summary: `${user.displayName} signed in`, detail: `Token v${session.tokenVersion} · expires in ${APP_CONFIG.auth.accessTokenTtlMinutes}m` });
    commit();
    return withRole(user);
  },

  async logout() {
    await delay(0.4);
    const session = readSession();
    writeSession(null);
    if (isBrowser()) window.localStorage.removeItem(APP_CONFIG.storage.demoRole);
    if (session) {
      pushAudit({ actorId: session.userId, action: "auth.logout", targetType: "session", targetId: "ses-current", severity: "info", summary: "Signed out" });
      commit();
    }
  },

  getSession: readSession,

  async getCurrentUser() {
    try {
      const result = validate(readSession());
      if (!result) return null;
      await delay(0.5);
      const s = getState();
      const current = s.sessions.find((x) => x.current);
      if (current) {
        current.lastActive = nowIso();
        current.expiresAt = result.session.expiresAt;
      }
      return withRole(result.user);
    } catch (e) {
      if (e instanceof AuthError && (e.code === "token_expired" || e.code === "token_version")) return null;
      throw e;
    }
  },

  async updateProfile(userId, patch) {
    await delay();
    const user = findStaff(userId);
    if (!user) throw new Error("Staff member not found.");
    requireDemoNotImpersonating();const self=demoActor().id===userId;
    requireDemoPermission(self?'manage:own_profile':'manage:other_profiles');if(!self)assertDemoStrictlyAbove(userId,'edit');
    const allowed=['displayName','pronouns','bio','timezone','birthdayVisible','birthday','email','avatar','banner'];
    const safe:Record<string,unknown>=Object.fromEntries(Object.entries(patch).filter(([key])=>allowed.includes(key)));
    if(patch.birthday!==undefined){if(!self)requireDemoPermission('view:staff_private');if(patch.birthday&&(!canonicalDate(patch.birthday)||dayKey(patch.birthday)>dayKey(user.staffSince)))throw new Error('Invalid birthday.');safe.birthYear=patch.birthday?Number(patch.birthday.slice(-4)):null;}
    if(patch.email!==undefined){if(!self)requireDemoPermission('view:staff_contact');if(patch.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patch.email))throw new Error('Invalid email.');}
    if(!self && patch.birthdayVisible!==undefined)throw new Error('Personal setting.');
    Object.assign(user, safe, { updatedAt: nowIso() });
    pushAudit({ actorId: userId, action: "staff.profile_updated", targetType: "staff", targetId: userId, severity: "info", summary: "Profile updated", detail: Object.keys(patch).join(", ") });
    commit();
    return withRole(user);
  },

  async changePassword(userId, current, next) {
    await delay();
    if (current !== APP_CONFIG.auth.demoPassword) throw new AuthError("invalid_credentials", "Your current password is incorrect.");
    if (next.length < 10) throw new Error("New password must be at least 10 characters.");
    if (!/[0-9]/.test(next) || !/[A-Za-z]/.test(next)) throw new Error("Use a mix of letters and numbers.");
    const user = findStaff(userId);
    if (user) user.account.mustChangePassword = false;
    pushAudit({ actorId: userId, action: "auth.password_changed", targetType: "session", severity: "notice", summary: "Password changed" });
    commit();
  },

  getDemoRole() {
    if (!isBrowser() || !APP_CONFIG.features.demoRoleSwitcher) return null;
    const raw = window.localStorage.getItem(APP_CONFIG.storage.demoRole);
    return (raw as Role | null) || null;
  },

  async setDemoRole(role) {
    await delay(0.3);
    if (!isBrowser()) return;
    if (role) window.localStorage.setItem(APP_CONFIG.storage.demoRole, role);
    else window.localStorage.removeItem(APP_CONFIG.storage.demoRole);
  },

  async listSessions(userId) {
    await delay(0.5);
    const account = findStaff(userId);
    return clone(getState().sessions).map((s): SessionInfo => ({ ...s, tokenVersion: s.current ? account?.account.tokenVersion ?? 1 : s.tokenVersion }));
  },

  async revokeSession(sessionId, userId) {
    await delay();
    const s = getState();
    const target = s.sessions.find((x) => x.id === sessionId);
    if (target?.current) throw new Error("You can't revoke the session you're using. Sign out instead.");
    s.sessions = s.sessions.filter((x) => x.id !== sessionId);
    pushAudit({ actorId: userId, action: "auth.session_revoked", targetType: "session", targetId: sessionId, severity: "warning", summary: `Revoked session “${target?.device ?? sessionId}”`, detail: target?.location ?? null });
    commit();
  },

  async revokeOtherSessions(userId) {
    await delay();
    const s = getState();
    const removed = s.sessions.filter((x) => !x.current).length;
    s.sessions = s.sessions.filter((x) => x.current);
    pushAudit({ actorId: userId, action: "auth.session_revoked", targetType: "session", severity: "warning", summary: `Signed out ${removed} other session(s)` });
    commit();
  },

  async getLoginHistory(userId) {
    await delay(0.5);
    const user = findStaff(userId);
    const region = user?.timezone.split("/").pop()?.replace(/_/g, " ") ?? "Unknown";
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    const recent = getState().audit
      .filter((a) => a.actorId === userId && (a.action === "auth.login" || a.action === "auth.login_failed"))
      .slice(0, 4)
      .map((a, i) => ({ id: `lg-a-${i}`, at: a.at, device: a.action === "auth.login" ? deviceLabel() : "Unknown device", location: region, success: a.action === "auth.login" }));
    return [
      ...recent,
      { id: "lg-1", at: hoursAgo(19), device: "iPhone · Discord in-app browser", location: region, success: true },
      { id: "lg-2", at: hoursAgo(44), device: "Browser · VPN", location: "Unknown (VPN)", success: false },
      { id: "lg-3", at: hoursAgo(70), device: "Firefox · Windows", location: region, success: true },
    ];
  },

  async extendSession() {
    await delay(0.2);
    const session = readSession();
    if (!session) return null;
    const next: Session = { ...session, expiresAt: new Date(Date.now() + ttlMs()).toISOString() };
    writeSession(next);
    const current = getState().sessions.find((x) => x.current);
    if (current) current.expiresAt = next.expiresAt;
    commit();
    return next;
  },

  async loginWithDiscord() {
    throw new AuthError("server_error", "Discord sign-in is only available in production mode.");
  },
};

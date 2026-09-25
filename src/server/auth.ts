import "server-only";
import { redactIpText } from "./ip-privacy";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { auditLogs, authSessions, staffAccounts } from "@/db/schema";
import { APP_CONFIG } from "@/config/app.config";
import type { AuthTokenClaims, LoginErrorCode, Role } from "@/lib/types";
import { getSecret, signPayload, signToken, verifyPayload, verifyToken, type TokenCheck } from "./token";

export { getSecret, signToken, verifyToken };
export type { TokenCheck };

/* ------------------------------------------------------------------ */
/*  Password hashing (scrypt)                                          */
/* ------------------------------------------------------------------ */
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string | null): boolean {
  if (!stored) return false;
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

/* ------------------------------------------------------------------ */
/*  Cookies                                                            */
/* ------------------------------------------------------------------ */

export interface TokenCookieOptions {
  /**
   * "Remember me": persist the cookie for the full server-side session lifetime.
   * Otherwise a browser-session cookie is set (cleared when the browser closes);
   * the server session row remains the authority either way.
   */
  remember?: boolean;
  /** Explicit max-age in seconds (overrides `remember`). */
  maxAgeSeconds?: number;
}

/** Builds the Set-Cookie header for the signed access token (single cookie-name source). */
export function tokenCookie(value: string | null, options: TokenCookieOptions = {}): string {
  const name = APP_CONFIG.auth.cookieName;
  if (value === null) return `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
  const secure = APP_CONFIG.environment === "production" ? "; Secure" : "";
  const maxAge = options.maxAgeSeconds ?? (options.remember ? APP_CONFIG.auth.sessionTtlHours * 3600 : undefined);
  return `${name}=${value}; Path=/;${maxAge !== undefined ? ` Max-Age=${maxAge};` : ""} HttpOnly; SameSite=Lax${secure}`;
}

export function readTokenCookie(header: string | null): string | null {
  return readCookie(header, APP_CONFIG.auth.cookieName);
}

/** Generic cookie reader used for the token, OAuth-state and impersonation cookies. */
export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  const prefix = `${name}=`;
  const part = header.split(";").map((c) => c.trim()).find((c) => c.startsWith(prefix));
  return part ? decodeURIComponent(part.slice(prefix.length)) : null;
}

/* ---- Impersonation marker (signed, HttpOnly) ---------------------- */
/* Supports both normal read-only and master (full-access) modes.      */

export type ImpersonationMode = "read_only" | "master";

export interface ImpersonationPayload {
  /** Impersonated staff id. */
  sub: string;
  /** The administrator actually signed in. */
  actor: string;
  iat: number;
  /** Mode: read_only (default) or master (full access). */
  mode: ImpersonationMode;
  /** Unique id for this impersonation session (for audit correlation). */
  iid: string;
}

export interface ImpersonationContext {
  targetId: string;
  actorId: string;
  mode: ImpersonationMode;
  iat: number;
  impersonationId: string;
}

export function impersonationCookie(targetId: string, actorId: string, mode: ImpersonationMode = "read_only", impersonationId?: string): string {
  const name = APP_CONFIG.auth.impersonationCookieName;
  const iid = impersonationId ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const value = signPayload({ sub: targetId, actor: actorId, iat: Math.floor(Date.now() / 1000), mode, iid });
  const secure = APP_CONFIG.environment === "production" ? "; Secure" : "";
  // Browser-session cookie: impersonation never survives a browser restart.
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax${secure}`;
}

export function clearImpersonationCookie(): string {
  return `${APP_CONFIG.auth.impersonationCookieName}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
}

/** Returns the impersonated staff id if a valid signed marker is present (legacy helper). */
export function readImpersonationTarget(cookieHeader: string | null, actorId: string): string | null {
  const ctx = readImpersonationContext(cookieHeader, actorId);
  return ctx?.targetId ?? null;
}

/** Returns full impersonation context (target, actor, mode, session id). */
export function readImpersonationContext(cookieHeader: string | null, actorId: string): ImpersonationContext | null {
  const raw = readCookie(cookieHeader, APP_CONFIG.auth.impersonationCookieName);
  if (!raw) return null;
  const payload = verifyPayload<ImpersonationPayload>(raw);
  if (!payload || typeof payload.sub !== "string" || payload.actor !== actorId) return null;
  // Backward compatibility: old cookies without mode/iid default to read_only.
  const mode = payload.mode === "master" ? "master" : "read_only";
  const iid = typeof payload.iid === "string" && payload.iid ? payload.iid : `legacy-${payload.iat}`;
  return {
    targetId: payload.sub,
    actorId: payload.actor,
    mode,
    iat: payload.iat,
    impersonationId: iid,
  };
}

/** Reads impersonation context without requiring actorId match (for audit/end). */
export function readImpersonationContextUnbound(cookieHeader: string | null): ImpersonationContext | null {
  const raw = readCookie(cookieHeader, APP_CONFIG.auth.impersonationCookieName);
  if (!raw) return null;
  const payload = verifyPayload<ImpersonationPayload>(raw);
  if (!payload || typeof payload.sub !== "string" || typeof payload.actor !== "string") return null;
  const mode = payload.mode === "master" ? "master" : "read_only";
  const iid = typeof payload.iid === "string" && payload.iid ? payload.iid : `legacy-${payload.iat}`;
  return {
    targetId: payload.sub,
    actorId: payload.actor,
    mode,
    iat: payload.iat,
    impersonationId: iid,
  };
}

/* ------------------------------------------------------------------ */
/*  Account lookup & session resolution                                */
/* ------------------------------------------------------------------ */
export type AccountRow = typeof staffAccounts.$inferSelect;
export type SessionRow = typeof authSessions.$inferSelect;

export async function findAccountByIdentifier(identifier: string): Promise<AccountRow | null> {
  const needle = identifier.trim().toLowerCase();
  const rows = await getDb().select().from(staffAccounts);
  return rows.find((r) => r.username.toLowerCase() === needle || (r.email ?? "").toLowerCase() === needle || r.modId.toLowerCase() === needle || r.discordId === identifier.trim()) ?? null;
}

export async function findAccountById(id: string): Promise<AccountRow | null> {
  const [account] = await getDb().select().from(staffAccounts).where(eq(staffAccounts.id, id)).limit(1);
  return account ?? null;
}

export interface ResolvedSession {
  ok: boolean;
  claims?: AuthTokenClaims;
  account?: AccountRow;
  session?: SessionRow;
  code?: LoginErrorCode;
  message?: string;
}

/** Shared post-token checks: account → version → session row → idle window → status. */
async function checkSessionRow(claims: AuthTokenClaims, now = Date.now()): Promise<ResolvedSession> {
  const [account] = await getDb().select().from(staffAccounts).where(eq(staffAccounts.id, claims.sub)).limit(1);
  if (!account) return { ok: false, code: "invalid_credentials", claims, message: "Account not found." };
  if (account.tokenVersion !== claims.tv) return { ok: false, code: "token_version", claims, account, message: "Your session was invalidated by an administrator. Please sign in again." };

  const [session] = await getDb().select().from(authSessions).where(and(eq(authSessions.id, claims.sid), eq(authSessions.userId, account.id))).limit(1);
  if (!session || session.revokedAt) return { ok: false, code: "token_version", claims, account, message: "This session has been revoked." };
  if (session.expiresAt.getTime() < now) return { ok: false, code: "token_expired", claims, account, message: "Your session expired. Please sign in again." };

  // Server-enforced idle timeout (Phase 2): a session unused for longer than the
  // configured window must re-authenticate even inside its absolute lifetime.
  const idleMs = now - session.lastActiveAt.getTime();
  if (idleMs > APP_CONFIG.auth.idleTimeoutMinutes * 60_000) {
    return { ok: false, code: "token_expired", claims, account, message: "You were signed out after inactivity. Please sign in again." };
  }

  if (account.status === "disabled") return { ok: false, code: "account_disabled", claims, account, message: redactIpText(account.statusReason ?? "This account has been temporarily disabled.") };
  if (account.status === "terminated") return { ok: false, code: "account_terminated", claims, account, message: redactIpText(account.statusReason ?? "This account has been terminated.") };

  if (account.status !== "active") return { ok: false, code: "account_disabled", claims, account, message: "This account is not active." };
  return { ok: true, claims, account, session };
}

/**
 * Full server-side authorization check:
 * signature → expiry → account exists → token version current → session not revoked
 * → absolute session expiry → idle timeout → account status.
 */
export async function resolveSession(token: string | null | undefined, options: { touch?: boolean } = {}): Promise<ResolvedSession> {
  const check = verifyToken(token);
  if (!check.ok || !check.claims) {
    // Claims are preserved on expiry so the renewal path can re-check the session row.
    return { ok: false, code: check.code ?? "invalid_credentials", claims: check.claims, message: "Sign-in required." };
  }
  const claims = check.claims;
  if (claims.exp * 1000 < Date.now()) return { ok: false, code: "token_expired", claims, message: "Your access token expired. Please sign in again." };

  const resolved = await checkSessionRow(claims);
  if (!resolved.ok || !resolved.session) return resolved;

  if (options.touch !== false) await getDb().update(authSessions).set({ lastActiveAt: new Date() }).where(eq(authSessions.id, resolved.session.id));
  return resolved;
}

export interface RenewedSession {
  token: string;
  tokenExpiresAt: Date;
  sessionExpiresAt: Date;
  sessionId: string;
}

/** Issues a fresh access token for an existing, still-valid session row. */
export async function renewSession(account: AccountRow, session: SessionRow): Promise<RenewedSession> {
  const token = signToken(claimsFor(account, session.id));
  const now = new Date();
  await getDb().update(authSessions).set({ lastActiveAt: now }).where(eq(authSessions.id, session.id));
  return {
    token,
    tokenExpiresAt: new Date(Date.now() + APP_CONFIG.auth.accessTokenTtlMinutes * 60_000),
    sessionExpiresAt: session.expiresAt,
    sessionId: session.id,
  };
}

export interface ResolvedOrRenewed extends ResolvedSession {
  /** Present when an expired-but-valid session was transparently renewed. */
  renewed?: RenewedSession;
}

/**
 * Resolve a session, renewing the access token when it has lapsed but the underlying
 * server session is still valid (not revoked, inside its absolute + idle lifetime,
 * account active, token version current). This is the real production renewal path:
 * activity keeps a session alive without re-entering credentials.
 */
export async function resolveOrRenewSession(token: string | null | undefined): Promise<ResolvedOrRenewed> {
  const strict = await resolveSession(token);
  if (strict.ok) return strict;
  if (strict.code !== "token_expired" || !strict.claims) return strict;

  // The token's signature was valid but it expired — check whether the session row
  // still authorizes access, and reissue if so.
  const claims = strict.claims;
  const raw = verifyToken(token);
  if (raw.code !== "token_expired") return strict;
  const recheck = await checkSessionRow(claims);
  if (!recheck.ok || !recheck.account || !recheck.session) return recheck;

  const renewed = await renewSession(recheck.account, recheck.session);
  return { ok: true, claims: { ...claims, exp: Math.floor(renewed.tokenExpiresAt.getTime() / 1000) }, account: recheck.account, session: recheck.session, renewed };
}

/* ------------------------------------------------------------------ */
/*  Claims + session creation                                          */
/* ------------------------------------------------------------------ */
export function claimsFor(account: AccountRow, sessionId: string): Omit<AuthTokenClaims, "iat" | "exp" | "iss"> {
  return {
    sub: account.id,
    modId: account.modId,
    name: account.displayName,
    discordId: account.discordId ?? "",
    discordUsername: account.discordUsername ?? account.username,
    avatar: account.avatarUrl,
    banner: account.bannerUrl,
    rank: account.rank as Role,
    birthday: account.birthday ?? "",
    sid: sessionId,
    tv: account.tokenVersion,
  };
}

export async function createSession(account: AccountRow, meta: { device: string; location: string; ip: string | null }): Promise<{ token: string; sessionId: string; expiresAt: Date }> {
  const sessionId = randomBytes(12).toString("hex");
  const expiresAt = new Date(Date.now() + APP_CONFIG.auth.sessionTtlHours * 3_600_000);
  await getDb().insert(authSessions).values({
    id: sessionId,
    userId: account.id,
    tokenVersion: account.tokenVersion,
    device: meta.device,
    location: meta.location,
    ip: meta.ip,
    expiresAt,
  });
  const token = signToken(claimsFor(account, sessionId));
  return { token, sessionId, expiresAt };
}

/* ------------------------------------------------------------------ */
/*  Guards                                                             */
/* ------------------------------------------------------------------ */

export type GuardResult = { ok: true } | { ok: false; code: LoginErrorCode; message: string };

/**
 * First-login requirement: while `mustChangePassword` is set, the ONLY authenticated
 * mutation a session may perform is the password change itself. Enforced server-side so
 * the client-side gate is purely presentational.
 */
export function requirePasswordChanged(account: AccountRow): GuardResult {
  if (!account.mustChangePassword) return { ok: true };
  return { ok: false, code: "password_change_required", message: "Set your own password before using this feature." };
}

/** Read-only impersonation: mutations are rejected (UI hiding is not the control). */
export function requireNotImpersonating(impersonatingTargetId: string | null): GuardResult {
  if (!impersonatingTargetId) return { ok: true };
  return { ok: false, code: "impersonation_read_only", message: "This action is blocked in read-only impersonation." };
}

/* ------------------------------------------------------------------ */
/*  Public user payload (shared by session bootstrap + API routes)     */
/* ------------------------------------------------------------------ */
export interface PublicUser {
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
  accountStatus: string;
  mustChangePassword: boolean;
  tokenVersion: number;
  sessionId: string | null;
  sessionExpiresAt: string | null;
  tokenExpiresAt: string | null;
}

export function publicUser(account: AccountRow, extras: { sessionId?: string | null; sessionExpiresAt?: Date | null; tokenExpiresAt?: Date | null } = {}): PublicUser {
  return {
    id: account.id,
    modId: account.modId,
    username: account.username,
    discordUsername: account.discordUsername,
    discordId: account.discordId,
    displayName: account.displayName,
    avatar: account.avatarUrl,
    banner: account.bannerUrl,
    rank: account.rank as Role,
    birthday: account.birthday,
    accountStatus: account.status,
    mustChangePassword: account.mustChangePassword,
    tokenVersion: account.tokenVersion,
    sessionId: extras.sessionId ?? null,
    sessionExpiresAt: extras.sessionExpiresAt?.toISOString() ?? null,
    tokenExpiresAt: extras.tokenExpiresAt?.toISOString() ?? null,
  };
}

/* ------------------------------------------------------------------ */
/*  Audit                                                              */
/* ------------------------------------------------------------------ */
export async function writeAudit(entry: {
  actorId: string | null;
  actorName: string;
  action: string;
  severity?: string;
  summary: string;
  detail?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  targetName?: string | null;
  impersonating?: string | null;
  ip?: string | null;
}): Promise<void> {
  try {
    await getDb().insert(auditLogs).values({
      id: randomBytes(10).toString("hex"),
      actorId: entry.actorId,
      actorName: entry.actorName,
      action: entry.action,
      severity: entry.severity ?? "info",
      summary: entry.summary,
      detail: entry.detail ?? null,
      targetType: entry.targetType ?? null,
      targetId: entry.targetId ?? null,
      targetName: entry.targetName ?? null,
      impersonating: entry.impersonating ?? null,
      ip: entry.ip ?? null,
    });
  } catch {
    /* audit failures must never break a request */
  }
}

export function clientIp(request: Request): string | null {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim();
  return request.headers.get("x-real-ip");
}

export function deviceFromUA(ua: string | null): string {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "Unknown OS";
  return `${browser} · ${os}`;
}

import "server-only";
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { auditLogs, authSessions, staffAccounts } from "@/db/schema";
import { APP_CONFIG } from "@/config/app.config";
import type { AuthTokenClaims, LoginErrorCode, Role } from "@/lib/types";

/* ------------------------------------------------------------------ */
/*  Secrets                                                            */
/* ------------------------------------------------------------------ */
/**
 * In production AUTH_SECRET must be provided (Vercel env var). It is never exposed to the
 * client bundle — this module is server-only.
 */
export function getSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (secret && secret.length >= 32) return secret;
  if (APP_CONFIG.environment === "production") {
    throw new Error("AUTH_SECRET (min 32 chars) must be set in production.");
  }
  return "pridehaven-development-secret-do-not-use-in-production";
}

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
/*  Signed access tokens (HMAC-SHA256, compact JSON payload)           */
/* ------------------------------------------------------------------ */
const b64u = (input: Buffer | string) => Buffer.from(input).toString("base64url");
const unb64u = (input: string) => Buffer.from(input, "base64url").toString("utf8");

export function signToken(claims: Omit<AuthTokenClaims, "iat" | "exp" | "iss">, ttlMinutes = APP_CONFIG.auth.accessTokenTtlMinutes): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: AuthTokenClaims = { ...claims, iat: now, exp: now + ttlMinutes * 60, iss: APP_CONFIG.auth.issuer };
  const body = b64u(JSON.stringify(payload));
  const sig = createHmac("sha256", getSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export interface TokenCheck {
  ok: boolean;
  claims?: AuthTokenClaims;
  code?: LoginErrorCode;
}

export function verifyToken(token: string | undefined | null): TokenCheck {
  if (!token || !token.includes(".")) return { ok: false, code: "invalid_credentials" };
  const [body, sig] = token.split(".");
  if (!body || !sig) return { ok: false, code: "invalid_credentials" };
  const expected = createHmac("sha256", getSecret()).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, code: "invalid_credentials" };
  let claims: AuthTokenClaims;
  try {
    claims = JSON.parse(unb64u(body)) as AuthTokenClaims;
  } catch {
    return { ok: false, code: "invalid_credentials" };
  }
  if (claims.iss !== APP_CONFIG.auth.issuer) return { ok: false, code: "invalid_credentials" };
  if (claims.exp * 1000 < Date.now()) return { ok: false, code: "token_expired", claims };
  return { ok: true, claims };
}

/* ------------------------------------------------------------------ */
/*  Cookies                                                            */
/* ------------------------------------------------------------------ */
export function tokenCookie(value: string | null, maxAgeSeconds?: number): string {
  const name = APP_CONFIG.auth.cookieName;
  if (value === null) return `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
  const secure = APP_CONFIG.environment === "production" ? "; Secure" : "";
  return `${name}=${value}; Path=/; Max-Age=${maxAgeSeconds ?? APP_CONFIG.auth.accessTokenTtlMinutes * 60}; HttpOnly; SameSite=Lax${secure}`;
}

export function readTokenCookie(header: string | null): string | null {
  if (!header) return null;
  const name = `${APP_CONFIG.auth.cookieName}=`;
  const part = header.split(";").map((c) => c.trim()).find((c) => c.startsWith(name));
  return part ? decodeURIComponent(part.slice(name.length)) : null;
}

/* ------------------------------------------------------------------ */
/*  Account lookup & session resolution                                */
/* ------------------------------------------------------------------ */
export type AccountRow = typeof staffAccounts.$inferSelect;

export async function findAccountByIdentifier(identifier: string): Promise<AccountRow | null> {
  const needle = identifier.trim().toLowerCase();
  const rows = await getDb().select().from(staffAccounts);
  return rows.find((r) => r.username.toLowerCase() === needle || (r.email ?? "").toLowerCase() === needle || r.modId.toLowerCase() === needle || r.discordId === identifier.trim()) ?? null;
}

export interface ResolvedSession {
  ok: boolean;
  claims?: AuthTokenClaims;
  account?: AccountRow;
  session?: typeof authSessions.$inferSelect;
  code?: LoginErrorCode;
  message?: string;
}

/**
 * Full server-side authorization check:
 * signature → expiry → account exists → token version current → session not revoked → account active.
 */
export async function resolveSession(token: string | null | undefined): Promise<ResolvedSession> {
  const check = verifyToken(token);
  if (!check.ok || !check.claims) return { ok: false, code: check.code ?? "invalid_credentials", message: "Sign-in required." };
  const claims = check.claims;
  if (claims.exp * 1000 < Date.now()) return { ok: false, code: "token_expired", claims, message: "Your access token expired. Please sign in again." };

  const [account] = await getDb().select().from(staffAccounts).where(eq(staffAccounts.id, claims.sub)).limit(1);
  if (!account) return { ok: false, code: "invalid_credentials", claims, message: "Account not found." };
  if (account.tokenVersion !== claims.tv) return { ok: false, code: "token_version", claims, account, message: "Your session was invalidated by an administrator. Please sign in again." };

  const [session] = await getDb().select().from(authSessions).where(and(eq(authSessions.id, claims.sid), eq(authSessions.userId, account.id))).limit(1);
  if (!session || session.revokedAt) return { ok: false, code: "token_version", claims, account, message: "This session has been revoked." };
  if (session.expiresAt.getTime() < Date.now()) return { ok: false, code: "token_expired", claims, account, message: "Your session expired. Please sign in again." };

  if (account.status === "disabled") return { ok: false, code: "account_disabled", claims, account, message: account.statusReason ?? "This account has been temporarily disabled." };
  if (account.status === "terminated") return { ok: false, code: "account_terminated", claims, account, message: account.statusReason ?? "This account has been terminated." };

  await getDb().update(authSessions).set({ lastActiveAt: new Date() }).where(eq(authSessions.id, session.id));
  return { ok: true, claims, account, session };
}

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

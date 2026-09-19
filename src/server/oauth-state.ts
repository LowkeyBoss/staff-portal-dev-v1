import "server-only";
import { randomBytes } from "node:crypto";
import { APP_CONFIG } from "@/config/app.config";
import { signPayload, verifyPayload } from "./token";

/**
 * Discord OAuth `state` handling (Phase 2).
 *
 * The state is an HMAC-signed payload (`{ nonce, exp, next }`) issued by
 * /api/auth/discord and echoed back through Discord. The callback requires:
 *   - the `state` query parameter to be present,
 *   - the `ph_oauth_state` cookie to be present (it is set HttpOnly when the flow
 *     starts, so a missing cookie means the flow never started here or expired),
 *   - the two to match exactly,
 *   - the signature to verify and the embedded expiry to be in the future.
 *
 * The signed payload also carries the validated post-login destination so the
 * callback never trusts an attacker-controlled redirect target.
 */

export interface OAuthStatePayload {
  /** Random nonce — replaying somebody else's state without their cookie fails. */
  n: string;
  /** Expiry (unix seconds). */
  exp: number;
  /** Validated same-origin return path (already passed through safeReturnPath). */
  next: string;
}

export type OAuthStateResult =
  | { ok: true; next: string }
  | { ok: false; code: "state_missing" | "state_cookie_missing" | "state_invalid" | "state_expired" | "state_mismatch"; message: string };

/** Signs a fresh state value and returns it together with its expiry (for the cookie). */
export function createOAuthState(nextPath: string | null, ttlSeconds = APP_CONFIG.auth.discord.stateTtlSeconds): { state: string; expiresAt: Date } {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload: OAuthStatePayload = { n: randomBytes(16).toString("hex"), exp, next: safeReturnPath(nextPath) };
  return { state: signPayload(payload), expiresAt: new Date(exp * 1000) };
}

/** Full state validation used by the OAuth callback. */
export function verifyOAuthState(stateParam: string | null, cookieValue: string | null): OAuthStateResult {
  if (!stateParam) return { ok: false, code: "state_missing", message: "Sign-in state is missing. Please try again." };
  if (!cookieValue) return { ok: false, code: "state_cookie_missing", message: "Your sign-in state expired or cookies are unavailable. Please try again." };

  const fromUrl = verifyPayload<OAuthStatePayload>(stateParam);
  const fromCookie = verifyPayload<OAuthStatePayload>(cookieValue);
  if (!fromUrl || !fromCookie) return { ok: false, code: "state_invalid", message: "Sign-in state is invalid. Please try again." };
  if (typeof fromUrl.exp !== "number" || typeof fromUrl.n !== "string") return { ok: false, code: "state_invalid", message: "Sign-in state is invalid. Please try again." };
  if (fromUrl.exp * 1000 < Date.now()) return { ok: false, code: "state_expired", message: "Your sign-in attempt expired. Please try again." };
  if (stateParam !== cookieValue || fromUrl.n !== fromCookie.n) return { ok: false, code: "state_mismatch", message: "Sign-in state mismatch. Please try again." };

  return { ok: true, next: safeReturnPath(typeof fromUrl.next === "string" ? fromUrl.next : null) };
}

/**
 * Validates a post-authentication return path. Only same-origin paths are allowed:
 * a single leading slash followed by a relative path. Protocol-relative (`//host`),
 * absolute URLs, backslash tricks and control characters all fall back to /dashboard,
 * so the auth flow can never become an open redirect.
 */
export function safeReturnPath(candidate: string | null | undefined, fallback = "/dashboard"): string {
  if (!candidate) return fallback;
  const trimmed = candidate.trim();
  // Must start with exactly one "/" (rejects "//evil.com" and "\evil").
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) return fallback;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return fallback;
  // Block anything that smuggles an authority in (e.g. "/\evil.com", "/%5C%5Cevil").
  if (/^\/[^/?#]*[:@]/.test(trimmed)) return fallback;
  if (trimmed.length > 2048) return fallback;
  return trimmed;
}

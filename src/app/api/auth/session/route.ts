import { NextResponse } from "next/server";
import { findAccountById, publicUser, readImpersonationTarget, readTokenCookie, resolveOrRenewSession, tokenCookie, writeAudit } from "@/server/auth";
import { renewedCookieMaxAgeSeconds } from "@/server/bootstrap";

export const dynamic = "force-dynamic";

/**
 * GET /api/auth/session
 * Returns the authenticated staff member derived from the signed access token, or 401
 * with a machine-readable code so the client can show the right blocked screen.
 *
 * Phase 2 renewal: when the access token has lapsed but the underlying server session
 * is still valid (not revoked, inside its absolute + idle lifetime, account active,
 * token version current), a fresh token is issued and set as the cookie — activity
 * keeps the session alive without re-entering credentials.
 */
export async function GET(request: Request) {
  const cookieHeader = request.headers.get("cookie");
  const token = readTokenCookie(cookieHeader);
  const resolved = await resolveOrRenewSession(token);

  if (!resolved.ok || !resolved.account || !resolved.session) {
    if (resolved.code === "token_version" && resolved.account) {
      await writeAudit({ actorId: resolved.account.id, actorName: resolved.account.displayName, action: "auth.login_failed", severity: "warning", summary: "Rejected session with outdated token version", detail: resolved.message ?? null });
    }
    return NextResponse.json({ code: resolved.code ?? "invalid_credentials", error: resolved.message ?? "Sign-in required." }, { status: 401 });
  }

  const account = resolved.account;

  // Resolve an active read-only impersonation marker, if present.
  let impersonating = null as ReturnType<typeof publicUser> | null;
  const targetId = readImpersonationTarget(cookieHeader, account.id);
  if (targetId) {
    const target = await findAccountById(targetId);
    if (target && target.status === "active") impersonating = publicUser(target);
  }

  const tokenExpiresAt = resolved.renewed ? resolved.renewed.tokenExpiresAt : resolved.claims ? new Date(resolved.claims.exp * 1000) : null;
  const response = NextResponse.json({
    user: publicUser(account, { sessionId: resolved.session.id, sessionExpiresAt: resolved.session.expiresAt, tokenExpiresAt }),
    impersonating,
  });
  if (resolved.renewed) {
    response.headers.append("Set-Cookie", tokenCookie(resolved.renewed.token, { maxAgeSeconds: renewedCookieMaxAgeSeconds(resolved.renewed) }));
  }
  return response;
}
import { protectedEndpoint } from "@/server/authorization";
import { NextResponse } from "next/server";
import { publicUser, readTokenCookie, renewSession, resolveOrRenewSession, tokenCookie } from "@/server/auth";
import { renewedCookieMaxAgeSeconds } from "@/server/bootstrap";

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/session/renew
 * Explicit session renewal ("Stay signed in"). Requires a session that is still valid
 * under the full server-side policy (revocation, absolute expiry, idle window, account
 * status, token version); issues a fresh access token and reports the new expiries.
 *
 * Renewal is a read of server-side state followed by a reissue — it cannot extend a
 * session beyond its absolute lifetime or revive a revoked one.
 */
export const POST = protectedEndpoint(async (request) => {
  const token = readTokenCookie(request.headers.get("cookie"));
  const resolved = await resolveOrRenewSession(token);

  if (!resolved.ok || !resolved.account || !resolved.session) {
    return NextResponse.json({ code: resolved.code ?? "invalid_credentials", error: resolved.message ?? "Sign-in required." }, { status: 401 });
  }

  // resolveOrRenewSession only reissues when the presented token had lapsed. When it is
  // still current, reissue anyway so the caller always leaves with a full-length token.
  const renewed = resolved.renewed ?? (await renewSession(resolved.account, resolved.session));

  const response = NextResponse.json({
    ok: true,
    user: publicUser(resolved.account, {
      sessionId: resolved.session.id,
      sessionExpiresAt: resolved.session.expiresAt,
      tokenExpiresAt: renewed.tokenExpiresAt,
    }),
    tokenExpiresAt: renewed.tokenExpiresAt.toISOString(),
    sessionExpiresAt: resolved.session.expiresAt.toISOString(),
    tokenVersion: resolved.account.tokenVersion,
  });
  response.headers.append("Set-Cookie", tokenCookie(renewed.token, { maxAgeSeconds: renewedCookieMaxAgeSeconds(renewed) }));
  return response;
});

import { NextResponse } from "next/server";
import { readTokenCookie, resolveSession, writeAudit } from "@/server/auth";

export const dynamic = "force-dynamic";

/**
 * GET /api/auth/session
 * Returns the authenticated staff member derived from the signed access token, or 401
 * with a machine-readable code so the client can show the right blocked screen.
 */
export async function GET(request: Request) {
  const token = readTokenCookie(request.headers.get("cookie"));
  const resolved = await resolveSession(token);

  if (!resolved.ok || !resolved.account) {
    if (resolved.code === "token_version" && resolved.account) {
      await writeAudit({ actorId: resolved.account.id, actorName: resolved.account.displayName, action: "auth.login_failed", severity: "warning", summary: "Rejected session with outdated token version", detail: resolved.message ?? null });
    }
    return NextResponse.json({ code: resolved.code ?? "invalid_credentials", error: resolved.message ?? "Sign-in required." }, { status: 401 });
  }

  const a = resolved.account;
  return NextResponse.json({
    user: {
      id: a.id,
      modId: a.modId,
      username: a.username,
      discordUsername: a.discordUsername,
      discordId: a.discordId,
      displayName: a.displayName,
      avatar: a.avatarUrl,
      banner: a.bannerUrl,
      rank: a.rank,
      birthday: a.birthday,
      mustChangePassword: a.mustChangePassword,
      tokenVersion: a.tokenVersion,
      sessionId: resolved.session?.id ?? null,
      sessionExpiresAt: resolved.session?.expiresAt.toISOString() ?? null,
      tokenExpiresAt: resolved.claims ? new Date(resolved.claims.exp * 1000).toISOString() : null,
    },
  });
}

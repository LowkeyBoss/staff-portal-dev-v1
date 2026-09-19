import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { authSessions } from "@/db/schema";
import { clearImpersonationCookie, readImpersonationTarget, readTokenCookie, tokenCookie, verifyToken, writeAudit } from "@/server/auth";

export const dynamic = "force-dynamic";

/** POST /api/auth/logout — revokes the current session row and clears auth + impersonation cookies. */
export async function POST(request: Request) {
  const cookieHeader = request.headers.get("cookie");
  const token = readTokenCookie(cookieHeader);
  const check = verifyToken(token);
  if (check.ok && check.claims) {
    const impersonating = readImpersonationTarget(cookieHeader, check.claims.sub);
    await getDb().update(authSessions).set({ revokedAt: new Date() }).where(eq(authSessions.id, check.claims.sid));
    await writeAudit({ actorId: check.claims.sub, actorName: check.claims.name, action: "auth.logout", severity: "info", summary: "Signed out", targetType: "session", targetId: check.claims.sid, impersonating });
  }
  const response = NextResponse.json({ ok: true });
  response.headers.append("Set-Cookie", tokenCookie(null));
  response.headers.append("Set-Cookie", clearImpersonationCookie());
  return response;
}

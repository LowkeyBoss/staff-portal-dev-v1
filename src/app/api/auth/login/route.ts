import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { authSessions } from "@/db/schema";
import { APP_CONFIG } from "@/config/app.config";
import { clientIp, createSession, deviceFromUA, findAccountByIdentifier, tokenCookie, verifyPassword, writeAudit } from "@/server/auth";

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/login
 * Body: { identifier, password, remember }
 *
 * Production sign-in. Verifies credentials against the database, then enforces:
 * account status (active/disabled/terminated) → issues a signed, expiring access token
 * bound to a server-side session row.
 */
export async function POST(request: Request) {
  if (APP_CONFIG.environment !== "production") {
    return NextResponse.json({ error: "Password sign-in is handled by the demo service in this environment." }, { status: 400 });
  }
  let body: { identifier?: string; password?: string; remember?: boolean };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ code: "invalid_credentials", error: "Malformed request." }, { status: 400 });
  }

  const identifier = (body.identifier ?? "").trim();
  const password = body.password ?? "";
  if (!identifier || !password) {
    return NextResponse.json({ code: "invalid_credentials", error: "Enter your username and password." }, { status: 400 });
  }

  const ip = clientIp(request);
  const device = deviceFromUA(request.headers.get("user-agent"));
  const account = await findAccountByIdentifier(identifier);

  // Always run a hash comparison to avoid user enumeration timing differences.
  const passwordOk = verifyPassword(password, account?.passwordHash ?? "scrypt$00$00");
  if (!account || !passwordOk) {
    await writeAudit({ actorId: account?.id ?? null, actorName: account?.displayName ?? identifier, action: "auth.login_failed", severity: "warning", summary: "Failed sign-in attempt", detail: account ? "Incorrect password" : "Unknown identifier", ip });
    return NextResponse.json({ code: "invalid_credentials", error: "Incorrect username or password." }, { status: 401 });
  }

  if (account.status !== "active") {
    await writeAudit({ actorId: account.id, actorName: account.displayName, action: "auth.login_failed", severity: account.status === "terminated" ? "critical" : "warning", summary: `Sign-in blocked — account ${account.status}`, detail: account.statusReason, ip });
    return NextResponse.json(
      {
        code: account.status === "terminated" ? "account_terminated" : "account_disabled",
        error: account.status === "terminated" ? "Your staff account has been terminated." : "Your account has been temporarily disabled.",
        reason: account.statusReason,
        since: account.statusSince,
      },
      { status: 403 },
    );
  }

  // Retire stale sessions for this account.
  await getDb().delete(authSessions).where(eq(authSessions.userId, account.id));
  const { token, sessionId } = await createSession(account, { device, location: account.birthday ? "—" : "—", ip });
  await writeAudit({ actorId: account.id, actorName: account.displayName, action: "auth.login", severity: "info", summary: "Signed in with username and password", detail: `Token v${account.tokenVersion} · session ${sessionId}`, targetType: "session", targetId: sessionId, ip });

  const response = NextResponse.json({
    user: {
      id: account.id,
      modId: account.modId,
      username: account.username,
      discordUsername: account.discordUsername,
      discordId: account.discordId,
      displayName: account.displayName,
      avatar: account.avatarUrl,
      banner: account.bannerUrl,
      rank: account.rank,
      birthday: account.birthday,
      mustChangePassword: account.mustChangePassword,
      tokenVersion: account.tokenVersion,
      sessionId,
    },
    expiresAt: new Date(Date.now() + APP_CONFIG.auth.accessTokenTtlMinutes * 60_000).toISOString(),
  });
  response.headers.append("Set-Cookie", tokenCookie(token));
  return response;
}

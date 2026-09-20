import { protectedEndpoint } from "@/server/authorization";
import { redactIpText } from "@/server/ip-privacy";
import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/config/app.config";
import { clientIp, createSession, deviceFromUA, findAccountByIdentifier, publicUser, tokenCookie, verifyPassword, writeAudit } from "@/server/auth";
import { consumeRateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/login
 * Body: { identifier, password, remember }
 *
 * Production sign-in. Verifies credentials against the database, then enforces:
 * account status (active/disabled/terminated) → issues a signed, expiring access token
 * bound to a server-side session row.
 *
 * Phase 2: per-identifier + per-IP rate limiting, consistent session metadata, and
 * real remember-me semantics (persistent cookie for the session lifetime vs a
 * browser-session cookie). Existing sessions are NOT wiped: concurrent sessions are
 * supported and individually revocable via /api/auth/sessions.
 */
export const POST = protectedEndpoint(async (request) => {
  if (APP_CONFIG.environment !== "production") {
    return NextResponse.json({ error: "Password sign-in is handled by the demo service in this environment." }, { status: 400 });
  }
  let body: { identifier?: string; password?: string; remember?: boolean };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ code: "invalid_credentials", error: "Malformed request." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.identifier !== "string" || typeof body.password !== "string" || (body.remember !== undefined && typeof body.remember !== "boolean")) {
    return NextResponse.json({ code: "invalid_credentials", error: "Enter your username and password." }, { status: 400 });
  }
  const identifier = body.identifier.trim();
  const password = body.password ?? "";
  const remember = body.remember !== false;
  if (!identifier || !password) {
    return NextResponse.json({ code: "invalid_credentials", error: "Enter your username and password." }, { status: 400 });
  }
  if (identifier.length > 320 || password.length > 1024) {
    return NextResponse.json({ code: "invalid_credentials", error: "Enter your username and password." }, { status: 400 });
  }

  const ip = clientIp(request);
  const device = deviceFromUA(request.headers.get("user-agent"));

  // Rate limiting: tight per-account, broader per-IP (per function instance; see DEPLOYMENT.md).
  const idKey = `login:id:${identifier.toLowerCase()}`;
  const ipKey = ip ? `login:ip:${ip}` : null;
  const idCheck = consumeRateLimit(idKey, 5, 10 * 60_000);
  const ipCheck = ipKey ? consumeRateLimit(ipKey, 30, 10 * 60_000) : { ok: true, retryAfterSeconds: 0, remaining: 0 };
  if (!idCheck.ok || !ipCheck.ok) {
    const retryAfter = Math.max(idCheck.retryAfterSeconds, ipCheck.retryAfterSeconds);
    return NextResponse.json(
      { code: "rate_limited", error: "Too many sign-in attempts. Try again shortly." },
      { status: 429, headers: { "Retry-After": String(retryAfter) } },
    );
  }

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
        reason: account.statusReason ? redactIpText(account.statusReason) : null,
        since: account.statusSince,
      },
      { status: 403 },
    );
  }

  const session = await createSession(account, { device, location: "Unknown", ip });
  await writeAudit({ actorId: account.id, actorName: account.displayName, action: "auth.login", severity: "info", summary: "Signed in with username and password", detail: `Token v${account.tokenVersion} · session ${session.sessionId}${remember ? "" : " · browser session"}`, targetType: "session", targetId: session.sessionId, ip });

  const response = NextResponse.json({
    user: publicUser(account, {
      sessionId: session.sessionId,
      sessionExpiresAt: session.expiresAt,
      tokenExpiresAt: new Date(Date.now() + APP_CONFIG.auth.accessTokenTtlMinutes * 60_000),
    }),
    expiresAt: new Date(Date.now() + APP_CONFIG.auth.accessTokenTtlMinutes * 60_000).toISOString(),
  });
  response.headers.append("Set-Cookie", tokenCookie(session.token, { remember }));
  return response;
});

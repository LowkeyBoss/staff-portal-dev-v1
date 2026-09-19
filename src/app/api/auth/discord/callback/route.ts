import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { staffAccounts } from "@/db/schema";
import { APP_CONFIG } from "@/config/app.config";
import { clientIp, createSession, deviceFromUA, readCookie, tokenCookie, writeAudit } from "@/server/auth";
import { verifyOAuthState } from "@/server/oauth-state";

export const dynamic = "force-dynamic";

interface DiscordUser {
  id: string;
  username: string;
  global_name: string | null;
  email?: string | null;
  avatar?: string | null;
}

/**
 * GET /api/auth/discord/callback — exchanges the OAuth code, matches the Discord account
 * to a staff account, enforces account status, and issues a signed access token.
 *
 * Phase 2 state validation: the `state` parameter must be present, match the HttpOnly
 * cookie issued at flow start, verify its HMAC signature, and be unexpired — anything
 * else is rejected before any Discord exchange happens. The post-login destination comes
 * from the signed state payload and is re-validated, preventing open redirects.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = url.origin;
  const stateCookieName = APP_CONFIG.auth.oauthStateCookieName;
  const clearStateCookie = `${stateCookieName}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
  /** Every terminal response consumes the one-time state cookie. */
  const done = (res: NextResponse): NextResponse => {
    res.headers.append("Set-Cookie", clearStateCookie);
    return res;
  };
  const fail = (message: string) => done(NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(message)}`));

  if (APP_CONFIG.environment !== "production") return fail("Discord sign-in is unavailable in this environment.");
  const clientId = process.env.DISCORD_CLIENT_ID;
  const clientSecret = process.env.DISCORD_CLIENT_SECRET;
  if (!clientId || !clientSecret) return fail("Discord sign-in is not configured on this deployment.");

  // --- State validation (before any external call) ---
  const code = url.searchParams.get("code");
  const stateParam = url.searchParams.get("state");
  const cookieState = readCookie(request.headers.get("cookie"), stateCookieName);
  const stateCheck = verifyOAuthState(stateParam, cookieState);
  if (!stateCheck.ok) {
    await writeAudit({ actorId: null, actorName: "discord-oauth", action: "auth.login_failed", severity: "warning", summary: `OAuth state rejected (${stateCheck.code})`, detail: stateCheck.message, ip: clientIp(request) });
    return fail(stateCheck.message);
  }
  if (!code) return fail("Discord did not return an authorization code. Please try again.");

  let token: string;
  try {
    const res = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: "authorization_code", code, redirect_uri: `${origin}${APP_CONFIG.auth.discord.redirectPath}` }),
    });
    if (!res.ok) return fail("Discord rejected the sign-in attempt.");
    token = ((await res.json()) as { access_token: string }).access_token;
  } catch {
    return fail("Could not reach Discord. Please try again.");
  }

  let discordUser: DiscordUser;
  try {
    const res = await fetch("https://discord.com/api/users/@me", { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return fail("Could not read your Discord profile.");
    discordUser = (await res.json()) as DiscordUser;
  } catch {
    return fail("Could not reach Discord. Please try again.");
  }

  const [account] = await getDb().select().from(staffAccounts).where(eq(staffAccounts.discordId, discordUser.id)).limit(1);
  const ip = clientIp(request);
  const device = deviceFromUA(request.headers.get("user-agent"));

  if (!account) {
    await writeAudit({ actorId: null, actorName: discordUser.username, action: "auth.login_failed", severity: "warning", summary: "Discord sign-in rejected — no linked staff account", detail: discordUser.id, ip });
    return fail("This Discord account isn't linked to a staff member. Ask an administrator to add you.");
  }
  if (account.status !== "active") {
    await writeAudit({ actorId: account.id, actorName: account.displayName, action: "auth.login_failed", severity: account.status === "terminated" ? "critical" : "warning", summary: `Discord sign-in blocked — account ${account.status}`, detail: account.statusReason, ip });
    return fail(account.status === "terminated" ? "Your staff account has been terminated." : "Your account has been temporarily disabled. Ask administration in Discord for details.");
  }

  const session = await createSession(account, { device, location: "Discord OAuth", ip });
  await writeAudit({ actorId: account.id, actorName: account.displayName, action: "auth.login", severity: "info", summary: "Signed in with Discord", detail: `Token v${account.tokenVersion} · session ${session.sessionId}`, targetType: "session", targetId: session.sessionId, ip });

  const response = NextResponse.redirect(`${origin}${stateCheck.next}`);
  response.headers.append("Set-Cookie", tokenCookie(session.token, { remember: true }));
  return done(response);
}

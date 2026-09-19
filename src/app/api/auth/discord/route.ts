import { NextResponse } from "next/server";
import { APP_CONFIG } from "@/config/app.config";
import { createOAuthState, safeReturnPath } from "@/server/oauth-state";

export const dynamic = "force-dynamic";

/**
 * GET /api/auth/discord — begins the Discord OAuth2 authorization-code flow.
 * Requires DISCORD_CLIENT_ID (and DISCORD_CLIENT_SECRET for the callback) in production.
 *
 * Phase 2: issues an HMAC-signed, expiring `state` stored in an HttpOnly cookie and
 * echoed through Discord. The callback rejects missing/invalid/expired/mismatched state.
 * An optional `?next=` (same-origin paths only — see safeReturnPath) is carried inside
 * the signed state so the post-login destination can't be tampered with.
 */
export async function GET(request: Request) {
  const clientId = process.env.DISCORD_CLIENT_ID;
  if (APP_CONFIG.environment !== "production" || !clientId) {
    return NextResponse.json({ error: "Discord sign-in is unavailable in this environment. Set DISCORD_CLIENT_ID and deploy with NEXT_PUBLIC_APP_ENV=production." }, { status: 503 });
  }
  const origin = new URL(request.url).origin;
  const next = safeReturnPath(new URL(request.url).searchParams.get("next"));
  const { state, expiresAt } = createOAuthState(next);

  const url = new URL("https://discord.com/oauth2/authorize");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", `${origin}${APP_CONFIG.auth.discord.redirectPath}`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", APP_CONFIG.auth.discord.scope);
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "consent");

  const response = NextResponse.redirect(url.toString());
  const secure = APP_CONFIG.environment === "production" ? "; Secure" : "";
  response.headers.append(
    "Set-Cookie",
    `${APP_CONFIG.auth.oauthStateCookieName}=${state}; Path=/; Max-Age=${Math.max(60, Math.round((expiresAt.getTime() - Date.now()) / 1000))}; HttpOnly; SameSite=Lax${secure}`,
  );
  return response;
}

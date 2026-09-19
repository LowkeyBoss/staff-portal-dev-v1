import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { APP_CONFIG } from "@/config/app.config";

export const dynamic = "force-dynamic";

/**
 * GET /api/auth/discord — begins the Discord OAuth2 authorization-code flow.
 * Requires DISCORD_CLIENT_ID (and DISCORD_CLIENT_SECRET for the callback) in production.
 */
export async function GET(request: Request) {
  const clientId = process.env.DISCORD_CLIENT_ID;
  if (APP_CONFIG.environment !== "production" || !clientId) {
    return NextResponse.json({ error: "Discord sign-in is unavailable in this environment. Set DISCORD_CLIENT_ID and deploy with NEXT_PUBLIC_APP_ENV=production." }, { status: 503 });
  }
  const origin = new URL(request.url).origin;
  const state = randomBytes(16).toString("hex");
  const url = new URL("https://discord.com/oauth2/authorize");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", `${origin}${APP_CONFIG.auth.discord.redirectPath}`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", APP_CONFIG.auth.discord.scope);
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "consent");
  const response = NextResponse.redirect(url.toString());
  response.headers.append("Set-Cookie", `ph_oauth_state=${state}; Path=/; Max-Age=600; HttpOnly; SameSite=Lax${APP_CONFIG.environment === "production" ? "; Secure" : ""}`);
  return response;
}

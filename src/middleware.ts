import { NextResponse, type NextRequest } from "next/server";
import { APP_CONFIG } from "@/config/app.config";

/**
 * Edge guard for production deployments.
 *
 * Middleware cannot verify the HMAC signature (node:crypto is unavailable on the edge),
 * so it enforces the first line of defence: no token cookie → no dashboard. The signed
 * token, its expiry, its version, the idle window and the account status are then
 * validated server-side by the (portal) layout and /api/auth/session, and the client
 * redirects on any 401.
 *
 * The cookie name comes from APP_CONFIG.auth.cookieName — the SAME source the server
 * auth code uses (Phase 2 resolved the Phase 1 middleware/env-var mismatch).
 *
 * The original path + query is forwarded via `x-ph-path` so the protected layout can
 * preserve the full deep link (including query string) in its `?next=` redirect.
 *
 * In demo/beta this is a no-op so the mock service layer controls access.
 */
export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (APP_CONFIG.environment !== "production") return NextResponse.next();

  const token = request.cookies.get(APP_CONFIG.auth.cookieName)?.value;
  if (token) {
    const headers = new Headers(request.headers);
    headers.set("x-ph-path", pathname + search);
    return NextResponse.next({ request: { headers } });
  }

  // The portal home IS the login page. No `next` parameter: sign-in always
  // lands on the dashboard, so there is no open-redirect surface here.
  const login = request.nextUrl.clone();
  login.pathname = "/";
  login.search = "";
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/dashboard/:path*"],
};

import { NextResponse, type NextRequest } from "next/server";

const COOKIE = process.env.PH_TOKEN_COOKIE ?? "ph_token";
const IS_PRODUCTION = process.env.NEXT_PUBLIC_APP_ENV === "production";

/**
 * Edge guard for production deployments.
 *
 * Middleware cannot verify the HMAC signature (node:crypto is unavailable on the edge),
 * so it enforces the first line of defence: no token cookie → no dashboard. The signed
 * token, its expiry, its version and the account status are then validated server-side by
 * /api/auth/session, and the client redirects on any 401.
 *
 * In demo/beta this is a no-op so the mock service layer controls access.
 */
export function middleware(request: NextRequest) {
  if (!IS_PRODUCTION) return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  const token = request.cookies.get(COOKIE)?.value;
  if (token) return NextResponse.next();

  const login = request.nextUrl.clone();
  login.pathname = "/login";
  login.search = `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/dashboard/:path*"],
};

import { NextResponse, type NextRequest } from "next/server";
import { IS_PRODUCTION } from "@/config/app.config";

/**
 * The browser authenticates directly with the separately deployed Pride Haven
 * API. Local API route handlers in this repository are legacy development code;
 * production must never fall back to their separate database/auth implementation.
 * Every protected operation is authorized by the external API. The client shell
 * validates the external session before it renders the dashboard UI.
 */
export function middleware(request: NextRequest) {
  if (!IS_PRODUCTION) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith("/api/")) {
    // Only the canonical production frontend proxies credentials. Never accept
    // an upstream URL, host, or protocol from the request or a query parameter.
    if (process.env.VERCEL_ENV === "production" && request.nextUrl.origin === "https://staff-portal-dev-v1.vercel.app") {
      const upstream = new URL("https://pride-portal-backend-v1-eta.vercel.app");
      upstream.pathname = request.nextUrl.pathname;
      upstream.search = request.nextUrl.search;
      return NextResponse.rewrite(upstream, { headers: { "Cache-Control": "private, no-store" } });
    }
    return NextResponse.json(
      { code: "external_api_only", error: "Use the configured Pride Haven production API." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/api/:path*", "/dashboard/:path*"],
};

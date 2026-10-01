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

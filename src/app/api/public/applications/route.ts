import { NextResponse } from "next/server";
import { AccessError, jsonObject } from "@/server/authorization";
import { getPublicApplicationState, submitPublicApplication } from "@/server/applications-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function approvedOrigin(request: Request): string | null {
  const origin = request.headers.get("origin");
  if (!origin) return null;
  const url = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host") || url.host;
  const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwardedProtocol === "https" || forwardedProtocol === "http" ? forwardedProtocol : url.protocol.slice(0, -1);
  const sameOrigin = `${protocol}://${host}`;
  const allowlist = new Set((process.env.PUBLIC_APPLICATION_ORIGINS ?? "").split(",").map((value) => value.trim()).filter(Boolean));
  return origin === sameOrigin || allowlist.has(origin) ? origin : "";
}

function addCors(response: Response, origin: string | null): Response {
  response.headers.set("Cache-Control", "no-store");
  if (origin) {
    response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Vary", "Origin");
  }
  return response;
}

function safeError(error: unknown) {
  if (error instanceof AccessError) {
    const response = NextResponse.json({ code: error.code, error: error.message }, { status: error.status });
    if (error.status === 429 && error.retryAfterSeconds) response.headers.set("Retry-After", String(error.retryAfterSeconds));
    return response;
  }
  return NextResponse.json({ code: "server_error", error: "This operation is temporarily unavailable." }, { status: 503 });
}

export async function OPTIONS(request: Request) {
  const origin = approvedOrigin(request);
  if (origin === "") return new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });
  const response = new Response(null, { status: 204, headers: {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "600",
    "Cache-Control": "no-store",
  } });
  return addCors(response, origin);
}

/** Public contract for the separate Pride Haven website; it returns current backend state only. */
export async function GET(request: Request) {
  const origin = approvedOrigin(request);
  if (origin === "") return addCors(NextResponse.json({ code: "forbidden", error: "Origin not allowed." }, { status: 403 }), null);
  try {
    return addCors(NextResponse.json(await getPublicApplicationState()), origin);
  } catch (error) {
    return addCors(safeError(error), origin);
  }
}

/** Public submission endpoint. No session cookie or client-supplied applicant identity is trusted. */
export async function POST(request: Request) {
  const origin = approvedOrigin(request);
  if (origin === "") return addCors(NextResponse.json({ code: "forbidden", error: "Origin not allowed." }, { status: 403 }), null);
  try {
    const body = await jsonObject(request, 128_000);
    return addCors(NextResponse.json({ ok: true, ...(await submitPublicApplication(request, body)) }), origin);
  } catch (error) {
    return addCors(safeError(error), origin);
  }
}

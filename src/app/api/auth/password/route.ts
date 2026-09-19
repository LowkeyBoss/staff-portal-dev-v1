import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { staffAccounts } from "@/db/schema";
import { clientIp, hashPassword, readImpersonationTarget, readTokenCookie, resolveSession, verifyPassword, writeAudit } from "@/server/auth";
import { consumeRateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/password — change your own password (requires a valid session).
 *
 * This is the ONLY mutation allowed while `mustChangePassword` is set (first-login
 * requirement), and it is blocked entirely while impersonating (read-only mode).
 */
export async function POST(request: Request) {
  const cookieHeader = request.headers.get("cookie");
  const resolved = await resolveSession(readTokenCookie(cookieHeader));
  if (!resolved.ok || !resolved.account) return NextResponse.json({ code: resolved.code ?? "invalid_credentials", error: resolved.message ?? "Sign-in required." }, { status: 401 });
  if (readImpersonationTarget(cookieHeader, resolved.account.id)) {
    return NextResponse.json({ code: "impersonation_read_only", error: "Password changes are blocked in read-only impersonation." }, { status: 403 });
  }

  const ip = clientIp(request);
  const limit = consumeRateLimit(`password:${resolved.account.id}`, 8, 60 * 60_000);
  if (!limit.ok) {
    return NextResponse.json({ code: "rate_limited", error: "Too many password changes. Try again later." }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });
  }

  const { current, next } = (await request.json().catch(() => ({}))) as { current?: string; next?: string };
  if (!current || !next) return NextResponse.json({ error: "Enter your current and new password." }, { status: 400 });
  if (typeof current !== "string" || typeof next !== "string" || next.length > 1024) return NextResponse.json({ error: "Enter your current and new password." }, { status: 400 });
  if (!verifyPassword(current, resolved.account.passwordHash)) return NextResponse.json({ error: "Your current password is incorrect." }, { status: 400 });
  if (next.length < 10) return NextResponse.json({ error: "New password must be at least 10 characters." }, { status: 400 });
  if (!/[0-9]/.test(next) || !/[A-Za-z]/.test(next)) return NextResponse.json({ error: "Use a mix of letters and numbers." }, { status: 400 });

  await getDb().update(staffAccounts).set({ passwordHash: hashPassword(next), mustChangePassword: false, updatedAt: new Date() }).where(eq(staffAccounts.id, resolved.account.id));
  await writeAudit({ actorId: resolved.account.id, actorName: resolved.account.displayName, action: "auth.password_changed", severity: "notice", summary: "Password changed", ip });
  return NextResponse.json({ ok: true });
}

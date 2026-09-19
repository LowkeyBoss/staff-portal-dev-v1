import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { staffAccounts } from "@/db/schema";
import { hashPassword, readTokenCookie, resolveSession, verifyPassword, writeAudit } from "@/server/auth";

export const dynamic = "force-dynamic";

/** POST /api/auth/password — change your own password (requires a valid session). */
export async function POST(request: Request) {
  const resolved = await resolveSession(readTokenCookie(request.headers.get("cookie")));
  if (!resolved.ok || !resolved.account) return NextResponse.json({ error: resolved.message ?? "Sign-in required." }, { status: 401 });

  const { current, next } = (await request.json().catch(() => ({}))) as { current?: string; next?: string };
  if (!current || !next) return NextResponse.json({ error: "Enter your current and new password." }, { status: 400 });
  if (!verifyPassword(current, resolved.account.passwordHash)) return NextResponse.json({ error: "Your current password is incorrect." }, { status: 400 });
  if (next.length < 10) return NextResponse.json({ error: "New password must be at least 10 characters." }, { status: 400 });
  if (!/[0-9]/.test(next) || !/[A-Za-z]/.test(next)) return NextResponse.json({ error: "Use a mix of letters and numbers." }, { status: 400 });

  await getDb().update(staffAccounts).set({ passwordHash: hashPassword(next), mustChangePassword: false, updatedAt: new Date() }).where(eq(staffAccounts.id, resolved.account.id));
  await writeAudit({ actorId: resolved.account.id, actorName: resolved.account.displayName, action: "auth.password_changed", severity: "notice", summary: "Password changed" });
  return NextResponse.json({ ok: true });
}

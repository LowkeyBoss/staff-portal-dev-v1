import { NextResponse } from "next/server";
import { roleRank, ROLE_PERMISSIONS } from "@/lib/permissions";
import type { Role } from "@/lib/types";
import { clearImpersonationCookie, clientIp, findAccountById, impersonationCookie, publicUser, readImpersonationTarget, readTokenCookie, requirePasswordChanged, resolveSession, writeAudit } from "@/server/auth";

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/impersonation — begin read-only impersonation of another staff member.
 * Body: { staffId }
 *
 * Server-authoritative rules (Phase 2):
 *  - requires the rank-based `view:impersonation` permission (role defaults only —
 *    client-side overrides are never trusted);
 *  - the target is loaded from the database; must exist and be active;
 *  - the target must be strictly below the actor's rank — impersonation can never be a
 *    privilege-escalation path to an equal or higher rank's view;
 *  - no nesting (impersonating while impersonating is rejected);
 *  - the marker is a signed HttpOnly cookie bound to the actor, so the impersonated
 *    identity cannot be forged or transferred client-side.
 */
export async function POST(request: Request) {
  const cookieHeader = request.headers.get("cookie");
  const resolved = await resolveSession(readTokenCookie(cookieHeader));
  if (!resolved.ok || !resolved.account) return NextResponse.json({ code: resolved.code ?? "invalid_credentials", error: resolved.message ?? "Sign-in required." }, { status: 401 });

  const actor = resolved.account;
  if (readImpersonationTarget(cookieHeader, actor.id)) {
    return NextResponse.json({ code: "impersonation_read_only", error: "Stop the current impersonation first." }, { status: 409 });
  }
  const readyGuard = requirePasswordChanged(actor);
  if (!readyGuard.ok) return NextResponse.json({ code: readyGuard.code, error: readyGuard.message }, { status: 403 });
  if (!(ROLE_PERMISSIONS[actor.rank as Role] ?? new Set()).has("view:impersonation")) {
    return NextResponse.json({ code: "forbidden", error: "Your rank can't impersonate staff." }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as { staffId?: string };
  if (!body.staffId || typeof body.staffId !== "string") return NextResponse.json({ error: "Provide a staffId." }, { status: 400 });
  if (body.staffId === actor.id) return NextResponse.json({ error: "You're already signed in as yourself." }, { status: 400 });

  const target = await findAccountById(body.staffId);
  if (!target) return NextResponse.json({ error: "Staff member not found." }, { status: 404 });
  if (target.status !== "active") return NextResponse.json({ error: "This account isn't active and can't be impersonated." }, { status: 403 });
  if (roleRank(target.rank as Role) >= roleRank(actor.rank as Role)) {
    return NextResponse.json({ code: "forbidden", error: "You can only impersonate staff below your own rank." }, { status: 403 });
  }

  await writeAudit({
    actorId: actor.id,
    actorName: actor.displayName,
    action: "auth.impersonate",
    severity: "critical",
    summary: `Started read-only impersonation of ${target.displayName}`,
    targetType: "staff",
    targetId: target.id,
    targetName: target.displayName,
    ip: clientIp(request),
  });

  const response = NextResponse.json({ ok: true, impersonating: publicUser(target) });
  response.headers.append("Set-Cookie", impersonationCookie(target.id, actor.id));
  return response;
}

/** DELETE /api/auth/impersonation — end impersonation and return to the actor's own view. */
export async function DELETE(request: Request) {
  const cookieHeader = request.headers.get("cookie");
  const resolved = await resolveSession(readTokenCookie(cookieHeader));
  if (!resolved.ok || !resolved.account) return NextResponse.json({ code: resolved.code ?? "invalid_credentials", error: resolved.message ?? "Sign-in required." }, { status: 401 });

  const actor = resolved.account;
  const targetId = readImpersonationTarget(cookieHeader, actor.id);
  if (!targetId) return NextResponse.json({ ok: true, alreadyStopped: true });

  const target = await findAccountById(targetId);
  await writeAudit({
    actorId: actor.id,
    actorName: actor.displayName,
    action: "auth.impersonate_end",
    severity: "notice",
    summary: `Ended impersonation of ${target?.displayName ?? targetId}`,
    targetType: "staff",
    targetId,
    targetName: target?.displayName ?? null,
    ip: clientIp(request),
  });

  const response = NextResponse.json({ ok: true });
  response.headers.append("Set-Cookie", clearImpersonationCookie());
  return response;
}

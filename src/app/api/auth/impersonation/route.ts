import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { roleRank, isRole } from "@/lib/permissions";
import { authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { clearImpersonationCookie, clientIp, findAccountById, impersonationCookie, publicUser, readImpersonationContext, readImpersonationContextUnbound, readTokenCookie, resolveSession, writeAudit, type ImpersonationMode } from "@/server/auth";

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/impersonation — begin impersonation of another staff member.
 * Body: { staffId, mode?: "read_only" | "master" }
 *
 * Server-authoritative rules:
 *  - normal (read_only): requires current `view:impersonation` permission from DB-backed global policy;
 *  - master: requires `view:master_impersonation` (extremely sensitive, Owner by default);
 *  - the target is loaded from the database; must exist and be active;
 *  - the target must be strictly below the actor's rank — impersonation can never be a
 *    privilege-escalation path to an equal or higher rank's view;
 *  - no nesting (impersonating while impersonating is rejected);
 *  - the marker is a signed HttpOnly cookie bound to the actor, with mode and unique impersonationId,
 *    so the impersonated identity cannot be forged or transferred client-side.
 *  - master mode is fully audited with session/request identifiers and mode.
 */
export const POST = protectedEndpoint(async (request) => {
  const body = await jsonObject(request);
  const requestedMode = body.mode === "master" ? "master" : "read_only";
  const mode: ImpersonationMode = requestedMode;

  // Authorize based on mode: master requires master permission, read_only requires normal.
  const requiredPerm = mode === "master" ? "view:master_impersonation" : "view:impersonation";
  const auth = await authorize(request, requiredPerm, { mutation: true });
  const actor = auth.actor;

  if (auth.impersonating) {
    return NextResponse.json({ code: "forbidden", error: "You are already impersonating another account. End the current session first." }, { status: 400 });
  }

  if (!body.staffId || typeof body.staffId !== "string") return NextResponse.json({ error: "Provide a staffId." }, { status: 400 });
  if (body.staffId === actor.id) return NextResponse.json({ error: "You\'re already signed in as yourself." }, { status: 400 });

  const target = await findAccountById(body.staffId);
  if (!target) return NextResponse.json({ error: "Staff member not found." }, { status: 404 });
  if (target.status !== "active") return NextResponse.json({ error: "This account isn\'t active and can\'t be impersonated." }, { status: 403 });
  if (!isRole(target.rank) || !isRole(actor.rank) || roleRank(target.rank) >= roleRank(actor.rank)) {
    return NextResponse.json({ code: "forbidden", error: "You can only impersonate staff below your own rank." }, { status: 403 });
  }

  // Owner protection: Owner cannot be impersonated (rank ceiling already ensures this, but double-check)
  if (target.rank === "owner" && actor.rank !== "owner") {
    return NextResponse.json({ code: "forbidden", error: "Owner accounts cannot be impersonated." }, { status: 403 });
  }

  const impersonationId = `${Date.now().toString(36)}-${randomBytes(6).toString("hex")}`;
  const now = new Date();

  await writeAudit({
    actorId: actor.id,
    actorName: actor.displayName,
    action: "auth.impersonate",
    severity: "critical",
    summary: mode === "master" ? `Started MASTER impersonation of ${target.displayName}` : `Started read-only impersonation of ${target.displayName}`,
    detail: JSON.stringify({
      mode,
      impersonationId,
      targetId: target.id,
      targetName: target.displayName,
      actorSessionId: auth.session?.id ?? null,
      startedAt: now.toISOString(),
    }),
    targetType: "staff",
    targetId: target.id,
    targetName: target.displayName,
    impersonating: target.id,
    ip: clientIp(request),
  });

  const projected = publicUser(target);
  // For normal read-only, hide sensitive until permission refresh supplies filtered view.
  // For master, show full (projection will be full after refresh, but we can show limited here to avoid leaking before refresh? Master is full access, so we can show).
  if (mode === "read_only") {
    projected.discordId = null; projected.discordUsername = null; projected.birthday = null;
  }

  const response = NextResponse.json({ ok: true, impersonating: projected, mode, impersonationId });
  response.headers.append("Set-Cookie", impersonationCookie(target.id, actor.id, mode, impersonationId));
  return response;
});

/** DELETE /api/auth/impersonation — end impersonation and return to the actor's own view. */
export const DELETE = protectedEndpoint(async (request) => {
  const cookieHeader = request.headers.get("cookie");
  const resolved = await resolveSession(readTokenCookie(cookieHeader));
  if (!resolved.ok || !resolved.account) return NextResponse.json({ code: resolved.code ?? "invalid_credentials", error: resolved.message ?? "Sign-in required." }, { status: 401 });

  const actor = resolved.account;
  const ctx = readImpersonationContext(cookieHeader, actor.id) ?? readImpersonationContextUnbound(cookieHeader);
  if (!ctx || ctx.actorId !== actor.id) return NextResponse.json({ ok: true, alreadyStopped: true });

  const targetId = ctx.targetId;
  const mode = ctx.mode;
  const impersonationId = ctx.impersonationId;
  const startedAt = new Date(ctx.iat * 1000);

  const target = await findAccountById(targetId);
  const now = new Date();
  const durationMs = now.getTime() - startedAt.getTime();

  await writeAudit({
    actorId: actor.id,
    actorName: actor.displayName,
    action: "auth.impersonate_end",
    severity: mode === "master" ? "critical" : "notice",
    summary: mode === "master" ? `Ended MASTER impersonation of ${target?.displayName ?? targetId}` : `Ended impersonation of ${target?.displayName ?? targetId}`,
    detail: JSON.stringify({
      mode,
      impersonationId,
      targetId,
      startedAt: startedAt.toISOString(),
      endedAt: now.toISOString(),
      durationMs,
      actorSessionId: resolved.session?.id ?? null,
    }),
    targetType: "staff",
    targetId,
    targetName: target?.displayName ?? null,
    impersonating: targetId,
    ip: clientIp(request),
  });

  const response = NextResponse.json({ ok: true });
  response.headers.append("Set-Cookie", clearImpersonationCookie());
  return response;
});

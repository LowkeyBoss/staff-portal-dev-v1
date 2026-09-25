import { NextResponse } from "next/server";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { getOwnApplicationPrivacy, setOwnApplicationPrivacy } from "@/server/applications-service";
import { writeAudit } from "@/server/auth";

export const dynamic = "force-dynamic";

/** A member's own application-history visibility preference; never accepts a target id. */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:profile");
  // Normal impersonation hides this; master shows subject's actual setting.
  if (auth.impersonating && auth.impersonationMode !== "master") return NextResponse.json({ showHistory: false, editable: false });
  const userId = auth.impersonating ? auth.subject.id : auth.actor.id;
  const privacy = await getOwnApplicationPrivacy(userId);
  return NextResponse.json({ ...privacy, editable: !auth.impersonating || auth.impersonationMode === "master" });
});

export const PUT = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:profile", { mutation: true });
  const body = await jsonObject(request);
  if (typeof body.showHistory !== "boolean") throw new AccessError(400, "invalid_input", "Choose whether application history can appear on your profile.");
  const effectiveUserId = auth.impersonating && auth.impersonationMode === "master" ? auth.subject.id : auth.actor.id;
  const privacy = await setOwnApplicationPrivacy(effectiveUserId, body.showHistory);
  await writeAudit({
    actorId: auth.actor.id,
    actorName: auth.actor.displayName,
    action: "application.privacy_changed",
    summary: auth.impersonating && auth.impersonationMode === "master" ? `${body.showHistory ? "Enabled" : "Disabled"} application history for ${auth.subject.displayName} via master impersonation` : `${body.showHistory ? "Enabled" : "Disabled"} application history on own profile`,
    detail: auth.impersonating ? JSON.stringify({ mode: auth.impersonationMode, impersonationId: auth.impersonationId, targetId: auth.subject.id }) : null,
    targetType: "staff",
    targetId: effectiveUserId,
    targetName: auth.impersonating ? auth.subject.displayName : null,
    impersonating: auth.impersonating ? auth.subject.id : null,
  });
  return NextResponse.json({ ...privacy, editable: true });
});

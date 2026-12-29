import { NextResponse } from "next/server";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { getOwnApplicationPrivacy, setOwnApplicationPrivacy } from "@/server/applications-service";
import { writeAudit } from "@/server/auth";

export const dynamic = "force-dynamic";

/** A member's own application-history visibility preference; never accepts a target id. */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:settings");
  // Consent is subject-owned. Never read or change it through impersonation.
  if (auth.impersonating || auth.invalidImpersonation) return NextResponse.json({ showHistory: false, editable: false });
  const userId = auth.actor.id;
  const privacy = await getOwnApplicationPrivacy(userId);
  return NextResponse.json({ ...privacy, editable: auth.permissions.includes("manage:application_privacy") });
});

export const PUT = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "manage:application_privacy", { mutation: true });
  if (auth.impersonating || auth.invalidImpersonation) throw new AccessError(403,"forbidden","Privacy preferences require your own session.");
  const body = await jsonObject(request);
  if (Object.keys(body).some(k=>k!=="showHistory")) throw new AccessError(400,"invalid_input","Unexpected privacy field.");
  if (typeof body.showHistory !== "boolean") throw new AccessError(400, "invalid_input", "Choose whether application history can appear on your profile.");
  const effectiveUserId = auth.actor.id;
  const privacy = await setOwnApplicationPrivacy(effectiveUserId, body.showHistory);
  await writeAudit({
    actorId: auth.actor.id,
    actorName: auth.actor.displayName,
    action: "application.privacy_changed",
    summary: `${body.showHistory ? "Enabled" : "Disabled"} application history on own profile`,
    detail:null, targetType:"staff", targetId:effectiveUserId, targetName:null, impersonating:null,
  });
  return NextResponse.json({ ok:true, ...privacy, editable: true });
});

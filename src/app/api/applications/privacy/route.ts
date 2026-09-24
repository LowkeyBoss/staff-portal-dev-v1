import { NextResponse } from "next/server";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { getOwnApplicationPrivacy, setOwnApplicationPrivacy } from "@/server/applications-service";
import { writeAudit } from "@/server/auth";

export const dynamic = "force-dynamic";

/** A member's own application-history visibility preference; never accepts a target id. */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:profile");
  if (auth.impersonating) return NextResponse.json({ showHistory: false, editable: false });
  const privacy = await getOwnApplicationPrivacy(auth.actor.id);
  return NextResponse.json({ ...privacy, editable: true });
});

export const PUT = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:profile", { mutation: true });
  const body = await jsonObject(request);
  if (typeof body.showHistory !== "boolean") throw new AccessError(400, "invalid_input", "Choose whether application history can appear on your profile.");
  const privacy = await setOwnApplicationPrivacy(auth.actor.id, body.showHistory);
  await writeAudit({ actorId: auth.actor.id, actorName: auth.actor.displayName, action: "application.privacy_changed", summary: `${body.showHistory ? "Enabled" : "Disabled"} application history on own profile`, targetType: "staff", targetId: auth.actor.id, targetName: null });
  return NextResponse.json({ ...privacy, editable: true });
});

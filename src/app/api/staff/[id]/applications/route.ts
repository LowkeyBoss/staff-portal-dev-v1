import { NextResponse } from "next/server";
import { assertPermission, authorize, protectedEndpoint } from "@/server/authorization";
import { getApplicationProfileHistory, authorizeApplicationHistory, recordApplicationHistoryRead } from "@/server/applications-service";
import { loadAccount } from "@/server/staff-service";

export const dynamic = "force-dynamic";

/** Application history is separately permissioned and consent-aware; profile access alone is insufficient. */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request);
  const segments = new URL(request.url).pathname.split("/").filter(Boolean);
  const id = decodeURIComponent(segments.at(-2) ?? "");
  if (auth.actor.id !== id) assertPermission(auth, "view:directory");
  await loadAccount(id);
  const { access, self } = await authorizeApplicationHistory(auth, id);
  const applications = await getApplicationProfileHistory(id);
  await recordApplicationHistoryRead(auth, id, access);
  return NextResponse.json({ applications, self, visible: true });
});

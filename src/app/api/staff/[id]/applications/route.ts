import { NextResponse } from "next/server";
import { AccessError, authorize, protectedEndpoint } from "@/server/authorization";
import { getApplicationProfileHistory, authorizeApplicationHistory, recordApplicationHistoryRead } from "@/server/applications-service";
import { loadAccount } from "@/server/staff-service";

export const dynamic = "force-dynamic";

/** Application history is separately permissioned and consent-aware; profile access alone is insufficient. */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request);
  const segments = new URL(request.url).pathname.split("/").filter(Boolean);
  const id = decodeURIComponent(segments.at(-2) ?? "");
  let decision;
  try { decision = await authorizeApplicationHistory(auth, id); }
  catch (error) {
    if (error instanceof AccessError && error.code === "privacy_restricted") return NextResponse.json({applications:[],self:false,visible:false});
    throw error;
  }
  await loadAccount(id);
  const {access,self}=decision;
  const applications = await getApplicationProfileHistory(id);
  await recordApplicationHistoryRead(auth, id, access);
  return NextResponse.json({ applications, self, visible: true });
});

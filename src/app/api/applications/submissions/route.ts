import { NextResponse } from "next/server";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { listApplicationSubmissions, updateApplicationSubmission } from "@/server/applications-service";

export const dynamic = "force-dynamic";

/** Applicant identities and answers require the distinct submissions-view permission. */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request);
  const query = new URL(request.url).searchParams.get("q") ?? "";
  return NextResponse.json({ submissions: await listApplicationSubmissions(auth, query) });
});

export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request);
  if (typeof body.id !== "string") throw new AccessError(400, "invalid_input", "Choose an application submission.");
  return NextResponse.json({ submissions: await updateApplicationSubmission(auth, body) });
});

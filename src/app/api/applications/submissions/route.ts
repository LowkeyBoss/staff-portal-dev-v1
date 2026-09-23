import { NextResponse } from "next/server";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { listApplicationSubmissions, updateApplicationSubmission } from "@/server/applications-service";

export const dynamic = "force-dynamic";

/** PII and answers are returned only to holders of the server-enforced manager permission. */
export const GET = protectedEndpoint(async (request) => {
  await authorize(request, "manage:applications");
  const query = new URL(request.url).searchParams.get("q") ?? "";
  return NextResponse.json({ submissions: await listApplicationSubmissions(query) });
});

export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "manage:applications", { mutation: true });
  const body = await jsonObject(request);
  if (typeof body.id !== "string") throw new AccessError(400, "invalid_input", "Choose an application submission.");
  return NextResponse.json({ submissions: await updateApplicationSubmission(auth, body) });
});

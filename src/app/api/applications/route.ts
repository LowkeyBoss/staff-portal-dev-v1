import { NextResponse } from "next/server";
import { AccessError, authorize, DOCUMENT_MAX_BODY_BYTES, jsonObject, protectedEndpoint } from "@/server/authorization";
import { createApplicationForm, duplicateApplicationForm, getApplicationManagerSnapshot, saveApplicationForm, transitionApplicationForm, updateApplicationSettings } from "@/server/applications-service";

export const dynamic = "force-dynamic";

/** Form/settings projection only; submission PII is served by its separately guarded endpoint. */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request);
  return NextResponse.json(await getApplicationManagerSnapshot(auth));
});

export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request, DOCUMENT_MAX_BODY_BYTES);
  if (body.action === "create-form") return NextResponse.json(await createApplicationForm(auth, body));
  if (body.action === "duplicate-form") {
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) throw new AccessError(400, "invalid_input", "Choose a form to duplicate.");
    return NextResponse.json(await duplicateApplicationForm(auth, id, body.versionLabel));
  }
  throw new AccessError(400, "invalid_input", "Unknown application form action.");
});

export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request, DOCUMENT_MAX_BODY_BYTES);
  if (body.action === "settings") return NextResponse.json(await updateApplicationSettings(auth, body));
  if (body.action === "save-form") {
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) throw new AccessError(400, "invalid_input", "Choose a form to save.");
    return NextResponse.json(await saveApplicationForm(auth, id, body));
  }
  if (body.action === "publish" || body.action === "archive" || body.action === "restore" || body.action === "activate") {
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) throw new AccessError(400, "invalid_input", "Choose a form.");
    return NextResponse.json(await transitionApplicationForm(auth, id, body.action));
  }
  throw new AccessError(400, "invalid_input", "Unknown application action.");
});

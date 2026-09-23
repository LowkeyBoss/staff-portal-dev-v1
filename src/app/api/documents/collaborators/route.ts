import { NextResponse } from "next/server";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import {
  acceptCollaboratorDraft, acknowledgeCollaborator, addCollaborator, dismissCollaboratorDraft, getDocumentById, removeCollaborator,
} from "@/server/documents-service";

export const dynamic = "force-dynamic";

/**
 * POST /api/documents/collaborators — add a collaborator.
 * Collaborators may edit the draft; publishing stays with the author. The
 * ownership check lives in the service so it cannot be skipped by a caller.
 */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request);
  const documentId = typeof body.documentId === "string" ? body.documentId : "";
  const staffId = typeof body.staffId === "string" ? body.staffId : "";
  if (!documentId || !staffId) throw new AccessError(400, "invalid_input", "Provide a document and a staff member.");
  const doc = await getDocumentById(documentId);
  if (!doc) throw new AccessError(404, "not_found", "Document not found.");
  return NextResponse.json({ document: await addCollaborator(auth, doc, staffId) });
});

/** DELETE /api/documents/collaborators?documentId=…&staffId=… */
export const DELETE = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const url = new URL(request.url);
  const documentId = url.searchParams.get("documentId") ?? "";
  const staffId = url.searchParams.get("staffId") ?? "";
  if (!documentId || !staffId) throw new AccessError(400, "invalid_input", "Provide a document and a staff member.");
  const doc = await getDocumentById(documentId);
  if (!doc) throw new AccessError(404, "not_found", "Document not found.");
  return NextResponse.json({ document: await removeCollaborator(auth, doc, staffId) });
});

/**
 * PATCH /api/documents/collaborators — acknowledge an invitation or let the
 * document author accept/dismiss one isolated contributor draft.
 */
export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request);
  const documentId = typeof body.documentId === "string" ? body.documentId : "";
  const action = typeof body.action === "string" ? body.action : "";
  if (!documentId) throw new AccessError(400, "invalid_input", "Provide a document id.");
  const doc = await getDocumentById(documentId);
  if (!doc) throw new AccessError(404, "not_found", "Document not found.");

  if (action === "acknowledge") {
    return NextResponse.json({ document: await acknowledgeCollaborator(auth, doc) });
  }
  const staffId = typeof body.staffId === "string" ? body.staffId : "";
  if (!staffId) throw new AccessError(400, "invalid_input", "Provide a contributor id.");
  if (action === "accept") return NextResponse.json({ document: await acceptCollaboratorDraft(auth, doc, staffId) });
  if (action === "dismiss") return NextResponse.json({ document: await dismissCollaboratorDraft(auth, doc, staffId) });
  throw new AccessError(400, "invalid_input", "Unknown collaborator action.");
});

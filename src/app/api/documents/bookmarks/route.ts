import { NextResponse } from "next/server";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { requirePermission } from "@/server/staff-service";
import { listBookmarks, toggleBookmark } from "@/server/documents-service";

export const dynamic = "force-dynamic";

/**
 * Bookmarks always belong to the signed-in account. The staff id is taken from
 * the session, never from the request, so one user cannot read or edit
 * another user's bookmarks by changing an id.
 */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:resources");
  return NextResponse.json({ bookmarks: await listBookmarks(auth.actor.id) });
});

export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  requirePermission(auth, "view:resources");
  const body = await jsonObject(request);
  const documentId = typeof body.documentId === "string" ? body.documentId : "";
  if (!documentId) throw new AccessError(400, "invalid_input", "Provide a document id.");
  return NextResponse.json({ bookmarks: await toggleBookmark(auth.actor.id, documentId) });
});

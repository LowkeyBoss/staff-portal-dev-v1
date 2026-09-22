import { NextResponse } from "next/server";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { requirePermission } from "@/server/staff-service";
import { isDocumentType } from "@/lib/documents";
import { reorderDocuments } from "@/server/documents-service";

export const dynamic = "force-dynamic";

/** PATCH /api/documents/order — persist an explicit chapter ordering. */
export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request);
  if (!isDocumentType(body.type)) throw new AccessError(400, "invalid_input", "Unknown document type.");
  requirePermission(auth, body.type === "handbook" ? "manage:handbook" : "manage:resources");
  const ids = Array.isArray(body.order) ? body.order.filter((v): v is string => typeof v === "string") : [];
  return NextResponse.json({ documents: await reorderDocuments(auth, body.type, ids) });
});

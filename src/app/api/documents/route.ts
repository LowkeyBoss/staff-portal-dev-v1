import { NextResponse } from "next/server";
import { AccessError, authorize, DOCUMENT_MAX_BODY_BYTES, jsonObject, protectedEndpoint } from "@/server/authorization";
import { requireAnyPermission, requirePermission } from "@/server/staff-service";
import { isDocumentType, type DocumentType } from "@/lib/documents";
import {
  archiveDocument, createDocument, getDocumentBySlug, listForManagement, listPublished, loadEditable,
  loadPublishable, publishDocument, readerProjection, restoreArchived, saveDraft, setHidden,
} from "@/server/documents-service";

export const dynamic = "force-dynamic";

function typeParam(url: URL): DocumentType {
  const value = url.searchParams.get("type");
  if (!isDocumentType(value)) throw new AccessError(400, "invalid_input", "Unknown document type.");
  return value;
}

/** Reading a library requires the matching view permission. */
function assertCanRead(auth: Awaited<ReturnType<typeof authorize>>, type: DocumentType) {
  requirePermission(auth, type === "handbook" ? "view:handbook" : "view:resources");
}

/**
 * GET /api/documents
 *   ?type=handbook|resource            published documents for readers
 *   &scope=manage                      include drafts/hidden/archived (permission-gated)
 *   &slug=…                            single document (follows slug aliases)
 */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request);
  const url = new URL(request.url);
  const type = typeParam(url);
  assertCanRead(auth, type);

  const slug = url.searchParams.get("slug");
  if (slug) {
    const found = await getDocumentBySlug(type, slug);
    if (!found) throw new AccessError(404, "not_found", "Document not found.");
    const { doc, redirectedFrom } = found;
    const manager = auth.permissions.includes(type === "handbook" ? "manage:handbook" : "manage:resources");
    // Unpublished, hidden or archived documents are not readable by readers.
    const visible = doc.status === "published" && !doc.archivedAt && !doc.hidden;
    if (!visible && !manager) throw new AccessError(404, "not_found", "Document not found.");
    return NextResponse.json({ document: manager ? doc : readerProjection(doc), redirectedFrom });
  }

  if (url.searchParams.get("scope") === "manage") {
    // Resource results are filtered per document: authors, explicit collaborators
    // and managers see only what they can act on. This also lets a collaborator
    // acknowledge an invite without granting library-wide creation privileges.
    if (type === "handbook") requireAnyPermission(auth, "view:handbook_manager", "manage:handbook");
    return NextResponse.json({ documents: await listForManagement(auth, type) });
  }

  return NextResponse.json({ documents: await listPublished(type) });
});

/** POST /api/documents — create a draft. */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request, DOCUMENT_MAX_BODY_BYTES);
  if (!isDocumentType(body.type)) throw new AccessError(400, "invalid_input", "Unknown document type.");
  const type = body.type;
  // Handbook chapters need handbook management; resources need authoring rights.
  if (type === "handbook") requirePermission(auth, "manage:handbook");
  else requireAnyPermission(auth, "create:resources", "manage:resources");

  const document = await createDocument(auth, {
    type,
    title: String(body.title ?? ""),
    description: body.description,
    slug: body.slug,
    category: body.category,
    tags: body.tags,
    content: body.content,
    sections: body.sections,
  });
  return NextResponse.json({ document });
});

/**
 * PATCH /api/documents — draft save, publish, hide/show, archive/unarchive.
 * Each action re-checks its own authorization against the loaded document.
 */
export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request, DOCUMENT_MAX_BODY_BYTES);
  const id = typeof body.id === "string" ? body.id : "";
  if (!id) throw new AccessError(400, "invalid_input", "Provide a document id.");
  const action = typeof body.action === "string" ? body.action : "save";

  if (action === "publish") {
    // loadPublishable enforces author-only publishing for resources.
    const doc = await loadPublishable(auth, id);
    return NextResponse.json({ document: await publishDocument(auth, doc, { changeSummary: body.changeSummary }) });
  }

  const doc = await loadEditable(auth, id);

  if (action === "hide" || action === "show") {
    return NextResponse.json({ document: await setHidden(auth, doc, action === "hide") });
  }
  if (action === "archive") {
    return NextResponse.json({ document: await archiveDocument(auth, doc) });
  }
  if (action === "unarchive") {
    return NextResponse.json({ document: await restoreArchived(auth, doc) });
  }
  if (action !== "save") throw new AccessError(400, "invalid_input", "Unknown action.");

  return NextResponse.json({
    document: await saveDraft(auth, doc, {
      title: body.title, description: body.description, slug: body.slug, category: body.category,
      tags: body.tags, content: body.content, sections: body.sections, hidden: body.hidden,
      baseDocumentUpdatedAt: typeof body.baseDocumentUpdatedAt === "string" ? body.baseDocumentUpdatedAt : undefined,
      collaboratorDraftUpdatedAt: body.collaboratorDraftUpdatedAt === null || typeof body.collaboratorDraftUpdatedAt === "string" ? body.collaboratorDraftUpdatedAt : undefined,
    }),
  });
});

/**
 * DELETE /api/documents?id=… — archive rather than destroy, so revisions and
 * audit history survive. Permanent deletion is intentionally not exposed.
 */
export const DELETE = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!id) throw new AccessError(400, "invalid_input", "Provide a document id.");
  const doc = await loadEditable(auth, id);
  return NextResponse.json({ document: await archiveDocument(auth, doc) });
});

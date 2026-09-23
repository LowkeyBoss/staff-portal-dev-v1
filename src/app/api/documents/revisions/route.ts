import { NextResponse } from "next/server";
import { AccessError, authorize, DOCUMENT_MAX_BODY_BYTES, jsonObject, protectedEndpoint } from "@/server/authorization";
import { diffLines, diffStats } from "@/lib/documents";
import { getDocumentById, listRevisions, restoreRevision, canViewManaged } from "@/server/documents-service";

export const dynamic = "force-dynamic";

/**
 * GET /api/documents/revisions?documentId=…            version history
 *                              &compare=<revId>&to=<revId|current>   line diff
 *
 * History is only readable by someone allowed to manage that document, because
 * drafts and unpublished wording appear in it.
 */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request);
  const url = new URL(request.url);
  const documentId = url.searchParams.get("documentId") ?? "";
  const doc = documentId ? await getDocumentById(documentId) : null;
  if (!doc) throw new AccessError(404, "not_found", "Document not found.");
  if (!canViewManaged(doc, auth)) throw new AccessError(403, "forbidden", "You do not have access to this document's history.");

  const revisions = await listRevisions(documentId);
  const compare = url.searchParams.get("compare");
  if (!compare) return NextResponse.json({ revisions });

  const from = revisions.find((r) => r.id === compare);
  if (!from) throw new AccessError(404, "not_found", "Version not found.");
  const toParam = url.searchParams.get("to") ?? "current";
  const bodyOf = (source: { content: string; sections: Array<{ heading: string; body: string }> }) =>
    doc.type === "handbook" ? source.sections.map((s) => `## ${s.heading}\n\n${s.body}`).join("\n\n") : source.content;

  const target = toParam === "current"
    ? { content: doc.publishedContent ?? doc.content, sections: doc.publishedSections ?? doc.sections, version: doc.version }
    : revisions.find((r) => r.id === toParam);
  if (!target) throw new AccessError(404, "not_found", "Comparison version not found.");

  const lines = diffLines(bodyOf(from), bodyOf(target));
  return NextResponse.json({ revisions, diff: { from: from.version, to: target.version, lines, stats: diffStats(lines) } });
});

/**
 * POST /api/documents/revisions — promote historical content to the current document.
 * Restore does not append a revision/version; the audit log records the action.
 */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request, DOCUMENT_MAX_BODY_BYTES);
  const documentId = typeof body.documentId === "string" ? body.documentId : "";
  const revisionId = typeof body.revisionId === "string" ? body.revisionId : "";
  if (!documentId || !revisionId) throw new AccessError(400, "invalid_input", "Provide a document and a version.");
  const doc = await getDocumentById(documentId);
  if (!doc) throw new AccessError(404, "not_found", "Document not found.");
  return NextResponse.json({ document: await restoreRevision(auth, doc, revisionId) });
});

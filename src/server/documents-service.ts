import "server-only";
import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { getDb } from "@/db";
import {
  documentBookmarks, documentCollaborators, documentRelations, documentRevisions, documentSlugAliases, documents,
} from "@/db/schema";
import {
  canEditDocument, canManageCollaborators, canPublishDocument, canRestoreVersions, isDocumentStatus, isDocumentType,
  isRelationKind, isResourceCategory, nextAvailableVersion, normalizeVersion, slugify,
  type DocumentSection, type DocumentType, type PortalDocument, type VersionBump,
} from "@/lib/documents";
import { AccessError, type Authorization } from "./authorization";
import { audit, newId } from "./staff-service";

/**
 * Server-side documentation data access.
 *
 * Every function here assumes it is called from a `protectedEndpoint` after
 * `authorize()`. Authorization is re-checked per document, because holding
 * `create:resources` says nothing about whether you may edit *this* resource.
 * Nothing in this module trusts a client-supplied author, status or version.
 */

const MAX_CONTENT = 200_000;
const MAX_SECTIONS = 60;

type DocumentRow = typeof documents.$inferSelect;

export function boundedString(value: unknown, max: number, field: string, required = false): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text && required) throw new AccessError(400, "invalid_input", `${field} is required.`);
  if (text.length > max) throw new AccessError(400, "invalid_input", `${field} is too long.`);
  return text;
}

/** Sections arrive from the editor; ids are re-derived so they stay stable and unique. */
export function normalizeSections(value: unknown): DocumentSection[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new AccessError(400, "invalid_input", "Sections must be a list.");
  if (value.length > MAX_SECTIONS) throw new AccessError(400, "invalid_input", `A chapter cannot have more than ${MAX_SECTIONS} sections.`);
  const taken = new Set<string>();
  return value.map((entry, index) => {
    if (!entry || typeof entry !== "object") throw new AccessError(400, "invalid_input", "Invalid section.");
    const { heading, body, id } = entry as Record<string, unknown>;
    const headingText = boundedString(heading, 200, "Section heading", true);
    const bodyText = typeof body === "string" ? body.slice(0, MAX_CONTENT) : "";
    const preferred = typeof id === "string" && id.trim() ? slugify(id) : slugify(headingText);
    let candidate = preferred || `section-${index + 1}`;
    let n = 2;
    while (taken.has(candidate)) candidate = `${preferred || "section"}-${n++}`;
    taken.add(candidate);
    return { id: candidate, heading: headingText, body: bodyText };
  });
}

export function normalizeTags(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new AccessError(400, "invalid_input", "Tags must be a list.");
  const out = value
    .map((t) => (typeof t === "string" ? t.trim().toLowerCase().slice(0, 32) : ""))
    .filter(Boolean);
  if (out.length > 12) throw new AccessError(400, "invalid_input", "A document can have at most 12 tags.");
  return [...new Set(out)];
}

function mapRow(row: DocumentRow, collaborators: Array<typeof documentCollaborators.$inferSelect>, relations: Array<typeof documentRelations.$inferSelect>): PortalDocument {
  return {
    id: row.id,
    type: row.type as DocumentType,
    slug: row.slug,
    title: row.title,
    description: row.description ?? "",
    content: row.content ?? "",
    sections: (row.sections ?? []) as DocumentSection[],
    publishedContent: row.publishedContent,
    publishedSections: (row.publishedSections ?? null) as DocumentSection[] | null,
    category: (row.category ?? null) as PortalDocument["category"],
    tags: (row.tags ?? []) as string[],
    authorId: row.authorId,
    status: row.status as PortalDocument["status"],
    hidden: row.hidden,
    position: row.position,
    version: row.version,
    hasDraft: row.hasDraft,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    lastReviewedAt: row.lastReviewedAt?.toISOString() ?? null,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    collaborators: collaborators
      .filter((c) => c.documentId === row.id)
      .map((c) => ({ id: c.id, staffId: c.staffId, role: c.role, addedBy: c.addedBy, createdAt: c.createdAt.toISOString() })),
    relations: relations
      .filter((r) => r.documentId === row.id)
      .map((r) => ({ id: r.id, documentId: r.documentId, relatedDocumentId: r.relatedDocumentId, kind: r.kind as PortalDocument["relations"][number]["kind"], note: r.note })),
  };
}

async function hydrate(rows: DocumentRow[]): Promise<PortalDocument[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const db = getDb();
  const [collaborators, relations] = await Promise.all([
    db.select().from(documentCollaborators).where(inArray(documentCollaborators.documentId, ids)),
    db.select().from(documentRelations).where(inArray(documentRelations.documentId, ids)),
  ]);
  return rows.map((row) => mapRow(row, collaborators, relations));
}

/* ------------------------------------------------------------------ */
/*  Reads                                                              */
/* ------------------------------------------------------------------ */

/**
 * Reader-facing list: published, non-hidden, non-archived documents only.
 * Draft bodies are never included — the published snapshot is returned.
 */
export async function listPublished(type: DocumentType): Promise<PortalDocument[]> {
  const rows = await getDb().select().from(documents)
    .where(and(eq(documents.type, type), eq(documents.status, "published"), eq(documents.hidden, false), isNull(documents.archivedAt)))
    .orderBy(asc(documents.position), asc(documents.title));
  const docs = await hydrate(rows);
  return docs.map(readerProjection);
}

/** Strips the working draft so an unpublished edit cannot leak to readers. */
export function readerProjection(doc: PortalDocument): PortalDocument {
  return {
    ...doc,
    content: doc.publishedContent ?? (doc.publishedSections ? "" : doc.content),
    sections: doc.publishedSections ?? (doc.publishedContent !== null ? [] : doc.sections),
    hasDraft: false,
  };
}

/** Management list: everything the actor is allowed to see, including drafts. */
export async function listForManagement(auth: Authorization, type?: DocumentType): Promise<PortalDocument[]> {
  const rows = await getDb().select().from(documents)
    .where(type ? eq(documents.type, type) : undefined)
    .orderBy(asc(documents.type), asc(documents.position), asc(documents.title));
  const docs = await hydrate(rows);
  return docs.filter((doc) => canViewManaged(doc, auth));
}

/**
 * A senior moderator may manage the library, but should only *see* documents
 * they can act on unless they hold cross-author oversight.
 */
export function canViewManaged(doc: PortalDocument, auth: Authorization): boolean {
  const actor = { id: auth.actor.id, permissions: auth.permissions };
  if (doc.type === "handbook") return auth.permissions.includes("view:handbook_manager") || auth.permissions.includes("manage:handbook");
  if (auth.permissions.includes("manage:resources") || auth.permissions.includes("manage:other_authors_articles")) return true;
  return canEditDocument(doc, actor);
}

export async function getDocumentById(id: string): Promise<PortalDocument | null> {
  const [row] = await getDb().select().from(documents).where(eq(documents.id, id)).limit(1);
  if (!row) return null;
  return (await hydrate([row]))[0] ?? null;
}

/** Resolves a slug, falling back to the alias table so old links keep working. */
export async function getDocumentBySlug(type: DocumentType, slug: string): Promise<{ doc: PortalDocument; redirectedFrom: string | null } | null> {
  const db = getDb();
  const [row] = await db.select().from(documents).where(and(eq(documents.type, type), eq(documents.slug, slug))).limit(1);
  if (row) {
    const doc = (await hydrate([row]))[0]!;
    return { doc, redirectedFrom: null };
  }
  const [alias] = await db.select().from(documentSlugAliases).where(and(eq(documentSlugAliases.type, type), eq(documentSlugAliases.slug, slug))).limit(1);
  if (!alias) return null;
  const target = await getDocumentById(alias.documentId);
  return target ? { doc: target, redirectedFrom: slug } : null;
}

export async function listRevisions(documentId: string) {
  const rows = await getDb().select().from(documentRevisions)
    .where(eq(documentRevisions.documentId, documentId))
    .orderBy(desc(documentRevisions.createdAt));
  return rows.map((r) => ({
    id: r.id, documentId: r.documentId, version: r.version, title: r.title, description: r.description ?? "",
    content: r.content ?? "", sections: (r.sections ?? []) as DocumentSection[], changeSummary: r.changeSummary ?? "",
    changedBy: r.changedBy, changedByName: r.changedByName, kind: r.kind as "published" | "restored",
    restoredFromVersion: r.restoredFromVersion, createdAt: r.createdAt.toISOString(),
  }));
}

/* ------------------------------------------------------------------ */
/*  Guards                                                             */
/* ------------------------------------------------------------------ */

export async function loadEditable(auth: Authorization, id: string): Promise<PortalDocument> {
  const doc = await getDocumentById(id);
  if (!doc) throw new AccessError(404, "not_found", "Document not found.");
  if (!canEditDocument(doc, { id: auth.actor.id, permissions: auth.permissions })) {
    throw new AccessError(403, "forbidden", "You do not have access to edit this document.");
  }
  return doc;
}

export async function loadPublishable(auth: Authorization, id: string): Promise<PortalDocument> {
  const doc = await getDocumentById(id);
  if (!doc) throw new AccessError(404, "not_found", "Document not found.");
  if (!canPublishDocument(doc, { id: auth.actor.id, permissions: auth.permissions })) {
    // Deliberately explicit: collaborators are allowed to edit but not publish.
    throw new AccessError(403, "forbidden", "Only the author can publish this document.");
  }
  return doc;
}

/* ------------------------------------------------------------------ */
/*  Slugs                                                              */
/* ------------------------------------------------------------------ */

async function assertSlugAvailable(type: DocumentType, slug: string, exceptId?: string): Promise<void> {
  const db = getDb();
  const [clash] = await db.select({ id: documents.id }).from(documents)
    .where(and(eq(documents.type, type), eq(documents.slug, slug))).limit(1);
  if (clash && clash.id !== exceptId) throw new AccessError(409, "conflict", "Another document already uses that address.");
  const [alias] = await db.select({ documentId: documentSlugAliases.documentId }).from(documentSlugAliases)
    .where(and(eq(documentSlugAliases.type, type), eq(documentSlugAliases.slug, slug))).limit(1);
  if (alias && alias.documentId !== exceptId) throw new AccessError(409, "conflict", "That address belonged to another document.");
}

/* ------------------------------------------------------------------ */
/*  Mutations                                                          */
/* ------------------------------------------------------------------ */

export interface CreateInput {
  type: DocumentType;
  title: string;
  description?: unknown;
  slug?: unknown;
  category?: unknown;
  tags?: unknown;
  content?: unknown;
  sections?: unknown;
}

export async function createDocument(auth: Authorization, input: CreateInput): Promise<PortalDocument> {
  const type = input.type;
  const title = boundedString(input.title, 160, "Title", true);
  const description = boundedString(input.description, 400, "Description");
  const requested = boundedString(input.slug, 90, "Address") || title;
  const slug = slugify(requested);
  if (!slug) throw new AccessError(400, "invalid_input", "Provide a valid address.");
  await assertSlugAvailable(type, slug);

  let category: string | null = null;
  if (type === "resource") {
    if (!isResourceCategory(input.category)) throw new AccessError(400, "invalid_input", "Choose a valid category.");
    category = input.category;
  }
  const tags = normalizeTags(input.tags);
  const sections = type === "handbook" ? normalizeSections(input.sections) : [];
  const content = type === "resource" ? String(input.content ?? "").slice(0, MAX_CONTENT) : "";

  // The handbook is owned by Carlos as a product rule; resources are owned by
  // whoever created them. Neither is taken from the request body.
  const authorId = type === "handbook" ? HANDBOOK_OWNER : auth.actor.id;

  const db = getDb();
  const [last] = await db.select({ position: documents.position }).from(documents)
    .where(eq(documents.type, type)).orderBy(desc(documents.position)).limit(1);

  const [row] = await db.insert(documents).values({
    id: newId(), type, slug, title, description, content, sections, category, tags,
    authorId,
    // Everything starts as an unpublished draft; publishing is a separate act.
    status: "draft", hidden: false, position: (last?.position ?? 0) + 10,
    version: "0.1.0", publishedContent: null, publishedSections: null, hasDraft: true,
    createdBy: auth.actor.id, updatedBy: auth.actor.id,
  }).returning();

  await audit(auth, "document.created", `Created ${type} draft "${title}"`, { id: row!.id, displayName: title }, JSON.stringify({ type, slug }));
  return (await hydrate([row!]))[0]!;
}

/** Product rule from Part 2: the Staff Handbook is authored/owned by Carlos. */
export const HANDBOOK_OWNER = "PH-0001";

export interface UpdateInput {
  title?: unknown;
  description?: unknown;
  slug?: unknown;
  category?: unknown;
  tags?: unknown;
  content?: unknown;
  sections?: unknown;
  hidden?: unknown;
}

/** Saves the working draft. Never touches the published snapshot or version. */
export async function saveDraft(auth: Authorization, doc: PortalDocument, input: UpdateInput): Promise<PortalDocument> {
  const patch: Partial<typeof documents.$inferInsert> = { updatedAt: new Date(), updatedBy: auth.actor.id };
  const db = getDb();

  if (input.title !== undefined) patch.title = boundedString(input.title, 160, "Title", true);
  if (input.description !== undefined) patch.description = boundedString(input.description, 400, "Description");
  if (input.tags !== undefined) patch.tags = normalizeTags(input.tags);
  if (input.hidden !== undefined) patch.hidden = Boolean(input.hidden);
  if (input.category !== undefined && doc.type === "resource") {
    if (!isResourceCategory(input.category)) throw new AccessError(400, "invalid_input", "Choose a valid category.");
    patch.category = input.category;
  }
  if (input.content !== undefined && doc.type === "resource") patch.content = String(input.content ?? "").slice(0, MAX_CONTENT);
  if (input.sections !== undefined && doc.type === "handbook") patch.sections = normalizeSections(input.sections);

  if (input.slug !== undefined) {
    const next = slugify(boundedString(input.slug, 90, "Address", true));
    if (!next) throw new AccessError(400, "invalid_input", "Provide a valid address.");
    if (next !== doc.slug) {
      await assertSlugAvailable(doc.type, next, doc.id);
      // Keep the old address resolving so shared deep links do not break.
      await db.insert(documentSlugAliases)
        .values({ id: newId(), documentId: doc.id, type: doc.type, slug: doc.slug })
        .onConflictDoNothing();
      patch.slug = next;
    }
  }

  patch.hasDraft = true;
  const [row] = await db.update(documents).set(patch).where(eq(documents.id, doc.id)).returning();
  await audit(auth, "document.draft_saved", `Saved draft for "${row!.title}"`, { id: doc.id, displayName: row!.title }, null);
  return (await hydrate([row!]))[0]!;
}

/**
 * Publishes the working copy. The version increments automatically and a
 * revision row is appended. Duplicate version numbers are impossible because
 * the next value is chosen against the versions already in history.
 */
export async function publishDocument(auth: Authorization, doc: PortalDocument, options: { changeSummary?: unknown; bump?: unknown } = {}): Promise<PortalDocument> {
  const summary = boundedString(options.changeSummary, 500, "Change summary");
  const bump: VersionBump = options.bump === "major" ? "major" : options.bump === "patch" ? "patch" : "minor";
  const db = getDb();

  const existing = await db.select({ version: documentRevisions.version }).from(documentRevisions).where(eq(documentRevisions.documentId, doc.id));
  const taken = new Set(existing.map((r) => r.version));
  taken.add(doc.version);
  // A never-published document publishes as 1.0.0 rather than bumping 0.1.0.
  const version = doc.publishedAt === null && !taken.has("1.0.0") ? "1.0.0" : nextAvailableVersion(normalizeVersion(doc.version), taken, bump);

  const now = new Date();
  const [row] = await db.update(documents).set({
    status: "published",
    version,
    publishedContent: doc.type === "resource" ? doc.content : "",
    publishedSections: doc.type === "handbook" ? doc.sections : [],
    hasDraft: false,
    publishedAt: now,
    lastReviewedAt: now,
    updatedAt: now,
    updatedBy: auth.actor.id,
    archivedAt: null,
  }).where(eq(documents.id, doc.id)).returning();

  await db.insert(documentRevisions).values({
    id: newId(), documentId: doc.id, version, title: doc.title, description: doc.description,
    content: doc.type === "resource" ? doc.content : "", sections: doc.type === "handbook" ? doc.sections : [],
    changeSummary: summary || "Published update", changedBy: auth.actor.id, changedByName: auth.actor.displayName,
    kind: "published", restoredFromVersion: null,
  });

  await audit(auth, "document.published", `Published "${doc.title}" as v${version}`, { id: doc.id, displayName: doc.title }, JSON.stringify({ version, summary: summary || null }));
  return (await hydrate([row!]))[0]!;
}

/**
 * Restores an earlier revision. History is never rewritten: the restored body
 * becomes the working copy and publishing it appends a NEW version.
 */
export async function restoreRevision(auth: Authorization, doc: PortalDocument, revisionId: string): Promise<PortalDocument> {
  if (!canRestoreVersions(doc, { id: auth.actor.id, permissions: auth.permissions })) {
    throw new AccessError(403, "forbidden", "You do not have access to restore versions of this document.");
  }
  const db = getDb();
  const [revision] = await db.select().from(documentRevisions)
    .where(and(eq(documentRevisions.id, revisionId), eq(documentRevisions.documentId, doc.id))).limit(1);
  if (!revision) throw new AccessError(404, "not_found", "That version does not belong to this document.");

  const existing = await db.select({ version: documentRevisions.version }).from(documentRevisions).where(eq(documentRevisions.documentId, doc.id));
  const taken = new Set(existing.map((r) => r.version));
  taken.add(doc.version);
  const version = nextAvailableVersion(normalizeVersion(doc.version), taken, "minor");
  const now = new Date();

  const [row] = await db.update(documents).set({
    title: revision.title,
    description: revision.description ?? "",
    content: revision.content ?? "",
    sections: (revision.sections ?? []) as DocumentSection[],
    publishedContent: doc.type === "resource" ? revision.content ?? "" : "",
    publishedSections: doc.type === "handbook" ? ((revision.sections ?? []) as DocumentSection[]) : [],
    status: "published", version, hasDraft: false, publishedAt: now, updatedAt: now, updatedBy: auth.actor.id,
  }).where(eq(documents.id, doc.id)).returning();

  await db.insert(documentRevisions).values({
    id: newId(), documentId: doc.id, version, title: revision.title, description: revision.description ?? "",
    content: revision.content ?? "", sections: (revision.sections ?? []) as DocumentSection[],
    changeSummary: `Restored version ${revision.version}`, changedBy: auth.actor.id, changedByName: auth.actor.displayName,
    kind: "restored", restoredFromVersion: revision.version,
  });

  await audit(auth, "document.version_restored", `Restored "${doc.title}" to v${revision.version} (published as v${version})`, { id: doc.id, displayName: doc.title }, JSON.stringify({ restoredFrom: revision.version, newVersion: version }), "warning");
  return (await hydrate([row!]))[0]!;
}

/** Soft delete. Revisions and audit records are deliberately retained. */
export async function archiveDocument(auth: Authorization, doc: PortalDocument): Promise<PortalDocument> {
  const [row] = await getDb().update(documents)
    .set({ status: "archived", archivedAt: new Date(), updatedAt: new Date(), updatedBy: auth.actor.id })
    .where(eq(documents.id, doc.id)).returning();
  await audit(auth, "document.archived", `Archived "${doc.title}"`, { id: doc.id, displayName: doc.title }, null, "warning");
  return (await hydrate([row!]))[0]!;
}

export async function restoreArchived(auth: Authorization, doc: PortalDocument): Promise<PortalDocument> {
  const [row] = await getDb().update(documents)
    .set({ status: doc.publishedAt ? "published" : "draft", archivedAt: null, updatedAt: new Date(), updatedBy: auth.actor.id })
    .where(eq(documents.id, doc.id)).returning();
  await audit(auth, "document.unarchived", `Restored "${doc.title}" from the archive`, { id: doc.id, displayName: doc.title }, null);
  return (await hydrate([row!]))[0]!;
}

export async function setHidden(auth: Authorization, doc: PortalDocument, hidden: boolean): Promise<PortalDocument> {
  const [row] = await getDb().update(documents)
    .set({ hidden, updatedAt: new Date(), updatedBy: auth.actor.id })
    .where(eq(documents.id, doc.id)).returning();
  await audit(auth, hidden ? "document.hidden" : "document.unhidden", `${hidden ? "Hid" : "Unhid"} "${doc.title}"`, { id: doc.id, displayName: doc.title }, null);
  return (await hydrate([row!]))[0]!;
}

/** Explicit persisted ordering; array order is never the stored model. */
export async function reorderDocuments(auth: Authorization, type: DocumentType, orderedIds: string[]): Promise<PortalDocument[]> {
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) throw new AccessError(400, "invalid_input", "Provide the new chapter order.");
  if (orderedIds.length > 500) throw new AccessError(400, "invalid_input", "Too many chapters.");
  const db = getDb();
  const rows = await db.select().from(documents).where(eq(documents.type, type));
  const known = new Set(rows.map((r) => r.id));
  for (const id of orderedIds) if (!known.has(id)) throw new AccessError(400, "invalid_input", "Unknown chapter in the new order.");
  await Promise.all(orderedIds.map((id, index) =>
    db.update(documents).set({ position: (index + 1) * 10, updatedAt: new Date(), updatedBy: auth.actor.id }).where(eq(documents.id, id)),
  ));
  await audit(auth, "document.reordered", `Reordered ${orderedIds.length} ${type} entries`, null, null);
  return listForManagement(auth, type);
}

/* ------------------------------------------------------------------ */
/*  Collaborators                                                      */
/* ------------------------------------------------------------------ */

export async function addCollaborator(auth: Authorization, doc: PortalDocument, staffId: string): Promise<PortalDocument> {
  if (!canManageCollaborators(doc, { id: auth.actor.id, permissions: auth.permissions })) {
    throw new AccessError(403, "forbidden", "Only the author can manage collaborators on this document.");
  }
  const id = boundedString(staffId, 40, "Staff member", true);
  if (id === doc.authorId) throw new AccessError(400, "invalid_input", "The author already owns this document.");
  await getDb().insert(documentCollaborators)
    .values({ id: newId(), documentId: doc.id, staffId: id, role: "editor", addedBy: auth.actor.id })
    .onConflictDoNothing();
  await audit(auth, "document.collaborator_added", `Added a collaborator to "${doc.title}"`, { id: doc.id, displayName: doc.title }, JSON.stringify({ staffId: id }));
  return (await getDocumentById(doc.id))!;
}

export async function removeCollaborator(auth: Authorization, doc: PortalDocument, staffId: string): Promise<PortalDocument> {
  if (!canManageCollaborators(doc, { id: auth.actor.id, permissions: auth.permissions })) {
    throw new AccessError(403, "forbidden", "Only the author can manage collaborators on this document.");
  }
  await getDb().delete(documentCollaborators)
    .where(and(eq(documentCollaborators.documentId, doc.id), eq(documentCollaborators.staffId, staffId)));
  await audit(auth, "document.collaborator_removed", `Removed a collaborator from "${doc.title}"`, { id: doc.id, displayName: doc.title }, JSON.stringify({ staffId }));
  return (await getDocumentById(doc.id))!;
}

/* ------------------------------------------------------------------ */
/*  Relations and bookmarks                                            */
/* ------------------------------------------------------------------ */

export async function setRelation(auth: Authorization, doc: PortalDocument, relatedId: string, kind: unknown, note: unknown): Promise<PortalDocument> {
  if (!isRelationKind(kind)) throw new AccessError(400, "invalid_input", "Unknown relation type.");
  if (relatedId === doc.id) throw new AccessError(400, "invalid_input", "A document cannot relate to itself.");
  const related = await getDocumentById(relatedId);
  if (!related) throw new AccessError(404, "not_found", "Related document not found.");
  await getDb().insert(documentRelations)
    .values({ id: newId(), documentId: doc.id, relatedDocumentId: relatedId, kind, note: boundedString(note, 300, "Note") || null, createdBy: auth.actor.id })
    .onConflictDoNothing();
  await audit(auth, "document.relation_added", `Linked "${doc.title}" to "${related.title}"`, { id: doc.id, displayName: doc.title }, JSON.stringify({ kind, relatedId }));
  return (await getDocumentById(doc.id))!;
}

export async function removeRelation(auth: Authorization, doc: PortalDocument, relationId: string): Promise<PortalDocument> {
  await getDb().delete(documentRelations).where(and(eq(documentRelations.id, relationId), eq(documentRelations.documentId, doc.id)));
  await audit(auth, "document.relation_removed", `Removed a link from "${doc.title}"`, { id: doc.id, displayName: doc.title }, null);
  return (await getDocumentById(doc.id))!;
}

/** Bookmarks are per-user; the staff id always comes from the session. */
export async function listBookmarks(staffId: string): Promise<string[]> {
  const rows = await getDb().select({ documentId: documentBookmarks.documentId }).from(documentBookmarks).where(eq(documentBookmarks.staffId, staffId));
  return rows.map((r) => r.documentId);
}

export async function toggleBookmark(staffId: string, documentId: string): Promise<string[]> {
  const db = getDb();
  const [existing] = await db.select().from(documentBookmarks)
    .where(and(eq(documentBookmarks.staffId, staffId), eq(documentBookmarks.documentId, documentId))).limit(1);
  if (existing) await db.delete(documentBookmarks).where(eq(documentBookmarks.id, existing.id));
  else await db.insert(documentBookmarks).values({ id: newId(), staffId, documentId }).onConflictDoNothing();
  return listBookmarks(staffId);
}

export { isDocumentStatus, isDocumentType };

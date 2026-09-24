import "server-only";
import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { getDb } from "@/db";
import {
  documentBookmarks, documentCollaboratorDrafts, documentCollaborators, documentRelations, documentRevisions, documentSlugAliases, documents, notifications,
} from "@/db/schema";
import {
  canEditDocument, canManageCollaborators, canPublishDocument, canRestoreVersions, classifyDocumentChange, isDocumentStatus, isDocumentType,
  isRelationKind, isResourceCategory, nextAvailableVersion, normalizeVersion, slugify,
  type DocumentCollaboratorDraftPayload, type DocumentSection, type DocumentType, type PortalDocument, type VersionBump,
} from "@/lib/documents";
import { AccessError, type Authorization } from "./authorization";
import { audit, loadAccount, newId } from "./staff-service";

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

async function notifyDocumentUser(userId: string, title: string, body: string, href: string | null): Promise<void> {
  await getDb().insert(notifications).values({ id: newId(), userId, type: "document", title, body, href, read: false });
}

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

function mapRow(row: DocumentRow, collaborators: Array<typeof documentCollaborators.$inferSelect>, drafts: Array<typeof documentCollaboratorDrafts.$inferSelect>, relations: Array<typeof documentRelations.$inferSelect>): PortalDocument {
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
      .map((c) => ({ id: c.id, staffId: c.staffId, role: c.role, addedBy: c.addedBy, createdAt: c.createdAt.toISOString(), acknowledgedAt: c.acknowledgedAt?.toISOString() ?? null })),
    collaboratorDrafts: drafts
      .filter((draft) => draft.documentId === row.id)
      .map((draft) => ({
        id: draft.id, staffId: draft.staffId, payload: draft.payload as DocumentCollaboratorDraftPayload,
        baseDocumentUpdatedAt: draft.baseDocumentUpdatedAt.toISOString(),
        createdAt: draft.createdAt.toISOString(), updatedAt: draft.updatedAt.toISOString(),
        conflicted: draft.baseDocumentUpdatedAt.getTime() !== row.updatedAt.getTime(),
      })),
    relations: relations
      .filter((r) => r.documentId === row.id)
      .map((r) => ({ id: r.id, documentId: r.documentId, relatedDocumentId: r.relatedDocumentId, kind: r.kind as PortalDocument["relations"][number]["kind"], note: r.note })),
  };
}

async function hydrate(rows: DocumentRow[]): Promise<PortalDocument[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const db = getDb();
  const [collaborators, drafts, relations] = await Promise.all([
    db.select().from(documentCollaborators).where(inArray(documentCollaborators.documentId, ids)),
    db.select().from(documentCollaboratorDrafts).where(inArray(documentCollaboratorDrafts.documentId, ids)),
    db.select().from(documentRelations).where(inArray(documentRelations.documentId, ids)),
  ]);
  return rows.map((row) => mapRow(row, collaborators, drafts, relations));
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
    collaborators: [],
    collaboratorDrafts: [],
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
  // An invited collaborator must be able to see the invitation before they can acknowledge it.
  if (doc.collaborators.some((collaborator) => collaborator.staffId === auth.actor.id)) return true;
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
  baseDocumentUpdatedAt?: string;
  collaboratorDraftUpdatedAt?: string | null;
}

/** Saves the working draft. Never touches the published snapshot or version. */
function payloadFromDocument(doc: PortalDocument): DocumentCollaboratorDraftPayload {
  return {
    title: doc.title,
    description: doc.description,
    slug: doc.slug,
    category: doc.category,
    tags: [...doc.tags],
    content: doc.content,
    sections: doc.sections.map((section) => ({ ...section })),
  };
}

function normalizeDraftPayload(doc: PortalDocument, input: UpdateInput, current: DocumentCollaboratorDraftPayload): DocumentCollaboratorDraftPayload {
  const title = input.title === undefined ? current.title : boundedString(input.title, 160, "Title", true);
  const description = input.description === undefined ? current.description : boundedString(input.description, 400, "Description");
  const slug = input.slug === undefined ? current.slug : slugify(boundedString(input.slug, 90, "Address", true));
  if (!slug) throw new AccessError(400, "invalid_input", "Provide a valid address.");
  let category = current.category;
  if (input.category !== undefined && doc.type === "resource") {
    if (!isResourceCategory(input.category)) throw new AccessError(400, "invalid_input", "Choose a valid category.");
    category = input.category;
  }
  const tags = input.tags === undefined ? current.tags : normalizeTags(input.tags);
  const content = doc.type === "resource"
    ? input.content === undefined ? current.content : typeof input.content === "string" ? input.content.slice(0, MAX_CONTENT) : ""
    : "";
  const sections = doc.type === "handbook"
    ? input.sections === undefined ? current.sections : normalizeSections(input.sections)
    : [];
  return { title, description, slug, category: doc.type === "resource" ? category : null, tags, content, sections };
}

function documentPatchFromPayload(doc: PortalDocument, payload: DocumentCollaboratorDraftPayload): Partial<typeof documents.$inferInsert> {
  return {
    title: payload.title,
    description: payload.description,
    slug: payload.slug,
    tags: payload.tags,
    ...(doc.type === "resource" ? { category: payload.category, content: payload.content } : { sections: payload.sections }),
  };
}

function parseBaseTimestamp(value: unknown): Date {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) throw new AccessError(400, "invalid_input", "Reload the document before saving; a valid base timestamp is required.");
  return new Date(value);
}

async function saveCollaboratorDraft(auth: Authorization, doc: PortalDocument, input: UpdateInput): Promise<PortalDocument> {
  const collaborator = doc.collaborators.find((item) => item.staffId === auth.actor.id);
  if (!collaborator || !collaborator.acknowledgedAt) throw new AccessError(403, "acknowledgement_required", "Acknowledge the collaboration invitation before editing.");
  if (input.hidden !== undefined) throw new AccessError(403, "forbidden", "Collaborators cannot change reader visibility.");
  const baseTimestamp = parseBaseTimestamp(input.baseDocumentUpdatedAt);
  if (input.collaboratorDraftUpdatedAt === undefined) throw new AccessError(400, "invalid_input", "Reload the contributor draft before saving.");

  const db = getDb();
  const now = new Date();
  await db.transaction(async (tx) => {
    const [currentDocument] = await tx.select().from(documents).where(eq(documents.id, doc.id)).for("update").limit(1);
    if (!currentDocument || currentDocument.updatedAt.getTime() !== baseTimestamp.getTime()) {
      throw new AccessError(409, "conflict", "The author copy changed after this contribution started. Your local edits were kept; reload and review before saving again.");
    }
    const [existing] = await tx.select().from(documentCollaboratorDrafts)
      .where(and(eq(documentCollaboratorDrafts.documentId, doc.id), eq(documentCollaboratorDrafts.staffId, auth.actor.id)))
      .for("update").limit(1);
    const expectedDraftUpdatedAt = input.collaboratorDraftUpdatedAt;
    if (existing ? typeof expectedDraftUpdatedAt !== "string" || new Date(expectedDraftUpdatedAt).getTime() !== existing.updatedAt.getTime() : expectedDraftUpdatedAt !== null) {
      throw new AccessError(409, "conflict", "This contributor draft changed in another session. Your local edits were kept; reload the draft before saving.");
    }
    if (existing && existing.baseDocumentUpdatedAt.getTime() !== currentDocument.updatedAt.getTime()) {
      throw new AccessError(409, "conflict", "The author copy changed after this contribution started. Your local edits were kept; ask the author to review the conflict.");
    }
    const currentPayload = existing?.payload as DocumentCollaboratorDraftPayload | undefined ?? payloadFromDocument(doc);
    const payload = normalizeDraftPayload(doc, input, currentPayload);
    if (payload.slug !== doc.slug) await assertSlugAvailable(doc.type, payload.slug, doc.id);
    if (existing) {
      await tx.update(documentCollaboratorDrafts).set({ payload, updatedAt: now })
        .where(and(eq(documentCollaboratorDrafts.id, existing.id), eq(documentCollaboratorDrafts.updatedAt, existing.updatedAt)));
    } else {
      await tx.insert(documentCollaboratorDrafts).values({
        id: newId(), documentId: doc.id, staffId: auth.actor.id, payload,
        baseDocumentUpdatedAt: currentDocument.updatedAt, createdAt: now, updatedAt: now,
      });
    }
  });

  const isFirstContribution = !doc.collaboratorDrafts.some((draft) => draft.staffId === auth.actor.id);
  await audit(auth, "document.collaborator_draft_saved", `Saved a separate contribution to "${doc.title}"`, { id: doc.id, displayName: doc.title }, JSON.stringify({ documentId: doc.id }));
  if (isFirstContribution) await notifyDocumentUser(doc.authorId, "Contribution ready for review", `${auth.actor.displayName} saved a separate draft for “${doc.title}”.`, `/dashboard/tools/resources?document=${doc.id}`);
  return (await getDocumentById(doc.id))!;
}

/** Saves the author's working copy or a contributor's isolated, reviewable draft. */
export async function saveDraft(auth: Authorization, doc: PortalDocument, input: UpdateInput): Promise<PortalDocument> {
  const baseTimestamp = parseBaseTimestamp(input.baseDocumentUpdatedAt);
  if (doc.authorId !== auth.actor.id && doc.collaborators.some((item) => item.staffId === auth.actor.id)) {
    return saveCollaboratorDraft(auth, doc, input);
  }
  if (baseTimestamp.getTime() !== new Date(doc.updatedAt).getTime()) {
    throw new AccessError(409, "conflict", "The document changed in another session. Your local edits were kept; reload before saving again.");
  }

  const normalized = normalizeDraftPayload(doc, input, payloadFromDocument(doc));
  const patch: Partial<typeof documents.$inferInsert> = {
    ...documentPatchFromPayload(doc, normalized),
    updatedAt: new Date(), updatedBy: auth.actor.id, hasDraft: true,
  };
  if (input.hidden !== undefined) patch.hidden = Boolean(input.hidden);
  const db = getDb();
  if (normalized.slug !== doc.slug) await assertSlugAvailable(doc.type, normalized.slug, doc.id);
  const now = patch.updatedAt as Date;
  let row: DocumentRow | undefined;
  await db.transaction(async (tx) => {
    const [current] = await tx.select({ updatedAt: documents.updatedAt }).from(documents).where(eq(documents.id, doc.id)).for("update").limit(1);
    if (!current || current.updatedAt.getTime() !== baseTimestamp.getTime()) throw new AccessError(409, "conflict", "The document changed in another session. Your local edits were kept; reload before saving again.");
    if (normalized.slug !== doc.slug) {
      await tx.insert(documentSlugAliases).values({ id: newId(), documentId: doc.id, type: doc.type, slug: doc.slug }).onConflictDoNothing();
    }
    const [updated] = await tx.update(documents).set({ ...patch, updatedAt: now })
      .where(and(eq(documents.id, doc.id), eq(documents.updatedAt, current.updatedAt))).returning();
    if (!updated) throw new AccessError(409, "conflict", "The document changed in another session. Your local edits were kept; reload before saving again.");
    row = updated;
  });
  await audit(auth, "document.draft_saved", `Saved draft for "${row!.title}"`, { id: doc.id, displayName: row!.title }, null);
  return (await getDocumentById(doc.id))!;
}

/**
 * Publishes the author's working copy. Version classification is derived from
 * the published and proposed reader bodies; request payloads cannot select it.
 * The current row and immutable revision are committed atomically.
 */
export async function publishDocument(auth: Authorization, doc: PortalDocument, options: { changeSummary?: unknown } = {}): Promise<PortalDocument> {
  const summary = boundedString(options.changeSummary, 500, "Change summary");
  const db = getDb();
  const now = new Date();
  let row: DocumentRow | undefined;
  let version = "";
  let changeReason = "";
  await db.transaction(async (tx) => {
    const [current] = await tx.select().from(documents).where(eq(documents.id, doc.id)).for("update").limit(1);
    if (!current || current.updatedAt.getTime() !== new Date(doc.updatedAt).getTime()) {
      throw new AccessError(409, "conflict", "The document changed before publication. Reload and review the latest draft.");
    }
    const existing = await tx.select({ version: documentRevisions.version }).from(documentRevisions).where(eq(documentRevisions.documentId, doc.id));
    const taken = new Set(existing.map((revision) => revision.version));
    taken.add(current.version);
    const before = {
      type: current.type as DocumentType,
      content: current.publishedContent ?? "",
      sections: (current.publishedSections ?? []) as DocumentSection[],
    };
    const after = {
      type: current.type as DocumentType,
      content: current.content ?? "",
      sections: (current.sections ?? []) as DocumentSection[],
    };
    const classification = classifyDocumentChange(before, after);
    changeReason = current.publishedAt === null ? "Initial publication." : classification.reason;
    const baseVersion = current.publishedAt === null ? "1.0.0" : normalizeVersion(current.version);
    version = current.publishedAt === null && !taken.has(baseVersion)
      ? baseVersion
      : nextAvailableVersion(baseVersion, taken, classification.bump);

    const [updated] = await tx.update(documents).set({
      status: "published",
      version,
      publishedContent: current.type === "resource" ? current.content : "",
      publishedSections: current.type === "handbook" ? current.sections : [],
      hasDraft: false,
      publishedAt: now,
      lastReviewedAt: now,
      updatedAt: now,
      updatedBy: auth.actor.id,
      archivedAt: null,
    }).where(and(eq(documents.id, doc.id), eq(documents.updatedAt, current.updatedAt))).returning();
    if (!updated) throw new AccessError(409, "conflict", "The document changed before publication. Reload and review the latest draft.");
    row = updated;

    await tx.insert(documentRevisions).values({
      id: newId(), documentId: doc.id, version, title: current.title, description: current.description ?? "",
      content: current.type === "resource" ? current.content ?? "" : "",
      sections: current.type === "handbook" ? (current.sections ?? []) as DocumentSection[] : [],
      changeSummary: summary || changeReason, changedBy: auth.actor.id, changedByName: auth.actor.displayName,
      kind: "published", restoredFromVersion: null,
    });
  });

  await audit(auth, "document.published", `Published "${doc.title}" as v${version}`, { id: doc.id, displayName: doc.title }, JSON.stringify({ version, summary: summary || changeReason }));
  for (const collaborator of doc.collaborators) {
    if (collaborator.acknowledgedAt && collaborator.staffId !== auth.actor.id) {
      await notifyDocumentUser(collaborator.staffId, "Document published", `“${doc.title}” was published as v${version}.`, `/dashboard/tools/resources?document=${doc.id}`);
    }
  }
  return (await hydrate([row!]))[0]!;
}

/**
 * Restoration points the current reader-visible and working copies at an
 * existing immutable revision. It does not create a revision or invent a new
 * version number; the audit log records who restored it and when.
 */
export async function restoreRevision(auth: Authorization, doc: PortalDocument, revisionId: string): Promise<PortalDocument> {
  if (!canRestoreVersions(doc, { id: auth.actor.id, permissions: auth.permissions })) {
    throw new AccessError(403, "forbidden", "You do not have access to restore versions of this document.");
  }
  const db = getDb();
  const now = new Date();
  let row: DocumentRow | undefined;
  let restoredVersion = "";
  await db.transaction(async (tx) => {
    const [current] = await tx.select().from(documents).where(eq(documents.id, doc.id)).for("update").limit(1);
    if (!current || current.updatedAt.getTime() !== new Date(doc.updatedAt).getTime()) {
      throw new AccessError(409, "conflict", "The document changed during this restore. Reload the history and try again.");
    }
    const [revision] = await tx.select().from(documentRevisions)
      .where(and(eq(documentRevisions.id, revisionId), eq(documentRevisions.documentId, doc.id))).limit(1);
    if (!revision) throw new AccessError(404, "not_found", "That version does not belong to this document.");
    restoredVersion = revision.version;
    const sections = (revision.sections ?? []) as DocumentSection[];
    const [updated] = await tx.update(documents).set({
      title: revision.title,
      description: revision.description ?? "",
      content: revision.content ?? "",
      sections,
      publishedContent: current.type === "resource" ? revision.content ?? "" : "",
      publishedSections: current.type === "handbook" ? sections : [],
      status: "published",
      version: revision.version,
      hasDraft: false,
      publishedAt: now,
      lastReviewedAt: now,
      archivedAt: null,
      updatedAt: now,
      updatedBy: auth.actor.id,
    }).where(and(eq(documents.id, doc.id), eq(documents.updatedAt, current.updatedAt))).returning();
    if (!updated) throw new AccessError(409, "conflict", "The document changed during this restore. Reload the history and try again.");
    row = updated;
  });
  await audit(auth, "document.version_restored", `Restored "${doc.title}" to historical v${restoredVersion}`, { id: doc.id, displayName: doc.title }, JSON.stringify({ restoredFrom: restoredVersion, revisionCreated: false }), "warning");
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
  const invitee = await loadAccount(id);
  if (invitee.status !== "active") throw new AccessError(400, "invalid_input", "Only active staff can be invited to collaborate.");
  const [added] = await getDb().insert(documentCollaborators)
    .values({ id: newId(), documentId: doc.id, staffId: id, role: "editor", addedBy: auth.actor.id })
    .onConflictDoNothing().returning({ id: documentCollaborators.id });
  if (added) {
    await audit(auth, "document.collaborator_added", `Invited a collaborator to "${doc.title}"`, { id: doc.id, displayName: doc.title }, JSON.stringify({ staffId: id }));
    await notifyDocumentUser(id, "Collaboration invitation", `${auth.actor.displayName} invited you to contribute to “${doc.title}”. Acknowledge the invitation before editing.`, `/dashboard/tools/resources?document=${doc.id}`);
  }
  return (await getDocumentById(doc.id))!;
}

/** Invitation acknowledgement grants edit access; it never changes the author copy. */
export async function acknowledgeCollaborator(auth: Authorization, doc: PortalDocument): Promise<PortalDocument> {
  const collaborator = doc.collaborators.find((item) => item.staffId === auth.actor.id);
  if (!collaborator) throw new AccessError(403, "forbidden", "You are not invited to collaborate on this document.");
  if (!collaborator.acknowledgedAt) {
    const now = new Date();
    const [updated] = await getDb().update(documentCollaborators).set({ acknowledgedAt: now })
      .where(and(eq(documentCollaborators.documentId, doc.id), eq(documentCollaborators.staffId, auth.actor.id), isNull(documentCollaborators.acknowledgedAt)))
      .returning({ id: documentCollaborators.id });
    if (updated) {
      await audit(auth, "document.collaborator_acknowledged", `Accepted the invitation to contribute to "${doc.title}"`, { id: doc.id, displayName: doc.title }, null);
      await notifyDocumentUser(doc.authorId, "Collaboration invitation accepted", `${auth.actor.displayName} accepted the invitation to “${doc.title}”.`, `/dashboard/tools/resources?document=${doc.id}`);
    }
  }
  return (await getDocumentById(doc.id))!;
}

/**
 * Author review copies a conflict-free contributor draft into the author's
 * working copy. It never publishes. A stale base is rejected rather than
 * overwriting newer author work; the author can inspect and manually reconcile.
 */
export async function acceptCollaboratorDraft(auth: Authorization, doc: PortalDocument, staffId: string): Promise<PortalDocument> {
  if (!canManageCollaborators(doc, { id: auth.actor.id, permissions: auth.permissions })) {
    throw new AccessError(403, "forbidden", "Only the author can review contributions on this document.");
  }
  const id = boundedString(staffId, 40, "Contributor", true);
  const db = getDb();
  const now = new Date();
  await db.transaction(async (tx) => {
    const [current] = await tx.select().from(documents).where(eq(documents.id, doc.id)).for("update").limit(1);
    if (!current || current.updatedAt.getTime() !== new Date(doc.updatedAt).getTime()) {
      throw new AccessError(409, "conflict", "The author copy changed during review. Reload the document before accepting this contribution.");
    }
    const [draft] = await tx.select().from(documentCollaboratorDrafts)
      .where(and(eq(documentCollaboratorDrafts.documentId, doc.id), eq(documentCollaboratorDrafts.staffId, id)))
      .for("update").limit(1);
    if (!draft) throw new AccessError(404, "not_found", "Contributor draft not found.");
    if (draft.baseDocumentUpdatedAt.getTime() !== current.updatedAt.getTime()) {
      throw new AccessError(409, "conflict", "This contribution is based on an older author copy. It is preserved for review, but cannot be accepted over newer work. Reconcile it manually, then dismiss the stale contribution.");
    }
    const raw = draft.payload as Partial<DocumentCollaboratorDraftPayload> | null;
    if (!raw || typeof raw !== "object") throw new AccessError(409, "conflict", "The contributor draft is invalid and was kept for manual review.");
    const normalized = normalizeDraftPayload(doc, {
      title: raw.title, description: raw.description, slug: raw.slug, category: raw.category,
      tags: raw.tags, content: raw.content, sections: raw.sections,
    }, payloadFromDocument(doc));
    if (normalized.slug !== current.slug) await assertSlugAvailable(doc.type, normalized.slug, doc.id);
    if (normalized.slug !== current.slug) {
      await tx.insert(documentSlugAliases).values({ id: newId(), documentId: doc.id, type: doc.type, slug: current.slug }).onConflictDoNothing();
    }
    const [updated] = await tx.update(documents)
      .set({ ...documentPatchFromPayload(doc, normalized), updatedAt: now, updatedBy: auth.actor.id, hasDraft: true })
      .where(and(eq(documents.id, doc.id), eq(documents.updatedAt, current.updatedAt))).returning({ id: documents.id });
    if (!updated) throw new AccessError(409, "conflict", "The author copy changed during review. The contributor draft was kept.");
    await tx.delete(documentCollaboratorDrafts).where(eq(documentCollaboratorDrafts.id, draft.id));
  });
  const contributorName = (await loadAccount(id)).displayName;
  await audit(auth, "document.collaborator_draft_accepted", `Accepted ${contributorName}'s contribution to "${doc.title}"`, { id: doc.id, displayName: doc.title }, JSON.stringify({ staffId: id }));
  await notifyDocumentUser(id, "Contribution accepted", `Your contribution to “${doc.title}” was accepted into the author draft. The author still controls publication.`, `/dashboard/tools/resources?document=${doc.id}`);
  return (await getDocumentById(doc.id))!;
}

/** Dismissal is explicit and audited; no contributor draft is silently overwritten. */
export async function dismissCollaboratorDraft(auth: Authorization, doc: PortalDocument, staffId: string): Promise<PortalDocument> {
  if (!canManageCollaborators(doc, { id: auth.actor.id, permissions: auth.permissions })) {
    throw new AccessError(403, "forbidden", "Only the author can review contributions on this document.");
  }
  const id = boundedString(staffId, 40, "Contributor", true);
  const db = getDb();
  const [draft] = await db.delete(documentCollaboratorDrafts)
    .where(and(eq(documentCollaboratorDrafts.documentId, doc.id), eq(documentCollaboratorDrafts.staffId, id)))
    .returning({ id: documentCollaboratorDrafts.id });
  if (!draft) throw new AccessError(404, "not_found", "Contributor draft not found.");
  const name = (await loadAccount(id)).displayName;
  await audit(auth, "document.collaborator_draft_dismissed", `Dismissed ${name}'s contribution to "${doc.title}"`, { id: doc.id, displayName: doc.title }, JSON.stringify({ staffId: id }), "warning");
  await notifyDocumentUser(id, "Contribution dismissed", `The author dismissed your contribution to “${doc.title}”. If you believe this was a mistake, contact the author.`, `/dashboard/tools/resources?document=${doc.id}`);
  return (await getDocumentById(doc.id))!;
}

export async function removeCollaborator(auth: Authorization, doc: PortalDocument, staffId: string): Promise<PortalDocument> {
  if (!canManageCollaborators(doc, { id: auth.actor.id, permissions: auth.permissions })) {
    throw new AccessError(403, "forbidden", "Only the author can manage collaborators on this document.");
  }
  const id = boundedString(staffId, 40, "Staff member", true);
  const db = getDb();
  const [removed] = await db.delete(documentCollaborators)
    .where(and(eq(documentCollaborators.documentId, doc.id), eq(documentCollaborators.staffId, id)))
    .returning({ id: documentCollaborators.id });
  if (removed) {
    await db.delete(documentCollaboratorDrafts)
      .where(and(eq(documentCollaboratorDrafts.documentId, doc.id), eq(documentCollaboratorDrafts.staffId, id)));
    await audit(auth, "document.collaborator_removed", `Removed a collaborator from "${doc.title}"`, { id: doc.id, displayName: doc.title }, JSON.stringify({ staffId: id }));
    await notifyDocumentUser(id, "Collaboration ended", `Your access to “${doc.title}” was removed by the author.`, null);
  }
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

import {
  canEditDocument, canManageCollaborators, canPublishDocument, canRestoreVersions, diffLines, diffStats,
  isResourceCategory, nextAvailableVersion, normalizeVersion, slugify,
  type DocumentRevision, type DocumentType, type PortalDocument,
} from "@/lib/documents";
import { readingMinutes } from "@/lib/documents";
import { uid } from "@/lib/utils";
import type { CreateDocumentInput, DocumentCompareResult, DocumentsAdminService, SaveDraftInput } from "../types";
import { clone, commit, delay, findStaff, getState, nowIso, pushAudit } from "./store";
import { demoActor, DemoAccessError, requireDemoPermission } from "./security";

/**
 * Demo implementation of the documentation management surface.
 *
 * This mirrors `src/server/documents-service.ts` rule for rule — the same pure
 * policy functions decide who may edit, publish, manage collaborators and
 * restore versions, and the same versioning algorithm assigns numbers — so the
 * demo environment exercises the real acceptance paths and the real rejection
 * paths. Only the storage differs: the mock store instead of PostgreSQL.
 */

const HANDBOOK_OWNER = "PH-0001";
const staffName = (id: string | null | undefined) => (id ? (findStaff(id)?.displayName ?? "Staff") : "Staff");

function docs(): PortalDocument[] {
  return getState().documents;
}

/**
 * Addresses are globally per-library: a slug is taken if another live document
 * uses it, or if history links it to another document. Old addresses never get
 * recycled onto a different document — mirrors assertSlugAvailable in the API.
 */
function assertSlugFree(type: PortalDocument["type"], slug: string, exceptId?: string): void {
  if (docs().some((d) => d.id !== exceptId && d.type === type && d.slug === slug)) {
    throw new DemoAccessError("Another document already uses that address.");
  }
  const alias = getState().documentSlugAliases.find((a) => a.type === type && a.slug === slug);
  if (alias && alias.documentId !== exceptId) throw new DemoAccessError("That address belonged to another document.");
}

function findDoc(id: string): PortalDocument {
  const doc = docs().find((d) => d.id === id);
  if (!doc) throw new DemoAccessError("Document not found.");
  return doc;
}

/* ------------------------------------------------------------------ */
/*  Guards — mirror the server                                       */
/* ------------------------------------------------------------------ */

function assertCanList(type: DocumentType): void {
  if (type === "handbook") {
    if (!demoActor().permissions.some((p) => p === "view:handbook_manager" || p === "manage:handbook")) {
      throw new DemoAccessError("You do not have access to the Handbook Manager.");
    }
    return;
  }
  if (!demoActor().permissions.some((p) => ["view:resource_manager", "create:resources", "manage:resources", "view:article_manager"].includes(p))) {
    throw new DemoAccessError("You do not have access to resource management.");
  }
}

/** Same visibility rules as the server's canViewManaged. */
function canSee(doc: PortalDocument): boolean {
  const actor = demoActor();
  if (doc.type === "handbook") return actor.permissions.some((p) => p === "view:handbook_manager" || p === "manage:handbook");
  if (actor.permissions.some((p) => p === "manage:resources" || p === "manage:other_authors_articles")) return true;
  return canEditDocument(doc, actor);
}

function editable(id: string): PortalDocument {
  const doc = findDoc(id);
  if (!canEditDocument(doc, demoActor())) throw new DemoAccessError("You do not have access to edit this document.");
  return doc;
}

function publishable(id: string): PortalDocument {
  const doc = findDoc(id);
  if (!canPublishDocument(doc, demoActor())) throw new DemoAccessError("Only the author can publish this document.");
  return doc;
}

function touch(doc: PortalDocument): void {
  doc.updatedAt = nowIso();
  doc.updatedBy = demoActor().id;
}

function snapshot(doc: PortalDocument): PortalDocument {
  return clone(doc);
}

/* ------------------------------------------------------------------ */
/*  Service                                                          */
/* ------------------------------------------------------------------ */

export const mockDocumentsAdminService: DocumentsAdminService = {
  async list(type) {
    assertCanList(type);
    await delay(0.6);
    return clone(docs().filter((d) => d.type === type && canSee(d)).sort((a, b) => a.position - b.position || a.title.localeCompare(b.title)));
  },

  async get(type, slug) {
    await delay(0.4);
    const doc = docs().find((d) => d.type === type && d.slug === slug);
    if (!doc || !canSee(doc)) return null;
    return clone(doc);
  },

  async create(input: CreateDocumentInput) {
    const actor = demoActor();
    if (input.type === "handbook") requireDemoPermission("manage:handbook");
    else if (!actor.permissions.some((p) => p === "create:resources" || p === "manage:resources")) {
      throw new DemoAccessError("You do not have access to create resources.");
    }
    await delay(0.8);

    const title = (input.title ?? "").trim().slice(0, 160);
    if (!title) throw new DemoAccessError("Title is required.");
    const slug = slugify(input.slug || title);
    if (!slug) throw new DemoAccessError("Provide a valid address.");
    assertSlugFree(input.type, slug);
    let category: PortalDocument["category"] = null;
    if (input.type === "resource") {
      if (!isResourceCategory(input.category)) throw new DemoAccessError("Choose a valid category.");
      category = input.category;
    }

    const doc: PortalDocument = {
      id: uid("DOC"),
      type: input.type,
      slug,
      title,
      description: (input.description ?? "").trim().slice(0, 400),
      content: input.type === "resource" ? (input.content ?? "") : "",
      sections: input.type === "handbook" ? normalizeSeedSections(input.sections) : [],
      publishedContent: null,
      publishedSections: null,
      category,
      tags: (input.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 12),
      authorId: input.type === "handbook" ? HANDBOOK_OWNER : actor.id,
      status: "draft",
      hidden: false,
      position: Math.max(0, ...docs().filter((d) => d.type === input.type).map((d) => d.position)) + 10,
      version: "0.1.0",
      hasDraft: true,
      publishedAt: null,
      lastReviewedAt: null,
      archivedAt: null,
      createdBy: actor.id,
      updatedBy: actor.id,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      collaborators: [],
      relations: [],
    };
    docs().push(doc);
    pushAudit({ actorId: actor.id, action: "document.created", targetType: "document", targetId: doc.id, severity: "info", summary: `Created ${input.type} draft “${title}”` });
    commit();
    return snapshot(doc);
  },

  async saveDraft(id, patch: SaveDraftInput) {
    const doc = editable(id);
    await delay(0.5);
    if (patch.title !== undefined) {
      const title = patch.title.trim().slice(0, 160);
      if (!title) throw new DemoAccessError("Title is required.");
      doc.title = title;
    }
    if (patch.description !== undefined) doc.description = patch.description.trim().slice(0, 400);
    if (patch.tags !== undefined) doc.tags = patch.tags.map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 12);
    if (patch.category !== undefined && doc.type === "resource") {
      if (!isResourceCategory(patch.category)) throw new DemoAccessError("Choose a valid category.");
      doc.category = patch.category;
    }
    if (patch.content !== undefined && doc.type === "resource") doc.content = patch.content;
    if (patch.sections !== undefined && doc.type === "handbook") doc.sections = normalizeSeedSections(patch.sections);
    if (patch.slug !== undefined) {
      const next = slugify(patch.slug);
      if (!next) throw new DemoAccessError("Provide a valid address.");
      if (next !== doc.slug) {
        assertSlugFree(doc.type, next, doc.id);
        // Keep the old address resolving so shared deep links do not break.
        getState().documentSlugAliases.push({ id: uid("SAL"), documentId: doc.id, type: doc.type, slug: doc.slug, createdAt: nowIso() });
        doc.slug = next;
      }
    }
    doc.hasDraft = true;
    touch(doc);
    pushAudit({ actorId: demoActor().id, action: "document.draft_saved", targetType: "document", targetId: doc.id, severity: "info", summary: `Saved draft for “${doc.title}”` });
    commit();
    return snapshot(doc);
  },

  async publish(id, options = {}) {
    const doc = publishable(id);
    await delay(0.7);
    const taken = new Set(getState().documentRevisions.filter((r) => r.documentId === doc.id).map((r) => r.version));
    taken.add(doc.version);
    const version = doc.publishedAt === null && !taken.has("1.0.0")
      ? "1.0.0"
      : nextAvailableVersion(normalizeVersion(doc.version), taken, options.bump ?? "minor");

    doc.status = "published";
    doc.version = version;
    doc.publishedContent = doc.type === "resource" ? doc.content : "";
    doc.publishedSections = doc.type === "handbook" ? clone(doc.sections) : [];
    doc.hasDraft = false;
    doc.publishedAt = nowIso();
    doc.lastReviewedAt = nowIso();
    doc.archivedAt = null;
    touch(doc);

    getState().documentRevisions.unshift({
      id: uid("REV"),
      documentId: doc.id,
      version,
      title: doc.title,
      description: doc.description,
      content: doc.type === "resource" ? doc.content : "",
      sections: doc.type === "handbook" ? clone(doc.sections) : [],
      changeSummary: options.changeSummary?.trim() || "Published update",
      changedBy: demoActor().id,
      changedByName: staffName(demoActor().id),
      kind: "published",
      restoredFromVersion: null,
      createdAt: nowIso(),
    });
    pushAudit({ actorId: demoActor().id, action: "document.published", targetType: "document", targetId: doc.id, severity: "notice", summary: `Published “${doc.title}” as v${version}` });
    commit();
    return snapshot(doc);
  },

  async setHidden(id, hidden) {
    const doc = editable(id);
    await delay(0.4);
    doc.hidden = hidden;
    touch(doc);
    pushAudit({ actorId: demoActor().id, action: hidden ? "document.hidden" : "document.unhidden", targetType: "document", targetId: doc.id, severity: "info", summary: `${hidden ? "Hid" : "Unhid"} “${doc.title}”` });
    commit();
    return snapshot(doc);
  },

  async archive(id) {
    const doc = editable(id);
    await delay(0.4);
    doc.status = "archived";
    doc.archivedAt = nowIso();
    touch(doc);
    pushAudit({ actorId: demoActor().id, action: "document.archived", targetType: "document", targetId: doc.id, severity: "warning", summary: `Archived “${doc.title}”` });
    commit();
    return snapshot(doc);
  },

  async restoreArchived(id) {
    const doc = editable(id);
    await delay(0.4);
    doc.status = doc.publishedAt ? "published" : "draft";
    doc.archivedAt = null;
    touch(doc);
    pushAudit({ actorId: demoActor().id, action: "document.unarchived", targetType: "document", targetId: doc.id, severity: "info", summary: `Restored “${doc.title}” from the archive` });
    commit();
    return snapshot(doc);
  },

  async reorder(type, order) {
    requireDemoPermission(type === "handbook" ? "manage:handbook" : "manage:resources");
    await delay(0.5);
    const known = new Set(docs().filter((d) => d.type === type).map((d) => d.id));
    if (!order.length || order.some((id) => !known.has(id))) throw new DemoAccessError("Unknown chapter in the new order.");
    order.forEach((id, index) => {
      const doc = findDoc(id);
      doc.position = (index + 1) * 10;
      doc.updatedAt = nowIso();
    });
    pushAudit({ actorId: demoActor().id, action: "document.reordered", targetType: "document", severity: "info", summary: `Reordered ${order.length} ${type} entries` });
    commit();
    return this.list(type);
  },

  async revisions(documentId) {
    const doc = findDoc(documentId);
    if (!canSee(doc)) throw new DemoAccessError("You do not have access to this document's history.");
    await delay(0.4);
    return clone(getState().documentRevisions.filter((r) => r.documentId === documentId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  },

  async compare(documentId, fromRevisionId, toRevisionId = "current") {
    const doc = findDoc(documentId);
    if (!canSee(doc)) throw new DemoAccessError("You do not have access to this document's history.");
    await delay(0.4);
    const revisions = getState().documentRevisions.filter((r) => r.documentId === documentId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const from = revisions.find((r) => r.id === fromRevisionId);
    if (!from) throw new DemoAccessError("Version not found.");
    const target: { content: string; sections: PortalDocument["sections"]; version: string } | undefined =
      toRevisionId === "current"
        ? { content: doc.publishedContent ?? doc.content, sections: doc.publishedSections ?? doc.sections, version: doc.version }
        : revisions.find((r) => r.id === toRevisionId);
    if (!target) throw new DemoAccessError("Comparison version not found.");
    const bodyOf = (s: { content: string; sections: PortalDocument["sections"] }) =>
      doc.type === "handbook" ? s.sections.map((x) => `## ${x.heading}\n\n${x.body}`).join("\n\n") : s.content;
    const lines = diffLines(bodyOf(from), bodyOf(target));
    return clone({ revisions, diff: { from: from.version, to: target.version, lines, stats: diffStats(lines) } });
  },

  async restoreRevision(documentId, revisionId) {
    const doc = editable(documentId);
    if (!canRestoreVersions(doc, demoActor())) throw new DemoAccessError("You do not have access to restore versions of this document.");
    await delay(0.7);
    const revision = getState().documentRevisions.find((r) => r.id === revisionId && r.documentId === documentId);
    if (!revision) throw new DemoAccessError("That version does not belong to this document.");

    const taken = new Set(getState().documentRevisions.filter((r) => r.documentId === doc.id).map((r) => r.version));
    taken.add(doc.version);
    const version = nextAvailableVersion(normalizeVersion(doc.version), taken, "minor");

    doc.title = revision.title;
    doc.description = revision.description;
    doc.content = revision.content;
    doc.sections = clone(revision.sections);
    doc.publishedContent = doc.type === "resource" ? revision.content : "";
    doc.publishedSections = doc.type === "handbook" ? clone(revision.sections) : [];
    doc.status = "published";
    doc.version = version;
    doc.hasDraft = false;
    doc.publishedAt = nowIso();
    touch(doc);

    getState().documentRevisions.unshift({
      id: uid("REV"),
      documentId: doc.id,
      version,
      title: revision.title,
      description: revision.description,
      content: revision.content,
      sections: clone(revision.sections),
      changeSummary: `Restored version ${revision.version}`,
      changedBy: demoActor().id,
      changedByName: staffName(demoActor().id),
      kind: "restored",
      restoredFromVersion: revision.version,
      createdAt: nowIso(),
    });
    pushAudit({ actorId: demoActor().id, action: "document.version_restored", targetType: "document", targetId: doc.id, severity: "warning", summary: `Restored “${doc.title}” to v${revision.version} (published as v${version})` });
    commit();
    return snapshot(doc);
  },

  async addCollaborator(documentId, staffId) {
    const doc = findDoc(documentId);
    if (!canManageCollaborators(doc, demoActor())) throw new DemoAccessError("Only the author can manage collaborators on this document.");
    await delay(0.4);
    if (staffId === doc.authorId) throw new DemoAccessError("The author already owns this document.");
    if (!findStaff(staffId)) throw new DemoAccessError("Staff member not found.");
    if (!doc.collaborators.some((c) => c.staffId === staffId)) {
      doc.collaborators.push({ id: uid("COL"), staffId, role: "editor", addedBy: demoActor().id, createdAt: nowIso() });
      touch(doc);
      pushAudit({ actorId: demoActor().id, action: "document.collaborator_added", targetType: "document", targetId: doc.id, severity: "info", summary: `Added a collaborator to “${doc.title}”`, detail: staffName(staffId) });
      commit();
    }
    return snapshot(doc);
  },

  async removeCollaborator(documentId, staffId) {
    const doc = findDoc(documentId);
    if (!canManageCollaborators(doc, demoActor())) throw new DemoAccessError("Only the author can manage collaborators on this document.");
    await delay(0.4);
    if (doc.collaborators.some((c) => c.staffId === staffId)) {
      doc.collaborators = doc.collaborators.filter((c) => c.staffId !== staffId);
      touch(doc);
      pushAudit({ actorId: demoActor().id, action: "document.collaborator_removed", targetType: "document", targetId: doc.id, severity: "info", summary: `Removed a collaborator from “${doc.title}”`, detail: staffName(staffId) });
      commit();
    }
    return snapshot(doc);
  },
};

/** Stable, unique section ids derived from the heading text (never positional). */
function normalizeSeedSections(value: Array<{ id?: string; heading: string; body: string }> | undefined): PortalDocument["sections"] {
  if (!value?.length) return [];
  const taken = new Set<string>();
  return value.slice(0, 60).map((entry, index) => {
    const heading = (entry.heading ?? "").trim().slice(0, 200);
    if (!heading) throw new DemoAccessError("Every section needs a heading.");
    const preferred = slugify(entry.id?.trim() || heading) || `section-${index + 1}`;
    let candidate = preferred;
    let n = 2;
    while (taken.has(candidate)) candidate = `${preferred}-${n++}`;
    taken.add(candidate);
    return { id: candidate, heading, body: entry.body ?? "" };
  });
}

export { readingMinutes };
export type { DocumentRevision };

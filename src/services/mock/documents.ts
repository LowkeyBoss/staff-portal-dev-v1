import {
  canEditDocument, canManageCollaborators, canPublishDocument, canRestoreVersions, classifyDocumentChange, diffLines, diffStats,
  isResourceCategory, nextAvailableVersion, normalizeVersion, slugify,
  type DocumentCollaboratorDraftPayload, type DocumentRevision, type DocumentType, type PortalDocument,
} from "@/lib/documents";
import { readingMinutes } from "@/lib/documents";
import { uid } from "@/lib/utils";
import type { CreateDocumentInput, DocumentCompareResult, DocumentsAdminService, SaveDraftInput } from "../types";
import { clone, commit, delay, findStaff, getState, nowIso, pushAudit, pushNotification } from "./store";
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
  if (doc.collaborators.some((collaborator) => collaborator.staffId === actor.id)) return true;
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
  doc.collaboratorDrafts = doc.collaboratorDrafts.map((draft) => ({
    ...draft,
    conflicted: Date.parse(draft.baseDocumentUpdatedAt) !== Date.parse(doc.updatedAt),
  }));
}

function payloadFromDocument(doc: PortalDocument): DocumentCollaboratorDraftPayload {
  return {
    title: doc.title, description: doc.description, slug: doc.slug, category: doc.category,
    tags: [...doc.tags], content: doc.content, sections: clone(doc.sections),
  };
}

function normalizeMockPayload(doc: PortalDocument, patch: SaveDraftInput, current: DocumentCollaboratorDraftPayload): DocumentCollaboratorDraftPayload {
  const title = (patch.title ?? current.title).trim().slice(0, 160);
  if (!title) throw new DemoAccessError("Title is required.");
  const description = (patch.description ?? current.description).trim().slice(0, 400);
  const slug = slugify(patch.slug ?? current.slug);
  if (!slug) throw new DemoAccessError("Provide a valid address.");
  let category: DocumentCollaboratorDraftPayload["category"] = doc.type === "resource" ? current.category : null;
  if (doc.type === "resource") {
    const requested = patch.category === undefined ? category : patch.category;
    if (!isResourceCategory(requested)) throw new DemoAccessError("Choose a valid category.");
    category = requested;
  }
  const tags = patch.tags === undefined ? [...current.tags] : [...new Set(patch.tags.map((tag) => tag.trim().toLowerCase().slice(0, 32)).filter(Boolean))].slice(0, 12);
  const content = doc.type === "resource" ? (patch.content ?? current.content).slice(0, 200_000) : "";
  const sections = doc.type === "handbook" ? (patch.sections === undefined ? clone(current.sections) : normalizeSeedSections(patch.sections)) : [];
  return { title, description, slug, category, tags, content, sections };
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
      collaboratorDrafts: [],
      relations: [],
    };
    docs().push(doc);
    pushAudit({ actorId: actor.id, action: "document.created", targetType: "document", targetId: doc.id, severity: "info", summary: `Created ${input.type} draft “${title}”` });
    commit();
    return snapshot(doc);
  },

  async saveDraft(id, patch: SaveDraftInput) {
    const doc = editable(id);
    const actor = demoActor();
    await delay(0.5);
    if (typeof patch.baseDocumentUpdatedAt !== "string" || Date.parse(patch.baseDocumentUpdatedAt) !== Date.parse(doc.updatedAt)) {
      throw new DemoAccessError("The document changed in another session. Your local edits were kept; reload before saving again.");
    }
    const isCollaborator = doc.authorId !== actor.id && doc.collaborators.some((item) => item.staffId === actor.id);
    const existing = isCollaborator ? doc.collaboratorDrafts.find((draft) => draft.staffId === actor.id) : undefined;
    if (isCollaborator) {
      if (existing && (Date.parse(existing.updatedAt) !== Date.parse(patch.collaboratorDraftUpdatedAt ?? "") || existing.baseDocumentUpdatedAt !== doc.updatedAt)) {
        throw new DemoAccessError("This contributor draft changed or conflicts with newer author work. Your local edits were kept.");
      }
      if (!existing && patch.collaboratorDraftUpdatedAt !== null) throw new DemoAccessError("Reload the contributor draft before saving.");
      const current = existing?.payload ?? payloadFromDocument(doc);
      const payload = normalizeMockPayload(doc, patch, current);
      if (payload.slug !== doc.slug) assertSlugFree(doc.type, payload.slug, doc.id);
      const firstContribution = !existing;
      const now = nowIso();
      const next = {
        id: existing?.id ?? uid("CDR"), staffId: actor.id, payload,
        baseDocumentUpdatedAt: doc.updatedAt, createdAt: existing?.createdAt ?? now,
        updatedAt: now, conflicted: false,
      };
      doc.collaboratorDrafts = [...doc.collaboratorDrafts.filter((draft) => draft.staffId !== actor.id), next];
      pushAudit({ actorId: actor.id, action: "document.collaborator_draft_saved", targetType: "document", targetId: doc.id, severity: "info", summary: `Saved a separate contribution to “${doc.title}”` });
      if (firstContribution) pushNotification(doc.authorId, "document", "Contribution ready for review", `${staffName(actor.id)} saved a separate draft for “${doc.title}”.`, "/dashboard/tools/resources");
      commit();
      return snapshot(doc);
    }

    const payload = normalizeMockPayload(doc, patch, payloadFromDocument(doc));
    if (payload.slug !== doc.slug) {
      assertSlugFree(doc.type, payload.slug, doc.id);
      getState().documentSlugAliases.push({ id: uid("SAL"), documentId: doc.id, type: doc.type, slug: doc.slug, createdAt: nowIso() });
    }
    doc.title = payload.title;
    doc.description = payload.description;
    doc.slug = payload.slug;
    doc.tags = payload.tags;
    if (doc.type === "resource") {
      doc.category = payload.category;
      doc.content = payload.content;
    } else {
      doc.sections = payload.sections;
    }
    doc.hasDraft = true;
    touch(doc);
    pushAudit({ actorId: actor.id, action: "document.draft_saved", targetType: "document", targetId: doc.id, severity: "info", summary: `Saved draft for “${doc.title}”` });
    commit();
    return snapshot(doc);
  },

  async publish(id, options = {}) {
    const doc = publishable(id);
    await delay(0.7);
    const oldBody = doc.publishedAt === null
      ? { type: doc.type, content: "", sections: [] }
      : { type: doc.type, content: doc.publishedContent ?? "", sections: doc.publishedSections ?? [] };
    const newBody = { type: doc.type, content: doc.content, sections: doc.sections };
    const classification = classifyDocumentChange(oldBody, newBody);
    const taken = new Set(getState().documentRevisions.filter((revision) => revision.documentId === doc.id).map((revision) => revision.version));
    taken.add(doc.version);
    const baseVersion = doc.publishedAt === null ? "1.0.0" : normalizeVersion(doc.version);
    const version = doc.publishedAt === null && !taken.has(baseVersion)
      ? baseVersion
      : nextAvailableVersion(baseVersion, taken, classification.bump);
    const changeSummary = options.changeSummary?.trim() || (doc.publishedAt === null ? "Initial publication." : classification.reason);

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
      changeSummary,
      changedBy: demoActor().id,
      changedByName: staffName(demoActor().id),
      kind: "published",
      restoredFromVersion: null,
      createdAt: nowIso(),
    });
    pushAudit({ actorId: demoActor().id, action: "document.published", targetType: "document", targetId: doc.id, severity: "notice", summary: `Published “${doc.title}” as v${version}` });
    for (const collaborator of doc.collaborators) {
      if (collaborator.acknowledgedAt && collaborator.staffId !== demoActor().id) {
        pushNotification(collaborator.staffId, "document", "Document published", `“${doc.title}” was published as v${version}.`, "/dashboard/tools/resources");
      }
    }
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
    const revision = getState().documentRevisions.find((entry) => entry.id === revisionId && entry.documentId === documentId);
    if (!revision) throw new DemoAccessError("That version does not belong to this document.");

    doc.title = revision.title;
    doc.description = revision.description;
    doc.content = revision.content;
    doc.sections = clone(revision.sections);
    doc.publishedContent = doc.type === "resource" ? revision.content : "";
    doc.publishedSections = doc.type === "handbook" ? clone(revision.sections) : [];
    doc.status = "published";
    doc.version = revision.version;
    doc.hasDraft = false;
    doc.publishedAt = nowIso();
    doc.lastReviewedAt = nowIso();
    doc.archivedAt = null;
    touch(doc);

    pushAudit({ actorId: demoActor().id, action: "document.version_restored", targetType: "document", targetId: doc.id, severity: "warning", summary: `Restored “${doc.title}” to historical v${revision.version}`, detail: "Existing history retained; no new revision or version created." });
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
      doc.collaborators.push({ id: uid("COL"), staffId, role: "editor", addedBy: demoActor().id, createdAt: nowIso(), acknowledgedAt: null });
      pushAudit({ actorId: demoActor().id, action: "document.collaborator_added", targetType: "document", targetId: doc.id, severity: "info", summary: `Invited a collaborator to “${doc.title}”`, detail: staffName(staffId) });
      pushNotification(staffId, "document", "Collaboration invitation", `${staffName(demoActor().id)} invited you to contribute to “${doc.title}”. Acknowledge the invitation before editing.`, "/dashboard/tools/resources");
      commit();
    }
    return snapshot(doc);
  },

  async acknowledgeCollaborator(documentId) {
    const doc = findDoc(documentId);
    const collaborator = doc.collaborators.find((item) => item.staffId === demoActor().id);
    if (!collaborator) throw new DemoAccessError("You are not invited to collaborate on this document.");
    if (!collaborator.acknowledgedAt) {
      collaborator.acknowledgedAt = nowIso();
      pushAudit({ actorId: demoActor().id, action: "document.collaborator_acknowledged", targetType: "document", targetId: doc.id, severity: "info", summary: `Accepted the invitation to contribute to “${doc.title}”` });
      pushNotification(doc.authorId, "document", "Collaboration invitation accepted", `${staffName(demoActor().id)} accepted the invitation to “${doc.title}”.`, "/dashboard/tools/resources");
      commit();
    }
    return snapshot(doc);
  },

  async acceptCollaboratorDraft(documentId, staffId) {
    const doc = findDoc(documentId);
    if (!canManageCollaborators(doc, demoActor())) throw new DemoAccessError("Only the author can review contributions on this document.");
    const draft = doc.collaboratorDrafts.find((item) => item.staffId === staffId);
    if (!draft) throw new DemoAccessError("Contributor draft not found.");
    if (draft.conflicted || draft.baseDocumentUpdatedAt !== doc.updatedAt) {
      throw new DemoAccessError("This contribution is based on an older author copy. It is preserved for review, but cannot be accepted over newer work.");
    }
    const payload = normalizeMockPayload(doc, draft.payload, payloadFromDocument(doc));
    if (payload.slug !== doc.slug) {
      assertSlugFree(doc.type, payload.slug, doc.id);
      getState().documentSlugAliases.push({ id: uid("SAL"), documentId: doc.id, type: doc.type, slug: doc.slug, createdAt: nowIso() });
    }
    doc.title = payload.title;
    doc.description = payload.description;
    doc.slug = payload.slug;
    doc.tags = payload.tags;
    if (doc.type === "resource") {
      doc.category = payload.category;
      doc.content = payload.content;
    } else {
      doc.sections = payload.sections;
    }
    doc.hasDraft = true;
    doc.collaboratorDrafts = doc.collaboratorDrafts.filter((item) => item.staffId !== staffId);
    touch(doc);
    pushAudit({ actorId: demoActor().id, action: "document.collaborator_draft_accepted", targetType: "document", targetId: doc.id, severity: "info", summary: `Accepted ${staffName(staffId)}'s contribution to “${doc.title}”` });
    pushNotification(staffId, "document", "Contribution accepted", `Your contribution to “${doc.title}” was accepted into the author draft. The author still controls publication.`, "/dashboard/tools/resources");
    commit();
    return snapshot(doc);
  },

  async dismissCollaboratorDraft(documentId, staffId) {
    const doc = findDoc(documentId);
    if (!canManageCollaborators(doc, demoActor())) throw new DemoAccessError("Only the author can review contributions on this document.");
    if (!doc.collaboratorDrafts.some((item) => item.staffId === staffId)) throw new DemoAccessError("Contributor draft not found.");
    doc.collaboratorDrafts = doc.collaboratorDrafts.filter((item) => item.staffId !== staffId);
    pushAudit({ actorId: demoActor().id, action: "document.collaborator_draft_dismissed", targetType: "document", targetId: doc.id, severity: "warning", summary: `Dismissed ${staffName(staffId)}'s contribution to “${doc.title}”` });
    pushNotification(staffId, "document", "Contribution dismissed", `The author dismissed your contribution to “${doc.title}”.`, "/dashboard/tools/resources");
    commit();
    return snapshot(doc);
  },

  async removeCollaborator(documentId, staffId) {
    const doc = findDoc(documentId);
    if (!canManageCollaborators(doc, demoActor())) throw new DemoAccessError("Only the author can manage collaborators on this document.");
    await delay(0.4);
    if (doc.collaborators.some((c) => c.staffId === staffId)) {
      doc.collaborators = doc.collaborators.filter((c) => c.staffId !== staffId);
      doc.collaboratorDrafts = doc.collaboratorDrafts.filter((draft) => draft.staffId !== staffId);
      pushAudit({ actorId: demoActor().id, action: "document.collaborator_removed", targetType: "document", targetId: doc.id, severity: "info", summary: `Removed a collaborator from “${doc.title}”`, detail: staffName(staffId) });
      pushNotification(staffId, "document", "Collaboration ended", `Your access to “${doc.title}” was removed by the author.`, null);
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

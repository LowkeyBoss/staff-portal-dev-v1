/**
 * Candidate adapter for Handbook and Resource screens. Its `/documents*`
 * routes and DTO envelopes have not been verified against the external backend;
 * response checks below fail closed rather than treating missing fields as success.
 */
import type { HandbookArticle, Resource, ResourceCategory } from "@/lib/types";
import type { PortalDocument, DocumentRevision, DocumentType } from "@/lib/documents";
import { readingMinutes } from "@/lib/documents";
import type { DocumentCompareResult, DocumentsAdminService, HandbookService, ResourceService, SaveDraftInput } from "../types";
import { ApiError, apiRequest, requireApiEntity, requireApiEntityArray, requireApiNullableEntity, requireApiStringArray, requireApiObject } from "./client";

const SERVICE = "Documents service";
const request = <T,>(path: string, init?: RequestInit): Promise<T> => apiRequest<T>(path, init);

/** Reader-facing body: published copy when there is one, working copy otherwise. */
const liveContent = (doc: PortalDocument) => doc.publishedContent ?? doc.content;
const liveSections = (doc: PortalDocument) => doc.publishedSections ?? doc.sections;

export function toHandbookArticle(doc: PortalDocument): HandbookArticle {
  if (!Array.isArray(liveSections(doc))) throw new ApiError(502, "The documents service returned invalid handbook sections.", "invalid_response");
  return {
    id: doc.id,
    slug: doc.slug,
    title: doc.title,
    description: doc.description,
    authorId: doc.authorId,
    version: doc.version,
    updatedAt: doc.publishedAt ?? doc.updatedAt,
    sections: liveSections(doc).map((section) => ({ id: section.id, heading: section.heading, body: section.body })),
  };
}

const RESOURCE_CATEGORIES: readonly ResourceCategory[] = ["handbook", "templates", "guides", "policies"];
export function toResource(doc: PortalDocument): Resource {
  const content = liveContent(doc);
  if (!doc.category || !RESOURCE_CATEGORIES.includes(doc.category as ResourceCategory)) {
    throw new ApiError(502, "The documents service returned a resource without a recognized category.", "invalid_response");
  }
  if (!Array.isArray(doc.tags)) throw new ApiError(502, "The documents service returned invalid resource tags.", "invalid_response");
  return {
    id: doc.id,
    slug: doc.slug,
    title: doc.title,
    category: doc.category as ResourceCategory,
    description: doc.description,
    content,
    authorId: doc.authorId,
    version: doc.version,
    readTime: readingMinutes(content),
    tags: doc.tags,
    createdAt: doc.createdAt,
    updatedAt: doc.publishedAt ?? doc.updatedAt,
  };
}

const listDocuments = async (type: DocumentType, scope: "reader" | "manage" = "reader") => {
  const payload = await request<unknown>(`/documents?type=${type}${scope === "manage" ? "&scope=manage" : ""}`);
  return requireApiEntityArray<PortalDocument>(payload, "documents", SERVICE);
};

const getDocument = async (type: DocumentType, slug: string) => {
  const payload = await request<unknown>(`/documents?type=${type}&slug=${encodeURIComponent(slug)}`);
  return requireApiNullableEntity<PortalDocument>(payload, "document", SERVICE);
};

const documentFrom = (payload: unknown) => requireApiEntity<PortalDocument>(payload, "document", SERVICE);

export const apiHandbookService: HandbookService = {
  async list() {
    return (await listDocuments("handbook")).map(toHandbookArticle);
  },
  async getBySlug(slug) {
    const doc = await getDocument("handbook", slug);
    return doc ? toHandbookArticle(doc) : null;
  },
};

export const apiResourceService: ResourceService = {
  async list() {
    return (await listDocuments("resource")).map(toResource);
  },
  async getBySlug(slug) {
    const doc = await getDocument("resource", slug);
    return doc ? toResource(doc) : null;
  },
  /** The API derives the account from its session; the unused user id is not sent. */
  async getFavorites() {
    const payload = await request<unknown>("/documents/bookmarks");
    return requireApiStringArray(payload, "bookmarks", "Bookmarks service");
  },
  async toggleFavorite(_userId, resourceId) {
    const payload = await request<unknown>("/documents/bookmarks", {
      method: "POST",
      body: JSON.stringify({ documentId: resourceId }),
    });
    return requireApiStringArray(payload, "bookmarks", "Bookmarks service");
  },
};

/** Candidate management calls; every write requires a returned entity/list. */
export const apiDocumentsAdminService: DocumentsAdminService = {
  list: (type: DocumentType) => listDocuments(type, "manage"),
  get: (type: DocumentType, slug: string) => getDocument(type, slug),

  async create(input: {
    type: DocumentType; title: string; description?: string; category?: string | null;
    tags?: string[]; content?: string; sections?: { heading: string; body: string }[]; slug?: string;
  }) {
    return documentFrom(await request<unknown>("/documents", { method: "POST", body: JSON.stringify(input) }));
  },

  async saveDraft(id: string, patch: SaveDraftInput) {
    return documentFrom(await request<unknown>("/documents", { method: "PATCH", body: JSON.stringify({ id, action: "save", ...patch }) }));
  },

  /** Version numbers and their change classification are expected from the server. */
  async publish(id: string, options?: { changeSummary?: string }) {
    return documentFrom(await request<unknown>("/documents", {
      method: "PATCH", body: JSON.stringify({ id, action: "publish", ...options }),
    }));
  },

  async setHidden(id: string, hidden: boolean) {
    return documentFrom(await request<unknown>("/documents", {
      method: "PATCH", body: JSON.stringify({ id, action: hidden ? "hide" : "show" }),
    }));
  },

  /** Soft delete. Historical revisions are retained if the backend supports this route. */
  async archive(id: string) {
    return documentFrom(await request<unknown>("/documents", { method: "PATCH", body: JSON.stringify({ id, action: "archive" }) }));
  },

  async restoreArchived(id: string) {
    return documentFrom(await request<unknown>("/documents", { method: "PATCH", body: JSON.stringify({ id, action: "unarchive" }) }));
  },

  async reorder(type: DocumentType, order: string[]) {
    const payload = await request<unknown>("/documents/order", { method: "PATCH", body: JSON.stringify({ type, order }) });
    return requireApiEntityArray<PortalDocument>(payload, "documents", SERVICE);
  },

  async revisions(documentId: string) {
    const payload = await request<unknown>(`/documents/revisions?documentId=${encodeURIComponent(documentId)}`);
    return requireApiEntityArray<DocumentRevision>(payload, "revisions", SERVICE);
  },

  async compare(documentId: string, from: string, to = "current") {
    const payload = await request<unknown>(
      `/documents/revisions?documentId=${encodeURIComponent(documentId)}&compare=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    );
    const result = requireApiObject(payload, SERVICE);
    if (!Array.isArray(result.revisions) || !result.diff || typeof result.diff !== "object") {
      throw new ApiError(502, "The documents service returned an invalid revision comparison.", "invalid_response");
    }
    return result as unknown as DocumentCompareResult;
  },

  /** Restore points the current copy at an existing revision without adding a new version. */
  async restoreRevision(documentId: string, revisionId: string) {
    return documentFrom(await request<unknown>("/documents/revisions", {
      method: "POST", body: JSON.stringify({ documentId, revisionId }),
    }));
  },

  /** Collaborators are expected to be authorized by the backend; that behavior is unverified. */
  async addCollaborator(documentId: string, staffId: string) {
    return documentFrom(await request<unknown>("/documents/collaborators", {
      method: "POST", body: JSON.stringify({ documentId, staffId }),
    }));
  },

  async acknowledgeCollaborator(documentId: string) {
    return documentFrom(await request<unknown>("/documents/collaborators", {
      method: "PATCH", body: JSON.stringify({ action: "acknowledge", documentId }),
    }));
  },

  async acceptCollaboratorDraft(documentId: string, staffId: string) {
    return documentFrom(await request<unknown>("/documents/collaborators", {
      method: "PATCH", body: JSON.stringify({ action: "accept", documentId, staffId }),
    }));
  },

  async dismissCollaboratorDraft(documentId: string, staffId: string) {
    return documentFrom(await request<unknown>("/documents/collaborators", {
      method: "PATCH", body: JSON.stringify({ action: "dismiss", documentId, staffId }),
    }));
  },

  async removeCollaborator(documentId: string, staffId: string) {
    return documentFrom(await request<unknown>("/documents/collaborators", {
      method: "DELETE", body: JSON.stringify({ documentId, staffId }),
    }));
  },
};

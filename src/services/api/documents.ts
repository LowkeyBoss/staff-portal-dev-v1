/**
 * API-backed documentation services.
 *
 * The portal's Handbook and Resources screens keep speaking in their existing
 * `HandbookArticle` / `Resource` shapes; this module is the only place that
 * knows those are two projections of the same `documents` table. Everything
 * goes over `/api/documents*`, so authorization stays on the server.
 */
import { APP_CONFIG } from "@/config/app.config";
import type { HandbookArticle, Resource, ResourceCategory } from "@/lib/types";
import type { PortalDocument, DocumentRevision, DocumentType } from "@/lib/documents";
import { readingMinutes } from "@/lib/documents";
import type { HandbookService, ResourceService } from "../types";
import { ApiError } from "./permissions";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${APP_CONFIG.api.baseUrl}${path}`, {
    ...init,
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, (data as { error?: string }).error ?? "Request failed.");
  return data as T;
}

/** Reader-facing body: published copy when there is one, working copy otherwise. */
const liveContent = (doc: PortalDocument) => doc.publishedContent ?? doc.content;
const liveSections = (doc: PortalDocument) => doc.publishedSections ?? doc.sections;

export function toHandbookArticle(doc: PortalDocument): HandbookArticle {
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

export function toResource(doc: PortalDocument): Resource {
  const content = liveContent(doc);
  return {
    id: doc.id,
    slug: doc.slug,
    title: doc.title,
    category: (doc.category ?? "guides") as ResourceCategory,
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

const listDocuments = (type: DocumentType, scope: "reader" | "manage" = "reader") =>
  request<{ documents: PortalDocument[] }>(`/documents?type=${type}${scope === "manage" ? "&scope=manage" : ""}`)
    .then((d) => d.documents);

const getDocument = (type: DocumentType, slug: string) =>
  request<{ document: PortalDocument | null }>(`/documents?type=${type}&slug=${encodeURIComponent(slug)}`)
    .then((d) => d.document);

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
  /**
   * Bookmarks are per-user and the server derives the staff id from the
   * session, so the `userId` argument is intentionally not sent.
   */
  async getFavorites() {
    return (await request<{ documentIds: string[] }>("/documents/bookmarks")).documentIds;
  },
  async toggleFavorite(_userId, resourceId) {
    const data = await request<{ documentIds: string[] }>("/documents/bookmarks", {
      method: "POST",
      body: JSON.stringify({ documentId: resourceId }),
    });
    return data.documentIds;
  },
};

/**
 * Management surface used by the Handbook, Resource and Article manager tools.
 * Every call is permission checked server-side; these helpers only shape the
 * request.
 */
export const documentsAdminService = {
  list: (type: DocumentType) => listDocuments(type, "manage"),
  get: (type: DocumentType, slug: string) => getDocument(type, slug),

  create: (input: {
    type: DocumentType; title: string; description?: string; category?: string | null;
    tags?: string[]; content?: string; sections?: { heading: string; body: string }[]; slug?: string;
  }) => request<{ document: PortalDocument }>("/documents", { method: "POST", body: JSON.stringify(input) }).then((d) => d.document),

  saveDraft: (id: string, patch: {
    title?: string; description?: string; slug?: string; category?: string | null;
    tags?: string[]; content?: string; sections?: { id?: string; heading: string; body: string }[];
  }) => request<{ document: PortalDocument }>("/documents", {
    method: "PATCH", body: JSON.stringify({ id, action: "save", ...patch }),
  }).then((d) => d.document),

  /** Version numbers are derived on the server; callers only pick the bump size. */
  publish: (id: string, options?: { changeSummary?: string; bump?: "major" | "minor" | "patch" }) =>
    request<{ document: PortalDocument }>("/documents", {
      method: "PATCH", body: JSON.stringify({ id, action: "publish", ...options }),
    }).then((d) => d.document),

  setHidden: (id: string, hidden: boolean) =>
    request<{ document: PortalDocument }>("/documents", {
      method: "PATCH", body: JSON.stringify({ id, action: hidden ? "hide" : "show" }),
    }).then((d) => d.document),

  /** Soft delete. Historical revisions are retained. */
  archive: (id: string) =>
    request<{ document: PortalDocument }>("/documents", {
      method: "PATCH", body: JSON.stringify({ id, action: "archive" }),
    }).then((d) => d.document),

  restoreArchived: (id: string) =>
    request<{ document: PortalDocument }>("/documents", {
      method: "PATCH", body: JSON.stringify({ id, action: "unarchive" }),
    }).then((d) => d.document),

  reorder: (type: DocumentType, order: string[]) =>
    request<{ documents: PortalDocument[] }>("/documents/order", {
      method: "PATCH", body: JSON.stringify({ type, order }),
    }).then((d) => d.documents),

  revisions: (documentId: string) =>
    request<{ revisions: DocumentRevision[] }>(`/documents/revisions?documentId=${encodeURIComponent(documentId)}`)
      .then((d) => d.revisions),

  compare: (documentId: string, from: string, to = "current") =>
    request<{ diff: { kind: "add" | "remove" | "same"; text: string }[]; stats: { added: number; removed: number } }>(
      `/documents/revisions?documentId=${encodeURIComponent(documentId)}&compare=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    ),

  /** Restoring republishes the old content as a brand new version. */
  restoreRevision: (documentId: string, version: string) =>
    request<{ document: PortalDocument }>("/documents/revisions", {
      method: "POST", body: JSON.stringify({ documentId, version }),
    }).then((d) => d.document),

  /**
   * Collaborators are always added as editors. Publishing stays with the
   * author, so the role is fixed on the server rather than chosen here.
   */
  addCollaborator: (documentId: string, staffId: string) =>
    request<{ document: PortalDocument }>("/documents/collaborators", {
      method: "POST", body: JSON.stringify({ documentId, staffId }),
    }).then((d) => d.document),

  removeCollaborator: (documentId: string, staffId: string) =>
    request<{ document: PortalDocument }>("/documents/collaborators", {
      method: "DELETE", body: JSON.stringify({ documentId, staffId }),
    }).then((d) => d.document),

};

export type DocumentsAdminService = typeof documentsAdminService;

import { handbookSeed, resourceSeed, DUPLICATE_PAIRS, type SeedDocument } from "@/data/documents-seed";
import type { DocumentRevision, PortalDocument } from "@/lib/documents";

/**
 * Demo seeding for the documentation library.
 *
 * The conversion rules (Carlos authorship, semver normalisation, stable
 * section ids, duplicate-pair linking) all live in `src/data/documents-seed.ts`
 * and are shared with the production migration script; this module only turns
 * the neutral seed rows into the runtime `PortalDocument` shape the mock
 * store keeps. The demo therefore shows exactly what a migrated production
 * database will contain.
 */

/** Demo document ids keep the legacy `HB-` / `RS-` form so bookmarks survive. */
export function demoDocumentId(type: "handbook" | "resource", slug: string): string {
  return `${type === "handbook" ? "HB" : "RS"}-${slug}`;
}

function toDocument(seed: SeedDocument): PortalDocument {
  const id = demoDocumentId(seed.type, seed.slug);
  const updatedAt = new Date(Date.now() - seed.daysAgo * 86_400_000).toISOString();
  return {
    id,
    type: seed.type,
    slug: seed.slug,
    title: seed.title,
    description: seed.description,
    content: seed.content,
    sections: seed.sections,
    // Imported documents are live: the published snapshot equals the legacy body.
    publishedContent: seed.type === "resource" ? seed.content : "",
    publishedSections: seed.type === "handbook" ? seed.sections : [],
    category: (seed.category ?? null) as PortalDocument["category"],
    tags: seed.tags,
    authorId: seed.authorId,
    status: seed.status,
    hidden: seed.hidden,
    position: seed.position,
    version: seed.version,
    hasDraft: false,
    publishedAt: updatedAt,
    lastReviewedAt: updatedAt,
    archivedAt: null,
    createdBy: seed.authorId,
    updatedBy: seed.authorId,
    createdAt: updatedAt,
    updatedAt,
    collaborators: [],
    collaboratorDrafts: [],
    relations: [],
  };
}

/** Applies the duplicate/canonical pairs the audit identified. */
function applyRelations(documents: PortalDocument[]): void {
  for (const pair of DUPLICATE_PAIRS) {
    const resource = documents.find((d) => d.type === "resource" && d.slug === pair.resource);
    const handbook = documents.find((d) => d.type === "handbook" && d.slug === pair.handbook);
    if (!resource || !handbook) continue;
    resource.relations.push({
      id: `REL-${pair.resource}-${pair.handbook}`,
      documentId: resource.id,
      relatedDocumentId: handbook.id,
      kind: pair.kind,
      note: pair.conflict ?? null,
    });
  }
}

export function seedDemoDocuments(): PortalDocument[] {
  const documents = [...handbookSeed(), ...resourceSeed()].map(toDocument);
  applyRelations(documents);
  return documents;
}

/** The migration writes one revision per document so history is never empty. */
export function initialRevision(doc: PortalDocument): DocumentRevision {
  return {
    id: `REV-${doc.id}-initial`,
    documentId: doc.id,
    version: doc.version,
    title: doc.title,
    description: doc.description,
    content: doc.content,
    sections: doc.sections,
    changeSummary: "Imported during the documentation migration.",
    changedBy: doc.createdBy,
    changedByName: null,
    kind: "published",
    restoredFromVersion: null,
    createdAt: doc.publishedAt ?? doc.createdAt,
  };
}

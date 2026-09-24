import { test } from "node:test";
import assert from "node:assert/strict";
import { loader } from "./helpers/load-ts.mjs";

const load = loader();
const documents = load("src/lib/documents.ts");

/** Actor whose permission set covers every documentation permission by default. */
const ALL = [
  "manage:handbook", "publish:handbook", "restore:handbook_versions",
  "view:resource_manager", "create:resources", "publish:own_resources",
  "manage:resources", "restore:resource_versions",
  "manage:other_authors_articles", "view:handbook_manager",
];

function actor(overrides = {}) {
  const grants = new Set(overrides.grants ?? []);
  const denies = new Set(overrides.denies ?? []);
  // Grants always win; the union is built from ALL minus denies, plus grants.
  return { id: overrides.id ?? "PH-0099", permissions: [...ALL.filter((p) => !denies.has(p)), ...grants] };
}

function collab(staffId, acknowledgedAt = "2026-01-01T00:00:00.000Z") {
  return { id: `C-${staffId}`, staffId, role: "editor", addedBy: "PH-0001", createdAt: "2026-01-01T00:00:00.000Z", acknowledgedAt };
}

function doc(overrides = {}) {
  return {
    id: "HB-x",
    type: "handbook",
    slug: "x",
    title: "X",
    description: "X chapter",
    content: "",
    sections: [{ id: "intro", heading: "Intro", body: "Body" }],
    publishedContent: null,
    publishedSections: null,
    category: null,
    tags: [],
    authorId: "PH-0001",
    collaborators: [],
    relations: [],
    status: "published",
    hidden: false,
    position: 0,
    version: "1.0.0",
    hasDraft: false,
    publishedAt: "2026-01-01T00:00:00.000Z",
    lastReviewedAt: "2026-01-01T00:00:00.000Z",
    archivedAt: null,
    createdBy: "PH-0001",
    updatedBy: "PH-0001",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

/* ---------------- slugs ---------------- */

test("slugify: deterministic, diacritics stripped, never positional", () => {
  assert.equal(documents.slugify("Becoming a Moderator: Every Stage"), "becoming-a-moderator-every-stage");
  assert.equal(documents.slugify("C++ && Node!!"), "c-node");
  assert.equal(documents.slugify("Déjà Vu"), "deja-vu");
  assert.equal(documents.slugify("   "), "");
  // Long titles are capped so URLs stay sane.
  assert.ok(documents.slugify("word ".repeat(40)).length <= 80);
});

test("uniqueSlug: collision suffixes, no unsluggable-1 identity", () => {
  const taken = new Set(["welcome"]);
  assert.equal(documents.uniqueSlug("welcome", taken), "welcome-2");
  assert.equal(documents.uniqueSlug("welcome", taken), "welcome-3");
  assert.equal(documents.uniqueSlug("", taken), "section");
});

/* ---------------- headings / anchors ---------------- */

test("extractHeadings: skips fenced code, dedupes ids", () => {
  const md = "# Top\n\n```\n# not a heading\n```\n\n## First Section\n\n### Nested\n\n## First Section\n";
  const headings = documents.extractHeadings(md);
  assert.deepEqual(headings.map((h) => h.id), ["top", "first-section", "nested", "first-section-2"]);
  assert.deepEqual(headings.map((h) => h.level), [1, 2, 3, 2]);
  // Markdown emphasis inside a heading does not leak into the anchor text.
  const emphasis = documents.extractHeadings("## **Bold** and `code`");
  assert.equal(emphasis[0].text, "Bold and code");
});

test("sectionHeadings: handbook chapters get stable section anchors", () => {
  const sections = [
    { id: "one", heading: "One", body: "text\n\n### Detail A\n\nmore" },
    { id: "one-2", heading: "One", body: "### Detail A\n" },
  ];
  const headings = documents.sectionHeadings(sections);
  assert.deepEqual(headings.map((h) => h.id), ["one", "detail-a", "one-2", "detail-a-2"]);
  // Body headings are never level 2 — sections own level 2.
  assert.deepEqual(headings.map((h) => h.level), [2, 3, 2, 3]);
});

/* ---------------- versioning ---------------- */

test("versions: parse, deterministic next, never backwards", () => {
  assert.deepEqual(documents.parseVersion("2.6.3"), [2, 6, 3]);
  assert.deepEqual(documents.parseVersion("2.6"), [1, 0, 0]); // malformed inputs fall to 1.0.0
  assert.equal(documents.nextVersion("2.6.3"), "2.7.0"); // minor default
  assert.equal(documents.nextVersion("2.6.3", "patch"), "2.6.4");
  assert.equal(documents.nextVersion("2.9.9", "major"), "3.0.0");
});

test("nextAvailableVersion: skips versions already in history (no dupes)", () => {
  assert.equal(documents.nextAvailableVersion("2.6.0", ["2.7.0"], "minor"), "2.8.0");
  assert.equal(documents.nextAvailableVersion("2.6.0", [], "patch"), "2.6.1");
});

test("normalizeVersion: legacy two-part values become semver", () => {
  assert.equal(documents.normalizeVersion("2.6"), "2.6.0");
  assert.equal(documents.normalizeVersion("3"), "3.0.0");
  assert.equal(documents.normalizeVersion("2.6.1"), "2.6.1");
  assert.equal(documents.normalizeVersion(""), "1.0.0");
});

/* ---------------- body helpers ---------------- */

test("documentBody: resource content vs handbook sections", () => {
  const resource = doc({ type: "resource", content: "a b c", sections: [] });
  const handbook = doc({ sections: [{ id: "1", heading: "One", body: "x" }, { id: "2", heading: "Two", body: "y" }] });
  assert.equal(documents.documentBody(resource), "a b c");
  assert.equal(documents.documentBody(handbook), "## One\n\nx\n\n## Two\n\ny");
});

test("readingMinutes: derived, 200wpm, rounded up with a one-minute minimum", () => {
  assert.equal(documents.readingMinutes(""), 1);
  assert.equal(documents.readingMinutes("word ".repeat(200)), 1);
  assert.equal(documents.readingMinutes("word ".repeat(201)), 2);
  assert.equal(documents.readingMinutes("word ".repeat(400)), 2);
});

test("document version classification is content-based and deterministic", () => {
  const resource = (content) => ({ type: "resource", content, sections: [] });
  const handbook = (sections) => ({ type: "handbook", content: "", sections });
  const before = resource("alpha beta gamma");
  assert.equal(documents.classifyDocumentChange(before, resource("alpha  beta\ngamma")).bump, "patch");
  assert.equal(documents.classifyDocumentChange(before, resource("alpha beta revised")).bump, "minor");

  const longBefore = resource(Array.from({ length: 600 }, (_, i) => `word${i}`).join(" "));
  const longAfter = resource(Array.from({ length: 200 }, (_, i) => `word${i}`).join(" "));
  const major = documents.classifyDocumentChange(longBefore, longAfter);
  assert.equal(major.bump, "major");
  assert.equal(major.removedWords, 400);

  const sections = Array.from({ length: 6 }, (_, i) => ({ id: `section-${i + 1}`, heading: `Section ${i + 1}`, body: `Content ${i + 1}` }));
  const removed = documents.classifyDocumentChange(handbook(sections), handbook(sections.slice(3)));
  assert.equal(removed.bump, "major");
  assert.equal(removed.removedSections, 3);
  const reordered = documents.classifyDocumentChange(handbook(sections), handbook([...sections].reverse()));
  assert.equal(reordered.bump, "minor");
});

/* ---------------- diffing ---------------- */

test("diffLines: exact adds/removes via LCS", () => {
  const out = documents.diffLines("alpha\nbeta\ngamma", "alpha\nbeta\ndelta\ngamma");
  assert.deepEqual(out.map((l) => l.kind), ["same", "same", "added", "same"]);
  assert.deepEqual(out.map((l) => l.text), ["alpha", "beta", "delta", "gamma"]);
  const { added, removed } = documents.diffStats(out);
  assert.equal(added, 1);
  assert.equal(removed, 0);
});

test("diffLines: replace shows remove then add, empty bodies do not produce phantom lines", () => {
  const out = documents.diffLines("", "one\ntwo");
  assert.deepEqual(out.map((l) => l.kind), ["added", "added"]);
  const replaced = documents.diffLines("a\nb", "a\nc");
  assert.deepEqual(replaced.map((l) => l.text), ["a", "b", "c"]);
  assert.deepEqual(replaced.map((l) => l.kind), ["same", "removed", "added"]);
});

/* ---------------- policy: editing ---------------- */

test("handbook editing: manage:handbook only, authorship is irrelevant", () => {
  const handbook = doc();
  assert.ok(documents.canEditDocument(handbook, actor()));
  assert.ok(!documents.canEditDocument(handbook, actor({ denies: ALL })));
  // Even Carlos cannot edit his own chapter without the handbook permission.
  assert.ok(!documents.canEditDocument(handbook, actor({ id: "PH-0001", denies: ALL })));
});

test("resource editing: explicit collaborator acknowledgement is required", () => {
  const invited = doc({ type: "resource", collaborators: [collab("PH-0099", null)] });
  const accepted = doc({ type: "resource", collaborators: [collab("PH-0099")] });
  const invitedActor = actor({ denies: ["create:resources", "manage:resources"] });
  assert.ok(!documents.canEditDocument(invited, invitedActor));
  assert.ok(documents.canEditDocument(accepted, invitedActor), "the explicit invitation grants per-document editing after acknowledgement");
});

test("resource editing: author, acknowledged collaborator, or manager", () => {
  const mine = doc({ type: "resource", authorId: "PH-0099" });
  const collabDoc = doc({ type: "resource", collaborators: [collab("PH-0099")] });
  const strangerDoc = doc({ type: "resource" });
  const creatorOnly = actor({ denies: ["manage:resources", "manage:handbook"] });
  assert.ok(documents.canEditDocument(mine, creatorOnly));
  assert.ok(documents.canEditDocument(collabDoc, creatorOnly));
  assert.ok(!documents.canEditDocument(strangerDoc, creatorOnly));
  // A full manager edits anything.
  assert.ok(documents.canEditDocument(strangerDoc, actor()));
});

/* ---------------- policy: publishing (the core spec rule) ---------------- */

test("publishing: handbook needs publish:handbook; resource needs author + publish:own_resources", () => {
  const handbook = doc();
  assert.ok(documents.canPublishDocument(handbook, actor()));
  assert.ok(!documents.canPublishDocument(handbook, actor({ denies: ["publish:handbook"] })));

  const mine = doc({ type: "resource", authorId: "PH-0099" });
  const collabDoc = doc({ type: "resource", collaborators: [collab("PH-0099")] });
  const managerDoc = doc({ type: "resource" });
  assert.ok(documents.canPublishDocument(mine, actor({ denies: ["manage:resources"] })));
  // Collaborators edit but CANNOT publish — this is the explicit default rule.
  assert.ok(!documents.canPublishDocument(collabDoc, actor({ denies: ["manage:resources"] })));
  // Anyone else fails without manage:resources.
  assert.ok(!documents.canPublishDocument(managerDoc, actor({ denies: ["manage:resources"] })));
  assert.ok(documents.canPublishDocument(managerDoc, actor()));
  // The owner of the doc cannot publish without the publish permission itself.
  assert.ok(!documents.canPublishDocument(mine, actor({ denies: ["manage:resources", "publish:own_resources"] })));
});

test("collaborators management: author or manager only", () => {
  const mine = actor({ id: "PH-0001" });
  const collabActor = actor({ id: "PH-0099", denies: ["manage:resources", "manage:other_authors_articles", "manage:handbook"] });
  const resource = doc({ type: "resource", collaborators: [collab("PH-0099")] });
  assert.ok(documents.canManageCollaborators(resource, mine));
  assert.ok(!documents.canManageCollaborators(resource, collabActor));
  assert.ok(documents.canManageCollaborators(resource, actor({ denies: ["manage:resources"] }))); // manage:other_authors_articles
});

test("version restore: handbook and resource permissions are separate", () => {
  const handbook = doc();
  const resource = doc({ type: "resource", authorId: "PH-0099" });
  assert.ok(documents.canRestoreVersions(handbook, actor({ denies: ["restore:resource_versions"] })));
  assert.ok(!documents.canRestoreVersions(handbook, actor({ denies: ["restore:handbook_versions"] })));
  assert.ok(documents.canRestoreVersions(resource, actor({ id: "PH-0099", denies: ALL, grants: ["restore:resource_versions"] })));
  assert.ok(!documents.canRestoreVersions(resource, actor({ id: "PH-0099", denies: ALL })));
});

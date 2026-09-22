import { test } from "node:test";
import assert from "node:assert/strict";
import { loader } from "./helpers/load-ts.mjs";

const load = loader();
const { handbookSeed, resourceSeed, DUPLICATE_PAIRS, CONTENT_REVIEW_NOTES, HANDBOOK_AUTHOR_ID } = load("src/data/documents-seed.ts");
const { slugify, SEMVER_RE } = load("src/lib/documents.ts");
const knowledge = load("src/data/knowledge.ts");

const handbook = handbookSeed();
const resources = resourceSeed();

test("every handbook chapter belongs to Carlos (PH-0001) at the data model level", () => {
  assert.ok(handbook.length >= 10, "expected the full chapter curriculum");
  for (const chapter of handbook) {
    assert.equal(chapter.authorId, HANDBOOK_AUTHOR_ID, `${chapter.slug} is authored by ${chapter.authorId}`);
  }
  // The legacy resource-adjacent data still credits other authors somewhere,
  // proving the migration really does something rather than no-op.
  assert.ok(resources.some((r) => r.authorId !== HANDBOOK_AUTHOR_ID), "resources should keep their genuine authors");
});

test("resources keep their genuine authors untouched", () => {
  const bySlugLegacy = new Map((knowledge.RESOURCES ?? []).map((r) => [r.slug, r.authorId]));
  for (const resource of resources) {
    const legacy = bySlugLegacy.get(resource.slug);
    if (legacy) assert.equal(resource.authorId, legacy, `${resource.slug} authorship changed during migration`);
  }
});

test("slugs are unique within each library and URL-safe", () => {
  for (const docs of [handbook, resources]) {
    const slugs = new Set(docs.map((d) => d.slug));
    assert.equal(slugs.size, docs.length, "duplicate slug inside one library");
  }
  for (const slug of new Set([...handbook, ...resources].map((d) => d.slug))) {
    assert.ok(/^[a-z0-9-]+$/.test(slug), `${slug} is not URL-safe`);
  }
});

test("cross-library slug sharing only happens for the flagged duplicates", () => {
  const handbookSlugs = new Set(handbook.map((d) => d.slug));
  const shared = resources.filter((r) => handbookSlugs.has(r.slug)).map((r) => r.slug);
  const paired = new Set(DUPLICATE_PAIRS.map((p) => p.resource));
  for (const slug of shared) assert.ok(paired.has(slug), `${slug} shares a slug across libraries without a relation`);
});

test("versions are normalized to semver", () => {
  for (const doc of [...handbook, ...resources]) {
    assert.match(doc.version, SEMVER_RE, `${doc.slug} version ${doc.version} is not semver`);
  }
});

test("handbook positions are ascending and sections keep stable heading-derived ids", () => {
  const positions = handbook.map((c) => c.position);
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  for (const chapter of handbook) {
    assert.ok(chapter.sections.length > 0, `${chapter.slug} has no sections`);
    const ids = new Set(chapter.sections.map((s) => s.id));
    assert.equal(ids.size, chapter.sections.length, `${chapter.slug} has duplicate section ids`);
    for (const section of chapter.sections) {
      // Ids derive from headings, never from array position.
      assert.equal(section.id.startsWith(`${slugify(section.heading)}`) || slugify(section.heading) === "", true,
        `${chapter.slug}/${section.id} does not derive from its heading`);
    }
  }
});

test("duplicate pairs link real documents and conflicts carry an explanation", () => {
  assert.ok(DUPLICATE_PAIRS.length >= 6, "the audit identified at least six duplicates");
  for (const pair of DUPLICATE_PAIRS) {
    const resource = resources.find((r) => r.slug === pair.resource);
    const chapter = handbook.find((h) => h.slug === pair.handbook);
    assert.ok(resource, `DUPLICATE_PAIRS references unknown resource ${pair.resource}`);
    assert.ok(chapter, `DUPLICATE_PAIRS references unknown chapter ${pair.handbook}`);
    assert.ok(["canonical_source", "related", "supersedes", "superseded_by"].includes(pair.kind));
    if (pair.conflict) assert.ok(pair.conflict.length > 40, "conflict notes must explain the disagreement");
  }
});

test("the known v2.6 staff-expectations contradiction is surfaced, not resolved", () => {
  const pair = DUPLICATE_PAIRS.find((p) => p.resource === "staff-expectations");
  assert.ok(pair?.conflict, "staff-expectations conflict must be flagged for human review");
  const chapter = handbook.find((h) => h.slug === "staff-expectations");
  const resource = resources.find((r) => r.slug === "staff-expectations");
  assert.equal(chapter.version, "2.6.0");
  assert.equal(resource.version, "2.6.0");
  // The texts really do differ — a blind de-dupe would have lost content.
  assert.ok(chapter.sections.some((s) => s.heading === "Activity minimums"));
  assert.ok(resource.content.includes("| Moderator | 4 active days | 15 |"));
  assert.notEqual(chapter.sections.map((s) => s.body).join("\n"), resource.content);
});

test("review notes exist for the two known content contradictions", () => {
  assert.equal(CONTENT_REVIEW_NOTES.length, 2);
  const scopes = CONTENT_REVIEW_NOTES.map((n) => n.scope);
  assert.ok(scopes.includes("staff-expectations"));
  assert.ok(scopes.includes("punishments"));
  for (const note of CONTENT_REVIEW_NOTES) assert.ok(note.summary.length > 40);
});

test("migration leaves no hidden, archived or draft rows behind", () => {
  for (const doc of [...handbook, ...resources]) {
    assert.equal(doc.status, "published");
    assert.equal(doc.hidden, false);
  }
});

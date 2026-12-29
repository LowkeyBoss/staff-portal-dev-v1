import { test } from "node:test";
import assert from "node:assert/strict";

/**
 * Behavioral tests for the demo documentation backend. The demo services are
 * the browser's data layer for the Handbook/Resource/Article managers, so the
 * same access rules the API enforces must hold here: draft/publish split,
 * author-only publishing, collaborator restrictions, IDOR, deny-wins
 * overrides, slug redirects and calendar-management permissions.
 *
 * A minimal window/localStorage shim stands in for the browser session; the
 * services use it exactly the way the portal's role switcher does.
 */

function makeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    clear: () => m.clear(),
  };
}
globalThis.window = { localStorage: makeStorage(), sessionStorage: makeStorage() };

const { loader } = await import("./helpers/load-ts.mjs");
const load = loader({ stubs: {} });
const services = load("src/services/index.ts");
const store = load("src/services/mock/store.ts");
const { DemoAccessError } = load("src/services/mock/security.ts");

const admin = services.documentsAdminService;
const handbookService = services.handbookService;
const resourceService = services.resourceService;
const calendarService = services.calendarService;

/** Switch the demo session the same way the role switcher does. */
function login(staffId) {
  if (staffId == null) window.localStorage.removeItem("ph.session");
  else window.localStorage.setItem("ph.session", JSON.stringify({ userId: staffId }));
}

async function authorizeAuthor(){
  login(null);for(const permission of ['publish:own_resources','restore:resource_versions'])await services.permissionsService.setOverride({scope:'user',target:'PH-0005',permission,effect:'allow'},'PH-0001');
}
function uniq(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

async function denied(fn, message) {
  await assert.rejects(fn, (err) => {
    assert.ok(err instanceof DemoAccessError, `${message}: expected DemoAccessError, got ${err}`);
    return true;
  });
}

test("reader sees the migrated library: 12 Carlos chapters, no drafts", async () => {
  login(null); // default demo user is the Owner, Carlos
  const chapters = await handbookService.list();
  assert.equal(chapters.length, 12);
  for (const chapter of chapters) assert.equal(chapter.authorId, "PH-0001");
  assert.deepEqual(chapters.map((c) => c.slug), [
    "introduction", "staff-expectations", "moderation", "member-reports",
    "punishments", "escalation", "staff-conduct", "promotions",
    "demotions", "leave-and-inactivity", "emergency-procedures", "faq",
  ]);
  // Document ids stay HB-<slug> so deep links and bookmarks never break.
  assert.equal(chapters[0].id, "HB-introduction");
  const resources = await resourceService.list();
  assert.ok(resources.length >= 20);
  assert.ok(resources.every((r) => typeof r.content === "string" && r.content.length > 0));
});

test("unknown slugs resolve to null — never to chapter 1", async () => {
  login(null);
  assert.equal(await handbookService.getBySlug("this-chapter-does-not-exist"), null);
  assert.equal(await resourceService.getBySlug("this-resource-does-not-exist"), null);
});

test("draft/publish split: new chapter hidden from readers until published", async () => {
  login("PH-0003"); // Hydra, Administrator — handbook manager
  const slug = uniq("test-chapter");
  const created = await admin.create({ type: "handbook", title: "Test Chapter", description: "Created by the test suite.", sections: [{ heading: "Only section", body: "Draft body." }] });
  assert.equal(created.status, "draft");
  assert.ok(created.hasDraft);

  const readerChapters = await handbookService.list();
  assert.ok(!readerChapters.some((c) => c.slug === slug || c.title === "Test Chapter"), "draft leaked into the reader list");

  const published = await admin.publish(created.id, { changeSummary: "Initial publish." });
  assert.equal(published.status, "published");
  assert.match(published.version, /^\d+\.\d+\.\d+$/);
  const after = await handbookService.list();
  const live = after.find((c) => c.title === "Test Chapter");
  assert.ok(live, "published chapter missing from the reader list");
  assert.equal(live.sections.length, 1);

  // Revision history records author, timestamp and summary.
  const revisions = await admin.revisions(created.id);
  assert.ok(revisions.length >= 1, "publishing must write a revision");
  const newest = revisions[0];
  assert.equal(newest.changeSummary, "Initial publish.");
  assert.equal(newest.changedBy, "PH-0003");
  assert.ok(newest.createdAt);

  await admin.archive(created.id);
});

test("only handbook managers work on the handbook, regardless of authorship", async () => {
  login("PH-0006"); // Aidyn, Senior Moderator — no handbook permissions
  const chapters = await handbookService.list();
  const intro = chapters[0];
  // The management get is scoped out for him, but he can still READ the chapter.
  await denied(() => admin.saveDraft(intro.id, { description: "Nice try" }), "reader must not edit handbook drafts");
  await denied(() => admin.publish(intro.id), "reader must not publish handbook");
  await denied(() => admin.create({ type: "handbook", title: "Nope" }), "reader must not create handbook chapters");
  // And a Senior Moderator cannot even open the management list for handbooks.
  await denied(() => admin.list("handbook"), "list requires the handbook manager");
  assert.equal(chapters.length, 12);
  login(null);
});

test("resource lifecycle: author publishes own work; collaborators cannot", async () => {
  await authorizeAuthor();
  login("PH-0005"); // Mora, Senior Moderator
  const created = await admin.create({
    type: "resource", title: "Mora Test Guide", description: "Behavioral test resource.",
    category: "guides", tags: ["test"], content: "## First version\n\nBody text.",
  });
  assert.equal(created.authorId, "PH-0005");
  // Mora adds Aidyn as a collaborator — collaborators may edit.
  const withCollab = await admin.addCollaborator(created.id, "PH-0006");
  assert.ok(withCollab.collaborators.some((c) => c.staffId === "PH-0006"));

  login("PH-0006"); // Aidyn, collaborator
  await denied(() => admin.saveDraft(created.id, {
    content: "## First version\n\nEdited by a collaborator.",
    baseDocumentUpdatedAt: created.updatedAt, collaboratorDraftUpdatedAt: null,
  }), "collaborator must acknowledge before editing");
  await admin.acknowledgeCollaborator(created.id);
  const contribution = await admin.saveDraft(created.id, {
    content: "## First version\n\nEdited by a collaborator.",
    baseDocumentUpdatedAt: created.updatedAt, collaboratorDraftUpdatedAt: null,
  });
  assert.equal(contribution.content, created.content, "contributor edits must not mutate the author's working copy");
  assert.equal(contribution.collaboratorDrafts[0].payload.content, "## First version\n\nEdited by a collaborator.");
  await denied(() => admin.publish(created.id), "collaborator must not publish someone else's resource");

  login("PH-0005"); // back to the author
  const reviewCopy = (await admin.list("resource")).find((document) => document.id === created.id);
  assert.equal(reviewCopy.content, created.content);
  const accepted = await admin.acceptCollaboratorDraft(created.id, "PH-0006");
  assert.equal(accepted.content, "## First version\n\nEdited by a collaborator.");
  assert.equal(accepted.publishedContent, null, "acceptance changes the author draft, not the published copy");
  assert.equal(accepted.version, created.version, "acceptance does not create a version");
  assert.equal(accepted.collaboratorDrafts.length, 0);
  const published = await admin.publish(created.id, { changeSummary: "Collaborator edit, author publish." });
  assert.equal(published.status, "published");
  // Publish bumped the version and cannot collide with existing versions.
  const revisions = await admin.revisions(created.id);
  const versions = revisions.map((r) => r.version);
  assert.equal(new Set(versions).size, versions.length, "duplicate versions in history");

  await admin.archive(created.id);
  login(null);
});

test("IDOR: editors cannot touch unpublished resources they do not own", async () => {
  login("PH-0004"); // Sab, Administrator — owns admin-only drafts in a moment
  const created = await admin.create({
    type: "resource", title: "Sab Private Draft", description: "Admin draft.",
    category: "policies", content: "Secret sections.",
  });
  login("PH-0005"); // Mora, different author, no manage:resources
  await denied(() => admin.saveDraft(created.id, { content: "tamper" }), "IDOR: non-author must not edit another's draft");
  await denied(() => admin.publish(created.id), "IDOR: non-author must not publish another's draft");
  // The draft is not even visible in Mora's management list.
  const mine = await admin.list("resource");
  assert.ok(!mine.some((r) => r.id === created.id && r.status === "draft"), "draft of another author visible in list");
  login("PH-0004");
  await admin.archive(created.id);
  login(null);
});

test("deny-wins: an explicit user deny overrides the rank default", async () => {
  const state = store.getState();
  state.overrides.push({
    id: `PO-test-${Date.now()}`, scope: "user", target: "PH-0005",
    permission: "create:resources", effect: "deny", note: "test", updatedBy: "PH-0001", updatedAt: new Date().toISOString(),
  });
  try {
    login("PH-0005");
    await denied(() => admin.create({ type: "resource", title: "Denied guide", description: "x", category: "guides", content: "x" }),
      "deny override must beat the senior_mod rank default");
  } finally {
    state.overrides = state.overrides.filter((o) => o.permission !== "create:resources" || o.target !== "PH-0005");
    login(null);
  }
});

test("hide/show keeps content out of the reader without deleting it", async () => {
  login("PH-0001");
  const chapters = await handbookService.list();
  const target = chapters.find((c) => c.slug === "member-reports");
  await admin.setHidden(target.id, true);
  assert.ok(!(await handbookService.list()).some((c) => c.slug === "member-reports"), "hidden chapter still readable");
  await admin.setHidden(target.id, false);
  assert.ok((await handbookService.list()).some((c) => c.slug === "member-reports"));
});

test("chapter reordering persists and stays stable across reads", async () => {
  login("PH-0001");
  const before = await handbookService.list();
  const reordered = [before[1], before[0], ...before.slice(2)];
  const result = await admin.reorder("handbook", reordered.map((c) => c.id));
  assert.equal(result[0].id, before[1].id);
  const after = await handbookService.list();
  assert.deepEqual(after.map((c) => c.id), reordered.map((c) => c.id));
  // Restore the canonical order so later readers/tests see the curriculum.
  await admin.reorder("handbook", before.map((c) => c.id));
});

test("renaming a slug keeps the old address working", async () => {
  await authorizeAuthor();
  login("PH-0005");
  const created = await admin.create({ type: "resource", title: "Renamed Guide", description: "slug redirect test", category: "guides", content: "Body." });
  const oldSlug = created.slug;
  const firstPublished = await admin.publish(created.id, { changeSummary: "go live" });
  const newSlug = uniq("renamed-guide");
  const renamed = await admin.saveDraft(created.id, {
    slug: newSlug, baseDocumentUpdatedAt: firstPublished.updatedAt, collaboratorDraftUpdatedAt: null,
  });
  assert.equal(renamed.slug, newSlug);
  await admin.publish(created.id, { changeSummary: "rename" });
  const byOld = await resourceService.getBySlug(oldSlug);
  assert.ok(byOld, "old slug must redirect, not 404");
  assert.equal(byOld.slug, newSlug);
  const byNew = await resourceService.getBySlug(newSlug);
  assert.equal(byNew.id, created.id);
  await admin.archive(created.id);
  login(null);
});

test("restoring historical content makes that existing version current without adding history", async () => {
  await authorizeAuthor();
  login("PH-0005");
  const created = await admin.create({ type: "resource", title: "Restore Test", description: "history test", category: "guides", content: "## V1\n\nOriginal body." });
  const firstPublished = await admin.publish(created.id, { changeSummary: "v1" });
  const v1 = firstPublished.version;
  const savedV2 = await admin.saveDraft(created.id, {
    content: "## V2\n\nCompletely rewritten.",
    baseDocumentUpdatedAt: firstPublished.updatedAt, collaboratorDraftUpdatedAt: null,
  });
  const second = await admin.publish(created.id, { changeSummary: "v2 rewrite" });
  assert.notEqual(second.version, v1);

  const revisionsBefore = await admin.revisions(created.id);
  const firstRevision = revisionsBefore.find((revision) => revision.version === v1);
  const restored = await admin.restoreRevision(created.id, firstRevision.id);
  const revisionsAfter = await admin.revisions(created.id);
  assert.equal(revisionsAfter.length, revisionsBefore.length, "restore must not add a revision");
  assert.equal(restored.version, v1, "the selected historical version becomes current");
  assert.match((await resourceService.getBySlug(restored.slug)).content, /Original body\./);
  assert.ok(revisionsAfter.some((revision) => revision.version === second.version), "later history remains intact");
  assert.equal(revisionsAfter.some((revision) => revision.kind === "restored"), false, "restore does not fabricate a new version row");
  assert.ok(store.getState().audit.some((entry) => entry.action === "document.version_restored" && entry.targetId === created.id));
  await admin.archive(created.id);
  login(null);
});

test("calendar management: admins create events; readers cannot", async () => {
  login("PH-0002"); // Amai, Administrator
  const created = await calendarService.createEvent({
    title: "Behavioral Test Meeting",
    type: "meeting",
    description: "Created by the test suite.",
    start: new Date(Date.now() + 86_400_000 * 3).toISOString(),
    allDay: false,
  });
  assert.ok(created.id);
  const reader = await calendarService.listEvents("reader");
  assert.ok(reader.some((e) => e.id === created.id));

  await calendarService.setEventArchived(created.id, true);
  assert.ok(!(await calendarService.listEvents("reader")).some((e) => e.id === created.id), "archived event still on the calendar");
  assert.ok((await calendarService.listEvents("manage")).some((e) => e.id === created.id), "archived event missing from manage scope");

  await calendarService.setEventArchived(created.id, false);
  assert.ok((await calendarService.listEvents("reader")).some((e) => e.id === created.id));

  login("PH-0019"); // Junior Moderator — reader-only calendar access
  await denied(() => calendarService.createEvent({ title: "Nope", type: "meeting", start: new Date().toISOString() }), "reader must not create calendar events");
  await denied(() => calendarService.updateEvent(created.id, { title: "Nope" }), "reader must not edit calendar events");
  await denied(() => calendarService.setEventArchived(created.id, true), "reader must not archive calendar events");
  assert.ok((await calendarService.listEvents("reader")).some((e) => e.id === created.id), "readers keep calendar access");

  login("PH-0002");
  await calendarService.deleteEvent(created.id);
  login(null);
});

test("calendar duplicate helper mirrors the manager action", async () => {
  login("PH-0002");
  const source = await calendarService.createEvent({
    title: "Duplicate Source", type: "evaluation",
    description: "Week 1 of a repeating evaluation block.",
    start: new Date(Date.now() + 86_400_000 * 5).toISOString(),
    location: "Staff voice",
  });
  const duplicate = await calendarService.createEvent({
    ...source,
    title: `${source.title} (copy)`,
    start: new Date(new Date(source.start).getTime() + 86_400_000 * 7).toISOString(),
  });
  assert.notEqual(duplicate.id, source.id);
  assert.equal(duplicate.type, source.type);
  await calendarService.deleteEvent(source.id);
  await calendarService.deleteEvent(duplicate.id);
  login(null);
});

test("article-manager scope: oversight list shows every document with metadata", async () => {
  login("PH-0002"); // Administrator
  const handbooks = await admin.list("handbook");
  const resources = await admin.list("resource");
  // Earlier tests archived extra documents; the manager list includes them (lifecycle visibility).
  assert.ok(handbooks.length >= 12);
  assert.ok(resources.length >= 20);
  for (const slug of ["introduction", "staff-expectations", "moderation", "punishments"]) {
    assert.ok(handbooks.some((h) => h.slug === slug), `seeded chapter ${slug} missing from manager list`);
  }
  for (const doc of [...handbooks, ...resources]) {
    assert.ok(doc.version && doc.updatedAt && doc.authorId, `missing admin metadata on ${doc.slug}`);
  }
  // A Senior Moderator is not in scope for the handbook management list.
  login("PH-0008");
  await denied(() => admin.list("handbook"), "reader must not list handbook manager content");
  const mine = await admin.list("resource");
  assert.ok(mine.every((r) => r.authorId === "PH-0008" || r.collaborators.some((c) => c.staffId === "PH-0008")),
    "resource list must be scoped to mine + collaborating without manage:resources");
  login(null);
});

test("demo audit trail captures document and calendar mutations", async () => {
  login("PH-0002");
  const created = await admin.create({ type: "resource", title: "Audit Probe", description: "audit test", category: "guides", content: "x" });
  await admin.publish(created.id, { changeSummary: "probe" });
  const event = await calendarService.createEvent({ title: "Audit Probe Event", type: "meeting", start: new Date().toISOString() });
  // The store keeps newest entries first.
  const actions = store.getState().audit.slice(0, 10).map((a) => a.action);
  assert.ok(actions.includes("document.created"));
  assert.ok(actions.includes("document.published"));
  assert.ok(actions.includes("calendar.event_created"));
  await admin.archive(created.id);
  await calendarService.deleteEvent(event.id);
  login(null);
});

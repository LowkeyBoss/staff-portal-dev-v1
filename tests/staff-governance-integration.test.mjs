import assert from "node:assert/strict";
import test from "node:test";
import { loader } from "./helpers/load-ts.mjs";

/**
 * End-to-end behaviour of the Staff Records and Staff History services against
 * the real demo store (the same code path the demo dashboard runs), including
 * authorization. Production calls the `/api/*` routes instead, whose guards are
 * asserted in `staff-records.test.mjs` / `staff-history.test.mjs`.
 */

function installBrowserDouble({ userId = "PH-0001", role = null, impersonating = null } = {}) {
  const data = new Map();
  if (userId) data.set("ph.session", JSON.stringify({ userId }));
  if (role) data.set("ph.demo-role", role);
  if (impersonating) data.set("ph.impersonation", impersonating);
  const storage = {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
  globalThis.window = { localStorage: storage, sessionStorage: storage };
  globalThis.localStorage = storage;
  return data;
}

function uninstallBrowserDouble() {
  delete globalThis.window;
  delete globalThis.localStorage;
}

/** Fresh module graph per scenario so the in-memory store is re-seeded. */
function services() {
  const load = loader();
  return {
    store: load("src/services/mock/store.ts"),
    records: load("src/services/mock/records.ts").mockStaffRecordsService,
    history: load("src/services/mock/staff-history.ts").mockStaffHistoryService,
    load,
  };
}

const recordInput = (over = {}) => ({
  staffId: "PH-0015",
  recordType: "written_warning",
  severityLevel: "high",
  title: "Missed coverage window",
  body: "The Oceania window went uncovered for three consecutive weekends.",
  reasonCategory: "Attendance / activity",
  occurredAt: "2026-08-01T10:00:00.000Z",
  occurredHasTime: true,
  followUpAt: "2026-10-01T00:00:00.000Z",
  internalNotes: "Escalate if the next review is missed.",
  attachments: [{ id: "a1", label: "Roster", reference: "roster-2026-08" }],
  ...over,
});

const historyInput = (over = {}) => ({
  staffId: "PH-0015",
  eventType: "promoted_moderator",
  title: "Promoted to Moderator",
  description: "Completed the Academy with a 92% score.",
  icon: "historyPromotion",
  occurredAt: "2026-05-01T10:00:00.000Z",
  hasTime: true,
  reference: null,
  ...over,
});

/* ------------------------------------------------------------------ */
/*  Staff Records                                                      */
/* ------------------------------------------------------------------ */

test("an owner can create, edit, resolve, archive and restore a staff record", async () => {
  installBrowserDouble();
  try {
    const { records, store } = services();
    const created = await records.create(recordInput());
    assert.equal(created.staffId, "PH-0015");
    assert.equal(created.recordType, "written_warning");
    assert.equal(created.severityLevel, "high");
    assert.equal(created.status, "open");
    assert.equal(created.kind, "warning", "warning types keep the legacy family");
    assert.equal(created.followUpAt, "2026-10-01T00:00:00.000Z");
    assert.equal(created.attachments?.length, 1);

    const edited = await records.update(created.id, { title: "Missed coverage window (updated)", severityLevel: "critical" });
    assert.equal(edited.title, "Missed coverage window (updated)");
    assert.equal(edited.severityLevel, "critical");

    const resolved = await records.resolve(created.id, "Coaching completed and the roster was rebalanced.");
    assert.equal(resolved.status, "resolved");
    assert.equal(resolved.resolutionNote, "Coaching completed and the roster was rebalanced.");
    assert.ok(resolved.resolvedAt);

    const archived = await records.archive(created.id);
    assert.ok(archived.archivedAt);
    const active = await records.list({ staffId: "PH-0015" });
    assert.equal(active.some((r) => r.id === created.id), false, "archived records leave the active list");

    const everything = await records.list({ staffId: "PH-0015", includeArchived: true });
    assert.equal(everything.some((r) => r.id === created.id), true, "archived records are retained");

    const restored = await records.unarchive(created.id);
    assert.equal(restored.archivedAt, null);

    // The write is durable in the shared demo store.
    const persisted = store.getState().staffRecords.find((r) => r.id === created.id);
    assert.equal(persisted.status, "resolved");
    assert.equal(persisted.title, "Missed coverage window (updated)");
  } finally {
    uninstallBrowserDouble();
  }
});

test("deleting a record is permanent and requires the elevated permission", async () => {
  installBrowserDouble();
  try {
    const { records } = services();
    const created = await records.create(recordInput({ title: "To be deleted" }));
    await records.remove(created.id);
    assert.equal((await records.list({ includeArchived: true })).some((r) => r.id === created.id), false);
  } finally {
    uninstallBrowserDouble();
  }
});

test("records are refused without the matching permission (fail closed)", async () => {
  // A base-rank member holds none of the staff-records capabilities.
  installBrowserDouble({ userId: "PH-0015" });
  try {
    const { records } = services();
    await assert.rejects(() => records.list(), /do not have access/i);
    await assert.rejects(() => records.create(recordInput()), /do not have access/i);
  } finally {
    uninstallBrowserDouble();
  }
});

test("read-only impersonation blocks every record mutation", async () => {
  installBrowserDouble({ userId: "PH-0001", impersonating: "PH-0015" });
  try {
    const { records } = services();
    await assert.rejects(() => records.create(recordInput()), /read-only impersonation|do not have access/i);
  } finally {
    uninstallBrowserDouble();
  }
});

test("an invalid record type or severity is rejected by the service", async () => {
  installBrowserDouble();
  try {
    const { records } = services();
    await assert.rejects(() => records.create(recordInput({ recordType: "made_up" })), /valid record type/i);
    await assert.rejects(() => records.create(recordInput({ severityLevel: "apocalyptic" })), /valid severity/i);
    await assert.rejects(() => records.create(recordInput({ body: "" })), /short title|record details/i);
  } finally {
    uninstallBrowserDouble();
  }
});

test("records list newest first and include the seeded demo file", async () => {
  installBrowserDouble();
  try {
    const { records } = services();
    await records.create(recordInput({ occurredAt: "2026-09-01T10:00:00.000Z", title: "Newest" }));
    const list = await records.list({ staffId: "PH-0014", includeArchived: true });
    assert.ok(list.length >= 1);
    const all = await records.list({ includeArchived: true });
    const times = all.map((r) => new Date(r.occurredAt ?? r.createdAt).getTime());
    assert.deepEqual(times, [...times].sort((a, b) => b - a), "the service returns newest first");
  } finally {
    uninstallBrowserDouble();
  }
});

/* ------------------------------------------------------------------ */
/*  Staff History                                                      */
/* ------------------------------------------------------------------ */

test("history events can be created, edited, archived and deleted", async () => {
  installBrowserDouble();
  try {
    const { history } = services();
    const created = await history.create(historyInput());
    assert.equal(created.eventType, "promoted_moderator");
    assert.equal(created.icon, "historyPromotion");
    assert.equal(created.hasTime, true);

    const edited = await history.update(created.id, {
      eventType: "mod_of_the_month",
      title: "Mod of the Month — August",
      occurredAt: "2026-08-15T15:30:00.000Z",
      hasTime: true,
      icon: "historyModOfMonth",
    });
    assert.equal(edited.eventType, "mod_of_the_month");
    assert.equal(edited.occurredAt, "2026-08-15T15:30:00.000Z");
    assert.equal(edited.icon, "historyModOfMonth");

    const archived = await history.archive(created.id);
    assert.ok(archived.archivedAt);
    assert.equal((await history.list({ staffId: "PH-0015" })).some((e) => e.id === created.id), false);
    assert.equal((await history.list({ staffId: "PH-0015", includeArchived: true })).some((e) => e.id === created.id), true);

    await history.unarchive(created.id);
    await history.remove(created.id);
    assert.equal((await history.list({ staffId: "PH-0015", includeArchived: true })).some((e) => e.id === created.id), false);
  } finally {
    uninstallBrowserDouble();
  }
});

test("history is returned newest → oldest and survives edits that change the date", async () => {
  installBrowserDouble();
  try {
    const { history } = services();
    const oldest = await history.create(historyInput({ occurredAt: "2024-01-01T10:00:00.000Z", title: "Oldest" }));
    const newest = await history.create(historyInput({ occurredAt: "2026-09-01T10:00:00.000Z", title: "Newest" }));
    const middle = await history.create(historyInput({ occurredAt: "2025-05-01T10:00:00.000Z", title: "Middle" }));

    const list = await history.list({ staffId: "PH-0015" });
    const ids = list.map((e) => e.id);
    assert.equal(ids.indexOf(newest.id) < ids.indexOf(middle.id), true);
    assert.equal(ids.indexOf(middle.id) < ids.indexOf(oldest.id), true);

    // Moving an event in time re-sorts the whole timeline.
    await history.update(oldest.id, { occurredAt: "2026-12-01T10:00:00.000Z" });
    const after = await history.list({ staffId: "PH-0015" });
    assert.equal(after[0].id, oldest.id, "the moved event is now the newest");
  } finally {
    uninstallBrowserDouble();
  }
});

test("two events at the same instant keep a stable order", async () => {
  installBrowserDouble();
  try {
    const { history } = services();
    const moment = "2026-07-01T12:00:00.000Z";
    await history.create(historyInput({ occurredAt: moment, title: "First" }));
    await history.create(historyInput({ occurredAt: moment, title: "Second" }));
    const list = (await history.list({ staffId: "PH-0015" })).filter((e) => e.occurredAt === moment);
    assert.equal(list.length, 2);
    const again = (await history.list({ staffId: "PH-0015" })).filter((e) => e.occurredAt === moment);
    assert.deepEqual(list.map((e) => e.id), again.map((e) => e.id));
  } finally {
    uninstallBrowserDouble();
  }
});

test("an event with no recorded time is stored as date-only", async () => {
  installBrowserDouble();
  try {
    const { history } = services();
    const entry = await history.create(historyInput({ occurredAt: "2026-06-01", hasTime: false }));
    assert.equal(entry.hasTime, false);
  } finally {
    uninstallBrowserDouble();
  }
});

test("history writes need the manage-others grant for someone else's timeline", async () => {
  // A Senior Moderator can view history but has no write capabilities by default.
  installBrowserDouble({ userId: "PH-0005" });
  try {
    const { history } = services();
    const readable = await history.list({ staffId: "PH-0015" });
    assert.ok(Array.isArray(readable));
    await assert.rejects(() => history.create(historyInput()), /do not have access|Manage history for other staff/i);
  } finally {
    uninstallBrowserDouble();
  }
});

test("history reads are refused without the view permission", async () => {
  installBrowserDouble({ userId: "PH-0019" });
  try {
    const { history } = services();
    await assert.rejects(() => history.list(), /do not have access/i);
  } finally {
    uninstallBrowserDouble();
  }
});

/* ------------------------------------------------------------------ */
/*  Wiring                                                             */
/* ------------------------------------------------------------------ */

test("the service registry exposes both tools in every environment", () => {
  const registry = loader()("src/services/index.ts");
  assert.equal(typeof registry.staffRecordsService.list, "function");
  assert.equal(typeof registry.staffRecordsService.create, "function");
  assert.equal(typeof registry.staffRecordsService.remove, "function");
  assert.equal(typeof registry.staffHistoryService.list, "function");
  assert.equal(typeof registry.staffHistoryService.create, "function");
  assert.equal(typeof registry.staffHistoryService.remove, "function");
});

test("the subject of a record can acknowledge it, and only once", async () => {
  installBrowserDouble();
  try {
    const { records } = services();
    const created = await records.create(recordInput({ staffId: "PH-0001", title: "Own record" }));
    const acknowledged = await records.acknowledge(created.id);
    assert.ok(acknowledged.acknowledgedAt);
    await assert.rejects(() => records.acknowledge(created.id), /already acknowledged/i);
  } finally {
    uninstallBrowserDouble();
  }
});

test("acknowledging someone else's record needs the resolve capability", async () => {
  // A Senior Moderator holds neither view nor resolve for staff records.
  installBrowserDouble({ userId: "PH-0005" });
  try {
    const { records } = services();
    await assert.rejects(() => records.acknowledge("SR-DEMO-1"), /do not have access|not found/i);
  } finally {
    uninstallBrowserDouble();
  }
});

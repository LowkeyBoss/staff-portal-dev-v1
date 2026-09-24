import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loader } from "./helpers/load-ts.mjs";

const load = loader();
const {
  compareHistoryNewestFirst, defaultIconForEventType, eventTypeFromLegacy, historyHasDisplayTime, historyTypeMeta,
  isStaffHistoryEventType, legacyHistoryTitle, matchesHistoryQuery, mergeHistorySources, resolveHistoryIcon,
  sortHistoryNewestFirst, STAFF_HISTORY_EVENT_TYPES,
} = load("src/lib/staff-history.ts");

const entry = (id, occurredAt, over = {}) => ({
  id,
  staffId: "PH-0009",
  eventType: "promotion",
  title: `Event ${id}`,
  description: "",
  icon: null,
  occurredAt,
  hasTime: true,
  reference: null,
  metadata: null,
  createdBy: "PH-0001",
  updatedBy: null,
  createdAt: occurredAt,
  updatedAt: occurredAt,
  archivedAt: null,
  source: "manual",
  ...over,
});

/* ------------------------------------------------------------------ */
/*  Ordering — the product rule                                        */
/* ------------------------------------------------------------------ */

test("history is always ordered newest → oldest by the stored event moment", () => {
  const old = entry("old", "2024-01-01T10:00:00.000Z");
  const recent = entry("recent", "2026-05-01T10:00:00.000Z");
  const middle = entry("middle", "2025-07-01T10:00:00.000Z");
  assert.deepEqual(sortHistoryNewestFirst([old, middle, recent]).map((e) => e.id), ["recent", "middle", "old"]);
  // Insertion order is irrelevant.
  assert.deepEqual(sortHistoryNewestFirst([middle, recent, old]).map((e) => e.id), ["recent", "middle", "old"]);
  assert.deepEqual(sortHistoryNewestFirst([recent, old, middle]).map((e) => e.id), ["recent", "middle", "old"]);
});

test("same-moment events keep a deterministic order (created time, then id)", () => {
  const moment = "2026-05-01T10:00:00.000Z";
  const a = entry("aaa", moment, { createdAt: "2026-05-01T10:00:00.000Z" });
  const b = entry("bbb", moment, { createdAt: "2026-05-01T10:00:00.000Z" });
  const c = entry("ccc", moment, { createdAt: "2026-05-01T10:00:00.000Z" });
  const shuffled = sortHistoryNewestFirst([c, a, b]);
  assert.deepEqual(shuffled.map((e) => e.id), ["ccc", "bbb", "aaa"]);
  // The same input always produces the same output.
  assert.deepEqual(sortHistoryNewestFirst([b, c, a]).map((e) => e.id), ["ccc", "bbb", "aaa"]);
  // A later-created entry wins the tiebreak at an identical instant.
  const later = entry("zzz", moment, { createdAt: "2026-05-02T10:00:00.000Z" });
  assert.equal(sortHistoryNewestFirst([a, later])[0].id, "zzz");
});

test("sorting does not mutate the caller's array", () => {
  const input = [entry("a", "2026-01-01T00:00:00.000Z"), entry("b", "2026-06-01T00:00:00.000Z")];
  const output = sortHistoryNewestFirst(input);
  assert.equal(input[0].id, "a");
  assert.equal(output[0].id, "b");
});

test("unparseable dates sort last instead of throwing", () => {
  const broken = entry("broken", "not-a-date");
  const good = entry("good", "2026-05-01T00:00:00.000Z");
  assert.deepEqual(sortHistoryNewestFirst([broken, good]).map((e) => e.id), ["good", "broken"]);
});

test("comparator and helper agree, so manager and profile can never diverge", () => {
  const list = [entry("a", "2026-01-01T00:00:00.000Z"), entry("b", "2026-03-01T00:00:00.000Z")];
  const byComparator = [...list].sort(compareHistoryNewestFirst).map((e) => e.id);
  assert.deepEqual(byComparator, ["b", "a"]);
  assert.deepEqual(sortHistoryNewestFirst(list).map((e) => e.id), byComparator);
});

/* ------------------------------------------------------------------ */
/*  Catalogue                                                          */
/* ------------------------------------------------------------------ */

test("the event catalogue covers the documented lifecycle and stays extensible", () => {
  const ids = STAFF_HISTORY_EVENT_TYPES.map((t) => t.id);
  for (const required of [
    "joined_pride_haven", "applied_moderator", "applied_staff", "staff_application_submitted", "joined_staff_team",
    "promoted_junior_moderator", "promoted_moderator", "promoted_senior_moderator", "promoted_admin", "promoted_owner",
    "demoted", "left_staff_team", "rejoined_staff_team", "left_server", "rejoined_server", "removed_from_server",
    "terminated_from_staff", "resigned", "award_received", "mod_of_the_month", "promotion", "demotion", "role_change",
    "staff_milestone", "recognition", "training_completed", "junior_mod_graduation", "other",
  ]) {
    assert.ok(ids.includes(required), `${required} must exist`);
  }
  assert.equal(new Set(ids).size, ids.length);
  for (const type of STAFF_HISTORY_EVENT_TYPES) {
    const meta = historyTypeMeta(type.id);
    assert.ok(meta.icon, `${type.id} needs a default icon`);
    assert.match(meta.hex, /^#[0-9a-f]{6}$/i);
    assert.ok(meta.group.length > 0);
  }
  assert.equal(historyTypeMeta("nope").id, "other");
  assert.equal(isStaffHistoryEventType("promoted_admin"), true);
  assert.equal(isStaffHistoryEventType("made_up"), false);
});

test("an author-chosen icon wins; otherwise the event type default is used", () => {
  const chosen = entry("x", "2026-01-01T00:00:00.000Z", { icon: "trophy", eventType: "promotion" });
  assert.equal(resolveHistoryIcon(chosen), "trophy");
  const fallback = entry("y", "2026-01-01T00:00:00.000Z", { icon: null, eventType: "promotion" });
  assert.equal(resolveHistoryIcon(fallback), defaultIconForEventType("promotion"));
  assert.equal(defaultIconForEventType("junior_mod_graduation"), "historyJuniorGraduation");
});

test("a time is only displayed when it was genuinely recorded", () => {
  assert.equal(historyHasDisplayTime({ hasTime: true, occurredAt: "2026-01-01T10:00:00.000Z" }), true);
  assert.equal(historyHasDisplayTime({ hasTime: false, occurredAt: "2026-01-01T10:00:00.000Z" }), false);
  assert.equal(historyHasDisplayTime({ hasTime: true, occurredAt: null }), false);
});

test("system events project onto managed event types and readable titles", () => {
  assert.equal(eventTypeFromLegacy("added"), "joined_staff_team");
  assert.equal(eventTypeFromLegacy("removed"), "left_staff_team");
  assert.equal(eventTypeFromLegacy("promotion"), "promotion");
  assert.equal(eventTypeFromLegacy("demotion"), "demotion");
  assert.equal(eventTypeFromLegacy("standing_change"), "standing_change");
  assert.equal(eventTypeFromLegacy("leave"), "placed_on_leave");
  assert.equal(eventTypeFromLegacy("return"), "returned_from_leave");
  assert.equal(eventTypeFromLegacy("milestone"), "staff_milestone");
  assert.equal(eventTypeFromLegacy("unknown"), "other");
  assert.equal(legacyHistoryTitle("promotion", "junior_mod", "moderator"), "Junior Moderator → Moderator");
  assert.equal(legacyHistoryTitle("added", null, "junior_mod"), "Joined as Junior Moderator");
  assert.equal(legacyHistoryTitle("leave", "active", "on_leave"), "Placed on leave");
});

test("managed entries and system events merge into one newest-first timeline", () => {
  const managed = [entry("new", "2026-06-01T00:00:00.000Z"), entry("mid", "2025-06-01T00:00:00.000Z")];
  const legacy = [
    { id: "HS-1", staffId: "PH-0009", actorId: "PH-0002", type: "promotion", from: "junior_mod", to: "moderator", note: "Academy graduate", date: "2026-01-01T00:00:00.000Z" },
    { id: "HS-2", staffId: "PH-0009", actorId: "PH-0001", type: "added", from: null, to: "junior_mod", note: "Joined", date: "2024-01-01T00:00:00.000Z" },
  ];
  const merged = mergeHistorySources(managed, legacy);
  assert.deepEqual(merged.map((e) => e.id), ["new", "system-HS-1", "mid", "system-HS-2"]);
  const projected = merged.find((e) => e.id === "system-HS-1");
  assert.equal(projected.source, "system");
  assert.equal(projected.title, "Junior Moderator → Moderator");
  assert.equal(projected.hasTime, true);
});

test("history search covers title, description, reference and type label", () => {
  const target = entry("t", "2026-01-01T00:00:00.000Z", {
    title: "Mod of the Month", description: "Recognised for event support", reference: "ticket-482", eventType: "mod_of_the_month",
  });
  assert.equal(matchesHistoryQuery(target, "event support"), true);
  assert.equal(matchesHistoryQuery(target, "ticket-482"), true);
  assert.equal(matchesHistoryQuery(target, "mod of the month"), true);
  assert.equal(matchesHistoryQuery(target, "unrelated"), false);
});

test("archived entries are flagged from their timestamp", () => {
  assert.equal(!!entry("a", "2026-01-01T00:00:00.000Z").archivedAt, false);
  assert.equal(!!entry("a", "2026-01-01T00:00:00.000Z", { archivedAt: "2026-02-01T00:00:00.000Z" }).archivedAt, true);
});

/* ------------------------------------------------------------------ */
/*  Server, demo and UI contracts                                      */
/* ------------------------------------------------------------------ */

const api = readFileSync(new URL("../src/app/api/staff-history/route.ts", import.meta.url), "utf8");
const mock = readFileSync(new URL("../src/services/mock/staff-history.ts", import.meta.url), "utf8");
const page = readFileSync(new URL("../src/app/(portal)/dashboard/tools/staff-history/page.tsx", import.meta.url), "utf8");
const timeline = readFileSync(new URL("../src/components/domain/staff-history-timeline.tsx", import.meta.url), "utf8");
const profile = readFileSync(new URL("../src/components/domain/staff-profile-view.tsx", import.meta.url), "utf8");

test("the API enforces ordering server-side, not just in the UI", () => {
  assert.match(api, /orderBy\(desc\(staffHistoryEntries\.occurredAt\), desc\(staffHistoryEntries\.createdAt\), asc\(staffHistoryEntries\.id\)\)/);
  assert.match(api, /sortHistoryNewestFirst\(rows\.map\(mapEntry\)\)/);
});

test("the API gates reads and every write, including managing other people's history", () => {
  assert.match(api, /authorize\(request, "view:staff_history"\)/);
  assert.match(api, /requireHistoryWrite\(auth, target\.id, "create:staff_history"\)/);
  assert.match(api, /requireHistoryWrite\(auth, target\.id, "edit:staff_history"\)/);
  assert.match(api, /requireHistoryWrite\(auth, target\.id, "delete:staff_history"\)/);
  assert.match(api, /manage:staff_history/);
});

test("the API validates event type, icon and date", () => {
  assert.match(api, /isStaffHistoryEventType\(body\.eventType\)/);
  assert.match(api, /!\(value in ICONS\)/);
  assert.match(api, /Number\.isNaN\(date\.getTime\(\)\)/);
});

test("the demo service mirrors the production permission rules", () => {
  assert.match(mock, /requireDemoPermission\("view:staff_history"\)/);
  assert.match(mock, /requireHistoryWrite\(input\.staffId, "create:staff_history"\)/);
  assert.match(mock, /requireHistoryWrite\(entry\.staffId, "edit:staff_history"\)/);
  assert.match(mock, /requireHistoryWrite\(entry\.staffId, "delete:staff_history"\)/);
  assert.match(mock, /sortHistoryNewestFirst\(rows\)/);
});

test("the manager and the profile render the same shared timeline component", () => {
  assert.match(page, /StaffHistoryTimeline/);
  assert.match(profile, /StaffHistoryTimeline/);
  assert.match(profile, /mergeHistorySources\(managedHistory, legacyHistory\)/);
  assert.match(timeline, /sortHistoryNewestFirst\(entries\.filter/);
  assert.match(timeline, /data-staff-history-timeline/);
});

test("the timeline shows icon, title, description, date and conditional time", () => {
  assert.match(timeline, /MetaIcon name=\{resolveHistoryIcon\(entry\)\}/);
  assert.match(timeline, /dateTime=\{entry\.occurredAt\}/);
  assert.match(timeline, /historyHasDisplayTime\(entry\)/);
  assert.match(timeline, /line-clamp-4/, "long descriptions collapse instead of overflowing");
  assert.match(timeline, /Show more/);
});

test("the manager supports selecting any member plus create, edit, archive and delete", () => {
  assert.match(page, /<StaffSelect/);
  assert.match(page, /staffHistoryService\.create/);
  assert.match(page, /staffHistoryService\.update/);
  assert.match(page, /staffHistoryService\.archive/);
  assert.match(page, /staffHistoryService\.unarchive/);
  assert.match(page, /staffHistoryService\.remove/);
  assert.match(page, /RequirePermission permission="view:staff_history"/);
});

test("the manager lets an author change date, time, icon, title, description and type", () => {
  for (const field of ['set("eventType"', 'set("title"', 'set("description"', 'set("icon"', 'set("date"', 'set("time"', 'set("hasTime"']) {
    assert.match(page, new RegExp(field.replace(/[()" ]/g, (c) => `\\${c}`)), `${field} must be editable`);
  }
  assert.match(page, /Profile timeline preview/);
});

test("discipline records are never mixed into the profile history", () => {
  assert.match(profile, /canSeeAllRecords = can\("view:staff_records"\)/);
  assert.match(profile, /canSeeHistory = isSelf \|\| can\("view:staff_history"\)/);
});


/* ------------------------------------------------------------------ */
/*  Rendered output                                                    */
/* ------------------------------------------------------------------ */

test("the rendered timeline lists events newest first with their icons and dates", () => {
  const { StaffHistoryTimeline } = loader()("src/components/domain/staff-history-timeline.tsx");
  const entries = [
    entry("old", "2024-01-02T10:00:00.000Z", { title: "Joined Pride Haven", eventType: "joined_pride_haven", description: "First joined the server." }),
    entry("new", "2026-09-01T14:30:00.000Z", { title: "Mod of the Month", eventType: "mod_of_the_month", icon: "historyModOfMonth" }),
    entry("mid", "2025-06-01T09:00:00.000Z", { title: "Promoted to Moderator", eventType: "promoted_moderator", hasTime: false }),
  ];
  const markup = renderToStaticMarkup(React.createElement(StaffHistoryTimeline, { entries, timeFormat: "24h" }));
  const order = ["Mod of the Month", "Promoted to Moderator", "Joined Pride Haven"].map((title) => markup.indexOf(title));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "newest event renders first");
  assert.match(markup, /data-staff-history-timeline=""/);
  // Only the entries with a recorded time render one (24-hour preference honoured).
  assert.match(markup, />Sep 1, 2026 · 14:30</);
  assert.doesNotMatch(markup, / · [0-9]{2}:[0-9]{2}<\/time><\/div><div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle"><\/div>/);
  // A date-only entry still shows its day, with no invented time.
  assert.match(markup, /dateTime="2025-06-01T09:00:00\.000Z">Jun 1, 2025<\/time>/);
  assert.match(markup, /First joined the server\./);
});

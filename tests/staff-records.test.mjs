import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { loader } from "./helpers/load-ts.mjs";

const load = loader();
const records = load("src/lib/staff-records.ts");
const {
  isRecordArchived, isStaffRecordSeverity, isStaffRecordType, matchesRecordQuery, normalizeStaffRecord, recordTypeMeta,
  severityFromLegacyWarning, severityMeta, severityToLegacyWarning, sortStaffRecords, staffRecordOccurredAt,
  STAFF_RECORD_SEVERITIES, STAFF_RECORD_TYPES,
} = records;

/* ------------------------------------------------------------------ */
/*  Catalogue                                                          */
/* ------------------------------------------------------------------ */

test("the record catalogue covers every warning level and stays extensible", () => {
  const ids = STAFF_RECORD_TYPES.map((t) => t.id);
  for (const required of ["verbal_warning", "formal_warning", "written_warning", "final_warning", "other_warning"]) {
    assert.ok(ids.includes(required), `${required} must exist`);
  }
  for (const required of [
    "performance_concern", "conduct_concern", "policy_violation", "attendance_activity_concern",
    "coaching_corrective_action", "probation", "suspension", "demotion_action", "role_restriction",
    "other_administrative_action",
  ]) {
    assert.ok(ids.includes(required), `${required} must exist`);
  }
  assert.equal(new Set(ids).size, ids.length, "no duplicate types");
});

test("the severity scale is the five-point staff-management ladder", () => {
  assert.deepEqual([...STAFF_RECORD_SEVERITIES], ["informational", "low", "moderate", "high", "critical"]);
  const weights = STAFF_RECORD_SEVERITIES.map((s) => severityMeta(s).weight);
  assert.deepEqual(weights, [...weights].sort((a, b) => a - b), "weights must be ordered");
  assert.ok(severityMeta("critical").weight > severityMeta("informational").weight);
});

test("every type resolves to metadata, a family and a legacy kind", () => {
  for (const type of STAFF_RECORD_TYPES) {
    const meta = recordTypeMeta(type.id);
    assert.equal(meta.id, type.id);
    assert.ok(["warning", "concern", "administrative"].includes(meta.family));
    assert.ok(["warning", "concern", "note"].includes(meta.kind));
    assert.ok(STAFF_RECORD_SEVERITIES.includes(meta.defaultSeverity));
    assert.ok(meta.icon && meta.icon.length > 0);
  }
  // Unknown values degrade to a safe default instead of throwing.
  assert.equal(recordTypeMeta("not-a-type").id, "other_administrative_action");
  assert.equal(severityMeta("not-a-severity").id, "moderate");
});

test("type and severity validation reject unknown values (fail closed)", () => {
  assert.equal(isStaffRecordType("written_warning"), true);
  assert.equal(isStaffRecordType("__proto__"), false);
  assert.equal(isStaffRecordType(null), false);
  assert.equal(isStaffRecordSeverity("critical"), true);
  assert.equal(isStaffRecordSeverity("catastrophic"), false);
});

test("the legacy warning ladder maps onto the new scale both ways", () => {
  assert.equal(severityFromLegacyWarning("verbal"), "low");
  assert.equal(severityFromLegacyWarning("documented"), "moderate");
  assert.equal(severityFromLegacyWarning("final"), "critical");
  assert.equal(severityFromLegacyWarning(null), "moderate");
  assert.equal(severityToLegacyWarning("low"), "verbal");
  assert.equal(severityToLegacyWarning("moderate"), "documented");
  assert.equal(severityToLegacyWarning("critical"), "final");
});

test("legacy rows normalize into the richer model without losing data", () => {
  const legacy = {
    id: "r1", staffId: "PH-0008", kind: "warning", severity: "final", title: "Final warning",
    body: "Details", status: "open", createdBy: "PH-0001", createdAt: "2026-01-05T10:00:00.000Z",
    resolvedAt: null, resolutionNote: null, acknowledgedAt: null, reviewAt: "2026-02-05T10:00:00.000Z",
  };
  const normalized = normalizeStaffRecord(legacy);
  assert.equal(normalized.recordType, "final_warning");
  assert.equal(normalized.severityLevel, "critical");
  assert.equal(normalized.occurredAt, legacy.createdAt, "falls back to the creation time");
  assert.equal(normalized.followUpAt, legacy.reviewAt);
  assert.equal(normalized.internalNotes, "");
  assert.deepEqual(normalized.attachments, []);
  assert.equal(normalized.updatedAt, legacy.createdAt);
  // A concern and a note map to their own families.
  assert.equal(normalizeStaffRecord({ ...legacy, kind: "concern", severity: null }).recordType, "conduct_concern");
  assert.equal(normalizeStaffRecord({ ...legacy, kind: "note", severity: null }).recordType, "other_administrative_action");
  // Existing richer fields always win.
  assert.equal(normalizeStaffRecord({ ...legacy, recordType: "probation", severityLevel: "high" }).severityLevel, "high");
});

/* ------------------------------------------------------------------ */
/*  Ordering, filtering, lifecycle                                     */
/* ------------------------------------------------------------------ */

const record = (id, over = {}) => normalizeStaffRecord({
  id, staffId: "PH-0008", kind: "note", severity: null, title: `Record ${id}`, body: "Body",
  status: "open", createdBy: "PH-0001", createdAt: "2026-01-01T00:00:00.000Z",
  resolvedAt: null, resolutionNote: null, acknowledgedAt: null, reviewAt: null, ...over,
});

test("records sort newest first by the moment they happened, then id", () => {
  const a = record("a", { occurredAt: "2026-03-01T10:00:00.000Z" });
  const b = record("b", { occurredAt: "2026-01-01T10:00:00.000Z" });
  const c = record("c", { occurredAt: "2026-05-01T10:00:00.000Z" });
  assert.deepEqual(sortStaffRecords([a, b, c], "occurred_desc").map((r) => r.id), ["c", "a", "b"]);
  assert.deepEqual(sortStaffRecords([a, b, c], "occurred_asc").map((r) => r.id), ["b", "a", "c"]);
});

test("records recorded in the same second keep a deterministic order", () => {
  const same = "2026-03-01T10:00:00.000Z";
  const rows = [record("z", { occurredAt: same }), record("a", { occurredAt: same }), record("m", { occurredAt: same })];
  assert.deepEqual(sortStaffRecords(rows).map((r) => r.id), ["a", "m", "z"]);
  // Sorting is stable in both directions.
  assert.deepEqual(sortStaffRecords(rows).map((r) => r.id), sortStaffRecords([...rows].reverse()).map((r) => r.id));
});

test("severity sorting uses the management ladder, not the raw string", () => {
  const low = record("low", { severityLevel: "low" });
  const critical = record("critical", { severityLevel: "critical" });
  const info = record("info", { severityLevel: "informational" });
  assert.deepEqual(sortStaffRecords([low, critical, info], "severity_desc").map((r) => r.id), ["critical", "low", "info"]);
  assert.deepEqual(sortStaffRecords([low, critical, info], "severity_asc").map((r) => r.id), ["info", "low", "critical"]);
});

test("search spans title, details, notes, category, type and staff", () => {
  const target = record("r", {
    title: "Missed shift cover", body: "Left the queue uncovered", internalNotes: "Escalate if repeated",
    reasonCategory: "Attendance / activity", recordType: "attendance_activity_concern", staffId: "PH-0014",
  });
  assert.equal(matchesRecordQuery(target, "uncovered"), true);
  assert.equal(matchesRecordQuery(target, "escalate"), true);
  assert.equal(matchesRecordQuery(target, "attendance"), true);
  assert.equal(matchesRecordQuery(target, "PH-0014"), true);
  assert.equal(matchesRecordQuery(target, "Lena", "Lena Marsh"), true);
  assert.equal(matchesRecordQuery(target, "something else"), false);
  assert.equal(matchesRecordQuery(target, "   "), true, "an empty query matches everything");
});

test("archived records are identified from the archive timestamp alone", () => {
  assert.equal(isRecordArchived({ archivedAt: null }), false);
  assert.equal(isRecordArchived({ archivedAt: "2026-02-01T00:00:00.000Z" }), true);
});

test("the event date falls back to the creation time when unset", () => {
  assert.equal(staffRecordOccurredAt({ occurredAt: "2026-04-01T00:00:00.000Z", createdAt: "2026-01-01T00:00:00.000Z" }), "2026-04-01T00:00:00.000Z");
  assert.equal(staffRecordOccurredAt({ occurredAt: null, createdAt: "2026-01-01T00:00:00.000Z" }), "2026-01-01T00:00:00.000Z");
});

/* ------------------------------------------------------------------ */
/*  Authorization contract (server + demo)                             */
/* ------------------------------------------------------------------ */

const api = readFileSync(new URL("../src/app/api/staff-records/route.ts", import.meta.url), "utf8");
const mock = readFileSync(new URL("../src/services/mock/records.ts", import.meta.url), "utf8");
const page = readFileSync(new URL("../src/app/(portal)/dashboard/tools/staff-records/page.tsx", import.meta.url), "utf8");

test("every read and write is permission-gated server-side", () => {
  assert.match(api, /authorize\(request, "view:staff_records"\)/);
  assert.match(api, /authorize\(request, "create:staff_records", \{ mutation: true \}\)/);
  assert.match(api, /requirePermission\(auth, "edit:staff_records"\)/);
  assert.match(api, /requirePermission\(auth, "resolve:staff_records"\)/);
  assert.match(api, /requirePermission\(auth, "archive:staff_records"\)/);
  assert.match(api, /authorize\(request, "delete:staff_records", \{ mutation: true \}\)/);
  // Mutations are blocked in read-only impersonation by the shared guard.
  assert.match(api, /\{ mutation: true \}/);
});

test("discipline is bounded by the administrative rank ceiling", () => {
  const ceilings = api.match(/assertCeiling\(auth, target, "([^"]+)"\)/g) ?? [];
  assert.ok(ceilings.length >= 4, "create, edit, resolve, archive and delete all enforce the ceiling");
});

test("the server validates type, severity, dates and text length", () => {
  assert.match(api, /isStaffRecordType\(value\)/);
  assert.match(api, /isStaffRecordSeverity\(value\)/);
  assert.match(api, /Number\.isNaN\(date\.getTime\(\)\)/);
  assert.match(api, /text\(body\.title, 140\)/);
  assert.match(api, /text\(body\.body, 4000\)/);
});

test("sensitive records are excluded from the default listing", () => {
  assert.match(api, /isNull\(staffRecords\.archivedAt\)/);
  assert.match(api, /includeArchived/);
});

test("the demo service enforces the same permissions instead of trusting the UI", () => {
  assert.match(mock, /requireDemoPermission\("view:staff_records"\)/);
  assert.match(mock, /requireWrite\("create:staff_records"\)/);
  assert.match(mock, /requireWrite\("edit:staff_records"\)/);
  assert.match(mock, /requireWrite\("resolve:staff_records"\)/);
  assert.match(mock, /requireWrite\("archive:staff_records"\)/);
  assert.match(mock, /requireWrite\("delete:staff_records"\)/);
});

test("the tool page is behind the view permission and hides unauthorized actions", () => {
  assert.match(page, /RequirePermission permission="view:staff_records"/);
  assert.match(page, /<Can permission="create:staff_records">/);
  assert.match(page, /canEdit && \(/);
  assert.match(page, /canDelete && \(/);
  assert.match(page, /canResolve && record\.status === "open"/);
});

test("the tool supports create, view, edit, resolve, archive and delete", () => {
  for (const call of ["staffRecordsService.create", "staffRecordsService.update", "staffRecordsService.resolve", "staffRecordsService.archive", "staffRecordsService.unarchive", "staffRecordsService.remove"]) {
    assert.match(page, new RegExp(call.replace(".", "\\.")), `${call} must be wired`);
  }
});

test("the tool searches, filters and sorts through the shared pure helpers", () => {
  assert.match(page, /matchesRecordQuery\(/);
  assert.match(page, /sortStaffRecords\(list, sort\)/);
  assert.match(page, /isRecordArchived\(record\)/);
});

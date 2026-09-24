import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { loader } from "./helpers/load-ts.mjs";

const load = loader();
const {
  CHANGELOG_CATEGORIES, categoryMeta, changelogDayKey, changelogMoment, compareChangelogNewestFirst, groupChangelogByDay,
  isChangelogCategory, matchesChangelogQuery, normalizeChangelogEntry, sortChangelogNewestFirst,
} = load("src/lib/changelog.ts");

const entry = (id, occurredAt, over = {}) => ({
  id,
  version: null,
  title: `Change ${id}`,
  summary: "",
  sections: [],
  status: "published",
  releasedAt: null,
  createdBy: null,
  createdAt: occurredAt ?? "2026-01-01T00:00:00.000Z",
  updatedAt: occurredAt ?? "2026-01-01T00:00:00.000Z",
  occurredAt,
  ...over,
});

/* ------------------------------------------------------------------ */
/*  Chronological ordering                                             */
/* ------------------------------------------------------------------ */

test("the changelog is ordered newest → oldest by the recorded moment", () => {
  const old = entry("old", "2026-01-01T10:00:00.000Z");
  const newest = entry("new", "2026-09-24T16:30:00.000Z");
  const middle = entry("mid", "2026-06-01T09:00:00.000Z");
  assert.deepEqual(sortChangelogNewestFirst([old, middle, newest]).map((e) => e.id), ["new", "mid", "old"]);
  assert.deepEqual(sortChangelogNewestFirst([middle, newest, old]).map((e) => e.id), ["new", "mid", "old"]);
});

test("same-moment changes keep a deterministic secondary order", () => {
  const moment = "2026-09-24T16:30:00.000Z";
  const rows = [
    entry("c", moment, { createdAt: moment }),
    entry("a", moment, { createdAt: moment }),
    entry("b", moment, { createdAt: moment }),
  ];
  assert.deepEqual(sortChangelogNewestFirst(rows).map((e) => e.id), ["c", "b", "a"]);
  assert.deepEqual(sortChangelogNewestFirst([...rows].reverse()).map((e) => e.id), ["c", "b", "a"]);
});

test("entries with no recorded moment fall back to creation time, never a fabricated date", () => {
  const legacy = { ...entry("legacy", null), releasedAt: "2026-02-01T00:00:00.000Z", createdAt: "2026-02-01T12:00:00.000Z" };
  const today = entry("today", "2026-09-24T09:00:00.000Z");
  assert.deepEqual(sortChangelogNewestFirst([legacy, today]).map((e) => e.id), ["today", "legacy"]);
  const moment = changelogMoment(legacy);
  assert.equal(moment.precision, "date", "a legacy release date has no real time");
});

test("the comparator drives the UI ordering helper", () => {
  const list = [entry("a", "2026-01-01T00:00:00.000Z"), entry("b", "2026-08-01T00:00:00.000Z")];
  assert.deepEqual([...list].sort(compareChangelogNewestFirst).map((e) => e.id), ["b", "a"]);
});

/* ------------------------------------------------------------------ */
/*  Semantic categories                                                */
/* ------------------------------------------------------------------ */

test("the semantic categories match the documented set", () => {
  const ids = CHANGELOG_CATEGORIES.map((c) => c.id);
  assert.deepEqual(ids, ["added", "changed", "improved", "fixed", "security", "deprecated", "removed", "infrastructure"]);
  for (const category of CHANGELOG_CATEGORIES) {
    assert.ok(category.label.length > 0 && category.description.length > 0 && category.tone.length > 0);
  }
  assert.equal(isChangelogCategory("improved"), true);
  assert.equal(isChangelogCategory("released"), false);
  assert.equal(categoryMeta(null).id, "changed");
});

test("search spans title, description, version, area, author and legacy sections", () => {
  const target = {
    ...entry("t", "2026-09-24T10:00:00.000Z"),
    title: "Staff Records tool", description: "Formal warnings and concerns", area: "Staff Records",
    version: "2.2.0", authorName: "Amai", sections: [{ category: "added", items: ["New records table"] }],
  };
  for (const query of ["warnings", "staff records", "2.2.0", "amai", "records table"]) {
    assert.equal(matchesChangelogQuery(target, query), true, `${query} should match`);
  }
  assert.equal(matchesChangelogQuery(target, "unrelated"), false);
});

/* ------------------------------------------------------------------ */
/*  Day grouping                                                       */
/* ------------------------------------------------------------------ */

test("changes group into day buckets in the same newest-first order", () => {
  const list = [
    entry("a", "2026-09-24T18:00:00.000Z"),
    entry("b", "2026-09-24T09:00:00.000Z"),
    entry("c", "2026-09-22T09:00:00.000Z"),
  ];
  const groups = groupChangelogByDay(sortChangelogNewestFirst(list));
  assert.equal(groups.length, 2);
  assert.equal(groups[0].key, "2026-09-24");
  assert.deepEqual(groups[0].entries.map((e) => e.id), ["a", "b"]);
  assert.deepEqual(groups[1].entries.map((e) => e.id), ["c"]);
  assert.equal(changelogDayKey("2026-09-24T18:00:00.000Z"), "2026-09-24");
  assert.equal(changelogDayKey(null), "unknown");
  assert.equal(changelogDayKey("nonsense"), "unknown");
});

test("normalizing fills defaults and never invents a version", () => {
  const normalized = normalizeChangelogEntry({ ...entry("x", "2026-09-24T10:00:00.000Z"), version: "  " });
  assert.equal(normalized.version, null);
  assert.equal(normalized.timePrecision, "datetime");
  assert.equal(normalized.source, "user");
  const legacy = normalizeChangelogEntry({ ...entry("y", null), releasedAt: "2026-02-01T00:00:00.000Z" });
  assert.equal(legacy.occurredAt, "2026-02-01T00:00:00.000Z");
  assert.equal(legacy.timePrecision, "date");
});

/* ------------------------------------------------------------------ */
/*  Seed data integrity                                                */
/* ------------------------------------------------------------------ */

const seed = load("src/data/development-changelog.ts");
const store = readFileSync(new URL("../src/services/mock/store.ts", import.meta.url), "utf8");
const page = readFileSync(new URL("../src/app/(portal)/dashboard/changelog/page.tsx", import.meta.url), "utf8");
const api = readFileSync(new URL("../src/app/api/changelogs/route.ts", import.meta.url), "utf8");

test("the seeded development log carries no fabricated timestamps", () => {
  assert.ok(seed.DEVELOPMENT_CHANGELOG.length >= 8);
  const serialized = JSON.stringify(seed.DEVELOPMENT_CHANGELOG);
  assert.doesNotMatch(serialized, /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/, "seed content must not contain dates");
  for (const change of seed.DEVELOPMENT_CHANGELOG) {
    assert.ok(change.id && change.title && change.area);
    assert.ok(isChangelogCategory(change.category), `${change.id} needs a valid category`);
    assert.ok(change.description.length > 40);
  }
  // The store stamps each entry once, at the moment it is recorded.
  assert.match(store, /const at = nowIso\(\);/);
  assert.match(store, /occurredAt: at/);
  assert.match(store, /CHANGELOG_SEED_VERSION/);
});

test("the seeded entries cover every system changed in this pass", () => {
  const areas = new Set(seed.DEVELOPMENT_CHANGELOG.map((c) => c.area));
  for (const area of ["Staff Records", "Staff History", "Design system", "Staff Applications", "Notifications", "Sessions", "Changelog", "Permissions", "Platform"]) {
    assert.ok(areas.has(area), `missing an entry for ${area}`);
  }
  const titles = seed.DEVELOPMENT_CHANGELOG.map((c) => c.title).join(" | ").toLowerCase();
  for (const topic of ["staff records", "staff history", "modal", "toast", "session", "changelog", "permissions", "applications"]) {
    assert.ok(titles.includes(topic), `missing an entry covering ${topic}`);
  }
});

test("existing built-in history is preserved verbatim", () => {
  assert.match(page, /builtin-v2-0-0/);
  assert.match(page, /builtin-v2-1-0/);
  assert.match(page, /Dashboard Launched/);
  assert.match(page, /Profile Media, Time Zones & Session Administration/);
  assert.match(page, /February 2026/);
});

test("the timeline UI shows date separators, times, categories and version metadata", () => {
  assert.match(page, /function DateSeparator/);
  assert.match(page, /groupChangelogByDay\(pageItems\)/);
  assert.match(page, /precision === "datetime"/);
  assert.match(page, /Date not recorded/);
  assert.match(page, /CATEGORY_ICON/);
  assert.match(page, /v\{entry\.version\}/);
  assert.match(page, /entry\.area/);
  assert.match(page, /entry\.authorName/);
});

test("the timeline supports search, category filtering, expansion and pagination", () => {
  assert.match(page, /SearchInput/);
  assert.match(page, /FilterChips/);
  assert.match(page, /aria-expanded=\{expanded\}/);
  assert.match(page, /grid-rows-\[0fr\]/);
  assert.match(page, /const PAGE_SIZE = 40;/);
  assert.match(page, /Pagination/);
});

test("the API records an authoritative timestamp and treats version as optional", () => {
  assert.match(api, /const occurredAt = date \?\? new Date\(\);/);
  assert.match(api, /if \(!version\) return null;/);
  assert.match(api, /Version must be semantic/);
  assert.match(api, /orderBy\(desc\(changelogEntries\.occurredAt\), desc\(changelogEntries\.createdAt\), asc\(changelogEntries\.id\)\)/);
  // Legacy rows keep their own recorded moment; nothing is back-dated.
  assert.match(api, /patch\.occurredAt = entry\.createdAt/);
});

test("the changelog is no longer organised by version", () => {
  assert.doesNotMatch(page, /releasedAt \? `Released/);
  assert.match(page, /A chronological log of how the staff portal evolves/);
  const storage = readFileSync(new URL("../src/db/schema.ts", import.meta.url), "utf8");
  assert.match(storage, /version: text\("version"\)/, "the version column is nullable");
  assert.match(storage, /occurredAt: timestamp\("occurred_at", \{ withTimezone: true \}\)/);
});


/* ------------------------------------------------------------------ */
/*  Seeded entries are stamped once, with the real recorded time       */
/* ------------------------------------------------------------------ */

test("the store stamps the seeded development log with the actual recorded time", () => {
  const data = new Map();
  const storage = {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
  const previousWindow = globalThis.window;
  const previousStorage = globalThis.localStorage;
  globalThis.window = { localStorage: storage, sessionStorage: storage };
  globalThis.localStorage = storage;
  try {
    const before = Date.now();
    const { getState } = loader()("src/services/mock/store.ts");
    const seeded = getState().changelog.filter((entry) => entry.id.startsWith("devlog-"));
    const after = Date.now();
    assert.equal(seeded.length, seed.DEVELOPMENT_CHANGELOG.length);
    for (const entry of seeded) {
      assert.equal(entry.timePrecision, "datetime");
      assert.equal(entry.source, "system");
      assert.equal(entry.status, "published");
      assert.equal(entry.version, null, "no version is invented for a continuous change");
      const at = new Date(entry.occurredAt).getTime();
      assert.ok(at >= before - 1000 && at <= after + 1000, `${entry.id} is stamped with the real time it was recorded`);
      // Timestamps must not be back-dated into the past.
      assert.ok(at >= new Date("2026-01-01T00:00:00.000Z").getTime());
    }
    const sorted = sortChangelogNewestFirst(seeded);
    assert.ok(sorted.length === seeded.length);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
  }
});

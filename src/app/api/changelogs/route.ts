import { asc, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { changelogEntries } from "@/db/schema";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { audit, newId, requirePermission, SEMVER_RE } from "@/server/staff-service";
import { isChangelogCategory } from "@/lib/changelog";
import type { ChangelogEntry } from "@/lib/types";

export const dynamic = "force-dynamic";

/** Legacy release sections still validate against the classic six categories. */
const LEGACY_CATEGORIES = ["added", "changed", "fixed", "removed", "security", "deprecated"];

type Row = typeof changelogEntries.$inferSelect;

function mapEntry(row: Row): ChangelogEntry {
  return {
    id: row.id,
    version: row.version,
    title: row.title,
    summary: row.summary ?? "",
    sections: (row.sections ?? []) as Array<{ category: string; items: string[] }>,
    status: row.status as "draft" | "published" | "archived",
    releasedAt: row.releasedAt?.toISOString() ?? null,
    createdBy: row.createdBy ?? null,
    createdByName: row.createdByName ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    category: isChangelogCategory(row.category) ? row.category : null,
    description: row.description ?? "",
    occurredAt: row.occurredAt?.toISOString() ?? null,
    // Rows with no recorded moment keep "date" precision: never invent a time.
    timePrecision: row.occurredAt ? ((row.timePrecision === "date" ? "date" : "datetime") as "date" | "datetime") : "date",
    area: row.area ?? null,
    source: row.source === "system" ? "system" : "user",
    authorName: row.createdByName ?? null,
  };
}

/**
 * GET /api/changelogs
 *
 * The dashboard changelog is a chronological development log: newest → oldest by
 * the recorded moment, with the row's creation time and id as deterministic
 * tiebreaks so identical timestamps never reorder between requests.
 */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request);
  const manager = auth.permissions.includes("manage:changelog");
  const rows = await getDb().select().from(changelogEntries)
    .orderBy(desc(changelogEntries.occurredAt), desc(changelogEntries.createdAt), asc(changelogEntries.id))
    .limit(500);
  return NextResponse.json({ entries: rows.filter((row) => manager || row.status === "published").map(mapEntry) });
});

function normalizeSections(value: unknown): Array<{ category: string; items: string[] }> | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length === 0 || value.length > 6) throw new AccessError(400, "invalid_input", "Provide 1 to 6 changelog sections.");
  return value.map((section) => {
    if (!section || typeof section !== "object") throw new AccessError(400, "invalid_input", "Invalid section.");
    const { category, items } = section as Record<string, unknown>;
    if (typeof category !== "string" || !LEGACY_CATEGORIES.includes(category)) throw new AccessError(400, "invalid_input", `Section category must be one of: ${LEGACY_CATEGORIES.join(", ")}.`);
    if (!Array.isArray(items) || items.length === 0 || items.length > 20) throw new AccessError(400, "invalid_input", "Each section needs 1 to 20 items.");
    return { category, items: items.map((item) => (typeof item === "string" ? item.trim().slice(0, 200) : "")).filter(Boolean) };
  });
}

/** Parses an optional client-supplied moment. Absent means "now, server-side". */
function normalizeOccurredAt(value: unknown): { date: Date | null; precision: "date" | "datetime" } {
  if (value === undefined || value === null || value === "") return { date: null, precision: "datetime" };
  if (typeof value !== "string") throw new AccessError(400, "invalid_input", "Invalid change date.");
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new AccessError(400, "invalid_input", "Invalid change date.");
  // A date-only value ("2026-09-24") is recorded as such so the UI never shows a
  // midnight time that was never actually known.
  const precision: "date" | "datetime" = /^\d{4}-\d{2}-\d{2}$/.test(value.trim()) ? "date" : "datetime";
  return { date, precision };
}

function normalizeVersion(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const version = typeof value === "string" ? value.trim() : "";
  if (!version) return null;
  // A version is optional metadata — but when one is supplied it must be real.
  if (!SEMVER_RE.test(version)) throw new AccessError(400, "invalid_input", "Version must be semantic, for example 2.1.0.");
  return version;
}

/** POST /api/changelogs — record a change (Global Permissions Manager grant). */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  requirePermission(auth, "manage:changelog");
  const body = await jsonObject(request);

  const title = typeof body.title === "string" ? body.title.trim().slice(0, 120) : "";
  if (!title) throw new AccessError(400, "invalid_input", "Give the change a short title.");
  const version = normalizeVersion(body.version);
  const category = isChangelogCategory(body.category) ? body.category : null;
  const description = typeof body.description === "string" ? body.description.trim().slice(0, 2000) : "";
  const area = typeof body.area === "string" ? body.area.trim().slice(0, 80) : null;
  const sections = normalizeSections(body.sections);
  if (!category && !description && !sections?.length) throw new AccessError(400, "invalid_input", "Describe the change, or add at least one section.");

  const { date, precision } = normalizeOccurredAt(body.occurredAt);
  const occurredAt = date ?? new Date();
  const status = body.status === "published" || body.status === "archived" ? body.status : "published";

  const [row] = await getDb().insert(changelogEntries).values({
    id: newId(), version, title, summary: "", description,
    sections: sections ?? [], status,
    category, occurredAt, timePrecision: date ? precision : "datetime",
    releasedAt: status === "published" ? occurredAt : null,
    area: area || null,
    source: body.source === "system" ? "system" : "user",
    createdBy: auth.actor.id, createdByName: auth.actor.displayName,
  }).returning();
  await audit(auth, "changelog.created", `Recorded changelog entry "${title}"`, { id: row!.id, displayName: title }, null);
  return NextResponse.json({ entry: mapEntry(row!) });
});

/** PATCH /api/changelogs — edit, publish or archive an entry. */
export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  requirePermission(auth, "manage:changelog");
  const body = await jsonObject(request);
  const id = typeof body.id === "string" ? body.id : "";
  const [entry] = id ? await getDb().select().from(changelogEntries).where(eq(changelogEntries.id, id)).limit(1) : [];
  if (!entry) throw new AccessError(404, "not_found", "Changelog entry not found.");
  const patch: Partial<typeof changelogEntries.$inferInsert> = { updatedAt: new Date() };

  if (body.title !== undefined) {
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 120) : "";
    if (!title) throw new AccessError(400, "invalid_input", "Title cannot be empty.");
    patch.title = title;
  }
  if (body.summary !== undefined) patch.summary = typeof body.summary === "string" ? body.summary.trim().slice(0, 1000) : "";
  if (body.description !== undefined) patch.description = typeof body.description === "string" ? body.description.trim().slice(0, 2000) : "";
  if (body.category !== undefined) patch.category = isChangelogCategory(body.category) ? body.category : null;
  if (body.area !== undefined) patch.area = typeof body.area === "string" ? body.area.trim().slice(0, 80) || null : null;
  if (body.version !== undefined) patch.version = normalizeVersion(body.version);
  if (body.sections !== undefined) patch.sections = normalizeSections(body.sections) ?? [];
  if (body.occurredAt !== undefined) {
    const { date, precision } = normalizeOccurredAt(body.occurredAt);
    if (date) {
      patch.occurredAt = date;
      patch.timePrecision = precision;
    } else {
      // Clearing the moment is allowed only by falling back to the row's own
      // creation time — the entry always keeps a real recorded timestamp.
      patch.occurredAt = entry.createdAt;
      patch.timePrecision = "date";
    }
  }
  if (body.status !== undefined) {
    if (body.status !== "draft" && body.status !== "published" && body.status !== "archived") throw new AccessError(400, "invalid_input", "Unknown status.");
    patch.status = body.status;
    if (body.status === "published" && !entry.releasedAt) patch.releasedAt = entry.occurredAt ?? new Date();
  }
  const [row] = await getDb().update(changelogEntries).set(patch).where(eq(changelogEntries.id, entry.id)).returning();
  await audit(auth, "changelog.updated", `Updated changelog entry "${entry.title}"`, { id: entry.id, displayName: entry.title }, JSON.stringify({ status: patch.status ?? undefined }));
  return NextResponse.json({ entry: mapEntry(row!) });
});

/** DELETE /api/changelogs — remove an entry. */
export const DELETE = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  requirePermission(auth, "manage:changelog");
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const [entry] = id ? await getDb().select().from(changelogEntries).where(eq(changelogEntries.id, id)).limit(1) : [];
  if (!entry) throw new AccessError(404, "not_found", "Changelog entry not found.");
  await getDb().delete(changelogEntries).where(eq(changelogEntries.id, entry.id));
  await audit(auth, "changelog.removed", `Removed changelog entry "${entry.title}"`, { id: entry.id, displayName: entry.title }, null, "warning");
  return NextResponse.json({ ok: true });
});

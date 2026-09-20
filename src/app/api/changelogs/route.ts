import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { changelogEntries } from "@/db/schema";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { audit, newId, requirePermission, SEMVER_RE } from "@/server/staff-service";

export const dynamic = "force-dynamic";

const CATEGORIES = ["added", "changed", "fixed", "removed", "security", "deprecated"];

function mapEntry(row: typeof changelogEntries.$inferSelect) {
  return {
    id: row.id, version: row.version, title: row.title, summary: row.summary ?? "",
    sections: (row.sections ?? []) as Array<{ category: string; items: string[] }>,
    status: row.status as "draft" | "published" | "archived",
    releasedAt: row.releasedAt?.toISOString() ?? null,
    createdBy: row.createdBy ?? null, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * GET /api/changelogs — published entries for everyone; drafts and archived
 * entries are included only for manage:changelog holders.
 */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request);
  const manager = auth.permissions.includes("manage:changelog");
  const rows = await getDb().select().from(changelogEntries).orderBy(desc(changelogEntries.releasedAt), desc(changelogEntries.createdAt)).limit(300);
  return NextResponse.json({ entries: rows.filter((row) => manager || row.status === "published").map(mapEntry) });
});

function normalizeSections(value: unknown): Array<{ category: string; items: string[] }> {
  if (!Array.isArray(value) || value.length === 0 || value.length > 6) throw new AccessError(400, "invalid_input", "Provide 1 to 6 changelog sections.");
  return value.map((section) => {
    if (!section || typeof section !== "object") throw new AccessError(400, "invalid_input", "Invalid section.");
    const { category, items } = section as Record<string, unknown>;
    if (typeof category !== "string" || !CATEGORIES.includes(category)) throw new AccessError(400, "invalid_input", `Section category must be one of: ${CATEGORIES.join(", ")}.`);
    if (!Array.isArray(items) || items.length === 0 || items.length > 20) throw new AccessError(400, "invalid_input", "Each section needs 1 to 20 items.");
    return { category, items: items.map((item) => (typeof item === "string" ? item.trim().slice(0, 200) : "")).filter(Boolean) };
  });
}

/** POST /api/changelogs — create a release entry (Global Permissions Manager grant). */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  requirePermission(auth, "manage:changelog");
  const body = await jsonObject(request);
  const version = typeof body.version === "string" ? body.version.trim() : "";
  if (!SEMVER_RE.test(version)) throw new AccessError(400, "invalid_input", "Version must be semantic, for example 2.1.0.");
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 120) : "";
  if (!title) throw new AccessError(400, "invalid_input", "Provide a release title.");
  const summary = typeof body.summary === "string" ? body.summary.trim().slice(0, 1000) : "";
  const sections = normalizeSections(body.sections);
  const status = body.status === "published" ? "published" : "draft";
  let releasedAt: Date | null = null;
  if (body.releasedAt !== undefined && body.releasedAt !== null) {
    if (typeof body.releasedAt !== "string") throw new AccessError(400, "invalid_input", "Invalid release date.");
    releasedAt = new Date(body.releasedAt);
    if (Number.isNaN(releasedAt.getTime())) throw new AccessError(400, "invalid_input", "Invalid release date.");
  } else if (status === "published") {
    releasedAt = new Date();
  }
  const [row] = await getDb().insert(changelogEntries).values({ id: newId(), version, title, summary, sections, status, releasedAt, createdBy: auth.actor.id, createdByName: auth.actor.displayName }).returning();
  await audit(auth, "changelog.created", `Created changelog entry ${version} (${status})`, { id: row!.id, displayName: version }, null);
  return NextResponse.json({ entry: mapEntry(row!) });
});

/** PATCH /api/changelogs — edit or publish/archive an entry. */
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
  if (body.sections !== undefined) patch.sections = normalizeSections(body.sections);
  if (body.status !== undefined) {
    if (body.status !== "draft" && body.status !== "published" && body.status !== "archived") throw new AccessError(400, "invalid_input", "Unknown status.");
    patch.status = body.status;
    if (body.status === "published" && !entry.releasedAt) patch.releasedAt = new Date();
  }
  const [row] = await getDb().update(changelogEntries).set(patch).where(eq(changelogEntries.id, entry.id)).returning();
  await audit(auth, "changelog.updated", `Updated changelog entry ${entry.version}`, { id: entry.id, displayName: entry.version }, JSON.stringify({ status: patch.status ?? undefined }));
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
  await audit(auth, "changelog.removed", `Removed changelog entry ${entry.version}`, { id: entry.id, displayName: entry.version }, null, "warning");
  return NextResponse.json({ ok: true });
});

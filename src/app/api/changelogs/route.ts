import { desc, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { changelogEntries } from "@/db/schema";
import { DEVELOPMENT_CATEGORIES, newestChangesFirst } from "@/lib/development-log";
import type { ChangelogCategory } from "@/lib/types";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { newId, SEMVER_RE } from "@/server/staff-service";
import { governanceAudit } from "@/server/governance-audit";

export const dynamic = "force-dynamic";
type Row = typeof changelogEntries.$inferSelect;
function project(row: Row) {
  return {
    id: row.id, title: row.title, category: row.category as ChangelogCategory | null,
    description: row.summary, recordedAt: row.recordedAt?.toISOString() ?? row.releasedAt?.toISOString() ?? null,
    precision: row.recordedAt ? "time" as const : row.releasedAt ? "date" as const : null,
    version: row.version || null, build: row.build, source: row.source, author: row.createdByName,
    status: row.status as "draft" | "published" | "archived",
    // Old release bundles have sections; new individual changes do not.
    ...(row.category ? {} : { legacySections: row.sections as Array<{ category: ChangelogCategory; items: string[] }> }),
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}
function safeText(value: unknown, label: string, limit: number, required = false): string | null {
  if (value == null && !required) return null;
  if (typeof value !== "string" || value.trim().length > limit || (required && !value.trim())) throw new AccessError(400, "invalid_input", `${label} must be ${required ? `1–${limit}` : `at most ${limit}`} characters.`);
  return value.trim() || null;
}
function safeCategory(value: unknown): ChangelogCategory {
  if (typeof value !== "string" || !(DEVELOPMENT_CATEGORIES as readonly string[]).includes(value)) throw new AccessError(400, "invalid_input", "Choose a semantic category.");
  return value as ChangelogCategory;
}
function optionalVersion(value: unknown): string {
  const version = safeText(value, "Version", 60);
  if (version && !SEMVER_RE.test(version)) throw new AccessError(400, "invalid_input", "Version metadata must be semantic.");
  return version ?? "";
}
function noClientTime(body: Record<string, unknown>) {
  if (["recordedAt", "releasedAt", "createdAt", "updatedAt", "author", "createdBy"].some((key) => key in body)) throw new AccessError(400, "invalid_input", "Log timestamps and authors are assigned by the server.");
}
async function findRow(id: unknown): Promise<Row> {
  const [row] = typeof id === "string" && id.length <= 128 ? await getDb().select().from(changelogEntries).where(eq(changelogEntries.id, id)).limit(1) : [];
  if (!row) throw new AccessError(404, "not_found", "Log entry not found.");
  if (!row.category) throw new AccessError(409, "legacy", "Historical release bundles are read-only. Add an individual log entry instead.");
  return row;
}

/** Dated changes first; old releases with only a known date or no date follow. */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:dashboard", { passive: true });
  const manager = auth.permissions.includes("manage:changelog");
  const rows = await getDb().select().from(changelogEntries).orderBy(sql`${changelogEntries.recordedAt} DESC NULLS LAST`, sql`${changelogEntries.releasedAt} DESC NULLS LAST`, desc(changelogEntries.createdAt)).limit(500);
  return NextResponse.json({ entries: newestChangesFirst(rows.filter((row) => manager || row.status === "published").map(project)) });
});

/** Every new change gets the database clock's exact timestamp on insertion. */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "manage:changelog", { mutation: true });
  const body = await jsonObject(request);
  noClientTime(body);
  const status = body.status === "draft" ? "draft" : body.status === "published" ? "published" : null;
  if (!status) throw new AccessError(400, "invalid_input", "Choose draft or published.");
  const values = {
    id: newId(), title: safeText(body.title, "Title", 140, true)!, summary: safeText(body.description, "Description", 4000, true)!,
    category: safeCategory(body.category), version: optionalVersion(body.version), sections: [], status,
    build: safeText(body.build, "Build", 120), source: safeText(body.source, "Source", 120),
    recordedAt: sql`clock_timestamp()`, createdBy: auth.actor.id, createdByName: auth.actor.displayName,
  };
  const row = await getDb().transaction(async (tx) => {
    const [saved] = await tx.insert(changelogEntries).values(values).returning();
    await governanceAudit(tx, auth, "changelog.created", "Created a development log entry", { id: saved!.id, displayName: saved!.title }, "changelog");
    return saved!;
  });
  return NextResponse.json({ entry: project(row) }, { status: 201 });
});

export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "manage:changelog", { mutation: true });
  const body = await jsonObject(request);
  noClientTime(body);
  const row = await findRow(body.id);
  const patch: Partial<typeof changelogEntries.$inferInsert> = { updatedAt: new Date() };
  if (body.title !== undefined) patch.title = safeText(body.title, "Title", 140, true)!;
  if (body.description !== undefined) patch.summary = safeText(body.description, "Description", 4000, true)!;
  if (body.category !== undefined) patch.category = safeCategory(body.category);
  if (body.version !== undefined) patch.version = optionalVersion(body.version);
  if (body.build !== undefined) patch.build = safeText(body.build, "Build", 120);
  if (body.source !== undefined) patch.source = safeText(body.source, "Source", 120);
  if (body.status !== undefined) {
    if (body.status !== "draft" && body.status !== "published" && body.status !== "archived") throw new AccessError(400, "invalid_input", "Unknown status.");
    patch.status = body.status;
  }
  const updated = await getDb().transaction(async (tx) => {
    const [saved] = await tx.update(changelogEntries).set(patch).where(eq(changelogEntries.id, row.id)).returning();
    if (!saved) throw new AccessError(404, "not_found", "Log entry not found.");
    await governanceAudit(tx, auth, "changelog.updated", "Updated a development log entry", { id: saved.id, displayName: saved.title }, "changelog");
    return saved;
  });
  return NextResponse.json({ entry: project(updated) });
});

export const DELETE = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "manage:changelog", { mutation: true });
  const row = await findRow(new URL(request.url).searchParams.get("id"));
  await getDb().transaction(async (tx) => {
    const [deleted] = await tx.delete(changelogEntries).where(eq(changelogEntries.id, row.id)).returning({ id: changelogEntries.id });
    if (!deleted) throw new AccessError(404, "not_found", "Log entry not found.");
    await governanceAudit(tx, auth, "changelog.removed", "Removed a development log entry", { id: row.id, displayName: row.title }, "changelog", "warning");
  });
  return NextResponse.json({ ok: true });
});

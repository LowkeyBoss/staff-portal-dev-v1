import { and, desc, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { privateStaffRecords, staffAccounts, staffRecords } from "@/db/schema";
import { isRole, roleRank } from "@/lib/permissions";
import { WARNING_RECORD_LINK, warningMirrorId } from "@/lib/staff-governance";
import type { Role } from "@/lib/types";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { assertCeiling, assertStrictlyAbove, audit, loadAccount, newId, requireAnyPermission, requirePermission } from "@/server/staff-service";

export const dynamic = "force-dynamic";

/**
 * GET /api/records — administrative records: warnings, concerns, private notes.
 * Members may read their OWN warnings (to acknowledge them); concerns and admin
 * notes are private to view:staff_records holders, even from the subject.
 * Holders of only `manage:warnings` get a warnings-only projection (no concerns,
 * no notes, no restricted-record ids) so the Team Manager list never 403s for a
 * Senior while restricted records stay need-to-know.
 */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request);
  const staffId = new URL(request.url).searchParams.get("staffId");
  // The self-service warning/acknowledgement path never exposes administrative
  // notes, even if an Admin holds the separate restricted-record view grant.
  // Impersonation must not open the real actor's private self-service warnings.
  const selfOnly = !auth.impersonating && staffId === auth.actor.id && auth.actor.rank !== "owner";
  const canPrivate = auth.permissions.includes("view:staff_records");
  const canWarnings = auth.permissions.includes("manage:warnings");
  if (!selfOnly && !canPrivate && !canWarnings) throw new AccessError(403, "forbidden", "You do not have access to this operation.");
  if (staffId && !selfOnly) {
    const target = await loadAccount(staffId);
    assertStrictlyAbove(auth, target, "read records for");
  }
  // A list without a selected member must apply the SAME ceiling; otherwise
  // Admin could query legacy private notes for Owner through this older API.
  const allowedIds = !staffId && auth.actor.rank !== "owner"
    ? (await getDb().select({ id: staffAccounts.id, rank: staffAccounts.rank }).from(staffAccounts))
      .filter((target) => isRole(auth.actor.rank) && isRole(target.rank) && roleRank(auth.actor.rank as Role) > roleRank(target.rank as Role))
      .map((target) => target.id)
    : null;
  const rows = await getDb().select().from(staffRecords)
    .where(staffId ? eq(staffRecords.staffId, staffId) : allowedIds ? inArray(staffRecords.staffId, allowedIds) : undefined)
    .orderBy(desc(staffRecords.createdAt)).limit(500);
  // Self-service and warnings-only readers never see concerns or admin notes.
  const visible = selfOnly || !canPrivate ? rows.filter((row) => row.kind === "warning") : rows;
  // The restricted-record pointer is projected only for authorized NON-SELF
  // readers; members acknowledging their own warnings must not receive it.
  const projectLinks = !selfOnly && canPrivate;
  let links = new Map<string, string>();
  if (projectLinks) {
    const warningIds = visible.filter((row) => row.kind === "warning").map((row) => row.id);
    if (warningIds.length) {
      const mirrors = await getDb().select({ sid: privateStaffRecords.sourceWarningId, rid: privateStaffRecords.id })
        .from(privateStaffRecords).where(inArray(privateStaffRecords.sourceWarningId, warningIds));
      links = new Map(mirrors.filter((m): m is { sid: string; rid: string } => !!m.sid).map((m) => [m.sid, m.rid]));
    }
  }
  return NextResponse.json({
    records: visible.map((row) => ({
      id: row.id, staffId: row.staffId, kind: row.kind as "warning" | "concern" | "note",
      severity: row.severity as "verbal" | "documented" | "final" | null,
      title: row.title, body: row.body, status: row.status as "open" | "resolved",
      createdBy: row.createdBy, createdAt: row.createdAt.toISOString(),
      resolvedAt: row.resolvedAt?.toISOString() ?? null, resolutionNote: row.resolutionNote ?? null,
      acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null, reviewAt: row.reviewAt?.toISOString() ?? null,
      ...(row.kind === "warning" && projectLinks ? { recordId: links.get(row.id) ?? null } : {}),
    })),
  });
});

/**
 * POST /api/records — create a record.
 * Warnings need manage:warnings (the mentor-level permission) or the explicit
 * team:issue_warning grant; concerns and private admin notes need
 * manage:staff_records. Both respect the rank ceiling. A warning is filed
 * transactionally with its restricted Staff Record mirror so the two views of
 * the same event can never diverge.
 */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request);
  const target = await loadAccount(body.staffId);
  const kind = body.kind;
  if (kind !== "warning" && kind !== "concern" && kind !== "note") throw new AccessError(400, "invalid_input", "Record kind must be warning, concern or note.");
  if (kind === "warning") {
    requireAnyPermission(auth, "manage:warnings", "manage:staff_records", "team:issue_warning");
    assertStrictlyAbove(auth, target, "write a warning for");
  } else {
    requirePermission(auth, "manage:staff_records");
    assertCeiling(auth, target, "write a record for");
  }
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 140) : "";
  const text = typeof body.body === "string" ? body.body.trim().slice(0, 4000) : "";
  if (!title || !text) throw new AccessError(400, "invalid_input", "Provide a short title and the record details.");
  let severity: string | null = null;
  if (kind === "warning") {
    if (body.severity !== "verbal" && body.severity !== "documented" && body.severity !== "final") throw new AccessError(400, "invalid_input", "Warnings need a severity: verbal, documented or final.");
    severity = body.severity;
  }
  let reviewAt: Date | null = null;
  if (body.reviewAt !== undefined && body.reviewAt !== null) {
    if (typeof body.reviewAt !== "string") throw new AccessError(400, "invalid_input", "Invalid review date.");
    reviewAt = new Date(body.reviewAt);
    if (Number.isNaN(reviewAt.getTime())) throw new AccessError(400, "invalid_input", "Invalid review date.");
  }
  const id = newId();
  const { row, recordId } = await getDb().transaction(async (tx) => {
    const [saved] = await tx.insert(staffRecords).values({ id, staffId: target.id, kind, severity, title, body: text, status: "open", createdBy: auth.actor.id, reviewAt }).returning();
    if (!saved) throw new AccessError(500, "internal", "Unable to save the record.");
    let mirrorId: string | null = null;
    if (kind === "warning") {
      // Same mapping as migration 0006: verbal→verbal/low, documented→formal/moderate, final→final/high.
      mirrorId = warningMirrorId(saved.id);
      const link = WARNING_RECORD_LINK[severity as "verbal" | "documented" | "final"];
      await tx.insert(privateStaffRecords).values({
        id: mirrorId, staffId: saved.staffId, type: link.type, title: saved.title, severity: link.severity,
        description: saved.body ? `${saved.title}\n\nExpectations: ${saved.body}` : saved.title,
        occurredAt: saved.createdAt, createdBy: saved.createdBy ?? "system", status: "open",
        followUpAt: saved.reviewAt, internalNotes: `Filed from the member-visible warning workflow (${saved.id}).`,
        sourceWarningId: saved.id, createdAt: saved.createdAt, updatedAt: saved.createdAt,
      });
    }
    return { row: saved, recordId: mirrorId };
  });
  await audit(auth, "staff.record_created", `Created a ${severity ? `${severity} warning` : kind} record for ${target.displayName}: ${title}`, { id: target.id, displayName: target.displayName }, null, kind === "warning" ? "warning" : "notice");
  return NextResponse.json({ record: { id: row.id, recordId } });
});

/** PATCH /api/records — resolve (management) or acknowledge (the member). */
export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request);
  const recordId = typeof body.id === "string" ? body.id : "";
  const [record] = recordId ? await getDb().select().from(staffRecords).where(eq(staffRecords.id, recordId)).limit(1) : [];
  if (!record) throw new AccessError(404, "not_found", "Record not found.");

  if (body.action === "acknowledge") {
    if (record.staffId !== auth.actor.id) requirePermission(auth, "manage:staff_records");
    if (record.acknowledgedAt) throw new AccessError(400, "invalid_input", "Already acknowledged.");
    await getDb().update(staffRecords).set({ acknowledgedAt: new Date() }).where(eq(staffRecords.id, record.id));
    await audit(auth, "staff.record_acknowledged", `Acknowledged record "${record.title}"`, { id: record.staffId, displayName: "member" });
    return NextResponse.json({ ok: true });
  }

  if (body.action === "resolve") {
    if (record.kind === "warning") requireAnyPermission(auth, "manage:warnings", "manage:staff_records", "team:issue_warning");
    else requirePermission(auth, "manage:staff_records");
    const target = await loadAccount(record.staffId);
    assertStrictlyAbove(auth, target, "resolve a record for");
    if (record.status === "resolved") throw new AccessError(400, "invalid_input", "Record is already resolved.");
    const note = typeof body.resolutionNote === "string" ? body.resolutionNote.trim().slice(0, 1000) : "";
    if (!note) throw new AccessError(400, "invalid_input", "Describe how the record was resolved.");
    const now = new Date();
    // One transaction: the member-visible warning and its restricted mirror
    // resolve together so the two views of the same event never disagree.
    await getDb().transaction(async (tx) => {
      await tx.update(staffRecords).set({ status: "resolved", resolvedAt: now, resolvedBy: auth.actor.id, resolutionNote: note }).where(eq(staffRecords.id, record.id));
      if (record.kind === "warning") {
        await tx.update(privateStaffRecords)
          .set({ status: "resolved", resolution: note, resolvedAt: now, resolvedBy: auth.actor.id, updatedAt: now })
          .where(and(eq(privateStaffRecords.sourceWarningId, record.id), eq(privateStaffRecords.status, "open")));
      }
    });
    await audit(auth, "staff.record_resolved", `Resolved record "${record.title}"`, { id: record.staffId, displayName: target.displayName }, note);
    return NextResponse.json({ ok: true });
  }

  throw new AccessError(400, "invalid_input", "Unknown record action.");
});

import { and, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { mentorships, mentorshipUpdates, staffAccounts } from "@/db/schema";
import type { Role } from "@/lib/types";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { activeAcademyCount, assertCeiling, audit, loadAccount, newId, recordHistory, requirePermission } from "@/server/staff-service";

export const dynamic = "force-dynamic";

const ACADEMY_WEEKS_MS = 42 * 24 * 60 * 60 * 1000; // six weeks
const MAX_EXTENSION_MS = 56 * 24 * 60 * 60 * 1000; // up to eight additional weeks
const MAX_ACTIVE_MENTEES = 3;

function mapAssignment(row: typeof mentorships.$inferSelect, updates: Array<typeof mentorshipUpdates.$inferSelect>) {
  return {
    id: row.id, mentorId: row.mentorId, menteeId: row.menteeId, kind: row.kind as "academy" | "mentorship",
    status: row.status as "active" | "graduated" | "ended",
    startedAt: row.startedAt.toISOString(),
    expectedEnd: (row.expectedEnd ?? new Date(row.startedAt.getTime() + ACADEMY_WEEKS_MS)).toISOString(),
    extendedUntil: row.extendedUntil?.toISOString() ?? null,
    endedAt: row.endedAt?.toISOString() ?? null,
    goals: (row.goals ?? []) as string[],
    notes: row.notes ?? "",
    updates: updates.map((u) => ({ id: u.id, body: u.body, authorId: u.authorId ?? "", createdAt: u.at.toISOString() })),
  };
}

/** GET /api/mentorship — academy and mentorship assignments plus their update trail. */
export const GET = protectedEndpoint(async (request) => {
  await authorize(request, "view:mentorship");
  const db = getDb();
  const rows = await db.select().from(mentorships).orderBy(mentorships.startedAt).limit(500);
  const ids = rows.map((r) => r.id);
  const updates = ids.length ? await db.select().from(mentorshipUpdates).where(inArray(mentorshipUpdates.mentorshipId, ids)).limit(2000) : [];
  const byAssignment = new Map<string, Array<typeof updates[number]>>();
  for (const update of updates) {
    const list = byAssignment.get(update.mentorshipId) ?? [];
    list.push(update);
    byAssignment.set(update.mentorshipId, list);
  }
  return NextResponse.json({ mentorships: rows.map((row) => mapAssignment(row, byAssignment.get(row.id) ?? [])) });
});

/**
 * POST /api/mentorship — assign | extend | graduate | end | update.
 * Academy rules: six week program, senior-mod/admin/owner mentors, at most
 * three active mentees per mentor, extension capped at eight extra weeks.
 */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  requirePermission(auth, "manage:mentorship");
  const body = await jsonObject(request);
  const action = body.action;
  const db = getDb();

  if (action === "assign") {
    const mentor = await loadAccount(body.mentorId);
    const mentee = await loadAccount(body.menteeId);
    const kind = body.kind === "mentorship" ? "mentorship" : "academy";
    assertCeiling(auth, mentee, "assign a mentorship to");
    if (!["senior_mod", "admin", "owner"].includes(mentor.rank)) throw new AccessError(400, "invalid_input", "Mentors must be senior moderators or above.");
    if (mentor.id === mentee.id) throw new AccessError(400, "invalid_input", "A member cannot mentor themselves.");
    if (kind === "academy" && mentee.rank !== "junior_mod") throw new AccessError(400, "invalid_input", "The Academy is for junior moderators.");
    const [existing] = await db.select({ id: mentorships.id }).from(mentorships).where(and(eq(mentorships.menteeId, mentee.id), eq(mentorships.status, "active"))).limit(1);
    if (existing) throw new AccessError(409, "conflict", "That member already has an active assignment.");
    if (await activeAcademyCount(db, mentor.id) >= MAX_ACTIVE_MENTEES) throw new AccessError(409, "conflict", "That mentor already has three active mentees.");
    const startedAt = new Date();
    const goals = Array.isArray(body.goals) ? body.goals.slice(0, 8).map((g: unknown) => (typeof g === "string" ? g.trim().slice(0, 200) : "")).filter(Boolean) : [];
    const [row] = await db.insert(mentorships).values({ id: newId(), mentorId: mentor.id, menteeId: mentee.id, kind, status: "active", startedAt, expectedEnd: new Date(startedAt.getTime() + ACADEMY_WEEKS_MS), goals, createdBy: auth.actor.id }).returning();
    await audit(auth, "mentorship.assigned", `Assigned ${mentee.displayName} to ${mentor.displayName} (${kind})`, { id: mentee.id, displayName: mentee.displayName });
    return NextResponse.json({ mentorship: mapAssignment(row, []) });
  }

  const assignmentId = typeof body.mentorshipId === "string" ? body.mentorshipId : "";
  const [assignment] = assignmentId ? await db.select().from(mentorships).where(eq(mentorships.id, assignmentId)).limit(1) : [];
  if (!assignment) throw new AccessError(404, "not_found", "Assignment not found.");

  if (action === "extend") {
    const mentee = await loadAccount(assignment.menteeId);
    assertCeiling(auth, mentee, "extend a mentorship for");
    if (assignment.status !== "active") throw new AccessError(400, "invalid_input", "Only active assignments can be extended.");
    const latest = assignment.extendedUntil ?? assignment.expectedEnd ?? new Date(assignment.startedAt.getTime() + ACADEMY_WEEKS_MS);
    const extended = new Date(latest.getTime() + 2 * 7 * 24 * 60 * 60 * 1000); // two weeks per extension
    const cap = new Date(assignment.startedAt.getTime() + ACADEMY_WEEKS_MS + MAX_EXTENSION_MS);
    if (extended.getTime() > cap.getTime()) throw new AccessError(400, "invalid_input", "The program cannot be extended more than eight weeks in total.");
    const [row] = await db.update(mentorships).set({ extendedUntil: extended, updatedAt: new Date() }).where(eq(mentorships.id, assignment.id)).returning();
    await audit(auth, "mentorship.extended", `Extended assignment for ${mentee.displayName} to ${extended.toISOString().slice(0, 10)}`, { id: mentee.id, displayName: mentee.displayName });
    return NextResponse.json({ mentorship: mapAssignment(row, []) });
  }

  if (action === "graduate") {
    const mentee = await loadAccount(assignment.menteeId);
    assertCeiling(auth, mentee, "graduate");
    if (assignment.status !== "active") throw new AccessError(400, "invalid_input", "Only active assignments can be graduated.");
    if (assignment.kind !== "academy") throw new AccessError(400, "invalid_input", "Only Academy assignments graduate to Moderator.");
    if (mentee.rank !== "junior_mod") throw new AccessError(400, "invalid_input", "Only junior moderators graduate to Moderator.");
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
    const row = await db.transaction(async (tx) => {
      await tx.update(mentorships).set({ status: "graduated", endedAt: new Date(), updatedAt: new Date() }).where(eq(mentorships.id, assignment.id));
      await tx.update(staffAccounts).set({ rank: "moderator", updatedAt: new Date() }).where(eq(staffAccounts.id, mentee.id));
      await recordHistory(tx, mentee.id, "promotion", mentee.rank, "moderator", note || "Graduated from the Junior Mod Academy.", auth.actor.id);
      const [updated] = await tx.select().from(staffAccounts).where(eq(staffAccounts.id, mentee.id)).limit(1);
      return updated!;
    });
    await audit(auth, "mentorship.graduated", `Graduated ${mentee.displayName} from the Academy to Moderator`, { id: mentee.id, displayName: mentee.displayName }, note || null, "warning");
    return NextResponse.json({ mentorship: mapAssignment(assignment, []), staff: mentee.id, promotedTo: "moderator" });
  }

  if (action === "end") {
    const mentee = await loadAccount(assignment.menteeId);
    assertCeiling(auth, mentee, "end a mentorship for");
    if (assignment.status !== "active") throw new AccessError(400, "invalid_input", "Only active assignments can be ended.");
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
    if (!reason) throw new AccessError(400, "invalid_input", "A reason is required to end an assignment.");
    await db.update(mentorships).set({ status: "ended", endedAt: new Date(), notes: reason, updatedAt: new Date() }).where(eq(mentorships.id, assignment.id));
    await audit(auth, "mentorship.ended", `Ended assignment for ${mentee.displayName}`, { id: mentee.id, displayName: mentee.displayName }, reason, "warning");
    return NextResponse.json({ ok: true });
  }

  if (action === "update") {
    const bodyText = typeof body.body === "string" ? body.body.trim().slice(0, 1000) : "";
    if (!bodyText) throw new AccessError(400, "invalid_input", "Write a short progress update first.");
    const [row] = await db.insert(mentorshipUpdates).values({ id: newId(), mentorshipId: assignment.id, body: bodyText, authorId: auth.actor.id }).returning();
    await audit(auth, "mentorship.updated", `Added a progress update to an assignment`, { id: assignment.menteeId, displayName: `assignment ${assignment.id.slice(0, 8)}` });
    return NextResponse.json({ update: { id: row!.id, body: row!.body, authorId: row!.authorId ?? "", createdAt: row!.at.toISOString() } });
  }

  throw new AccessError(400, "invalid_input", "Unknown mentorship action.");
});

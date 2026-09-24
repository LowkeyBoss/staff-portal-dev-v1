import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { mentorships, staffAccounts, staffHistory, standingRecords, trainingProgress } from "@/db/schema";
import { ALL_MODULES, TRAINING_TRACKS } from "@/data/training";
import { canManageRole, isRole, roleRank, type Permission } from "@/lib/permissions";
import type { Role, StaffMember, Standing, StandingPoint } from "@/lib/types";
import { AccessError, type Authorization } from "./authorization";
import { hashPassword, writeAudit, type AccountRow } from "./auth";
import { newId, toStaffMember } from "./staff";

export { newId, toStaffMember, DEFAULT_CRITERIA, overallFromCriterionScores, SEMVER_RE, USERNAME_RE, MMDD_RE, MMDDYYYY_RE, safeImage, boundedText, parseDate } from "./staff";

/** Activity/presence projection used by the legacy StaffStatus UI. */
export type StaffServiceIdentity = { id: string; role: Role };

/** Batch-load every account with the derived data the directory needs. */
export async function loadDirectory(auth: Authorization): Promise<StaffMember[]> {
  const db = getDb();
  const accounts = await db.select().from(staffAccounts).orderBy(staffAccounts.id);
  const ids = accounts.map((a) => a.id);
  if (!ids.length) return [];
  const [standing, training, mentors] = await Promise.all([
    db.select().from(standingRecords).where(inArray(standingRecords.staffId, ids)).orderBy(desc(standingRecords.createdAt)),
    db.select().from(trainingProgress).where(inArray(trainingProgress.staffId, ids)),
    db.select().from(mentorships).where(and(inArray(mentorships.menteeId, ids), eq(mentorships.status, "active"))),
  ]);
  const historyByStaff = new Map<string, StandingPoint[]>();
  for (const record of standing) {
    const list = historyByStaff.get(record.staffId) ?? [];
    if (list.length < 12) list.push({ date: record.createdAt.toISOString(), score: null });
    historyByStaff.set(record.staffId, list);
  }
  const relevantModules = (role: string) => new Set(TRAINING_TRACKS.filter((t) => roleRank(t.role) <= roleRank(role as Role)).flatMap((t) => t.modules.map((m) => m.id)));
  const progressByStaff = new Map<string, { done: number; total: Set<string> }>();
  for (const account of accounts) {
    progressByStaff.set(account.id, { done: 0, total: relevantModules(account.rank) });
  }
  for (const record of training) {
    const entry = progressByStaff.get(record.staffId);
    if (!entry) continue;
    if (record.status === "completed" && entry.total.has(record.moduleId)) entry.done += 1;
  }
  const mentorByStaff = new Map<string, string>();
  for (const assignment of mentors) mentorByStaff.set(assignment.menteeId, assignment.mentorId);
  const sensitive = auth.permissions.includes("view:sensitive_info");
  return accounts.map((account) => {
    const progress = progressByStaff.get(account.id)!;
    return toStaffMember(account, {
      self: account.id === auth.subject.id,
      sensitive,
      standingHistory: historyByStaff.get(account.id) ?? [],
      trainingProgress: progress.total.size ? Math.round(progress.done / progress.total.size * 100) : 0,
      mentorId: mentorByStaff.get(account.id) ?? null,
    });
  });
}

/** Load one account or throw 404. */
export async function loadAccount(staffId: unknown): Promise<AccountRow> {
  if (typeof staffId !== "string" || !staffId || staffId.length > 64) throw new AccessError(400, "invalid_input", "Provide a staff id.");
  const [account] = await getDb().select().from(staffAccounts).where(eq(staffAccounts.id, staffId)).limit(1);
  if (!account) throw new AccessError(404, "not_found", "Staff member not found.");
  return account;
}

/** Administrative rank ceiling: explicit grants never bypass it. */
export function assertCeiling(auth: Authorization, target: AccountRow, what: string): void {
  if (!isRole(target.rank) || !isRole(auth.actor.rank) || !canManageRole(auth.actor.rank as Role, target.rank as Role)) {
    throw new AccessError(403, "forbidden", `You can't ${what} an account at or above your own rank.`);
  }
}

/**
 * Mentor-level ceiling for warnings: the actor must outrank the subject
 * (seniors may warn juniors and moderators; nobody may warn their own rank
 * or above). Owner is exempt.
 */
export function assertStrictlyAbove(auth: Authorization, target: AccountRow, what: string): void {
  if (auth.actor.rank === "owner") return;
  if (!isRole(target.rank) || !isRole(auth.actor.rank) || roleRank(auth.actor.rank as Role) <= roleRank(target.rank as Role)) {
    throw new AccessError(403, "forbidden", `You can't ${what} a member at or above your own rank.`);
  }
}

export function requirePermission(auth: Authorization, permission: Permission): void {
  if (!auth.permissions.includes(permission)) throw new AccessError(403, "forbidden", "You do not have access to this operation.");
}

/** Passes when the actor holds ANY of the listed permissions (fail closed). */
export function requireAnyPermission(auth: Authorization, ...permissions: Permission[]): void {
  if (!permissions.some((permission) => auth.permissions.includes(permission))) {
    throw new AccessError(403, "forbidden", "You do not have access to this operation.");
  }
}

/** Staff history entry (chronological staff story, including rank changes). */
export async function recordHistory(tx: { insert: ReturnType<typeof getDb>["insert"] }, staffId: string, type: string, from: string | null, to: string | null, note: string, actorId: string | null): Promise<void> {
  const now = new Date();
  await tx.insert(staffHistory).values({ id: newId(), staffId, type, fromRank: from, toRank: to, note, actorId, at: now, createdAt: now, updatedAt: now });
}

export async function audit(auth: Authorization, action: string, summary: string, target: { id: string; displayName: string } | null, detail?: string | null, severity?: string): Promise<void> {
  await writeAudit({
    actorId: auth.actor.id,
    actorName: auth.actor.displayName,
    impersonating: auth.impersonating ? auth.subject.id : null,
    action,
    severity: severity ?? "notice",
    summary,
    detail: detail ?? null,
    targetType: "staff",
    targetId: target?.id ?? null,
    targetName: target?.displayName ?? null,
  });
}

/** Next chronological staff number (PH-0042). Owner rank cannot be created. */
export async function nextStaffNumber(db: { select: ReturnType<typeof getDb>["select"] }, rank: string): Promise<string> {
  if (rank === "owner") throw new AccessError(400, "invalid_input", "Owner accounts cannot be created here.");
  const rows = await db.select({ id: staffAccounts.id }).from(staffAccounts);
  const max = rows.reduce((acc, row) => Math.max(acc, Number(row.id.replace(/\D/g, "")) || 0), 0);
  return `PH-${String(max + 1).padStart(4, "0")}`;
}

export async function insertStandingRecord(tx: { insert: ReturnType<typeof getDb>["insert"] }, staffId: string, standing: Standing, reason: string, notes: string, actorId: string | null, reviewAt: Date | null): Promise<void> {
  await tx.insert(standingRecords).values({ id: newId(), staffId, standing, reason, notes, createdBy: actorId, reviewAt, createdAt: new Date() });
}

/** Active academy assignment count for the per-mentor cap (maximum three). */
export async function activeAcademyCount(db: { select: ReturnType<typeof getDb>["select"] }, mentorId: string): Promise<number> {
  const rows = await db.select({ id: mentorships.id }).from(mentorships).where(and(eq(mentorships.mentorId, mentorId), eq(mentorships.kind, "academy"), isNull(mentorships.endedAt)));
  return rows.length;
}

export { hashPassword };

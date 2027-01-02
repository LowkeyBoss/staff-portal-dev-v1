import type { AuditAction, AuditEntry, AuditSeverity, PermissionOverride, StaffWarning, WarningSeverity } from "@/lib/types";
import { ROLE_META, roleRank } from "@/lib/permissions";
import { average, uid } from "@/lib/utils";
import type { AnalyticsService, AuditService, MentorshipService, PermissionsService, PortalMetrics, SessionService } from "../types";
import { clone, commit, delay, findStaff, getState, makeWarningMirror, nowIso, pushAudit, pushNotification, staffName } from "./store";
import { assertDemoCeiling, assertDemoStrictlyAbove, can, DemoAccessError, demoActor, isDemoImpersonating, mockAdminSessions, requireDemoPermission, requireDemoPermissionAny, sessionOwner } from "./security";

/* ------------------------------------------------------------------ */
/*  Audit log                                                          */
/* ------------------------------------------------------------------ */
export const mockAuditService: AuditService = {
  async list(params = {}) {
    // Reading the audit trail is an explicit, privacy-sensitive permission
    // (mirrors production /api/audit).
    requireDemoPermission("view:audit");
    await delay();
    const canSeeIp = can("view:ip_details");
    const q = params.query?.trim().toLowerCase();
    let rows = getState().audit;
    if (params.action && params.action !== "all") rows = rows.filter((r) => r.action === params.action);
    if (params.severity && params.severity !== "all") rows = rows.filter((r) => r.severity === params.severity);
    if (params.actorId) rows = rows.filter((r) => r.actorId === params.actorId);
    if (params.targetId) rows = rows.filter((r) => r.targetId === params.targetId);
    if (q) rows = rows.filter((r) => `${r.summary} ${r.actorName} ${r.targetName ?? ""} ${r.action} ${r.detail ?? ""}`.toLowerCase().includes(q));
    return clone([...rows].sort((a, b) => b.at.localeCompare(a.at)).slice(0, params.limit ?? 500)).map((row) => {
      // Network detail is stripped for everyone without view:ip_details — the key
      // is removed entirely (not left as null) so privacy is testable.
      if (!canSeeIp) delete (row as Partial<AuditEntry>).ip;
      return row;
    });
  },
  async record(entry) {
    pushAudit(entry);
    commit();
  },
  async stats() {
    // Aggregates reveal the same sensitive trail (counts, actors, actions) —
    // gate them exactly like the list (production stats are list-based).
    requireDemoPermission("view:audit");
    await delay(0.8);
    const rows = getState().audit;
    const today = new Date().toDateString();
    const byAction = new Map<string, number>();
    const bySeverity = new Map<AuditSeverity, number>();
    const byActor = new Map<string, number>();
    rows.forEach((r) => {
      byAction.set(r.action, (byAction.get(r.action) ?? 0) + 1);
      bySeverity.set(r.severity, (bySeverity.get(r.severity) ?? 0) + 1);
      if (r.actorName) byActor.set(r.actorName, (byActor.get(r.actorName) ?? 0) + 1);
    });
    const days = Array.from({ length: 14 }, (_, i) => {
      const d = new Date(Date.now() - (13 - i) * 86_400_000);
      const key = d.toDateString();
      return { label: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }), value: rows.filter((r) => new Date(r.at).toDateString() === key).length };
    });
    return {
      total: rows.length,
      today: rows.filter((r) => new Date(r.at).toDateString() === today).length,
      critical: rows.filter((r) => r.severity === "critical").length,
      byAction: [...byAction.entries()].map(([action, count]) => ({ action, count })).sort((a, b) => b.count - a.count),
      bySeverity: (["critical", "warning", "notice", "info"] as AuditSeverity[]).map((s) => ({ severity: s, count: bySeverity.get(s) ?? 0 })),
      byActor: [...byActor.entries()].map(([actor, count]) => ({ actor, count })).sort((a, b) => b.count - a.count).slice(0, 8),
      timeline: days,
    };
  },
};

/* ------------------------------------------------------------------ */
/*  Permission overrides (Global Permissions Manager)                   */
/* ------------------------------------------------------------------ */
export const mockPermissionsService: PermissionsService = {
  async list() {
    await delay(0.4);
    return clone(getState().overrides);
  },
  async setOverride(input, actorId) {
    await delay();
    const s = getState();
    const existing = s.overrides.find((o) => o.scope === input.scope && o.target === input.target && o.permission === input.permission);
    if (existing) {
      existing.effect = input.effect;
      existing.note = input.note ?? existing.note;
      existing.updatedAt = nowIso();
      existing.updatedBy = actorId;
    } else {
      s.overrides.push({ id: uid("PO"), scope: input.scope, target: input.target, permission: input.permission, effect: input.effect, note: input.note ?? null, updatedBy: actorId, updatedAt: nowIso() });
    }
    pushAudit({ actorId, action: "permission.override_changed", targetType: "permission", targetId: input.target, severity: "critical", summary: `${input.effect === "allow" ? "Granted" : "Revoked"} \`${input.permission}\` for ${input.scope === "rank" ? ROLE_META[input.target as keyof typeof ROLE_META]?.label ?? input.target : staffName(input.target)}`, detail: input.note ?? null });
    commit();
    return clone(s.overrides);
  },
  async removeOverride(id, actorId) {
    await delay();
    const s = getState();
    const target = s.overrides.find((o) => o.id === id);
    s.overrides = s.overrides.filter((o) => o.id !== id);
    if (target) pushAudit({ actorId, action: "permission.override_changed", targetType: "permission", targetId: target.target, severity: "warning", summary: `Removed ${target.effect} override for \`${target.permission}\`` });
    commit();
    return clone(s.overrides);
  },
  async reset(actorId) {
    await delay();
    const s = getState();
    const count = s.overrides.length;
    s.overrides = [];
    pushAudit({ actorId, action: "permission.override_changed", targetType: "portal", severity: "critical", summary: `Cleared all ${count} permission overrides` });
    commit();
    return [];
  },
};

/* ------------------------------------------------------------------ */
/*  Sessions                                                           */
/* ------------------------------------------------------------------ */
export const mockSessionService: SessionService = {
  async list() {
    await delay(0.4);
    // The self-service endpoint returns ONLY the caller's sessions, exactly like
    // production GET /api/auth/sessions (regardless of the argument), and strips
    // IP detail for anyone without view:ip_details.
    const me = demoActor();
    const account = findStaff(me.id);
    const canSeeIp = can("view:ip_details");
    return clone(getState().sessions.filter((s) => sessionOwner(s) === me.id)).map((s) => {
      const row = { ...s, tokenVersion: s.current ? account?.account.tokenVersion ?? 1 : s.tokenVersion };
      if (!canSeeIp) delete (row as { ip?: string }).ip;
      return row;
    });
  },
  async revoke(sessionId, actorId) {
    await delay();
    const me = demoActor();
    const s = getState();
    const target = s.sessions.find((x) => x.id === sessionId);
    // Own-session revocation only: another member's session id is a no-op
    // (production's UPDATE is scoped to the caller's userId), and revoking the
    // currently-used session is rejected just like the API does.
    if (target && sessionOwner(target) === me.id) {
      if (target.current) throw new Error("You can't revoke the session you're currently using.");
      s.sessions = s.sessions.filter((x) => x.id !== sessionId);
      pushAudit({ actorId, action: "auth.session_revoked", targetType: "session", targetId: sessionId, severity: "warning", summary: `Revoked session “${target.device}”`, detail: target.location ?? null });
      commit();
    }
  },
  async revokeOthers(_userId, actorId) {
    await delay();
    // Signs out only the caller's own other sessions — never anyone else's.
    const me = demoActor();
    const s = getState();
    const removed = s.sessions.filter((x) => sessionOwner(x) === me.id && !x.current).length;
    s.sessions = s.sessions.filter((x) => sessionOwner(x) !== me.id || x.current);
    pushAudit({ actorId: actorId ?? me.id, action: "auth.session_revoked", targetType: "session", severity: "warning", summary: `Signed out ${removed} other session(s)` });
    commit();
  },
  async rotateTokenVersion(staffId, actorId) {
    // Rotating invalidates every token for the account — management permission
    // plus the usual rank ceiling (mirrors production PATCH /auth/sessions).
    requireDemoPermission("manage:sessions");
    assertDemoCeiling(staffId, "rotate the token version of");
    await delay();
    const s = getState();
    const target = findStaff(staffId);
    if (!target) throw new Error("Staff member not found.");
    target.account.tokenVersion += 1;
    s.sessions = s.sessions.map((x) => (x.current ? { ...x, tokenVersion: target.account.tokenVersion } : x));
    pushAudit({ actorId, action: "auth.token_rotated", targetType: "staff", targetId: staffId, severity: "critical", summary: `Rotated token version for ${target.displayName} → v${target.account.tokenVersion}`, detail: "All existing access tokens for this account are now invalid." });
    pushNotification(staffId, "security", "Security: re-authentication required", "An administrator rotated your token version. You will be asked to sign in again.", null);
    commit();
    return target.account.tokenVersion;
  },
  async setAccountStatus(staffId, status, reason, actorId) {
    // Account-status control needs an explicit management permission, the rank
    // ceiling, and a hard self-ban: nobody disables or terminates themselves.
    requireDemoPermission("manage:account_status");
    assertDemoCeiling(staffId, "change the account status of");
    if (staffId === demoActor().id && status !== "active") throw new Error("You can't disable or terminate your own account.");
    await delay();
    const target = findStaff(staffId);
    if (!target) throw new Error("Staff member not found.");
    target.account.status = status;
    target.account.statusReason = reason || null;
    target.account.statusSince = nowIso();
    if (status !== "active") target.account.tokenVersion += 1;
    pushAudit({ actorId, action: "staff.status_changed", targetType: "staff", targetId: staffId, severity: status === "terminated" ? "critical" : "warning", summary: `Account ${status} for ${target.displayName}`, detail: reason || null });
    commit();
    return clone(target);
  },

  /* Administrative surface — re-runs the production authorization rules. */
  listAll: mockAdminSessions.listAll,
  revokeForAccount: mockAdminSessions.revokeForAccount,
  revokeAccountSessions: mockAdminSessions.revokeAccountSessions,
};

/* ------------------------------------------------------------------ */
/*  Mentorship & warnings                                              */
/* ------------------------------------------------------------------ */
export const mockMentorshipService: MentorshipService = {
  async listWarnings(staffId) {
    await delay(0.6);
    // Mirror the legacy records GET: self is free (except owner, which uses the
    // admin path), otherwise view:staff_records OR manage:warnings with a strict
    // rank ceiling; readers without view:staff_records never receive recordId.
    const me = demoActor();
    const selfOnly = !isDemoImpersonating() && !!staffId && staffId === me.id && me.role !== "owner";
    const canPrivate = can("view:staff_records");
    const canWarnings = can("manage:warnings");
    if (!selfOnly && !canPrivate && !canWarnings) throw new DemoAccessError("You do not have access to this records view.");
    if (staffId && !selfOnly) assertDemoStrictlyAbove(staffId, "read warnings for");
    let warnings = getState().warnings;
    if (staffId) warnings = warnings.filter((w) => w.staffId === staffId);
    else if (me.role !== "owner") {
      // List view (no selected member): same ceiling as production — only
      // members strictly below the reader. Owner sees everyone.
      warnings = warnings.filter((w) => {
        const target = findStaff(w.staffId);
        return target && me.role !== "owner" && roleRank(me.role) < roleRank(target.role);
      });
    }
    const projectLinks = canPrivate && !selfOnly;
    return clone(warnings).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((w) => {
      if (!projectLinks) delete (w as { recordId?: string | null }).recordId;
      return w;
    });
  },
  async issueWarning(input, actorId) {
    // Any of the warning-authority permissions, then the rank ceiling
    // (owner exempt) — matches requireAnyPermission + assertStrictlyAbove.
    requireDemoPermissionAny("team:issue_warning", "manage:warnings", "manage:staff_records");
    assertDemoStrictlyAbove(input.staffId, "issue a warning for");
    await delay();
    const s = getState();
    const warning: StaffWarning = { id: uid("WN"), ...input, issuedBy: actorId, createdAt: nowIso(), acknowledgedAt: null, reviewDate: input.reviewDate ?? null };
    // Filed twice on purpose: the member-visible warning AND the restricted
    // Staff Record mirror (same link the production POST creates in its tx).
    const mirror = makeWarningMirror(warning);
    warning.recordId = mirror.id;
    s.privateRecords.push(mirror);
    s.warnings.unshift(warning);
    pushAudit({ actorId, action: "warning.issued", targetType: "warning", targetId: input.staffId, severity: input.severity === "final" ? "critical" : "warning", summary: `${severityLabel(input.severity)} warning issued to ${staffName(input.staffId)}`, detail: input.reason });
    pushNotification(input.staffId, "warning", `${severityLabel(input.severity)} warning recorded`, input.reason, "/dashboard/mentorship");
    commit();
    return clone(warning);
  },
  async acknowledgeWarning(id, staffId) {
    await delay(0.4);
    const w = getState().warnings.find((x) => x.id === id);
    if (!w) throw new Error("Warning not found.");
    // The subject acknowledges their own; anyone else needs
    // manage:staff_records (mirrors production PATCH /api/records).
    if (w.staffId !== demoActor().id) requireDemoPermission("manage:staff_records");
    w.acknowledgedAt = nowIso();
    pushAudit({ actorId: staffId, action: "warning.acknowledged", targetType: "warning", targetId: staffId, severity: "notice", summary: "Warning acknowledged" });
    commit();
    return clone(w);
  },
};

const severityLabel = (s: WarningSeverity) => (s === "verbal" ? "Verbal" : s === "documented" ? "Documented" : "Final");

/* ------------------------------------------------------------------ */
/*  Deep analytics — mirrors the production /analytics wire contract   */
/* ------------------------------------------------------------------ */
export const mockAnalyticsService: AnalyticsService = {
  async getMetrics(): Promise<PortalMetrics> {
    await delay(1.4);
    const s = getState();
    const staff = s.staff.filter((m) => m.account.status !== "terminated");
    const last30 = Date.now() - 30 * 86_400_000;
    const last90 = Date.now() - 90 * 86_400_000;
    const completedEvals = s.evaluations.filter((e) => e.status === "completed");
    const scoresOf = (rows: typeof completedEvals) => rows.map((e) => e.overallScore).filter((n): n is number => typeof n === "number");
    const byRank: Record<string, number> = {};
    for (const m of staff) byRank[m.role] = (byRank[m.role] ?? 0) + 1;
    return {
      generatedAt: nowIso(),
      staff: {
        total: staff.length,
        active: staff.filter((m) => m.status === "active").length,
        suspended: staff.filter((m) => m.account.status === "disabled").length,
        goodStanding: staff.filter((m) => m.standing === "good").length,
        joinedLast30: staff.filter((m) => { const t = new Date(m.staffSince).getTime(); return !Number.isNaN(t) && t >= last30; }).length,
        byRank,
      },
      documents: { total: s.documents.length, published: s.documents.filter((d) => d.status === "published").length, drafts: s.documents.filter((d) => d.status === "draft").length },
      training: { assignments: s.trainingProgress.length, completed: s.trainingProgress.filter((p) => p.status === "completed").length },
      evaluations: {
        total: s.evaluations.length,
        completedLast90: completedEvals.filter((e) => e.evaluationDate !== null && new Date(e.evaluationDate).getTime() >= last90).length,
        averageScore: scoresOf(completedEvals).length ? Math.round(average(scoresOf(completedEvals))) : null,
      },
      applications: { total: 0, last30: 0, accepted: 0 },
      suggestions: { total: s.suggestions.length, open: s.suggestions.filter((x) => x.status === "open").length, implemented: s.suggestions.filter((x) => x.status === "implemented").length },
      sensitive: null,
    };
  },
};

export type { AuditEntry, PermissionOverride, StaffWarning };

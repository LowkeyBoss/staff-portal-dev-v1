import type { AuditAction, AuditEntry, AuditSeverity, PermissionOverride, StaffWarning, WarningSeverity } from "@/lib/types";
import {assignmentRestriction,permissionGroup,isRank} from "@/lib/server-policy";
import { ROLE_META, STANDING_META, STANDING_ORDER, roleRank } from "@/lib/permissions";
import { meetsRankRequirement } from "@/lib/training";
import { average, round1, uid } from "@/lib/utils";
import { ALL_MODULES, TRAINING_TRACKS } from "@/data/training";
import { REQUEST_STATUS_META, SUGGESTION_STATUS_META } from "@/data/community";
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
    let rows = getState().audit.filter(row=>demoActor().role==="owner"||!(["staff.removed","permission.override_changed"].includes(row.action)));
    if(!can("view:application_submissions")) rows=rows.filter(row=>!/^application\.(submitted|submission_|history_|privacy_)/.test(row.action));
    if(demoActor().role!=='owner'||isDemoImpersonating())rows=rows.filter(r=>!/^application\.(history_|privacy_)/.test(r.action));
    rows = rows.map(r=>r.action.startsWith('application.') ? {...r,ip:null,detail:null,targetName:null} : r);
    if (params.action && params.action !== "all") rows = rows.filter((r) => r.action === params.action);
    if (params.severity && params.severity !== "all") rows = rows.filter((r) => r.severity === params.severity);
    if (params.actorId) rows = rows.filter((r) => r.actorId === params.actorId);
    if (params.targetId) rows = rows.filter((r) => r.targetId === params.targetId);
    if (q) rows = rows.filter((r) => `${r.summary} ${r.actorName} ${r.targetName ?? ""} ${r.action} ${r.detail ?? ""}`.toLowerCase().includes(q));
    return clone([...rows].sort((a, b) => b.at.localeCompare(a.at)).slice(0, params.limit ?? undefined)).map((row) => {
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
    const rows = await mockAuditService.list();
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
      bySeverity: STANDING_ORDER.length ? (["critical", "warning", "notice", "info"] as AuditSeverity[]).map((s) => ({ severity: s, count: bySeverity.get(s) ?? 0 })) : [],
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
    const me=demoActor();return clone(getState().overrides.filter(o=>me.role==="owner"&&!isDemoImpersonating()||o.target===(o.scope==="rank"?me.role:me.id)));
  },
  async setOverride(input) {
    requireDemoPermission('manage:permissions');const actorId=demoActor().id;
    const rank=input.scope==='rank'?input.target:findStaff(input.target)?.role;
    if(!rank||!isRank(rank)) throw new DemoAccessError('Unknown rank.');
    const reason=assignmentRestriction(rank,input.scope,input.permission,input.effect);
    if(reason)throw new DemoAccessError(reason);
    const subject=input.scope==='user'?findStaff(input.target):null;
    if(subject && input.effect==='allow' && (subject.account.status!=='active'||subject.account.mustChangePassword))throw new DemoAccessError('Choose an active member who has completed first login.');
    const group=permissionGroup(input.permission);
    getState().overrides=getState().overrides.filter(o=>o.scope!==input.scope||o.target!==input.target||o.permission===input.permission||!group.includes(o.permission));
    if(input.scope==='rank'&&input.permission==='manage:staff_termination')getState().overrides=getState().overrides.filter(o=>o.scope!=='user'||o.permission!==input.permission);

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
    const row=s.overrides.find(o=>o.scope===input.scope&&o.target===input.target&&o.permission===input.permission)!;
    if(input.effect==="allow")row.permissionGrantedAt=row.updatedAt;else row.permissionRevokedAt=row.updatedAt;
    pushAudit({ actorId, action: "permission.override_changed", targetType: "permission", targetId: input.target, severity: "critical", summary: `${input.effect === "allow" ? "Granted" : "Revoked"} \`${input.permission}\` for ${input.scope === "rank" ? ROLE_META[input.target as keyof typeof ROLE_META]?.label ?? input.target : staffName(input.target)}`, detail: input.note ?? null });
    commit();
    return clone(s.overrides);
  },
  async removeOverride(id) {
    requireDemoPermission("manage:permissions");const actorId=demoActor().id;
    await delay();
    const s = getState();
    const target = s.overrides.find((o) => o.id === id);
    if(!target)throw new DemoAccessError('Override not found.');
    s.overrides = s.overrides.filter(o=>o.scope!==target.scope||o.target!==target.target||!permissionGroup(target.permission).includes(o.permission));
    if (target) pushAudit({ actorId, action: "permission.override_changed", targetType: "permission", targetId: target.target, severity: "warning", summary: `Removed ${target.effect} override for \`${target.permission}\`` });
    commit();
    return clone(s.overrides);
  },
  async reset() {
    requireDemoPermission("manage:permissions");const actorId=demoActor().id;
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
  async setAccountStatus(staffId, status, reason) {
    // Account-status control needs an explicit management permission, the rank
    // ceiling, and a hard self-ban: nobody disables or terminates themselves.
    const actorId=demoActor().id;
    requireDemoPermission(status==="terminated"?"manage:staff_termination":"manage:account_status");
    assertDemoCeiling(staffId, "change the account status of");
    if (staffId === demoActor().id && status !== "active") throw new Error("You can't disable or terminate your own account.");
    await delay();
    const target = findStaff(staffId);
    if (!target) throw new Error("Staff member not found.");
    if(status==='terminated'){
      if(!reason.trim()||target.role==='owner'||target.role==='admin'&&demoActor().role!=='owner') throw new DemoAccessError('Cannot terminate this account.');
      getState().sessions=getState().sessions.filter(s=>sessionOwner(s)!==staffId);
    }
    target.account.status = status;
    target.account.statusReason = status==="terminated"?null:reason||null;
    target.account.statusSince = nowIso();
    if (status !== "active") target.account.tokenVersion += 1;
    pushAudit({ actorId, action: status==="terminated"?"staff.removed":"staff.status_changed", targetType: "staff", targetId: staffId, severity: status === "terminated" ? "critical" : "warning", summary: `Account ${status} for ${target.displayName}`, detail: reason || null });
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
        return target && me.role !== "owner" && roleRank(me.role) > roleRank(target.role);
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
/*  Deep analytics                                                     */
/* ------------------------------------------------------------------ */
export const mockAnalyticsService: AnalyticsService = {
  async getMetrics(): Promise<PortalMetrics> {
    await delay(1.4);
    const s = getState();
    const staff = s.staff.filter((m) => m.account.status !== "terminated");
    const tenure = (d: string) => Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / (86_400_000 * 30.44)));
    const completedEvals = s.evaluations.filter((e) => e.status === "completed");
    const scoreDist = Array.from({ length: 10 }, (_, i) => completedEvals.filter((e) => Math.floor(e.overallScore) === i).length);
    const categoryAvg = (k: keyof (typeof completedEvals)[number]["scores"]) => round1(average(completedEvals.map((e) => e.scores[k]).filter((n) => n > 0)));
    const hourly = Array.from({ length: 24 }, (_, h) => Math.round(average(staff.map((m) => m.statistics.hourly[h] ?? 0))));
    const weekly = Array.from({ length: 12 }, (_, i) => Math.round(average(staff.map((m) => m.statistics.activityTrend[Math.min(7, Math.floor((i / 12) * 8))] ?? 0))) + ((i * 7) % 11) - 4);
    const migrations: Array<{ from: string; to: string; count: number }> = [];
    staff.forEach((m) => {
      const hist = m.standingHistory;
      for (let i = 1; i < hist.length; i++) {
        const from = STANDING_ORDER.find((k) => STANDING_META[k].min <= (hist[i - 1]!.score ?? 0)) ?? "satisfactory";
        const to = STANDING_ORDER.find((k) => STANDING_META[k].min <= (hist[i]!.score ?? 0)) ?? "satisfactory";
        if (from !== to) {
          const key = `${from}→${to}`;
          const found = migrations.find((x) => `${x.from}→${x.to}` === key);
          if (found) found.count += 1;
          else migrations.push({ from, to, count: 1 });
        }
      }
    });
    const resolvedRequests = s.requests.filter((r) => r.status === "approved" || r.status === "denied" || r.status === "resolved");
    const funnel = TRAINING_TRACKS.map((t) => ({
      label: t.title,
      started: s.trainingProgress.filter((p) => t.modules.some((m) => m.id === p.moduleId) && p.status !== "not_started").length,
      completed: s.trainingProgress.filter((p) => t.modules.some((m) => m.id === p.moduleId) && p.status === "completed").length,
      total: ALL_MODULES.filter((m) => m.trackId === t.id).length * Math.max(1, staff.filter((m) => meetsRankRequirement(t, m.role)).length),
    }));

    return {
      generatedAt: nowIso(),
      team: {
        total: staff.length,
        active: staff.filter((m) => m.status === "active").length,
        away: staff.filter((m) => m.status === "away").length,
        onLeave: staff.filter((m) => m.status === "on_leave").length,
        inactive: staff.filter((m) => m.status === "inactive").length,
        newThisQuarter: staff.filter((m) => tenure(m.staffSince) <= 3).length,
        avgTenureMonths: Math.round(average(staff.map((m) => tenure(m.staffSince)))),
        byRole: ["owner", "admin", "senior_mod", "moderator", "junior_mod"].map((r) => ({ label: ROLE_META[r as keyof typeof ROLE_META].label, value: staff.filter((m) => m.role === r).length, hex: ROLE_META[r as keyof typeof ROLE_META].hex })),
        byTimezone: [...new Set(staff.map((m) => m.timezone.split("/")[0]))].map((tz) => ({ label: tz, value: staff.filter((m) => m.timezone.startsWith(tz)).length })),
      },
      standing: {
        average: round1(average(staff.map((m) => m.standingScore ?? 0))),
        distribution: STANDING_ORDER.map((k) => ({ label: STANDING_META[k].label, value: staff.filter((m) => m.standing === k).length, hex: STANDING_META[k].hex })),
        migrations,
        trend: Array.from({ length: 6 }, (_, i) => round1(average(staff.map((m) => m.standingHistory[Math.min(m.standingHistory.length - 1, i)]?.score ?? m.standingScore ?? 0)))),
      },
      moderation: {
        reports: staff.reduce((n, m) => n + m.statistics.reportsHandled, 0),
        tickets: staff.reduce((n, m) => n + m.statistics.ticketsHandled, 0),
        actions: staff.reduce((n, m) => n + m.statistics.moderations, 0),
        mix: [
          { label: "Warnings", value: staff.reduce((n, m) => n + m.statistics.actionMix.warnings, 0), hex: "#34d399" },
          { label: "Mutes", value: staff.reduce((n, m) => n + m.statistics.actionMix.mutes, 0), hex: "#60a5fa" },
          { label: "Kicks", value: staff.reduce((n, m) => n + m.statistics.actionMix.kicks, 0), hex: "#fbbf24" },
          { label: "Bans", value: staff.reduce((n, m) => n + m.statistics.actionMix.bans, 0), hex: "#f87171" },
        ],
        avgResponseMinutes: Math.round(average(staff.map((m) => m.statistics.avgResponseMinutes))),
        hourly,
        weekly: weekly.map((v) => Math.max(0, v)),
        perMember: staff.map((m) => ({ label: m.displayName, value: m.statistics.reportsHandled + m.statistics.ticketsHandled })).sort((a, b) => b.value - a.value).slice(0, 10),
      },
      training: {
        completion: Math.round(average(staff.map((m) => m.trainingProgress))),
        byTrack: funnel.map((f) => ({ label: f.label.split(" ")[0]!, value: f.total ? Math.round((f.completed / f.total) * 100) : 0 })),
        funnel,
        quizAverage: Math.round(average(s.trainingProgress.filter((p) => p.score != null).map((p) => p.score!))),
        overdue: s.trainingProgress.filter((p) => p.dueDate && p.status !== "completed" && new Date(p.dueDate) < new Date()).length,
        assigned: s.trainingProgress.filter((p) => p.dueDate && p.status !== "completed").length,
      },
      evaluations: {
        completed: completedEvals.length,
        scheduled: s.evaluations.filter((e) => e.status !== "completed").length,
        avgScore: round1(average(completedEvals.map((e) => e.overallScore))),
        scoreDistribution: scoreDist,
        byCategory: [
          { label: "Moderation", value: categoryAvg("moderation") },
          { label: "Communication", value: categoryAvg("communication") },
          { label: "Teamwork", value: categoryAvg("teamwork") },
          { label: "Activity", value: categoryAvg("activity") },
          { label: "Judgment", value: categoryAvg("judgment") },
        ],
        acknowledgementRate: Math.round((completedEvals.filter((e) => e.acknowledged).length / Math.max(1, completedEvals.length)) * 100),
      },
      requests: {
        total: s.requests.length,
        byType: [...new Set(s.requests.map((r) => r.type))].map((t) => ({ label: t, value: s.requests.filter((r) => r.type === t).length })),
        byStatus: Object.keys(REQUEST_STATUS_META).map((k) => ({ label: REQUEST_STATUS_META[k as keyof typeof REQUEST_STATUS_META].label, value: s.requests.filter((r) => r.status === k).length })),
        avgResolutionHours: 34,
        slaBreaches: s.requests.filter((r) => r.status === "pending" && Date.now() - new Date(r.createdAt).getTime() > 86_400_000 * 3).length,
      },
      suggestions: {
        total: s.suggestions.length,
        byStatus: Object.keys(SUGGESTION_STATUS_META).map((k) => ({ label: SUGGESTION_STATUS_META[k as keyof typeof SUGGESTION_STATUS_META].label, value: s.suggestions.filter((x) => x.status === k).length })),
        implementationRate: Math.round((s.suggestions.filter((x) => x.status === "implemented").length / Math.max(1, s.suggestions.length)) * 100),
        topVoted: [...s.suggestions].sort((a, b) => b.votes.length - a.votes.length).slice(0, 5).map((x) => ({ label: x.title, value: x.votes.length })),
        totalVotes: s.suggestions.reduce((n, x) => n + x.votes.length, 0),
      },
      engagement: {
        messages: staff.reduce((n, m) => n + m.statistics.messages30d, 0),
        voiceHours: staff.reduce((n, m) => n + m.statistics.voiceHours30d, 0),
        activityByRole: ["owner", "admin", "senior_mod", "moderator", "junior_mod"].map((r) => ({ label: ROLE_META[r as keyof typeof ROLE_META].short, value: Math.round(average(staff.filter((m) => m.role === r).map((m) => m.statistics.activityScore)) || 0) })),
        busiest: [...staff].sort((a, b) => b.statistics.messages30d - a.statistics.messages30d).slice(0, 6).map((m) => ({ label: m.displayName, value: m.statistics.messages30d })),
      },
      security: {
        sessionsActive: s.sessions.filter((x) => new Date(x.expiresAt) > new Date()).length,
        sessionsExpired: s.sessions.filter((x) => new Date(x.expiresAt) <= new Date()).length,
        failedLogins: s.counters.failedLogins,
        impersonations: s.counters.impersonations,
        accountsDisabled: s.staff.filter((m) => m.account.status === "disabled").length,
        accountsTerminated: s.staff.filter((m) => m.account.status === "terminated").length,
        auditEvents: s.audit.length,
        criticalEvents: s.audit.filter((a) => a.severity === "critical").length,
        permissionOverrides: s.overrides.length,
        warnings: s.warnings.length,
      },
      portal: {
        pageViews: [
          { label: "Dashboard", value: 1284 }, { label: "Directory", value: 642 }, { label: "Handbook", value: 588 }, { label: "Moderation", value: 511 },
          { label: "Training", value: 470 }, { label: "Evaluations", value: 322 }, { label: "Requests", value: 289 }, { label: "Calendar", value: 264 },
          { label: "Resources", value: 241 }, { label: "Standing", value: 198 }, { label: "Suggestions", value: 176 }, { label: "Announcements", value: 164 },
        ],
        searchQueries: [
          { label: "ban template", value: 42 }, { label: "raid", value: 38 }, { label: "escalation", value: 31 }, { label: "warning", value: 27 },
          { label: "leave request", value: 19 }, { label: "evaluation", value: 16 }, { label: "yuko", value: 12 }, { label: "doxxing", value: 9 },
        ],
        featureAdoption: [
          { label: "Global search", value: 92 }, { label: "Bookmarks", value: 61 }, { label: "Training centre", value: 78 }, { label: "Requests", value: 54 },
          { label: "Suggestions", value: 47 }, { label: "Calendar", value: 69 },
        ],
        deviceMix: [{ label: "Desktop", value: 71 }, { label: "Mobile", value: 24 }, { label: "Tablet", value: 5 }],
      },
    };
  },
};

export type { AuditEntry, PermissionOverride, StaffWarning };

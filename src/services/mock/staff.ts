import { newestHistoryFirst } from "@/lib/staff-governance";
import { mockSessionService } from "./governance";
import { can, DemoAccessError, assertDemoCeiling, demoActor, requireDemoPermission } from "./security";
import type { Role, StaffMember } from "@/lib/types";
import { assignableRoles, compareStaff, ROLE_META, ROLE_ORDER, STANDING_META, STANDING_ORDER, roleRank } from "@/lib/permissions";
import { meetsRankRequirement } from "@/lib/training";
import { average, round1, uid } from "@/lib/utils";
import { TRAINING_TRACKS } from "@/data/training";
import type { StaffService, TeamAnalytics } from "../types";
import { clone, commit, delay, findStaff, getState, nowIso, pushActivity, pushHistory, pushNotification, staffName } from "./store";

const bannerUrl = (seed: string) => `https://api.dicebear.com/9.x/shapes/svg?seed=${encodeURIComponent(seed)}&backgroundColor=c0aede,b6e3f4,ffd5dc,d1d4f9,ffdfbf,ffedb8`;
const avatarUrl = (seed: string) => `https://api.dicebear.com/9.x/notionists-neutral/svg?seed=${encodeURIComponent(seed)}&backgroundType=gradientLinear&backgroundColor=c0aede,b6e3f4,ffd5dc,d1d4f9,ffdfbf`;

function roster(s:StaffMember,directory:boolean) {
 const self=s.id===demoActor().id;
 if(!directory&&self)return clone(s);
 if(!directory&&!can('view:staff_profile'))throw new DemoAccessError('Staff profile is restricted.');
 const {id,displayName,modId,avatar,role,status,pronouns}=s;
 const v:Partial<StaffMember>={id,displayName,modId,avatar,role,status,pronouns};
 if(can('view:staff_profile')) Object.assign(v,{bio:s.bio,staffSince:s.staffSince,banner:s.banner,createdAt:s.createdAt,updatedAt:s.updatedAt});
 if(can('view:staff_contact'))Object.assign(v,{email:s.email,discordUsername:s.discordUsername,discordId:s.discordId});
 if(can('view:staff_private'))Object.assign(v,{timezone:s.timezone,username:s.username,standing:s.standing,standingHistory:s.standingHistory,standingScore:s.standingScore,statistics:s.statistics,trainingProgress:s.trainingProgress,account:{status:s.account.status,statusSince:s.account.statusSince}});
 if(self||demoActor().role==='owner'||can('view:birthdays')&&s.birthdayVisible)Object.assign(v,{birthday:s.birthday,birthYear:s.birthYear,birthdayVisible:s.birthdayVisible});
 return clone(v) as StaffMember;
}
export const mockStaffService: StaffService = {
  async list(filters = {}) {
    requireDemoPermission("view:staff_directory");
    await delay();
    const q = filters.query?.trim().toLowerCase();
    return clone(
      getState().staff.filter((s) => {
        if (!filters.includeTerminated && s.account.status === "terminated") return false;
        if (filters.role && filters.role !== "all" && s.role !== filters.role) return false;
        if (filters.status && filters.status !== "all" && s.status !== filters.status) return false;
        if (q && !`${s.displayName} ${s.username} ${s.id} ${ROLE_META[s.role].label}`.toLowerCase().includes(q)) return false;
        return true;
      }).map(s=>roster(s,true)),
    ).sort(compareStaff);
  },

  async getById(id) {
    await delay(0.8);
    const s = findStaff(id);
    return s ? roster(s,false) : null;
  },

  async getHistory(staffId) {
    requireDemoPermission("view:staff_history");
    await delay();
    const all = getState().history.filter((h) => !h.archivedAt && (!staffId || h.staffId === staffId));
    return clone(newestHistoryFirst(all));
  },

  async getActivity(limit = 20, staffId) {
    await delay(0.7);
    return clone(getState().activity.filter((a) => !staffId || a.staffId === staffId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  },

  async getTeamAnalytics(): Promise<TeamAnalytics> {
    await delay(1.2);
    const { staff, trainingProgress } = getState();
    const weekly = Array.from({ length: 8 }, (_, i) => Math.round(average(staff.map((s) => s.statistics.activityTrend[i] ?? 0))));
    return {
      total: staff.length,
      active: staff.filter((s) => s.status === "active").length,
      onLeave: staff.filter((s) => s.status === "on_leave").length,
      needsAttention: staff.filter((s) => ["needs_improvement", "probation", "unsatisfactory"].includes(s.standing ?? "")).length,
      averageScore: round1(average(staff.map((s) => s.standingScore ?? 0))),
      standingDistribution: STANDING_ORDER.map((standing) => ({ standing, count: staff.filter((s) => s.standing === standing).length })),
      roleDistribution: [...ROLE_ORDER].reverse().map((role) => ({ role, count: staff.filter((s) => s.role === role).length })),
      weeklyTeamActivity: weekly,
      totals: {
        reports: staff.reduce((n, s) => n + s.statistics.reportsHandled, 0),
        tickets: staff.reduce((n, s) => n + s.statistics.ticketsHandled, 0),
        moderations: staff.reduce((n, s) => n + s.statistics.moderations, 0),
      },
      topReportHandlers: clone(staff)
        .sort((a, b) => b.statistics.reportsHandled - a.statistics.reportsHandled)
        .slice(0, 8)
        .map((s) => ({ staff: s, value: s.statistics.reportsHandled })),
      trainingByTrack: TRAINING_TRACKS.map((t) => {
        const eligible = staff.filter((s) => meetsRankRequirement(t, s.role));
        const total = eligible.length * t.modules.length;
        const done = trainingProgress.filter((r) => r.status === "completed" && t.modules.some((m) => m.id === r.moduleId) && eligible.some((s) => s.id === r.staffId)).length;
        return { trackId: t.id, title: t.title, icon: t.icon, completion: total ? Math.round((done / total) * 100) : 0 };
      }),
    };
  },

  async changeRole(staffId, role, actorId, note) {
    requireDemoPermission("manage:staff");
    assertDemoCeiling(staffId, "change the role of");
    if (!assignableRoles(demoActor().role).includes(role)) throw new Error("Choose a rank you can assign.");
    await delay();
    const s = findStaff(staffId);
    if (!s) throw new Error("Staff member not found.");
    const from = s.role;
    if (from === role) throw new Error("That staff member already holds this role.");
    const promotion = roleRank(role) > roleRank(from);
    s.role = role;
    s.updatedAt = nowIso();
    pushHistory({ staffId, actorId, type: promotion ? "promotion" : "demotion", from, to: role, note: note || (promotion ? "Promoted by administration." : "Role changed by administration.") });
    pushActivity(staffId, "promotion", `${s.displayName} was ${promotion ? "promoted" : "moved"} from ${ROLE_META[from].label} to ${ROLE_META[role].label}`, "/dashboard/history");
    pushNotification(staffId, "promotion", promotion ? "You've been promoted! " : "Your role has changed", `${staffName(actorId)} changed your role from ${ROLE_META[from].label} to ${ROLE_META[role].label}.`, "/dashboard/profile");
    commit();
    return clone(s);
  },

  async changeStanding(staffId, standing, score, actorId, note) {
    requireDemoPermission("manage:standing");
    assertDemoCeiling(staffId, "change the standing of");
    await delay();
    const s = findStaff(staffId);
    if (!s) throw new Error("Staff member not found.");
    const from = s.standing;
    s.standing = standing;
    s.standingScore = round1(score);
    s.standingHistory = [...s.standingHistory, { date: nowIso(), score: s.standingScore }];
    s.updatedAt = nowIso();
    if (from !== standing) {
      pushHistory({ staffId, actorId, type: "standing_change", from, to: standing, note: note || "Standing updated by administration." });
      pushActivity(staffId, "standing", `${s.displayName}'s standing changed from ${STANDING_META[from!].label} to ${STANDING_META[standing!].label}`, "/dashboard/history");
    }
    pushNotification(staffId, "evaluation", "Your standing was updated", `${staffName(actorId)} set your standing to ${STANDING_META[standing!].label}.`, "/dashboard/standing");
    commit();
    return clone(s);
  },

  async setStatus(staffId, status, actorId, note) {
    requireDemoPermission("manage:staff");
    assertDemoCeiling(staffId, "change the status of");
    await delay();
    const s = findStaff(staffId);
    if (!s) throw new Error("Staff member not found.");
    const from = s.status;
    s.status = status;
    s.updatedAt = nowIso();
    if (status === "on_leave") pushHistory({ staffId, actorId, type: "leave", from, to: status, note: note || "Placed on leave." });
    else if (from === "on_leave" && status === "active") pushHistory({ staffId, actorId, type: "return", from, to: status, note: note || "Returned from leave." });
    pushActivity(staffId, "leave", `${s.displayName}'s status changed to ${status.replace("_", " ")}`, `/dashboard/directory/${staffId}`);
    commit();
    return clone(s);
  },

  async remove(staffId,actorId,note){await mockSessionService.setAccountStatus(staffId,'terminated',note,actorId);},

  async add(input, actorId) {
    // New members must be strictly below the actor's own rank.
    requireDemoPermission("manage:staff");
    if (!assignableRoles(demoActor().role).includes(input.role as Role)) throw new Error("New staff must be added at a rank below your own.");
    await delay(1.3);
    const state = getState();
    const username = input.username.trim().toLowerCase();
    if (state.staff.some((s) => s.username === username)) throw new Error("A staff member with that website username already exists.");
    const discordUsername = input.discordUsername?.trim() || null;
    const discordId = input.discordId?.trim() || null;
    if (!!discordUsername !== !!discordId) throw new Error("Provide both Discord fields or neither.");
    if (discordId && !/^\d{15,20}$/.test(discordId)) throw new Error("Discord ID must be a 15–20 digit snowflake.");
    if (discordId && state.staff.some((s) => s.discordId === discordId)) throw new Error("That Discord ID is already linked.");
    if (input.tempPassword.length < 10) throw new Error("Temporary password must be at least 10 characters.");
    const nextNumber = Math.max(...state.staff.map((s) => Number(s.id.replace("PH-", "")) || 0), 19) + 1;
    const id = `PH-${String(nextNumber).padStart(4, "0")}`;
    const member: StaffMember = {
      id,
      modId: id,
      discordId,
      discordUsername,
      username,
      displayName: input.displayName.trim(),
      email: input.email?.trim() || "",
      avatar: input.avatar?.trim() || avatarUrl(input.displayName),
      banner: input.banner?.trim() || bannerUrl(input.displayName),
      account: { status: "active", statusReason: null, statusSince: null, tokenVersion: 1, mustChangePassword: true },
      pronouns: input.pronouns,
      role: input.role as Role,
      status: "active",
      staffSince: input.staffSince,
      birthday: input.birthday,
      birthYear: input.birthYear ?? null,
      birthdayVisible: false,
      timezone: input.timezone,
      bio: "New to the team; bio coming soon.",
      standing: "satisfactory",
      standingScore: 7.0,
      standingHistory: [{ date: nowIso(), score: 7.0 }],
      statistics: {
        reportsHandled: 0, ticketsHandled: 0, moderations: 0, messages30d: 0, voiceHours30d: 0, activityScore: 0,
        activityTrend: [0, 0, 0, 0, 0, 0, 0, 0],
        actionMix: { warnings: 0, mutes: 0, kicks: 0, bans: 0 },
        avgResponseMinutes: 0,
        hourly: Array.from({ length: 24 }, () => 0),
      },
      trainingProgress: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    state.staff.push(member);
    pushHistory({ staffId: id, actorId, type: "added", from: null, to: member.role, note: "Added to the staff team." });
    pushActivity(id, "join", `${member.displayName} joined the staff team as a ${ROLE_META[member.role].label}`, `/dashboard/directory/${id}`, actorId);
    commit();
    return clone(member);
  },
};



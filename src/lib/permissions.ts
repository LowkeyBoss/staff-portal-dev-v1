import type { AccountStatus, PermissionOverride, Role, StaffStatus, Standing } from "./types";
import { RANKS } from "@/config/ranks";
import type { IconName } from "@/config/icons";

export const ROLE_ORDER: Role[] = ["junior_mod", "moderator", "senior_mod", "admin", "owner"];

/**
 * Rank metadata is sourced from `src/config/ranks.ts` so colours and icons
 * (including custom Discord emoji) are configured in exactly one place.
 */
export interface RoleMeta {
  label: string;
  short: string;
  plural: string;
  description: string;
  icon: IconName;
  customIcon: string | null;
  hex: string;
  hex2: string;
  premium?: boolean;
}
export const ROLE_META: Record<Role, RoleMeta> = RANKS;

export const roleRank = (role: Role) => ROLE_ORDER.indexOf(role);

/** Numeric part of a mod ID ("PH-0075" → 75). */
export const modIdNumber = (id: string): number => Number(String(id).replace(/\D/g, "")) || 0;

/**
 * The portal's canonical staff ordering: highest rank first, then by mod ID
 * (i.e. the order they joined the staff team).
 */
export function compareStaff(a: { role: Role; modId?: string; id: string }, b: { role: Role; modId?: string; id: string }): number {
  const byRank = roleRank(b.role) - roleRank(a.role);
  if (byRank !== 0) return byRank;
  return modIdNumber(a.modId ?? a.id) - modIdNumber(b.modId ?? b.id);
}
export const roleAtLeast = (role: Role, min: Role) => roleRank(role) >= roleRank(min);

/** Owners manage everyone; admins manage everyone below admin. */
export function canManageRole(actor: Role, target: Role): boolean {
  if (!isRole(actor) || !isRole(target)) return false;
  if (actor === "owner") return true;
  if (actor === "admin") return roleRank(target) < roleRank("admin");
  return false;
}
export function assignableRoles(actor: Role): Role[] {
  if (actor === "owner") return ROLE_ORDER.filter((r) => r !== "owner");
  if (actor === "admin") return ROLE_ORDER.filter((r) => roleRank(r) < roleRank("admin"));
  return [];
}

/* ------------------------------------------------------------------ */
/*  Standing                                                           */
/* ------------------------------------------------------------------ */
export interface StandingMeta {
  label: string;
  icon: IconName;
  hex: string;
  min: number;
  description: string;
  meaning: string;
  action: string;
}

export const STANDING_ORDER: Standing[] = ["outstanding", "good", "satisfactory", "needs_improvement", "probation", "unsatisfactory"];

export const STANDING_META: Record<Standing, StandingMeta> = {
  outstanding: { label: "Outstanding", icon: "standingOutstanding", hex: "#f5b942", min: 9, description: "Consistently exceeds expectations across every area of the role.", meaning: "You are a model for the rest of the team. Your judgment, activity and communication are exemplary.", action: "Eligible for promotion consideration and mentorship responsibilities." },
  good: { label: "Good Standing", icon: "standingGood", hex: "#34d399", min: 8, description: "Reliably meets expectations and contributes positively to the team.", meaning: "Your performance currently meets the expectations for your position.", action: "Keep it up; continue building on your strengths and stay engaged." },
  satisfactory: { label: "Satisfactory", icon: "standingSatisfactory", hex: "#60a5fa", min: 7, description: "Meets the baseline requirements with room to grow.", meaning: "You are doing what is asked, but there are clear opportunities to develop further.", action: "Review feedback from your latest evaluation and set two growth goals." },
  needs_improvement: { label: "Needs Improvement", icon: "standingNeedsImprovement", hex: "#facc15", min: 6, description: "Falls short of expectations in one or more key areas.", meaning: "Specific issues have been identified that need to be addressed within the next evaluation cycle.", action: "A check-in with your evaluator will be scheduled. Complete any assigned training." },
  probation: { label: "Probation", icon: "standingProbation", hex: "#fb923c", min: 5, description: "Serious concerns about performance or conduct.", meaning: "You are on a formal improvement plan with defined goals and a fixed review date.", action: "Meet the goals in your improvement plan before the review date to return to good standing." },
  unsatisfactory: { label: "Unsatisfactory", icon: "standingUnsatisfactory", hex: "#f87171", min: 0, description: "Performance or conduct is incompatible with staff expectations.", meaning: "Continued membership on the staff team is under review.", action: "A meeting with administration is required. Demotion or removal may follow." },
};

/** Neutral metadata when no standing decision is on record (never invented). */
export const NO_STANDING_META: StandingMeta = { label: "No standing on record", icon: "statusInactive", hex: "#a1a1aa", min: 0, description: "No standing decision has been recorded for this member yet.", meaning: "Standing is set by an explicit authorized decision, not by evaluation scores.", action: "Leadership can record a standing decision in Staff Management." };
export function standingMeta(standing: Standing | null | undefined): StandingMeta {
  return standing ? STANDING_META[standing] : NO_STANDING_META;
}
export function standingScoreLabel(score: number | null | undefined): string {
  return score === null || score === undefined ? "—" : score.toFixed(1);
}

export function standingFromScore(score: number): Standing {
  for (const key of STANDING_ORDER) if (score >= STANDING_META[key].min) return key;
  return "unsatisfactory";
}

/* ------------------------------------------------------------------ */
/*  Presence status                                                    */
/* ------------------------------------------------------------------ */
export interface StatusMeta {
  label: string;
  icon: IconName;
  hex: string;
}
export const STATUS_ORDER: StaffStatus[] = ["active", "away", "on_leave", "inactive"];
export const STATUS_META: Record<StaffStatus, StatusMeta> = {
  active: { label: "Active", icon: "statusActive", hex: "#34d399" },
  away: { label: "Away", icon: "statusAway", hex: "#fbbf24" },
  on_leave: { label: "On Leave", icon: "statusOnLeave", hex: "#38bdf8" },
  inactive: { label: "Inactive", icon: "statusInactive", hex: "#a1a1aa" },
};

/* ------------------------------------------------------------------ */
/*  Account status                                                     */
/* ------------------------------------------------------------------ */
export const ACCOUNT_STATUS_META: Record<AccountStatus, { label: string; icon: IconName; hex: string; description: string }> = {
  active: { label: "Active", icon: "statusActive", hex: "#34d399", description: "Can sign in and use the portal normally." },
  disabled: { label: "Disabled", icon: "standingProbation", hex: "#fbbf24", description: "Temporarily disabled. Credentials may be valid but access is blocked until an administrator re-enables the account." },
  terminated: { label: "Terminated", icon: "standingUnsatisfactory", hex: "#f87171", description: "Removed from the staff team. Access is permanently revoked." },
};

/* ------------------------------------------------------------------ */
/*  Permissions                                                        */
/* ------------------------------------------------------------------ */
export type Permission =
  | "view:staff_records"
  | "create:staff_records"
  | "edit:staff_records"
  | "resolve:staff_records"
  | "archive:staff_records"
  | "delete:staff_records"
  | "create:staff_history"
  | "edit:staff_history"
  | "archive:staff_history"
  | "delete:staff_history"
  | "manage:staff_records"
  | "manage:standing"
  | "manage:mentorship"
  | "manage:changelog"
  | "manage:animated_backgrounds"
  | "view:ip_details"
  | "view:sessions"
  | "view:login_history"
  | "manage:sessions"
  | "manage:account_status"
  | "view:dashboard"
  | "view:profile"
  | "view:directory"
  | "view:birthdays"
  | "view:calendar"
  | "view:announcements"
  | "view:handbook"
  | "view:resources"
  | "view:moderation"
  | "view:handbook_manager"
  | "manage:handbook"
  | "publish:handbook"
  | "restore:handbook_versions"
  | "view:resource_manager"
  | "create:resources"
  | "publish:own_resources"
  | "manage:resources"
  | "restore:resource_versions"
  | "view:article_manager"
  | "manage:other_authors_articles"
  | "view:calendar_manager"
  | "manage:calendar_events"
  | "view:training"
  | "view:standing"
  | "view:evaluations"
  | "view:activity"
  | "view:suggestions"
  | "create:suggestions"
  | "view:requests"
  | "create:requests"
  | "export:data"
  | "view:notifications"
  | "view:settings"
  | "view:staff_history"
  | "view:team_standings"
  | "view:audit"
  | "view:mentorship"
  | "view:sensitive_info"
  | "view:analytics"
  | "view:management"
  | "view:impersonation"
  | "view:master_impersonation"
  | "manage:requests"
  | "manage:suggestions"
  | "manage:warnings"
  | "view:team_evaluations"
  | "manage:staff"
  | "manage:evaluations"
  | "manage:training"
  | "manage:announcements"
  | "manage:admins"
  | "manage:permissions"
  | "manage:portal"
  | "view:tools"
  | "view:teams"
  | "manage:teams"
  | "view:application_forms"
  | "create:application_forms"
  | "edit:application_forms"
  | "publish:application_forms"
  | "manage:application_availability"
  | "manage:application_versions"
  | "restore:application_versions"
  | "view:application_submissions"
  | "manage:application_submissions"
  | "view:staff_applications"
  | "view:staff_applications_bypass"
  | "team:edit_profile"
  | "team:post_bulletin"
  | "team:assign_training"
  | "team:issue_warning"
  | "team:commend"
  | "team:change_rank"
  | "team:schedule_evaluation"
  | "team:publish_evaluation"
  /* Training system (Training Builder + team training management) */
  | "view:team_training"
  | "view:training_builder"
  | "create:training_tracks"
  | "edit:training_tracks"
  | "publish:training_tracks"
  | "archive:training_tracks"
  | "create:training_modules"
  | "edit:training_modules"
  | "publish:training_modules"
  | "archive:training_modules"
  | "assign:training"
  | "unassign:training";

const BASE: Permission[] = [
  "view:teams",
  "view:dashboard", "view:profile", "view:directory", "view:birthdays", "view:calendar", "view:announcements",
  "view:handbook", "view:resources", "view:moderation", "view:training", "view:standing", "view:evaluations",
  "view:activity", "view:suggestions", "create:suggestions", "view:requests", "create:requests",
  "view:notifications", "view:settings",
];
const SENIOR: Permission[] = [
  ...BASE, "view:tools", "view:staff_history", "view:team_standings", "view:mentorship", "manage:requests", "manage:warnings", "team:post_bulletin", "team:commend",
  // Mentors read their team's training log; assigning stays an Admin grant.
  "view:team_training",
  // Resource authoring: Senior Moderator and above may create and publish their own resources.
  "view:resource_manager", "create:resources", "publish:own_resources", "restore:resource_versions",
  "view:staff_applications",
];
const ADMIN: Permission[] = [
  ...SENIOR, "view:sessions", "manage:sessions", "export:data", "manage:account_status", "view:staff_records", "create:staff_records", "edit:staff_records", "resolve:staff_records", "archive:staff_records", "create:staff_history", "edit:staff_history", "archive:staff_history", "manage:standing", "manage:mentorship", "view:team_evaluations", "view:analytics", "view:management", "view:sensitive_info", "view:audit",
  "view:impersonation", "manage:staff", "manage:evaluations", "manage:training", "manage:announcements", "manage:suggestions",
  "view:tools", "team:edit_profile", "team:assign_training", "team:issue_warning", "team:change_rank",
  "team:schedule_evaluation", "team:publish_evaluation",
  // Handbook is maintained by the Admin team; Resources/Articles oversight is administrative.
  "view:handbook_manager", "manage:handbook", "publish:handbook", "restore:handbook_versions",
  "manage:resources", "view:article_manager", "manage:other_authors_articles",
  "view:calendar_manager", "manage:calendar_events",
  "view:staff_applications_bypass",
  // Training system: start-to-finish authority over curriculum and assignments.
  "view:training_builder", "create:training_tracks", "edit:training_tracks", "publish:training_tracks", "archive:training_tracks",
  "create:training_modules", "edit:training_modules", "publish:training_modules", "archive:training_modules",
  "assign:training", "unassign:training",
];
const OWNER: Permission[] = [
  ...ADMIN, "view:ip_details", "view:login_history", "manage:staff_records", "delete:staff_records", "delete:staff_history", "manage:changelog", "manage:animated_backgrounds", "manage:admins", "manage:permissions", "manage:portal", "manage:teams", "view:master_impersonation",
  "view:application_forms", "create:application_forms", "edit:application_forms", "publish:application_forms",
  "manage:application_availability", "manage:application_versions", "restore:application_versions",
  "view:application_submissions", "manage:application_submissions",
];

export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  junior_mod: new Set(BASE),
  moderator: new Set(BASE),
  senior_mod: new Set(SENIOR),
  admin: new Set(ADMIN),
  owner: new Set(OWNER),
};

/* ---- Runtime overrides (Global Permissions Manager) ---------------- */
let overrides: PermissionOverride[] = [];

/** Installed by the permissions provider; consulted by `hasPermission`. */
export function setPermissionOverrides(next: PermissionOverride[]): void {
  overrides = next;
}
export function getPermissionOverrides(): PermissionOverride[] {
  return overrides;
}

/** Registered keys only; unknown/removed keys fail closed. */
export const PERMISSION_KEYS: readonly Permission[] = [...new Set(OWNER)];
/**
 * Permissions that must not even be *listed* to someone who doesn't hold them.
 * The read-only Permissions page and the effective-permissions API both filter
 * these out, so the existing IP privacy behaviour (and now login-history
 * access) isn't advertised to unauthorized viewers.
 */
export const SENSITIVE_PERMISSIONS: readonly Permission[] = ["view:ip_details", "view:login_history", "view:master_impersonation"];

export const OWNER_ONLY: readonly Permission[] = ["manage:permissions", "manage:admins", "manage:portal", "manage:teams"];
export function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && PERMISSION_KEYS.includes(value as Permission);
}
export function isRole(value: unknown): value is Role {
  return typeof value === "string" && ROLE_ORDER.includes(value as Role);
}

/** Pure shared policy. Server callers MUST supply DB overrides, never module state.
 * Defaults → rank override → user override. Duplicate same-scope denials win.
 * Owner is non-delegable and cannot be locked out. Status/restrictions precede Owner.
 */
export function evaluatePermission(
  user: { role: Role; id?: string; status?: string } | null | undefined,
  permission: string,
  list: readonly Pick<PermissionOverride, "scope" | "target" | "permission" | "effect">[],
): boolean {
  if (!user || !isRole(user.role) || !isPermission(permission) || (user.status !== undefined && user.status !== "active")) return false;
  if (user.role === "owner") return true;
  if (OWNER_ONLY.includes(permission)) return false;
  let allowed = ROLE_PERMISSIONS[user.role].has(permission);
  for (const scope of ["rank", "user"] as const) {
    const matches = list.filter((o) => o.scope === scope && o.target === (scope === "rank" ? user.role : user.id) && o.permission === permission);
    if (matches.length) allowed = matches.every((o) => o.effect === "allow");
  }
  return allowed;
}

/** UI convenience only. Production may carry an authoritative snapshot on identity. */
export function hasPermission(user: { role: Role; id?: string; effectivePermissions?: readonly Permission[]; account?: { status: string } } | null | undefined, permission: Permission): boolean {
  if (user?.effectivePermissions) return user.effectivePermissions.includes(permission);
  return evaluatePermission(user ? { role: user.role, id: user.id, status: user.account?.status } : null, permission, overrides);
}

export function hasAnyPermission(user: { role: Role; id?: string } | null | undefined, permissions: Permission[]): boolean {
  return permissions.some((p) => hasPermission(user, p));
}

/** Effective permission set for a user, after overrides — used by the Permissions settings panel. */
export function effectivePermissions(user: { role: Role; id?: string; effectivePermissions?: readonly Permission[] }): Permission[] {
  const all = new Set<Permission>([...BASE, ...SENIOR, ...ADMIN, ...OWNER]);
  return [...all].filter((p) => hasPermission(user, p));
}

/** Is this permission granted by the role defaults (i.e. not the result of an override)? */
export function isOverrideDriven(user: { role: Role; id?: string }, permission: Permission): boolean {
  const base = ROLE_PERMISSIONS[user.role]?.has(permission) ?? false;
  return base !== hasPermission(user, permission);
}

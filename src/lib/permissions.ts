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
  good: { label: "Good Standing", icon: "standingGood", hex: "#34d399", min: 8, description: "Reliably meets expectations and contributes positively to the team.", meaning: "Your performance currently meets the expectations for your position.", action: "Keep it up — continue building on your strengths and stay engaged." },
  satisfactory: { label: "Satisfactory", icon: "standingSatisfactory", hex: "#60a5fa", min: 7, description: "Meets the baseline requirements with room to grow.", meaning: "You are doing what is asked, but there are clear opportunities to develop further.", action: "Review feedback from your latest evaluation and set two growth goals." },
  needs_improvement: { label: "Needs Improvement", icon: "standingNeedsImprovement", hex: "#facc15", min: 6, description: "Falls short of expectations in one or more key areas.", meaning: "Specific issues have been identified that need to be addressed within the next evaluation cycle.", action: "A check-in with your evaluator will be scheduled. Complete any assigned training." },
  probation: { label: "Probation", icon: "standingProbation", hex: "#fb923c", min: 5, description: "Serious concerns about performance or conduct.", meaning: "You are on a formal improvement plan with defined goals and a fixed review date.", action: "Meet the goals in your improvement plan before the review date to return to good standing." },
  unsatisfactory: { label: "Unsatisfactory", icon: "standingUnsatisfactory", hex: "#f87171", min: 0, description: "Performance or conduct is incompatible with staff expectations.", meaning: "Continued membership on the staff team is under review.", action: "A meeting with administration is required. Demotion or removal may follow." },
};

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
  | "view:dashboard"
  | "view:profile"
  | "view:directory"
  | "view:birthdays"
  | "view:calendar"
  | "view:announcements"
  | "view:handbook"
  | "view:resources"
  | "view:moderation"
  | "view:training"
  | "view:standing"
  | "view:evaluations"
  | "view:activity"
  | "view:suggestions"
  | "view:requests"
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
  | "manage:applications"
  | "team:edit_profile"
  | "team:post_bulletin"
  | "team:assign_training"
  | "team:issue_warning"
  | "team:commend"
  | "team:change_rank"
  | "team:schedule_evaluation"
  | "team:publish_evaluation";

const BASE: Permission[] = [
  "view:teams",
  "view:dashboard", "view:profile", "view:directory", "view:birthdays", "view:calendar", "view:announcements",
  "view:handbook", "view:resources", "view:moderation", "view:training", "view:standing", "view:evaluations",
  "view:activity", "view:suggestions", "view:requests", "view:notifications", "view:settings",
];
const SENIOR: Permission[] = [...BASE, "view:staff_history", "view:team_standings", "view:mentorship", "manage:requests", "manage:warnings", "team:post_bulletin", "team:commend"];
const ADMIN: Permission[] = [
  ...SENIOR, "view:team_evaluations", "view:analytics", "view:management", "view:sensitive_info", "view:audit",
  "view:impersonation", "manage:staff", "manage:evaluations", "manage:training", "manage:announcements", "manage:suggestions",
  "view:tools", "team:edit_profile", "team:assign_training", "team:issue_warning", "team:change_rank",
  "team:schedule_evaluation", "team:publish_evaluation",
];
const OWNER: Permission[] = [...ADMIN, "manage:admins", "manage:permissions", "manage:portal", "manage:teams", "manage:applications"];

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

function resolve(role: Role, permission: Permission, list: PermissionOverride[] = overrides): boolean {
  let allowed = ROLE_PERMISSIONS[role]?.has(permission) ?? false;
  for (const o of list) {
    if (o.permission !== permission) continue;
    if (o.scope === "rank" && o.target === role) allowed = o.effect === "allow";
  }
  return allowed;
}

/**
 * Single source of truth for client-side authorization.
 * Order: role defaults → rank overrides → (user overrides applied by the caller via `hasPermissionFor`).
 * NOTE: convenience layer only — the backend must enforce authorization authoritatively.
 */
export function hasPermission(user: { role: Role; id?: string } | null | undefined, permission: Permission): boolean {
  if (!user) return false;
  let allowed = resolve(user.role, permission);
  if (user.id) {
    for (const o of overrides) {
      if (o.scope === "user" && o.target === user.id && o.permission === permission) allowed = o.effect === "allow";
    }
  }
  return allowed;
}

export function hasAnyPermission(user: { role: Role; id?: string } | null | undefined, permissions: Permission[]): boolean {
  return permissions.some((p) => hasPermission(user, p));
}

/** Effective permission set for a user, after overrides — used by the Permissions settings panel. */
export function effectivePermissions(user: { role: Role; id?: string }): Permission[] {
  const all = new Set<Permission>([...BASE, ...SENIOR, ...ADMIN, ...OWNER]);
  return [...all].filter((p) => hasPermission(user, p));
}

/** Is this permission granted by the role defaults (i.e. not the result of an override)? */
export function isOverrideDriven(user: { role: Role; id?: string }, permission: Permission): boolean {
  const base = ROLE_PERMISSIONS[user.role]?.has(permission) ?? false;
  return base !== hasPermission(user, permission);
}

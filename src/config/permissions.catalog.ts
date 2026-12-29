import { frontendPermissionCatalog } from "@/lib/server-policy";
import type { Permission } from "@/lib/permissions";

export interface PermissionInfo {
  id: Permission;
  label: string;
  description: string;
  kind: "view" | "do";
}
export interface PermissionGroup {
  id: string;
  label: string;
  description: string;
  items: PermissionInfo[];
}

/**
 * Human-readable catalogue of every permission in the portal.
 * Used by the read-only Permissions settings panel and the owner-only
 * Global Permissions Manager on the Tools page.
 */
export const PERMISSION_CATALOG: PermissionGroup[] = [
  {
    id: "core",
    label: "Core access",
    description: "The pages every staff member can open.",
    items: [
      { id: "view:dashboard", label: "Dashboard", description: "See the team overview, activity and upcoming items.", kind: "view" },
      { id: "view:profile", label: "My profile", description: "View and edit your own staff profile.", kind: "view" },
      { id: "view:directory", label: "Staff directory", description: "Browse the staff roster and open profiles.", kind: "view" },
      { id: "view:birthdays", label: "Birthdays", description: "See staff birthdays and the birthday calendar.", kind: "view" },
      { id: "view:calendar", label: "Calendar", description: "Meetings, events, deadlines and maintenance.", kind: "view" },
      { id: "view:announcements", label: "Announcements", description: "Read the private staff announcement feed.", kind: "view" },
      { id: "view:notifications", label: "Notifications", description: "Receive and read personal notifications.", kind: "view" },
      { id: "view:settings", label: "Settings", description: "Configure your own account and appearance.", kind: "view" },
      { id: "view:teams", label: "Teams", description: "See mini-teams, mentors and the global leaderboard.", kind: "view" },
    ],
  },
  {
    id: "knowledge",
    label: "Knowledge base",
    description: "Handbook, resources and moderation reference.",
    items: [
      { id: "view:handbook", label: "Staff handbook", description: "Read every handbook article.", kind: "view" },
      { id: "view:resources", label: "Resources", description: "Browse templates, guides and policies; bookmark items.", kind: "view" },
      { id: "view:moderation", label: "Moderation guide", description: "Quick-reference procedures and punishment ladder.", kind: "view" },
      { id: "view:training", label: "Training centre", description: "Take modules and quizzes for your rank.", kind: "view" },
    ],
  },
  {
    id: "documentation",
    label: "Documentation management",
    description: "Writing, reviewing and publishing the staff handbook and the resource library.",
    items: [
      { id: "view:handbook_manager", label: "Handbook Manager", description: "Open the Handbook Manager tool and review chapters, drafts and version history.", kind: "view" },
      { id: "manage:handbook", label: "Manage handbook", description: "Create, edit, reorder, hide and archive handbook chapters. Saving a draft does not publish it.", kind: "do" },
      { id: "publish:handbook", label: "Publish handbook", description: "Publish handbook chapter changes to the whole team. Each publish increments the chapter version.", kind: "do" },
      { id: "restore:handbook_versions", label: "Restore handbook versions", description: "Restore a handbook chapter's historical content as current without creating a new version; the action is audited.", kind: "do" },
      { id: "view:resource_manager", label: "Resource Manager", description: "Open the Resource Manager tool to work on the resources you author or collaborate on.", kind: "view" },
      { id: "create:resources", label: "Create resources", description: "Write new resources for the library. You become the author of anything you create.", kind: "do" },
      { id: "publish:own_resources", label: "Publish own resources", description: "Publish resources you authored. Collaborators cannot publish without this permission.", kind: "do" },
      { id: "manage:resources", label: "Manage all resources", description: "Edit, archive and restore any resource in the library, including those authored by other staff.", kind: "do" },
      { id: "restore:resource_versions", label: "Restore resource versions", description: "Restore historical content on resources you may edit, without creating a new version; the action is audited.", kind: "do" },
      { id: "view:article_manager", label: "Article Manager", description: "Open the cross-library administration tool for searching and reviewing every document.", kind: "view" },
      { id: "manage:other_authors_articles", label: "Administer other authors' work", description: "Take administrative action on documents authored by someone else, including collaborators and lifecycle.", kind: "do" },
    ],
  },
  {
    id: "calendar",
    label: "Calendar management",
    description: "Creating and maintaining the events every staff member sees on the calendar.",
    items: [
      { id: "view:calendar_manager", label: "Calendar Manager", description: "Open the Calendar Manager tool and review scheduled events.", kind: "view" },
      { id: "manage:calendar_events", label: "Manage calendar events", description: "Create, edit, duplicate and remove calendar events using the existing event categories.", kind: "do" },
    ],
  },
  {
    id: "performance",
    label: "Performance",
    description: "Your own performance data and, for leadership, the team's.",
    items: [
      { id: "view:standing", label: "My standing", description: "See your standing, score and performance history.", kind: "view" },
      { id: "view:evaluations", label: "My evaluations", description: "Read evaluations written about you.", kind: "view" },
      { id: "view:activity", label: "My activity", description: "Reports, tickets, moderations and engagement.", kind: "view" },
      { id: "view:team_standings", label: "Team standings", description: "See every staff member's standing and score.", kind: "view" },
      { id: "view:team_evaluations", label: "Team evaluations", description: "Read evaluations for the whole team.", kind: "view" },
      { id: "view:analytics", label: "Analytics", description: "Team-wide statistics and the advanced analytics page.", kind: "view" },
    ],
  },
  {
    id: "community",
    label: "Community",
    description: "Requests and suggestions.",
    items: [
      { id: "view:suggestions", label: "Suggestions", description: "Read and upvote staff suggestions.", kind: "view" },
      { id: "create:suggestions", label: "Post suggestions", description: "Write a new suggestion for the staff team.", kind: "do" },
      { id: "view:requests", label: "Requests", description: "Track your own staff requests.", kind: "view" },
      { id: "create:requests", label: "Submit requests", description: "Open a new leave, schedule, promotion or technical request.", kind: "do" },
      { id: "manage:requests", label: "Review requests", description: "Approve, deny or resolve other people's requests.", kind: "do" },
      { id: "manage:suggestions", label: "Manage suggestions", description: "Change the status of any suggestion.", kind: "do" },
    ],
  },
  {
    id: "management",
    label: "Management",
    description: "Leadership tools, restricted by rank and by the permissions manager.",
    items: [
      { id: "view:management", label: "Staff management", description: "Open the staff management console.", kind: "view" },
      { id: "view:staff_history", label: "Staff History", description: "View the chronological timeline on staff profiles and in the Staff History Manager.", kind: "view" },
      { id: "create:staff_history", label: "Create history events", description: "Add dated milestones for any staff member.", kind: "do" },
      { id: "edit:staff_history", label: "Edit history events", description: "Correct the details and dates of existing timeline events.", kind: "do" },
      { id: "archive:staff_history", label: "Archive history events", description: "Hide or restore events on the profile timeline without deleting them.", kind: "do" },
      { id: "delete:staff_history", label: "Delete history events", description: "Permanently remove an event from staff history.", kind: "do" },
      { id: "view:ip_details", label: "IP details", description: "Read network addresses in security records. Explicit authorization required.", kind: "view" },
      { id: "view:sessions", label: "Account sessions", description: "Open the Sessions & Tokens tool and review the active sessions of other accounts, within the administrative rank ceiling.", kind: "view" },
      { id: "manage:sessions", label: "Administer sessions", description: "Revoke other accounts’ sessions and rotate their tokens, within the administrative rank ceiling.", kind: "do" },
      { id: "view:login_history", label: "Login history", description: "Open the Login History security tool and read recorded sign-in activity for staff accounts. Explicit authorization required.", kind: "view" },
      { id: "export:data", label: "Export data", description: "Download CSV/JSON exports of portal data (audit log, analytics, snapshots).", kind: "do" },
      { id: "manage:account_status", label: "Account status", description: "Disable, enable or terminate accounts within the administrative rank ceiling.", kind: "do" },
      { id: "view:audit", label: "Audit log", description: "See every recorded action taken inside the portal.", kind: "view" },
      { id: "view:staff_records", label: "Staff Records", description: "Read restricted internal records for staff below your rank (Owner: all). Never part of Staff History.", kind: "view" },
      { id: "create:staff_records", label: "Create Staff Records", description: "Add internal warnings, concerns and administrative actions.", kind: "do" },
      { id: "edit:staff_records", label: "Edit Staff Records", description: "Correct private record details and follow-up information.", kind: "do" },
      { id: "resolve:staff_records", label: "Resolve Staff Records", description: "Record an outcome and close a private record.", kind: "do" },
      { id: "archive:staff_records", label: "Archive Staff Records", description: "Archive and restore internal records without deletion.", kind: "do" },
      { id: "delete:staff_records", label: "Delete Staff Records", description: "Permanently remove a private record; the action is audited.", kind: "do" },
      { id: "manage:standing", label: "Manage standing", description: "Record explicit standing decisions with a reason, within the rank ceiling.", kind: "do" },
      { id: "manage:mentorship", label: "Manage mentorship", description: "Assign mentors, run the Academy, grant extensions and graduate members.", kind: "do" },
      { id: "manage:staff_records", label: "Write staff records", description: "Legacy profile warning and concern workflow; internal Staff Records have separate action permissions.", kind: "do" },
      { id: "manage:changelog", label: "Manage changelogs", description: "Create, publish, archive and remove dashboard changelog entries.", kind: "do" },
      { id: "manage:animated_backgrounds", label: "Animated backgrounds", description: "Upload, apply and manage personal GIF or MP4 backgrounds. Without it, only static backgrounds and your static library are available.", kind: "do" },
      { id: "view:mentorship", label: "Mentorship", description: "See your mentor team, or all teams as an administrator.", kind: "view" },
      { id: "view:sensitive_info", label: "Sensitive information", description: "Emails, Discord IDs and other private fields.", kind: "view" },
      { id: "manage:staff", label: "Manage staff", description: "Change roles, standing, leave status and remove staff.", kind: "do" },
      { id: "manage:evaluations", label: "Manage evaluations", description: "Schedule and complete evaluations for others.", kind: "do" },
      { id: "manage:training", label: "Manage training", description: "Assign tracks and modules to staff.", kind: "do" },
      { id: "manage:announcements", label: "Manage announcements", description: "Publish announcements to the staff team.", kind: "do" },
      { id: "manage:warnings", label: "Issue warnings", description: "Record formal staff warnings against a member.", kind: "do" },
      { id: "view:impersonation", label: "Impersonate staff", description: "View the portal as another staff member (read-only).", kind: "do" },
      { id: "view:master_impersonation", label: "Master Impersonator", description: "Extremely sensitive: when impersonating, bypass read-only and view all sensitive data as that account. Full account access for troubleshooting. Owner by default, fully audited.", kind: "do" },
      { id: "manage:admins", label: "Manage administrators", description: "Change the role of administrators.", kind: "do" },
      { id: "manage:permissions", label: "Global permissions", description: "Override view/do permissions by rank or by person.", kind: "do" },
      { id: "manage:portal", label: "Portal administration", description: "Tools, token rotation and portal-wide settings.", kind: "do" },
      { id: "view:tools", label: "Tools page", description: "Open the portal tools hub.", kind: "view" },
      { id: "manage:teams", label: "Manage teams", description: "Create, rename, archive and delete teams; assign mentors and members.", kind: "do" },
      { id: "view:staff_applications", label: "View consenting staff application history", description: "View a person's application history only when they enable it in privacy settings. Senior Moderators and above have this by default.", kind: "view" },
      { id: "view:staff_applications_bypass", label: "Application history privacy bypass", description: "Admins and Owners may view staff application history without consent. Access is still audited and blocked during impersonation.", kind: "view" },
    ],
  },
  {
    id: "applications",
    label: "Staff applications",
    description: "Separate access to form versions, public availability and response data. Application responses contain sensitive applicant information.",
    items: [
      { id: "view:application_forms", label: "View application forms", description: "Open the application manager and read form versions, public availability and history without viewing submitted response data.", kind: "view" },
      { id: "create:application_forms", label: "Create application forms", description: "Create a new manual form version as an unpublished draft.", kind: "do" },
      { id: "edit:application_forms", label: "Edit and archive application forms", description: "Save draft changes or archive a published form. Published versions remain immutable.", kind: "do" },
      { id: "publish:application_forms", label: "Publish application forms", description: "Publish a validated draft version. Selecting it for public submissions still requires availability permission.", kind: "do" },
      { id: "manage:application_availability", label: "Manage application availability", description: "Open or close public submissions, select the active published form, and change public availability messaging.", kind: "do" },
      { id: "manage:application_versions", label: "Create form versions", description: "Duplicate an existing immutable version into a new draft within the same form history.", kind: "do" },
      { id: "restore:application_versions", label: "Restore archived form versions", description: "Restore an archived published version without changing its immutable form or answer snapshots.", kind: "do" },
      { id: "view:application_submissions", label: "View application submissions", description: "Read applicant names, email addresses, answers and review state. This is separate from viewing forms or consenting staff-profile history.", kind: "view" },
      { id: "manage:application_submissions", label: "Manage application submissions", description: "Change review status and link or unlink a submission to a matching staff profile. Viewing permission is also required.", kind: "do" },
    ],
  },
  {
    id: "team",
    label: "Team & mentor actions",
    description: "Granular control over what a mentor may do inside their own team. Revoke any of these to hide or disable the matching control.",
    items: [
      { id: "team:edit_profile", label: "Edit team profile", description: "Change the team name, description, avatar and banner.", kind: "do" },
      { id: "team:post_bulletin", label: "Post bulletins", description: "Publish notes to the team bulletin board.", kind: "do" },
      { id: "team:assign_training", label: "Assign training", description: "Assign tracks and modules with a due date to team members.", kind: "do" },
      { id: "team:issue_warning", label: "Issue warnings", description: "Record verbal, documented or final warnings.", kind: "do" },
      { id: "team:commend", label: "Commend members", description: "Record positive recognition for a team member.", kind: "do" },
      { id: "team:change_rank", label: "Promote & demote", description: "Move team members between Junior Moderator and Moderator.", kind: "do" },
      { id: "team:schedule_evaluation", label: "Schedule evaluations", description: "Move a quarterly evaluation inside its quarter window.", kind: "do" },
      { id: "team:publish_evaluation", label: "Publish evaluations", description: "Make a scheduled evaluation visible to the staff member.", kind: "do" },
    ],
  },
  {
    id: "training",
    label: "Training system",
    description: "The Training Builder, the team training log and every assignment action. Each step of the curriculum lifecycle is separately grantable.",
    items: [
      { id: "view:team_training", label: "View team training log", description: "Read assigned training, progress, deadlines and completion history for team members.", kind: "view" },
      { id: "view:training_builder", label: "Open the Training Builder", description: "See every track and module, including drafts and archived content, in the management tool.", kind: "view" },
      { id: "create:training_tracks", label: "Create tracks", description: "Add new training tracks, always starting as a draft.", kind: "do" },
      { id: "edit:training_tracks", label: "Edit tracks", description: "Change a track's title, description, icon, accent, requirement, eligibility and ordering.", kind: "do" },
      { id: "publish:training_tracks", label: "Publish or unpublish tracks", description: "Move a track between draft and published so members can see it.", kind: "do" },
      { id: "archive:training_tracks", label: "Archive & delete tracks", description: "Hide a track from members (archived) or delete a track that has no active assignments.", kind: "do" },
      { id: "create:training_modules", label: "Create modules", description: "Add lesson, article, quiz and assessment modules to a track.", kind: "do" },
      { id: "edit:training_modules", label: "Edit modules", description: "Change module content, instructions, completion rules, questions and ordering.", kind: "do" },
      { id: "publish:training_modules", label: "Publish or unpublish modules", description: "Move a module between draft and published.", kind: "do" },
      { id: "archive:training_modules", label: "Archive modules", description: "Hide a module from members without deleting its completion history.", kind: "do" },
      { id: "assign:training", label: "Assign training", description: "Assign track modules with a deadline to a member inside their rank progression.", kind: "do" },
      { id: "unassign:training", label: "Unassign training", description: "Remove an active assignment with a recorded reason. Completed modules stay on record.", kind: "do" },
    ],
  },
];

const listed = new Set(PERMISSION_CATALOG.flatMap(g=>g.items.map(i=>i.id)));
for(const group of frontendPermissionCatalog()) {
 const items=group.items.filter(i=>!listed.has(i.id));
 if(items.length) PERMISSION_CATALOG.push({...group,id:`backend-${group.id}`,items});
}
export const ALL_PERMISSIONS: PermissionInfo[] = PERMISSION_CATALOG.flatMap((g) => g.items);

export function permissionInfo(id: Permission): PermissionInfo {
  // Fail closed for unknown keys: never render a blank description that could
  // be mistaken for a benign permission — say plainly that it grants nothing.
  return ALL_PERMISSIONS.find((p) => p.id === id) ?? {
    id, label: id, description: "Unknown permission — not in the active catalog. It grants no access (fail closed).", kind: "view",
  };
}

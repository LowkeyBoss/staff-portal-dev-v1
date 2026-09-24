import type { ChangelogCategory } from "@/lib/changelog";

/**
 * Development-log entries for the continuous-improvement pass that introduced
 * Staff Records, Staff History, the universal modal system, the toast progress
 * indicator and the session-renewal fix.
 *
 * Deliberately NO timestamps in here: the store stamps each entry with the real
 * moment it is recorded (`nowIso()`), so the changelog never shows a date that
 * did not actually happen. Ids are stable, so a re-seed never duplicates rows.
 */
export interface DevelopmentChangelogSeed {
  id: string;
  title: string;
  category: ChangelogCategory;
  description: string;
  /** Product area / system the change belongs to. */
  area: string;
  /** Optional build identifier — only when one is genuinely meaningful. */
  version?: string | null;
}

export const CHANGELOG_SEED_VERSION = 1;

export const DEVELOPMENT_CHANGELOG: readonly DevelopmentChangelogSeed[] = [
  {
    id: "devlog-staff-records",
    title: "Staff Records management tool",
    category: "added",
    area: "Staff Records",
    description:
      "A dedicated Tools area for the formal staff file: warnings (verbal, formal, written, final and other), performance and conduct concerns, policy violations, attendance and activity concerns, coaching and corrective action, probation, suspension, demotion actions, role restrictions and other administrative actions.\n\nEvery record carries a staff member, type, title, five-level severity (Informational → Critical), description, reason category, date and optional time, status, resolution and action taken, follow-up date, internal notes, references and full created/updated timestamps. Records can be created, viewed, edited, resolved, archived and — with the elevated delete permission — removed, and the whole surface is searchable, filterable and sortable.",
  },
  {
    id: "devlog-staff-history",
    title: "Staff History management tool",
    category: "added",
    area: "Staff History",
    description:
      "Authorized staff can now write and curate any member's Staff History: joining Pride Haven, moderator and staff applications, joining or leaving the staff team, promotions through every rank, demotions, role changes, resignations and terminations, awards, Mod of the Month, milestones, recognition, training completion and Junior Mod graduation — plus any other event type added later.\n\nEach entry supports a staff member, event type, title, description, a manually chosen icon (with sensible per-type defaults), date and optional time, an optional reference, and created/updated timestamps. The manager previews the profile timeline exactly as visitors see it, and every write is sorted newest → oldest by the stored event moment with a deterministic tiebreak.",
  },
  {
    id: "devlog-history-timeline",
    title: "Profile history timeline rebuilt for correctness and polish",
    category: "improved",
    area: "Staff History",
    description:
      "The Staff History timeline on a profile is now always ordered newest → oldest from the stored event date and time, never from insertion order, and it uses the same ordering the management tool does. Long descriptions collapse behind a Show more control instead of pushing the rest of the timeline down, the correct per-entry icon is always used, times render only when they are genuinely known, and the layout holds up on phones and in both light and dark mode.",
  },
  {
    id: "devlog-permissions-records-history",
    title: "Granular permissions for Staff Records and Staff History",
    category: "added",
    area: "Permissions",
    description:
      "The Global Permissions Manager gained view, create, edit, resolve, archive and delete capabilities for Staff Records, and view, create, edit, delete and manage-for-others capabilities for Staff History. Sensitive record data fails closed: without the matching permission the API returns nothing, not just a hidden button.",
  },
  {
    id: "devlog-modal-system",
    title: "Universal premium modal system",
    category: "improved",
    area: "Design system",
    description:
      "Every dialog, confirmation and drawer across the dashboard now shares one premium surface: layered borders, a soft glass panel, a richer backdrop, consistent corner radii, a clear typographic hierarchy, dedicated header/body/footer regions and smooth entry and exit animation.\n\nEach modal gained a consistent, keyboard-accessible X close button in the top-right corner with proper hover, focus and touch targets. Panels size dynamically from their content and the viewport, so long forms scroll inside the body while the header and actions stay reachable, phones and landscape orientation keep every control on screen, focus is trapped inside the dialog and returned to the trigger on close, and stacking is handled by the documented overlay layering contract rather than ever-larger z-index values.",
  },
  {
    id: "devlog-application-modals",
    title: "Staff Applications modals brought onto the new modal system",
    category: "improved",
    area: "Staff Applications",
    description:
      "Application preview, details, historical application viewing, form preview, form editing, restore and version dialogs and every confirmation now use the premium modal surface. Content, data and permissions are unchanged — only the presentation and interaction improved.",
  },
  {
    id: "devlog-toast-progress",
    title: "Notification toasts show a real countdown again",
    category: "fixed",
    area: "Notifications",
    description:
      "The progress indicator along the bottom of each toast is back, and it is now driven by the toast's actual dismissal timer rather than a decorative animation: it starts full, drains in step with the remaining time, pauses and resumes with the toast on hover, disappears with the toast, and is suppressed when reduced motion is requested. Changing a toast's duration now changes the bar with it.",
  },
  {
    id: "devlog-session-renewal",
    title: "Session expiration warning no longer reappears after extending",
    category: "fixed",
    area: "Sessions",
    description:
      "Extending a session used to close the warning dialog and then immediately raise a second expiration popup, because the countdown briefly paired a new expiry with the old remaining time. The session clock is now one atomic value, renewal records the new lifetime before the dialog closes, and a renewed session can never raise a second warning. A failed renewal reports inside the same dialog instead of stacking notifications, and dismissing the warning snoozes it instead of fighting the countdown.",
  },
  {
    id: "devlog-changelog-timeline",
    title: "Changelog is now a chronological development log",
    category: "changed",
    area: "Changelog",
    description:
      "The changelog no longer behaves like a software release index. It is a single newest-first timeline of development: every entry carries its authoritative date and time, the day is used as the primary separator, and each change is classified semantically (Added, Changed, Improved, Fixed, Security, Deprecated, Removed, Infrastructure) inside that stream.\n\nVersion numbers became optional metadata attached to a change instead of the navigation structure, so nothing implies a return to an earlier dashboard version. Entries whose real time is unknown show their date and never a fabricated time, and the timeline supports search, semantic category filters, expand/collapse and author/area metadata.",
  },
  {
    id: "devlog-governance-persistence",
    title: "Persistent storage for Staff Records, Staff History and changelog metadata",
    category: "infrastructure",
    area: "Platform",
    description:
      "Staff Records gained typed columns for record type, severity level, reason category, event date and time precision, follow-up date, internal notes, references and archival. Managed Staff History entries are stored in their own table, and changelog rows carry a recorded moment, time precision, category, area and source. All three changes are additive: existing rows keep working and are reconciled on read.",
  },
];

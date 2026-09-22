import type { LucideIcon } from "lucide-react";
import {
  Award, BarChart3, BookOpen, Cake, CalendarDays, ClipboardList, Crown, Gauge, History, Inbox, LayoutDashboard,
  Library, Lightbulb, Megaphone, Network, ScrollText, Settings, Shield, UserCircle, UserRoundCog, Users, Wrench,
} from "lucide-react";
import type { Permission } from "@/lib/permissions";

export interface NavItem {
  label: string;
  /** Translation key for the centralized dictionary (falls back to `label`). */
  i18n?: string;
  href: string;
  icon: LucideIcon;
  permission: Permission;
  description?: string;
}
export interface NavGroup {
  label: string | null;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: null,
    items: [
      { label: "Dashboard", i18n: "nav.dashboard", href: "/dashboard", icon: LayoutDashboard, permission: "view:dashboard", description: "Overview of the staff team" },
      { label: "My Profile", i18n: "nav.profile", href: "/dashboard/profile", icon: UserCircle, permission: "view:profile", description: "Your staff profile" },
    ],
  },
  {
    label: "Staff",
    items: [
      { label: "Directory", i18n: "nav.directory", href: "/dashboard/directory", icon: Users, permission: "view:directory", description: "Browse the staff team" },
      { label: "Teams", i18n: "nav.teams", href: "/dashboard/teams", icon: Network, permission: "view:teams", description: "Your team, mentors and training" },
      { label: "Birthdays", i18n: "nav.birthdays", href: "/dashboard/birthdays", icon: Cake, permission: "view:birthdays", description: "Upcoming celebrations" },
      { label: "Calendar", i18n: "nav.calendar", href: "/dashboard/calendar", icon: CalendarDays, permission: "view:calendar", description: "Meetings, events and deadlines" },
      { label: "Announcements", i18n: "nav.announcements", href: "/dashboard/announcements", icon: Megaphone, permission: "view:announcements", description: "Staff-only announcements" },
    ],
  },
  {
    label: "Knowledge",
    items: [
      { label: "Handbook", i18n: "nav.handbook", href: "/dashboard/handbook", icon: BookOpen, permission: "view:handbook", description: "The staff handbook" },
      { label: "Resources", i18n: "nav.resources", href: "/dashboard/resources", icon: Library, permission: "view:resources", description: "Templates, guides and policies" },
      { label: "Moderation Guide", i18n: "nav.moderation", href: "/dashboard/moderation", icon: Shield, permission: "view:moderation", description: "Quick-reference procedures" },
    ],
  },
  {
    label: "Performance",
    items: [
      { label: "My Standing", i18n: "nav.standing", href: "/dashboard/standing", icon: Award, permission: "view:standing", description: "Your current standing" },
      { label: "Evaluations", i18n: "nav.evaluations", href: "/dashboard/evaluations", icon: ClipboardList, permission: "view:evaluations", description: "Evaluation history" },
      { label: "Activity", i18n: "nav.activity", href: "/dashboard/activity", icon: BarChart3, permission: "view:activity", description: "Your statistics" },
    ],
  },
  {
    label: "Community",
    items: [
      { label: "Suggestions", i18n: "nav.suggestions", href: "/dashboard/suggestions", icon: Lightbulb, permission: "view:suggestions", description: "Internal suggestion board" },
      { label: "Requests", i18n: "nav.requests", href: "/dashboard/requests", icon: Inbox, permission: "view:requests", description: "Leave, schedule and other requests" },
    ],
  },
  {
    label: "Management",
    items: [
      { label: "Staff Management", i18n: "nav.management", href: "/dashboard/management", icon: Crown, permission: "view:management", description: "Roles, standing, leave and accounts" },
      { label: "Mentorship", i18n: "nav.mentorship", href: "/dashboard/mentorship", icon: UserRoundCog, permission: "view:mentorship", description: "Your mentor team, training and warnings" },
      { label: "Analytics", i18n: "nav.analytics", href: "/dashboard/analytics", icon: Gauge, permission: "view:analytics", description: "Team health and deep portal metrics" },
      { label: "Audit Log", i18n: "nav.audit", href: "/dashboard/audit", icon: ScrollText, permission: "view:audit", description: "Every action recorded in the portal" },
      { label: "Tools", i18n: "nav.tools", href: "/dashboard/tools", icon: Wrench, permission: "view:tools", description: "Portal tools and owner controls" },
    ],
  },
  {
    label: "Portal",
    items: [
      { label: "Changelog", i18n: "nav.changelog", href: "/dashboard/changelog", icon: History, permission: "view:dashboard", description: "What changed in the portal, release by release" },
    ],
  },
];

export const SETTINGS_NAV: NavItem = { label: "Settings", href: "/dashboard/settings", icon: Settings, permission: "view:settings" };

export const ALL_NAV_ITEMS: NavItem[] = [...NAV_GROUPS.flatMap((g) => g.items), SETTINGS_NAV];

export function findNavItem(pathname: string): NavItem | undefined {
  return ALL_NAV_ITEMS.filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`)).sort((a, b) => b.href.length - a.href.length)[0];
}

/** Bottom navigation for phones. */
export const MOBILE_NAV: Array<NavItem> = [
  { label: "Home", i18n: "nav.dashboard", href: "/dashboard", icon: LayoutDashboard, permission: "view:dashboard" },
  { label: "Staff", i18n: "nav.directory", href: "/dashboard/directory", icon: Users, permission: "view:directory" },
  { label: "Resources", i18n: "nav.resources", href: "/dashboard/resources", icon: Library, permission: "view:resources" },
  { label: "Standing", i18n: "nav.standing", href: "/dashboard/standing", icon: Award, permission: "view:standing" },
  { label: "Me", i18n: "nav.profile", href: "/dashboard/profile", icon: UserCircle, permission: "view:profile" },
];

import type { LucideIcon } from "lucide-react";
import {
  Award, BarChart3, BookOpen, Cake, CalendarDays, ClipboardList, Crown, Gauge, Inbox, LayoutDashboard,
  Library, Lightbulb, Megaphone, Network, ScrollText, Settings, Shield, UserCircle, UserRoundCog, Users, Wrench,
} from "lucide-react";
import type { Permission } from "@/lib/permissions";

export interface NavItem {
  label: string;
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
      { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, permission: "view:dashboard", description: "Overview of the staff team" },
      { label: "My Profile", href: "/dashboard/profile", icon: UserCircle, permission: "view:profile", description: "Your staff profile" },
    ],
  },
  {
    label: "Staff",
    items: [
      { label: "Directory", href: "/dashboard/directory", icon: Users, permission: "view:directory", description: "Browse the staff team" },
      { label: "Teams", href: "/dashboard/teams", icon: Network, permission: "view:teams", description: "Your team, mentors and training" },
      { label: "Birthdays", href: "/dashboard/birthdays", icon: Cake, permission: "view:birthdays", description: "Upcoming celebrations" },
      { label: "Calendar", href: "/dashboard/calendar", icon: CalendarDays, permission: "view:calendar", description: "Meetings, events and deadlines" },
      { label: "Announcements", href: "/dashboard/announcements", icon: Megaphone, permission: "view:announcements", description: "Staff-only announcements" },
    ],
  },
  {
    label: "Knowledge",
    items: [
      { label: "Handbook", href: "/dashboard/handbook", icon: BookOpen, permission: "view:handbook", description: "The staff handbook" },
      { label: "Resources", href: "/dashboard/resources", icon: Library, permission: "view:resources", description: "Templates, guides and policies" },
      { label: "Moderation Guide", href: "/dashboard/moderation", icon: Shield, permission: "view:moderation", description: "Quick-reference procedures" },
    ],
  },
  {
    label: "Performance",
    items: [
      { label: "My Standing", href: "/dashboard/standing", icon: Award, permission: "view:standing", description: "Your current standing" },
      { label: "Evaluations", href: "/dashboard/evaluations", icon: ClipboardList, permission: "view:evaluations", description: "Evaluation history" },
      { label: "Activity", href: "/dashboard/activity", icon: BarChart3, permission: "view:activity", description: "Your statistics" },
    ],
  },
  {
    label: "Community",
    items: [
      { label: "Suggestions", href: "/dashboard/suggestions", icon: Lightbulb, permission: "view:suggestions", description: "Internal suggestion board" },
      { label: "Requests", href: "/dashboard/requests", icon: Inbox, permission: "view:requests", description: "Leave, schedule and other requests" },
    ],
  },
  {
    label: "Management",
    items: [
      { label: "Staff Management", href: "/dashboard/management", icon: Crown, permission: "view:management", description: "Roles, standing, leave and accounts" },
      { label: "Mentorship", href: "/dashboard/mentorship", icon: UserRoundCog, permission: "view:mentorship", description: "Your mentor team, training and warnings" },
      { label: "Analytics", href: "/dashboard/analytics", icon: Gauge, permission: "view:analytics", description: "Team health and deep portal metrics" },
      { label: "Audit Log", href: "/dashboard/audit", icon: ScrollText, permission: "view:audit", description: "Every action recorded in the portal" },
      { label: "Tools", href: "/dashboard/tools", icon: Wrench, permission: "view:tools", description: "Portal tools and owner controls" },
    ],
  },
];

export const SETTINGS_NAV: NavItem = { label: "Settings", href: "/dashboard/settings", icon: Settings, permission: "view:settings" };

export const ALL_NAV_ITEMS: NavItem[] = [...NAV_GROUPS.flatMap((g) => g.items), SETTINGS_NAV];

export function findNavItem(pathname: string): NavItem | undefined {
  return ALL_NAV_ITEMS.filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`)).sort((a, b) => b.href.length - a.href.length)[0];
}

/** Bottom navigation for phones. */
export const MOBILE_NAV: Array<{ label: string; href: string; icon: LucideIcon; permission: Permission }> = [
  { label: "Home", href: "/dashboard", icon: LayoutDashboard, permission: "view:dashboard" },
  { label: "Staff", href: "/dashboard/directory", icon: Users, permission: "view:directory" },
  { label: "Resources", href: "/dashboard/resources", icon: Library, permission: "view:resources" },
  { label: "Standing", href: "/dashboard/standing", icon: Award, permission: "view:standing" },
  { label: "Me", href: "/dashboard/profile", icon: UserCircle, permission: "view:profile" },
];

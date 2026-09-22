"use client";

import { usePathname } from "next/navigation";
import { Bell, ChevronDown, LogOut, Menu, Monitor, Moon, Search, Settings, Sun, UserCircle } from "lucide-react";
import { findNavItem } from "@/config/navigation";
import { IS_DEMO } from "@/config/app.config";
import { ROLE_META } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { useNotifications } from "@/providers/notifications-provider";
import { useTheme, useT, type ThemeMode } from "@/providers/theme-provider";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Dropdown, DropdownItem, DropdownLabel, DropdownSeparator } from "@/components/ui/dropdown";
import { Kbd } from "@/components/ui/controls";
import { Logo } from "@/components/domain/logo";
import { NotificationPanel } from "./notification-panel";
import { RoleIcon } from "@/components/domain/badges";
import { ShellLink } from "./shell-link";

const THEME_ICONS: Record<ThemeMode, typeof Sun> = { dark: Moon, light: Sun, system: Monitor };
const THEME_NEXT: Record<ThemeMode, ThemeMode> = { dark: "light", light: "system", system: "dark" };

export function TopBar({ onOpenMenu, onOpenSearch, onLogout }: { onOpenMenu(): void; onOpenSearch(): void; onLogout(): void }) {
  const pathname = usePathname();
  const { user } = useAuth();
  const { unreadCount } = useNotifications();
  const { theme, setTheme } = useTheme();
  const t = useT();
  const current = findNavItem(pathname);
  const ThemeIcon = THEME_ICONS[theme];
  if (!user) return null;

  return (
    // The header sits above the scroll region (the shell scrolls <main>, not the
    // window), so it always spans the full width up to the viewport edge and can
    // never be notched by the page scrollbar.
    <header className="relative z-30 shrink-0 border-b border-border glass">
      <div className="mx-auto flex h-16 max-w-[1600px] items-center gap-2 px-4 sm:px-6 lg:px-8">
        <button type="button" onClick={onOpenMenu} className="-ml-2 rounded-xl p-2 text-muted transition hover:bg-surface-2 hover:text-fg lg:hidden" aria-label={t("top.openMenu")}>
          <Menu className="h-5 w-5" />
        </button>
        <ShellLink href="/dashboard" className="mr-1 lg:hidden" aria-label={t("nav.home")}>
          <Logo size={32} />
        </ShellLink>

        <div className="hidden min-w-0 items-center gap-2 lg:flex">
          <h1 className="truncate font-display text-[15px] font-semibold text-fg">{current?.label ?? "Pride Haven"}</h1>
          {current?.description && <span className="hidden truncate text-sm text-subtle xl:inline">· {current.description}</span>}
        </div>

        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={onOpenSearch}
            className="hidden h-10 w-64 items-center gap-2 rounded-xl border border-border bg-surface-2/60 px-3 text-sm text-subtle transition hover:border-border-strong hover:text-muted md:flex xl:w-80"
            aria-label={t("top.openSearch")}
          >
            <Search className="h-4 w-4" />
            <span className="flex-1 truncate text-left">Search the portal</span>
            <Kbd>⌘K</Kbd>
          </button>
          <button type="button" onClick={onOpenSearch} className="rounded-xl p-2.5 text-muted transition hover:bg-surface-2 hover:text-fg md:hidden" aria-label={t("top.search")}>
            <Search className="h-5 w-5" />
          </button>

          <button type="button" onClick={() => setTheme(THEME_NEXT[theme])} className="hidden rounded-xl p-2.5 text-muted transition hover:bg-surface-2 hover:text-fg sm:inline-flex" aria-label={`${t("top.theme")}`} title={`${t("top.theme")}`}>
            <ThemeIcon className="h-5 w-5" />
          </button>

          <Dropdown
            width={400}
            trigger={({ open }) => (
              <button type="button" className={cn("relative inline-flex rounded-xl p-2.5 text-muted transition hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60", open && "bg-surface-2 text-fg")} aria-haspopup="menu" aria-expanded={open} aria-label={`${t("top.notifications")}${unreadCount ? `, ${unreadCount}` : ""}`}>
                <Bell className="h-5 w-5" />
                {unreadCount > 0 && <span className="absolute right-1.5 top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-brand px-1 text-[10px] font-bold text-white ring-2 ring-surface">{unreadCount > 9 ? "9+" : unreadCount}</span>}
              </button>
            )}
          >
            <NotificationPanel />
          </Dropdown>

          <Dropdown
            trigger={({ open }) => (
              <button type="button" className={cn("inline-flex items-center gap-2 rounded-xl p-1.5 transition hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60", open && "bg-surface-2")} aria-haspopup="menu" aria-expanded={open} aria-label={t("top.accountMenu")}>
                <Avatar name={user.displayName} src={user.avatar} size="sm" status={user.status} rank={user.role} />
                <span className="hidden text-left leading-tight xl:block">
                  <span className="block max-w-[140px] truncate text-sm font-semibold text-fg">{user.displayName}</span>
                  <span className="block text-[11px] text-muted">{ROLE_META[user.role].label}</span>
                </span>
                <ChevronDown className="hidden h-4 w-4 text-subtle xl:block" />
              </button>
            )}
          >
            <div className="flex items-center gap-3 px-3 py-2.5">
              <Avatar name={user.displayName} src={user.avatar} size="md" rank={user.role} />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-fg">{user.displayName}</p>
                <p className="flex items-center gap-1.5 truncate text-xs text-muted"><RoleIcon role={user.role} className="h-3.5 w-3.5 shrink-0" style={{ color: ROLE_META[user.role].hex }} /><span className="truncate">{ROLE_META[user.role].label} · {user.modId}</span></p>
              </div>
            </div>
            {IS_DEMO && <div className="px-3 pb-1"><Badge tone="accent" size="sm">Demo mode</Badge></div>}
            <DropdownSeparator />
            <DropdownItem icon={UserCircle} href="/dashboard/profile">My profile</DropdownItem>
            <DropdownItem icon={Settings} href="/dashboard/settings">Settings</DropdownItem>
            <DropdownLabel>Theme</DropdownLabel>
            {(["dark", "light", "system"] as ThemeMode[]).map((t) => (
              <DropdownItem key={t} icon={THEME_ICONS[t]} active={theme === t} onSelect={() => setTheme(t)}>
                {t[0]!.toUpperCase() + t.slice(1)}
              </DropdownItem>
            ))}
            <DropdownSeparator />
            <DropdownItem icon={LogOut} danger onSelect={onLogout}>{t("nav.logout")}</DropdownItem>
          </Dropdown>
        </div>
      </div>
    </header>
  );
}

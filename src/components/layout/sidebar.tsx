"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, PanelLeftClose, PanelLeftOpen, Settings, X } from "lucide-react";
import { NAV_GROUPS } from "@/config/navigation";
import { ROLE_META } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { useT } from "@/providers/theme-provider";
import { Avatar } from "@/components/ui/avatar";
import { Logo, Wordmark } from "@/components/domain/logo";
import { RoleIcon } from "@/components/domain/badges";

/** `/dashboard` only matches exactly, so it isn't highlighted alongside every sub-page. */
export function isActivePath(pathname: string, href: string) {
  if (href === "/dashboard") return pathname === "/dashboard";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export type SidebarOrientation = "left" | "right" | "top" | "bottom";

export function Sidebar({ collapsed, onToggleCollapsed, mobileOpen, onCloseMobile, onLogout, orientation = "left" }: { collapsed: boolean; onToggleCollapsed(): void; mobileOpen: boolean; onCloseMobile(): void; onLogout(): void; orientation?: SidebarOrientation }) {
  const pathname = usePathname();
  const { user, can } = useAuth();
  const t = useT();
  if (!user) return null;

  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => can(i.permission)) })).filter((g) => g.items.length > 0);
  const flat = groups.flatMap((g) => g.items);

  /* Horizontal rail for the "top" and "bottom" orientations (desktop). */
  if (orientation === "top" || orientation === "bottom") {
    return (
      <nav aria-label="Primary" className={cn("z-30 hidden w-full items-center gap-1 border-border bg-surface/70 px-3 backdrop-blur-xl lg:flex", orientation === "top" ? "border-b" : "border-t", "h-14 overflow-x-auto")}>
        <Link href="/dashboard" className="mr-2 shrink-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60" aria-label="Pride Haven Staff Portal home">
          <Wordmark />
        </Link>
        {flat.map((item) => {
          const active = isActivePath(pathname, item.href);
          const Icon = item.icon;
          return (
            <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} title={t(item.i18n ?? item.label)}
              className={cn("flex h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
                active ? "bg-accent/12 text-fg" : "text-muted hover:bg-surface-2 hover:text-fg")}>
              <Icon className={cn("h-[18px] w-[18px] shrink-0", active ? "text-accent" : "text-subtle")} />
              <span className="whitespace-nowrap">{t(item.i18n ?? item.label)}</span>
            </Link>
          );
        })}
        <div className="ml-auto flex shrink-0 items-center gap-1 pl-3">
          <Link href="/dashboard/settings" className="rounded-lg p-2 text-subtle transition hover:bg-surface-2 hover:text-fg" aria-label="Settings" title="Settings"><Settings className="h-4 w-4" /></Link>
          <button type="button" onClick={onLogout} className="rounded-lg p-2 text-subtle transition hover:bg-danger/10 hover:text-danger" aria-label="Log out" title="Log out"><LogOut className="h-4 w-4" /></button>
        </div>
      </nav>
    );
  }

  const nav = (compact: boolean) => (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Primary">
      {groups.map((group, gi) => (
        <div key={group.label ?? `g${gi}`}>
          {group.label && !compact && <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-subtle">{group.label}</p>}
          {group.label && compact && <div className="mx-auto mb-2 h-px w-6 bg-border-strong" />}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = isActivePath(pathname, item.href);
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onCloseMobile}
                    aria-current={active ? "page" : undefined}
                    title={compact ? t(item.i18n ?? item.label) : undefined}
                    className={cn(
                      "group relative flex items-center gap-3 rounded-xl text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
                      compact ? "h-10 justify-center" : "h-10 px-3",
                      active ? "bg-accent/12 text-fg" : "text-muted hover:bg-surface-2 hover:text-fg",
                    )}
                  >
                    {active && <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-brand" aria-hidden />}
                    <Icon className={cn("h-[18px] w-[18px] shrink-0 transition-colors", active ? "text-accent" : "text-subtle group-hover:text-fg")} />
                    {!compact && <span className="truncate">{t(item.i18n ?? item.label)}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const footer = (compact: boolean) => (
    <div className="border-t border-border p-3">
      <div className={cn("flex items-center gap-3 rounded-xl p-2", compact && "justify-center")}>
        <Link href="/dashboard/profile" onClick={onCloseMobile} className="shrink-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60" aria-label="My profile">
          <Avatar name={user.displayName} src={user.avatar} size="sm" status={user.status} rank={user.role} />
        </Link>
        {!compact && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-fg">{user.displayName}</p>
            <p className="flex items-center gap-1.5 truncate text-xs text-muted"><RoleIcon role={user.role} className="h-3.5 w-3.5 shrink-0" style={{ color: ROLE_META[user.role].hex }} /><span className="truncate">{ROLE_META[user.role].label}</span></p>
          </div>
        )}
        {!compact && (
          <div className="flex shrink-0 items-center">
            <Link href="/dashboard/settings" onClick={onCloseMobile} className="rounded-lg p-2 text-subtle transition hover:bg-surface-2 hover:text-fg" aria-label="Settings" title="Settings">
              <Settings className="h-4 w-4" />
            </Link>
            <button type="button" onClick={onLogout} className="rounded-lg p-2 text-subtle transition hover:bg-danger/10 hover:text-danger" aria-label="Log out" title="Log out">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
      {compact && (
        <div className="mt-1 flex flex-col items-center gap-1">
          <Link href="/dashboard/settings" className="rounded-lg p-2 text-subtle transition hover:bg-surface-2 hover:text-fg" aria-label="Settings" title="Settings"><Settings className="h-4 w-4" /></Link>
          <button type="button" onClick={onLogout} className="rounded-lg p-2 text-subtle transition hover:bg-danger/10 hover:text-danger" aria-label="Log out" title="Log out"><LogOut className="h-4 w-4" /></button>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop / tablet sidebar */}
      <aside className={cn("fixed inset-y-0 z-40 hidden flex-col bg-surface/70 backdrop-blur-xl transition-[width] duration-300 lg:flex", orientation === "right" ? "right-0 border-l border-border" : "left-0 border-r border-border", collapsed ? "w-[76px]" : "w-[272px]")}>
        <div className={cn("flex h-16 items-center border-b border-border", collapsed ? "justify-center px-2" : "justify-between px-4")}>
          <Link href="/dashboard" className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60" aria-label="Pride Haven Staff Portal home">
            {collapsed ? <Logo size={34} /> : <Wordmark />}
          </Link>
          {!collapsed && (
            <button type="button" onClick={onToggleCollapsed} className="rounded-lg p-2 text-subtle transition hover:bg-surface-2 hover:text-fg" aria-label="Collapse sidebar">
              <PanelLeftClose className="h-4.5 w-4.5" />
            </button>
          )}
        </div>
        {collapsed && (
          <button type="button" onClick={onToggleCollapsed} className="mx-auto mt-2 rounded-lg p-2 text-subtle transition hover:bg-surface-2 hover:text-fg" aria-label="Expand sidebar">
            <PanelLeftOpen className="h-4.5 w-4.5" />
          </button>
        )}
        {nav(collapsed)}
        {footer(collapsed)}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div className="absolute inset-0 animate-fade-in bg-black/55 backdrop-blur-sm" onClick={onCloseMobile} aria-hidden />
          <aside className="absolute inset-y-0 left-0 flex w-[min(86vw,320px)] animate-slide-in-left flex-col border-r border-border bg-surface shadow-pop">
            <div className="flex h-16 items-center justify-between border-b border-border px-4">
              <Wordmark />
              <button type="button" onClick={onCloseMobile} className="rounded-lg p-2 text-subtle transition hover:bg-surface-2 hover:text-fg" aria-label="Close menu">
                <X className="h-5 w-5" />
              </button>
            </div>
            {nav(false)}
            {footer(false)}
          </aside>
        </div>
      )}
    </>
  );
}

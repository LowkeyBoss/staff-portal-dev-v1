"use client";

import { usePathname } from "next/navigation";
import { LogOut, PanelLeftClose, PanelLeftOpen, Settings } from "lucide-react";
import { NAV_GROUPS } from "@/config/navigation";
import { ROLE_META } from "@/lib/permissions";
import { sidebarFooterRoleLabel } from "@/lib/sidebar-role-label";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { useT } from "@/providers/theme-provider";
import { Avatar } from "@/components/ui/avatar";
import { Logo, Wordmark } from "@/components/domain/logo";
import { Modal } from "@/components/ui/modal";
import { useMediaQuery } from "@/hooks/use-misc";
import { RoleIcon } from "@/components/domain/badges";
import { ShellLink } from "./shell-link";

/** `/dashboard` only matches exactly, so it isn't highlighted alongside every sub-page. */
export function isActivePath(pathname: string, href: string) {
  if (href === "/dashboard") return pathname === "/dashboard";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export type SidebarOrientation = "left" | "right";

/**
 * One layout container for every icon slot in the sidebar.
 *
 * Collapsed, the rail is a fixed 40px square centred in the 76px column, so the
 * nav icons, the category separators, the collapse/expand control, the footer
 * controls and the profile avatar all resolve to the same horizontal centre
 * line without any per-icon nudges. Expanded, the same square becomes the
 * leading slot of a row, which keeps every icon on a single left edge that also
 * lines up with the brand mark in the header.
 */
const RAIL = "grid h-10 w-10 shrink-0 place-items-center";
/** Horizontal padding that keeps the rail centred at both widths. */
const RAIL_PAD = (compact: boolean) => (compact ? "px-[18px]" : "px-3");

export function Sidebar({ collapsed, onToggleCollapsed, mobileOpen, onCloseMobile, onLogout, orientation = "left" }: { collapsed: boolean; onToggleCollapsed(): void; mobileOpen: boolean; onCloseMobile(): void; onLogout(): void; orientation?: SidebarOrientation }) {
  const pathname = usePathname();
  const { user, can } = useAuth();
  const t = useT();
  const isMobile = useMediaQuery("(max-width: 1023px)");
  if (!user) return null;

  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => can(i.permission)) })).filter((g) => g.items.length > 0);

  const nav = (compact: boolean) => (
    <nav className={cn("flex-1 space-y-5 overflow-y-auto overscroll-contain py-4 [transform:translateZ(0)] [backface-visibility:hidden] isolate", RAIL_PAD(compact))} aria-label="Primary" style={{ WebkitTransform: "translateZ(0)" }}>
      {groups.map((group, gi) => (
        <div key={group.label ?? `g${gi}`} className="relative isolate [transform:translateZ(0)]">
          {group.label && !compact && <p className="relative isolate mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-subtle [transform:translateZ(0)] [backface-visibility:hidden] [-webkit-font-smoothing:antialiased]" style={{ WebkitTransform: "translateZ(0)", backfaceVisibility: "hidden" as const }}>{group.label}</p>}
          {/* Collapsed: the separator spans the rail so it is centred on the
              same axis as the icons it divides. */}
          {group.label && compact && <div className="mb-2 h-px w-10 bg-border-strong" aria-hidden />}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = isActivePath(pathname, item.href);
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <ShellLink
                    href={item.href}
                    onClick={onCloseMobile}
                    aria-current={active ? "page" : undefined}
                    title={compact ? t(item.i18n ?? item.label) : undefined}
                    className={cn(
                      "group relative flex h-10 items-center rounded-xl text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
                      compact ? "w-10" : "gap-1 pr-3",
                      active ? "bg-accent/12 text-fg" : "text-muted hover:bg-surface-2 hover:text-fg",
                    )}
                  >
                    {active && <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-brand" aria-hidden />}
                    <span className={RAIL} aria-hidden>
                      <Icon className={cn("h-[18px] w-[18px] transition-colors", active ? "text-accent" : "text-subtle group-hover:text-fg")} />
                    </span>
                    {!compact && <span className="truncate">{t(item.i18n ?? item.label)}</span>}
                  </ShellLink>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const footer = (compact: boolean) => (
    <div className={cn("border-t border-border py-3", RAIL_PAD(compact))}>
      <div className={cn("flex items-center rounded-xl", compact ? "w-10" : "gap-1")}>
        <ShellLink href="/dashboard/profile" onClick={onCloseMobile} className={cn(RAIL, "rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60")} aria-label="My profile">
          <Avatar name={user.displayName} src={user.avatar} size="sm" status={user.status} rank={user.role} />
        </ShellLink>
        {!compact && (
          <div className="min-w-0 flex-1 pl-1">
            <p className="truncate text-sm font-semibold text-fg">{user.displayName}</p>
            <p className="flex items-center gap-1.5 truncate text-xs text-muted"><RoleIcon role={user.role} className="h-3.5 w-3.5 shrink-0" style={{ color: ROLE_META[user.role].hex }} /><span className="truncate">{sidebarFooterRoleLabel(user.role, ROLE_META[user.role].label)}</span></p>
          </div>
        )}
        {!compact && (
          <div className="flex shrink-0 items-center">
            <ShellLink href="/dashboard/settings" onClick={onCloseMobile} className={cn(RAIL, "rounded-lg text-subtle transition hover:bg-surface-2 hover:text-fg")} aria-label="Settings" title="Settings">
              <Settings className="h-4 w-4" />
            </ShellLink>
            <button type="button" onClick={onLogout} className={cn(RAIL, "rounded-lg text-subtle transition hover:bg-danger/10 hover:text-danger")} aria-label="Log out" title="Log out">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
      {compact && (
        <div className="mt-1 flex flex-col gap-1">
          <ShellLink href="/dashboard/settings" className={cn(RAIL, "rounded-lg text-subtle transition hover:bg-surface-2 hover:text-fg")} aria-label="Settings" title="Settings"><Settings className="h-4 w-4" /></ShellLink>
          <button type="button" onClick={onLogout} className={cn(RAIL, "rounded-lg text-subtle transition hover:bg-danger/10 hover:text-danger")} aria-label="Log out" title="Log out"><LogOut className="h-4 w-4" /></button>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop / tablet sidebar
          Scroll stability: isolate + translateZ(0) prevents category labels from jittering
          when the backdrop-blur container and its overflow-y-auto child composite.
          The nav itself is also promoted to its own layer and overscroll-contained. */}
      <aside className={cn("fixed inset-y-0 z-40 hidden flex-col bg-surface/70 backdrop-blur-xl transition-[width] duration-300 lg:flex isolate [transform:translateZ(0)]", orientation === "right" ? "right-0 border-l border-border" : "left-0 border-r border-border", collapsed ? "w-[76px]" : "w-[272px]")}>
        {/* Header shares the nav's rail padding, so the brand mark sits on the
            same left edge (expanded) / centre line (collapsed) as every icon. */}
        <div className={cn("flex h-16 items-center border-b border-border", collapsed ? "justify-center" : "justify-between", RAIL_PAD(collapsed))}>
          <ShellLink href="/dashboard" className={cn("rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60", collapsed && RAIL)} aria-label="Pride Haven Staff Portal home">
            {collapsed ? <Logo size={32} /> : <Wordmark />}
          </ShellLink>
          {!collapsed && (
            <button type="button" onClick={onToggleCollapsed} className={cn(RAIL, "-mr-1 rounded-lg text-subtle transition hover:bg-surface-2 hover:text-fg")} aria-label="Collapse sidebar">
              <PanelLeftClose className="h-4.5 w-4.5" />
            </button>
          )}
        </div>
        {collapsed && (
          <div className={cn("mt-2", RAIL_PAD(true))}>
            <button type="button" onClick={onToggleCollapsed} className={cn(RAIL, "rounded-lg text-subtle transition hover:bg-surface-2 hover:text-fg")} aria-label="Expand sidebar">
              <PanelLeftOpen className="h-4.5 w-4.5" />
            </button>
          </div>
        )}
        {nav(collapsed)}
        {footer(collapsed)}
      </aside>

      {/* Navigation uses the same managed dialog layer as search, forms and confirmations. */}
      <Modal open={mobileOpen && isMobile} onClose={onCloseMobile} placement="drawer-left" ariaLabel="Navigation menu"
        title={<ShellLink href="/dashboard" className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60" onClick={onCloseMobile} aria-label="Pride Haven Staff Portal home"><Wordmark /></ShellLink>}
        bodyClassName="!flex !flex-col !p-0">
        {nav(false)}
        {footer(false)}
      </Modal>
    </>
  );
}

"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { ShellLink } from "@/components/layout/shell-link";
import { FloatingPanel, useDismiss } from "./popover";

const Ctx = createContext<{ close(): void } | null>(null);

/**
 * Portal-rendered menu — never clipped by scrolling/overflow containers (e.g. data tables).
 * Dismissal understands the portal, so clicks inside the menu always register.
 */
export function Dropdown({
  trigger,
  children,
  width = 236,
  className,
  menuClassName,
  draggable,
  title,
  fit = false,
  static: isStatic = false,
}: {
  trigger: (props: { open: boolean }) => ReactNode;
  children: ReactNode;
  align?: "left" | "right";
  width?: number;
  className?: string;
  /** Classes for the menu content wrapper (e.g. responsive grid layouts). */
  menuClassName?: string;
  draggable?: boolean;
  title?: string;
  /** Open at full content size: no max-height cap, no internal scrollbar. */
  fit?: boolean;
  /** Don't re-track the panel while the page scrolls (it stays where it opened). */
  static?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss([anchor, panel], close, open);

  return (
    <div ref={anchor} className={cn("relative inline-block", className)}>
      <div onClick={() => setOpen((o) => !o)} className="inline-flex">
        {trigger({ open })}
      </div>
      <FloatingPanel open={open} anchor={anchor} panelRef={panel} width={width} draggable={draggable} onClose={close} title={title} fit={fit} static={isStatic}>
        <Ctx.Provider value={{ close }}>
          <div role="menu" className={cn("overscroll-contain p-1.5", !fit && "max-h-[min(60vh,420px)] overflow-y-auto", menuClassName)}>
            {children}
          </div>
        </Ctx.Provider>
      </FloatingPanel>
    </div>
  );
}

export function DropdownItem({ icon: Icon, children, onSelect, href, danger, disabled, active, trailing, keepOpen }: { icon?: LucideIcon; children: ReactNode; onSelect?(): void; href?: string; danger?: boolean; disabled?: boolean; active?: boolean; trailing?: ReactNode; keepOpen?: boolean }) {
  const ctx = useContext(Ctx);
  const cls = cn(
    "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
    disabled ? "cursor-not-allowed opacity-45" : danger ? "text-danger hover:bg-danger/10" : "text-fg hover:bg-surface-2",
    active && "bg-accent/10 text-accent",
  );
  const content = (
    <>
      {Icon && <Icon className="h-4 w-4 shrink-0 opacity-80" />}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {trailing}
    </>
  );
  if (href && !disabled) {
    return (
      <ShellLink role="menuitem" href={href} className={cls} onClick={() => ctx?.close()}>
        {content}
      </ShellLink>
    );
  }
  return (
    <button
      role="menuitem"
      type="button"
      disabled={disabled}
      className={cls}
      onClick={() => {
        if (disabled) return;
        onSelect?.();
        if (!keepOpen) ctx?.close();
      }}
    >
      {content}
    </button>
  );
}

export function DropdownLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-subtle", className)}>{children}</p>;
}
export function DropdownSeparator({ className }: { className?: string }) {
  return <div className={cn("my-1.5 h-px bg-border", className)} role="separator" />;
}
export function DropdownHeader({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("px-3 pb-1.5 pt-2", className)}>{children}</div>;
}

"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import type { IconName } from "@/config/icons";
import { cn } from "@/lib/utils";
import { MetaIcon } from "./icon";
import { FloatingPanel } from "./popover";
import { inputClasses } from "./form";
import { moveFocusFromOverlayTrigger } from "./overlay-manager";

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  icon?: IconName;
  iconSrc?: string | null;
  /** Custom leading node in place of `icon` (e.g. a live value preview). */
  preview?: ReactNode;
  color?: string;
  description?: string;
  group?: string;
  disabled?: boolean;
  /** Extra text the search box matches but never renders (e.g. an IANA id). */
  keywords?: string;
}

interface SelectMenuProps<T extends string> {
  value: T;
  onChange(value: T): void;
  options: SelectOption<T>[];
  placeholder?: string;
  ariaLabel: string;
  className?: string;
  buttonClassName?: string;
  size?: "sm" | "md";
  disabled?: boolean;
  id?: string;
  /** Show a search box when there are many options (defaults to 8+). */
  searchable?: boolean;
  /** Placeholder for the in-menu search box. Defaults to "Search…". */
  searchPlaceholder?: string;
}

/** Accessible listbox rendered in a portal — never clipped, never extends the page. */
export function SelectMenu<T extends string>({ value, onChange, options, placeholder = "Select…", ariaLabel, className, buttonClassName, size = "md", disabled, id, searchable, searchPlaceholder = "Search…" }: SelectMenuProps<T>) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [filter, setFilter] = useState("");
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    setFilter("");
  }, []);
  const restoreTriggerFocus = useCallback(() => {
    requestAnimationFrame(() => anchor.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true }));
  }, []);
  const selected = options.find((o) => o.value === value);
  const showSearch = searchable ?? options.length >= 8;
  const q = filter.trim().toLowerCase();
  const visible = options.filter((o) => !o.disabled && (!q || `${o.label} ${o.description ?? ""} ${o.group ?? ""} ${o.keywords ?? ""}`.toLowerCase().includes(q)));

  const openMenu = useCallback(() => {
    const selectedIndex = visible.findIndex((option) => option.value === value);
    setHighlight(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  }, [visible, value]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => (showSearch ? searchRef.current?.focus() : listRef.current?.focus()), 20);
    return () => clearTimeout(t);
  }, [open, showSearch]);

  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [open, highlight]);

  const commit = useCallback(
    (i: number) => {
      const opt = visible[i];
      if (!opt) return;
      onChange(opt.value);
      close();
      anchor.current?.querySelector("button")?.focus();
    },
    [visible, onChange, close],
  );

  const onNavKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight((h) => (visible.length ? (h + 1) % visible.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => (visible.length ? (h - 1 + visible.length) % visible.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      commit(highlight);
    } else if (e.key === "Home") {
      e.preventDefault();
      setHighlight(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setHighlight(visible.length - 1);
    } else if (e.key === "Tab") {
      e.preventDefault();
      moveFocusFromOverlayTrigger(anchor.current, panel.current, e.shiftKey);
      close();
    }
  };

  const h = size === "sm" ? "h-9 text-[13px]" : "h-10 text-sm";

  return (
    <div ref={anchor} className={cn("relative w-full min-w-0", className)}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={(e) => {
          if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
            e.preventDefault();
            openMenu();
          }
        }}
        className={inputClasses(false, cn("flex w-full items-center gap-2 pr-9 text-left disabled:opacity-50", h, open && "border-accent/60 ring-2 ring-accent/20", buttonClassName))}
      >
        {selected?.color && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: selected.color }} aria-hidden />}
        {selected?.preview ?? (selected?.icon && <MetaIcon name={selected.icon} src={selected.iconSrc} className="h-4 w-4 shrink-0 text-accent" />)}
        <span className={cn("min-w-0 flex-1 truncate", !selected && "text-subtle")}>{selected?.label ?? placeholder}</span>
        <ChevronDown className={cn("pointer-events-none absolute right-3 h-4 w-4 text-subtle transition-transform", open && "rotate-180")} />
      </button>

      <FloatingPanel open={open} anchor={anchor} panelRef={panel} matchAnchorWidth onClose={close} onEscape={() => { close(); restoreTriggerFocus(); }}>
        {showSearch && (
          <div className="sticky top-0 border-b border-border bg-surface p-1.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle" />
              <input
                ref={searchRef}
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setHighlight(0);
                }}
                onKeyDown={onNavKey}
                placeholder={searchPlaceholder}
                aria-label={`Search ${ariaLabel}`}
                type="search"
                className="h-8 w-full rounded-lg border border-border bg-surface-2 pl-8 pr-2 text-[13px] text-fg placeholder:text-subtle focus:border-accent/60 focus:outline-none"
              />
            </div>
          </div>
        )}
        <div ref={listRef} role="listbox" aria-label={ariaLabel} tabIndex={-1} onKeyDown={onNavKey} className="p-1.5 outline-none">
          {visible.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted">No matches</p>}
          {visible.map((o, i) => {
            const previousGroup = lastVisibleGroup(visible, i);
            const groupHeader = o.group && o.group !== previousGroup ? o.group : null;
            const active = i === highlight;
            const isSelected = o.value === value;
            return (
              <div key={o.value}>
                {groupHeader && <p className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-subtle">{groupHeader}</p>}
                <button
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-active={active}
                  onMouseEnter={() => setHighlight(i)}
                  onClick={() => commit(i)}
                  className={cn("flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition", active && "bg-surface-2", isSelected ? "text-fg" : "text-muted")}
                >
                  {o.color && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: o.color }} aria-hidden />}
                  {o.preview ?? (o.icon && <MetaIcon name={o.icon} src={o.iconSrc} className={cn("h-4 w-4 shrink-0", isSelected ? "text-accent" : "text-subtle")} />)}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{o.label}</span>
                    {o.description && <span className="block truncate text-xs text-subtle">{o.description}</span>}
                  </span>
                  {isSelected && <Check className="h-4 w-4 shrink-0 text-accent" />}
                </button>
              </div>
            );
          })}
        </div>
      </FloatingPanel>
    </div>
  );
}

function lastVisibleGroup<T extends string>(options: SelectOption<T>[], index: number): string | undefined {
  for (let cursor = index - 1; cursor >= 0; cursor--) {
    const group = options[cursor]?.group;
    if (group) return group;
  }
  return undefined;
}

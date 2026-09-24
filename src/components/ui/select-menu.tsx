"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import type { IconName } from "@/config/icons";
import { cn } from "@/lib/utils";
import { inputClasses } from "./form";
import { MetaIcon } from "./icon";
import { FloatingPanel } from "./popover";
import { moveFocusFromOverlayTrigger } from "./overlay-manager";
import { MENU_CONTENT_CLASS, MENU_GROUP_CLASS, MENU_OPTION_CLASS, MENU_SEARCH_CLASS } from "./menu-styles";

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
  invalid?: boolean;
  id?: string;
  /** Show a search box when there are many options (defaults to 8+). */
  searchable?: boolean;
  /** Placeholder for the in-menu search box. Defaults to "Search…". */
  searchPlaceholder?: string;
}

/** Accessible listbox rendered in a portal — never clipped, never extends the page. */
export function SelectMenu<T extends string>({ value, onChange, options, placeholder = "Select…", ariaLabel, className, buttonClassName, size = "md", disabled, invalid, id, searchable, searchPlaceholder = "Search…" }: SelectMenuProps<T>) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [filter, setFilter] = useState("");
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const generatedId = useId();
  const listboxId = `${id ?? generatedId}-listbox`;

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
  const activeOptionId = visible[highlight] ? `${listboxId}-option-${highlight}` : undefined;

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
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={(e) => {
          if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
            e.preventDefault();
            openMenu();
          }
        }}
        aria-invalid={invalid || undefined}
        className={inputClasses(invalid, cn("flex w-full items-center gap-2 pr-9 text-left disabled:opacity-50", h, open && !invalid && "border-accent/60 ring-2 ring-accent/20", buttonClassName))}
      >
        {selected?.color && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: selected.color }} aria-hidden />}
        {selected?.preview ?? (selected?.icon && <MetaIcon name={selected.icon} src={selected.iconSrc} className="h-4 w-4 shrink-0 text-accent" />)}
        <span className={cn("min-w-0 flex-1 truncate", !selected && "text-subtle")}>{selected?.label ?? placeholder}</span>
        <ChevronDown className={cn("pointer-events-none absolute right-3 h-4 w-4 text-subtle transition-transform", open && "rotate-180")} />
      </button>

      <FloatingPanel open={open} anchor={anchor} panelRef={panel} matchAnchorWidth onClose={close} onEscape={() => { close(); restoreTriggerFocus(); }}>
        {showSearch && (
          <div className="sticky top-0 border-b border-border bg-surface p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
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
                aria-controls={listboxId}
                aria-activedescendant={activeOptionId}
                type="search"
                className={MENU_SEARCH_CLASS}
              />
            </div>
          </div>
        )}
        <div ref={listRef} id={listboxId} role="listbox" aria-label={ariaLabel} aria-activedescendant={activeOptionId} tabIndex={-1} onKeyDown={onNavKey} className={cn(MENU_CONTENT_CLASS, "outline-none")}>
          {visible.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted">No matches</p>}
          {visible.map((o, i) => {
            const previousGroup = lastVisibleGroup(visible, i);
            const groupHeader = o.group && o.group !== previousGroup ? o.group : null;
            const active = i === highlight;
            const isSelected = o.value === value;
            return (
              <div key={o.value}>
                {groupHeader && <p className={MENU_GROUP_CLASS}>{groupHeader}</p>}
                <button
                  type="button"
                  id={`${listboxId}-option-${i}`}
                  role="option"
                  aria-selected={isSelected}
                  aria-posinset={i + 1}
                  aria-setsize={visible.length}
                  tabIndex={-1}
                  data-active={active}
                  onMouseEnter={() => setHighlight(i)}
                  onClick={() => commit(i)}
                  className={cn(MENU_OPTION_CLASS, active && "bg-surface-2", isSelected ? "font-medium text-fg" : "text-muted hover:bg-surface-2")}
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

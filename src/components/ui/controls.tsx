"use client";

import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import type { ReactNode } from "react";
import type { IconName } from "@/config/icons";
import { cn } from "@/lib/utils";
import { inputClasses } from "./form";
import { MetaIcon } from "./icon";

export function SearchInput({ value, onChange, placeholder = "Search…", className, autoFocus, ariaLabel }: { value: string; onChange(v: string): void; placeholder?: string; className?: string; autoFocus?: boolean; ariaLabel?: string }) {
  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} aria-label={ariaLabel ?? placeholder} className={inputClasses(false, "h-10 pl-10 pr-9 [&::-webkit-search-cancel-button]:hidden")} />
      {value && (
        <button type="button" onClick={() => onChange("")} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-subtle transition hover:bg-surface-3 hover:text-fg">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export interface ChipOption<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
  iconSrc?: string | null;
  color?: string;
  count?: number;
}

export function FilterChips<T extends string>({ options, value, onChange, ariaLabel, className }: { options: ChipOption<T>[]; value: T; onChange(v: T): void; ariaLabel: string; className?: string }) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={cn("no-scrollbar flex gap-1.5 overflow-x-auto py-0.5", className)}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
              active ? "border-transparent bg-brand text-white shadow-glow" : "border-border bg-surface text-muted hover:border-border-strong hover:text-fg",
            )}
          >
            {o.color && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: active ? "rgba(255,255,255,0.85)" : o.color }} aria-hidden />}
            {o.icon && <MetaIcon name={o.icon} src={o.iconSrc} className="h-3.5 w-3.5 shrink-0" />}
            {o.label}
            {typeof o.count === "number" && <span className={cn("rounded-md px-1.5 text-[11px]", active ? "bg-white/20" : "bg-surface-3")}>{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function Pagination({ page, pageCount, onChange, className }: { page: number; pageCount: number; onChange(p: number): void; className?: string }) {
  if (pageCount <= 1) return null;
  const pages = Array.from({ length: pageCount }, (_, i) => i + 1).filter((p) => p === 1 || p === pageCount || Math.abs(p - page) <= 1);
  const items: Array<number | "…"> = [];
  pages.forEach((p, i) => {
    if (i > 0 && p - pages[i - 1]! > 1) items.push("…");
    items.push(p);
  });
  const btn = "grid h-9 min-w-9 place-items-center rounded-lg px-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-40";
  return (
    <nav aria-label="Pagination" className={cn("flex items-center justify-center gap-1", className)}>
      <button type="button" className={cn(btn, "text-muted hover:bg-surface-2")} onClick={() => onChange(page - 1)} disabled={page === 1} aria-label="Previous page">
        <ChevronLeft className="h-4 w-4" />
      </button>
      {items.map((it, i) =>
        it === "…" ? (
          <span key={`e${i}`} className="px-1 text-subtle">…</span>
        ) : (
          <button key={it} type="button" aria-current={it === page ? "page" : undefined} className={cn(btn, it === page ? "bg-brand text-white" : "text-muted hover:bg-surface-2")} onClick={() => onChange(it)}>
            {it}
          </button>
        ),
      )}
      <button type="button" className={cn(btn, "text-muted hover:bg-surface-2")} onClick={() => onChange(page + 1)} disabled={page === pageCount} aria-label="Next page">
        <ChevronRight className="h-4 w-4" />
      </button>
    </nav>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-md border border-border-strong bg-surface-2 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-muted">{children}</kbd>;
}

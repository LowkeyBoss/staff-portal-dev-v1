"use client";

import { useId, useRef, type KeyboardEvent } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface TabItem<T extends string = string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  count?: number;
}

export function Tabs<T extends string>({ items, value, onChange, variant = "underline", className, ariaLabel, idPrefix, panelId }: { items: TabItem<T>[]; value: T; onChange(v: T): void; variant?: "underline" | "pills"; className?: string; ariaLabel?: string; idPrefix?: string; panelId?: string }) {
  const generatedId = useId();
  const baseId = idPrefix ?? generatedId;
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  const onKeyDown = (e: KeyboardEvent, index: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    let next = index;
    if (e.key === "ArrowRight") next = (index + 1) % items.length;
    if (e.key === "ArrowLeft") next = (index - 1 + items.length) % items.length;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = items.length - 1;
    refs.current[next]?.focus();
    onChange(items[next]!.value);
  };

  return (
    <div role="tablist" aria-label={ariaLabel} className={cn("no-scrollbar flex gap-1 overflow-x-auto overflow-y-hidden overscroll-x-contain", variant === "underline" ? "border-b border-border" : "rounded-xl bg-surface-2 p-1", className)}>
      {items.map((item, i) => {
        const active = item.value === value;
        const Icon = item.icon;
        return (
          <button
            key={item.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            id={`${baseId}-tab-${item.value}`}
            role="tab"
            type="button"
            aria-controls={panelId}
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(item.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              "relative inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
              variant === "underline"
                ? cn("-mb-px border-b-2 px-3 py-2.5", active ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg")
                : cn("rounded-lg px-3 py-1.5", active ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg"),
            )}
          >
            {Icon && <Icon className="h-4 w-4" />}
            {item.label}
            {typeof item.count === "number" && <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-semibold", active ? "bg-accent/15 text-accent" : "bg-surface-3 text-subtle")}>{item.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

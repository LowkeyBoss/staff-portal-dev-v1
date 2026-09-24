import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { MetaIcon } from "./icon";
import type { IconName } from "@/config/icons";

export interface TimelineEntry {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  date: string;
  /** False for date-only events; never display an invented midnight time. */
  showTime?: boolean;
  icon?: IconName;
  /** Optional hex used to tint the marker. */
  color?: string;
  meta?: ReactNode;
}

/** Date-only milestones are stored at UTC midnight solely as a sortable date.
 * Formatting them in a negative local offset would display the PREVIOUS day. */
export function timelineYear(entry: Pick<TimelineEntry, "date" | "showTime">): number {
  const date = new Date(entry.date);
  return entry.showTime === false ? date.getUTCFullYear() : date.getFullYear();
}

export function timelineDateLabel(entry: Pick<TimelineEntry, "date" | "showTime">): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short", day: "numeric", year: "numeric",
    ...(entry.showTime === false ? { timeZone: "UTC" } : entry.showTime ? { hour: "numeric", minute: "2-digit" } : {}),
  }).format(new Date(entry.date));
}

export function Timeline({ entries, className, groupByYear }: { entries: TimelineEntry[]; className?: string; groupByYear?: boolean }) {
  return (
    <ol className={cn("relative ml-4 border-l border-border-strong", className)}>
      {entries.map((e, index) => {
        const year = timelineYear(e);
        const showYear = groupByYear && (index === 0 || year !== timelineYear(entries[index - 1]!));
        const color = e.color ?? "var(--accent)";
        return (
          <li key={e.id} className="relative pb-7 pl-7 last:pb-0">
            {showYear && <span className="absolute -left-[2.05rem] -top-1 rounded-md bg-surface-3 px-1.5 py-0.5 font-display text-[11px] font-semibold text-muted">{year}</span>}
            <span
              className={cn("absolute -left-[1.05rem] top-0 grid h-8 w-8 place-items-center rounded-full ring-4 ring-bg", showYear && "top-6")}
              style={{ background: `color-mix(in oklab, ${color} 16%, transparent)`, color, boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${color} 34%, transparent)` }}
              aria-hidden
            >
              {e.icon ? <MetaIcon name={e.icon} className="h-4 w-4" /> : <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />}
            </span>
            <div className={cn(showYear && "pt-6")}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className="text-sm font-semibold text-fg">{e.title}</p>
                <time className="text-xs text-subtle" dateTime={e.date}>
                  {timelineDateLabel(e)}
                </time>
              </div>
              {e.description && <div className="mt-1 text-sm leading-6 text-muted">{e.description}</div>}
              {e.meta && <div className="mt-2">{e.meta}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

"use client";

import { useMemo } from "react";
import { Globe } from "lucide-react";
import { TIMEZONE_OPTIONS, currentTimeInZone, timezoneOffsetLabel } from "@/lib/timezones";
import { localTime } from "@/lib/utils";
import { useMinuteClock } from "@/hooks/use-clock";
import { SelectMenu, type SelectOption } from "@/components/ui/select-menu";
import { IconText } from "@/components/ui/icon";

/**
 * Time zone picker. Every option is a real IANA identifier (validated against
 * the engine's supported list where available) — no invented zones. It is
 * searchable by city or region and shows the live GMT offset for the zone, so
 * picking a far-away zone is obvious instead of a wall of raw ids.
 */
export function TimezoneSelect({ value, onChange, disabled }: { value: string; onChange(v: string): void; disabled?: boolean }) {
  const now = useMinuteClock();

  const options = useMemo<SelectOption<string>[]>(() => {
    return TIMEZONE_OPTIONS.map((tz, i) => {
      const group = i === 0 || TIMEZONE_OPTIONS[i - 1]!.region !== tz.region ? tz.region : undefined;
      return {
        value: tz.id,
        label: tz.label,
        description: `${timezoneOffsetLabel(tz.id, now)}`,
        group,
        preview: (
          <IconText iconNode={<Globe className="h-3.5 w-3.5 text-accent" aria-hidden />} iconClassName="h-3.5 w-3.5 shrink-0 text-accent" className="gap-1.5 text-xs text-muted">
            <span className="truncate">{tz.id}</span>
            <span className="ml-auto shrink-0 tabular-nums">{currentTimeInZone(tz.id, now) ?? timezoneOffsetLabel(tz.id, now)}</span>
          </IconText>
        ),
      };
    });
  }, [now]);

  const currentOffset = timezoneOffsetLabel(value, now);
  const currentTime = currentTimeInZone(value, now) ? `It's ${localTime(value, now)} there` : "Zone unavailable in this browser";

  return (
    <div>
      <SelectMenu ariaLabel="Time zone" value={value} onChange={onChange} disabled={disabled} options={options} searchable placeholder="Search cities or regions…" />
      <p className="mt-1.5 text-xs text-subtle" aria-live="polite">
        {value ? `${value.replace(/_/g, " ")} · ${currentOffset} — ${currentTime}` : "Select a time zone"}
      </p>
    </div>
  );
}

"use client";

import { useMemo } from "react";
import { TIMEZONE_OPTIONS, currentTimeInZone, timezoneOffsetLabel } from "@/lib/timezones";
import { useMinuteClock } from "@/hooks/use-clock";
import { useTheme } from "@/providers/theme-provider";
import { SelectMenu, type SelectOption } from "@/components/ui/select-menu";

/**
 * Time zone picker.
 *
 * Every option is a real IANA identifier (validated against the engine's
 * supported list where available) — no invented zones. Each option reads as a
 * place and a time:
 *
 *     Accra
 *     9:44 AM          ← follows the account's 12h/24h preference
 *
 * The raw identifier (`Africa/Accra`) and the GMT offset are deliberately not
 * the visible text; the identifier is still searchable through the option's
 * hidden keywords, and the offset is surfaced once, under the field, for the
 * currently selected zone. Times re-render on every minute boundary.
 */
export function TimezoneSelect({ value, onChange, disabled }: { value: string; onChange(v: string): void; disabled?: boolean }) {
  const now = useMinuteClock();
  const { appearance } = useTheme();
  const format = appearance.timeFormat;

  const options = useMemo<SelectOption<string>[]>(
    () =>
      TIMEZONE_OPTIONS.map((tz, i) => {
        const group = i === 0 || TIMEZONE_OPTIONS[i - 1]!.region !== tz.region ? tz.region : undefined;
        return {
          value: tz.id,
          // Title: the human-friendly place name.
          label: tz.label,
          // Description: the actual current local time there, in the chosen format.
          description: currentTimeInZone(tz.id, now, format) ?? timezoneOffsetLabel(tz.id, now),
          group,
          keywords: tz.keywords,
        };
      }),
    [now, format],
  );

  const selectedTime = currentTimeInZone(value, now, format);

  return (
    <div>
      <SelectMenu
        ariaLabel="Time zone"
        value={value}
        onChange={onChange}
        disabled={disabled}
        options={options}
        searchable
        searchPlaceholder="Search"
        placeholder="Select a time zone"
      />
      <p className="mt-1.5 text-xs text-subtle" aria-live="polite">
        {value
          ? selectedTime
            ? `${selectedTime} in ${value.split("/").pop()?.replace(/_/g, " ")} · ${timezoneOffsetLabel(value, now)}`
            : "Zone unavailable in this browser"
          : "Select a time zone"}
      </p>
    </div>
  );
}

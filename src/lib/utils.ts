import {canonicalDate,dayKey,displayDate,type DateFormat} from './dates';
let dateFormat: DateFormat='MM-DD-YYYY';
export function setDateFormatPreference(format:DateFormat){dateFormat=format;}
export function localCalendarDate(value:string){
 const key=dayKey(value); if(!key) return new Date(value);
 const [year,month,day]=key.split('-').map(Number);const local=new Date(0);local.setFullYear(year,month-1,day);local.setHours(0,0,0,0);return local;
}
export function cn(...inputs: Array<string | number | bigint | boolean | null | undefined>): string {
  return inputs.filter((x): x is string => typeof x === "string" && x.length > 0).join(" ");
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function uid(prefix = "id"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
}

export function initials(name: string): string {
  return name
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export const AVATAR_GRADIENTS = [
  "from-violet-500 to-fuchsia-500",
  "from-sky-500 to-cyan-400",
  "from-pink-500 to-rose-400",
  "from-emerald-500 to-teal-400",
  "from-amber-500 to-orange-400",
  "from-indigo-500 to-blue-400",
  "from-fuchsia-500 to-pink-400",
  "from-teal-500 to-cyan-400",
];
export const gradientFor = (seed: string) => AVATAR_GRADIENTS[hashString(seed) % AVATAR_GRADIENTS.length]!;

/* ------------------------------------------------------------------ */
/*  Dates                                                              */
/* ------------------------------------------------------------------ */
const DAY = 86_400_000;

export type DateStyle = "short" | "medium" | "long" | "time" | "datetime" | "monthDay" | "weekday";

/** Interface preference set by the theme provider (see Appearance → Time format). */
let timeFormat: "12h" | "24h" = "12h";
export function setTimeFormatPreference(v: "12h" | "24h"): void {
  timeFormat = v;
}
const hourOpts = (): { hour: "numeric" | "2-digit"; minute: "2-digit"; hour12?: boolean } =>
  timeFormat === "24h" ? { hour: "2-digit", minute: "2-digit", hour12: false } : { hour: "numeric", minute: "2-digit" };

/** Format a time explicitly as 12h or 24h, ignoring the saved interface preference. */
export function formatClock(input: string | Date, format: "12h" | "24h"): string {
  const d = typeof input === "string" ? localCalendarDate(input) : input;
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(
    "en-US",
    format === "24h" ? { hour: "2-digit", minute: "2-digit", hour12: false } : { hour: "numeric", minute: "2-digit" },
  ).format(d);
}

export function formatDate(input: string | Date, style: DateStyle = "medium"): string {
  const d = typeof input === "string" ? localCalendarDate(input) : input;
  if (Number.isNaN(d.getTime())) return "—";
  if(typeof input==="string" && canonicalDate(input))return displayDate(input,dateFormat);
  const local = `${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}-${d.getFullYear()}`;
  if(style!=="time")return displayDate(local,dateFormat)+(style==="datetime"?" "+formatClock(d,timeFormat):"");
  const opts: Record<DateStyle, Intl.DateTimeFormatOptions> = {
    short: { month: "short", day: "numeric" },
    medium: { month: "short", day: "numeric", year: "numeric" },
    long: { month: "long", day: "numeric", year: "numeric" },
    time: { ...hourOpts() },
    datetime: { month: "short", day: "numeric", ...hourOpts() },
    monthDay: { month: "long", day: "numeric" },
    weekday: { weekday: "long", month: "long", day: "numeric" },
  };
  return new Intl.DateTimeFormat("en-US", opts[style]).format(d);
}

export function formatRelative(input: string | Date, now = new Date()): string {
  const d = typeof input === "string" ? localCalendarDate(input) : input;
  const diff = d.getTime() - now.getTime();
  const abs = Math.abs(diff);
  const future = diff > 0;
  const fmt = (n: number, unit: string) => `${future ? "in " : ""}${n} ${unit}${n === 1 ? "" : "s"}${future ? "" : " ago"}`;
  if (abs < 60_000) return "just now";
  if (abs < 3_600_000) return fmt(Math.round(abs / 60_000), "minute");
  if (abs < DAY) return fmt(Math.round(abs / 3_600_000), "hour");
  const days = Math.round(abs / DAY);
  if (days === 1) return future ? "tomorrow" : "yesterday";
  if (days < 7) return fmt(days, "day");
  if (days < 30) return fmt(Math.round(days / 7), "week");
  if (days < 365) return fmt(Math.round(days / 30), "month");
  return fmt(Math.round(days / 365), "year");
}

export function startOfDay(d: Date): Date {
  const c = new Date(d);
  c.setHours(0, 0, 0, 0);
  return c;
}
export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
export function daysBetween(from: Date, to: Date): number {
  return Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / DAY);
}
export function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * DAY);
}
export function toMonthDay(d: Date): string {
  return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Next occurrence (today counts) of an MM-DD birthday. */
export function nextBirthday(mmdd: string, from = new Date()): Date {
  const [m, d] = mmdd.split("-").map(Number);
  const today = startOfDay(from);
  let next = new Date(today.getFullYear(), (m ?? 1) - 1, d ?? 1);
  if (next < today) next = new Date(today.getFullYear() + 1, (m ?? 1) - 1, d ?? 1);
  return next;
}
export function daysUntilBirthday(mmdd: string, from = new Date()): number {
  return daysBetween(from, nextBirthday(mmdd, from));
}
export function ageTurning(birthYear: number | null, mmdd: string, from = new Date()): number | null {
  if (!birthYear) return null;
  return nextBirthday(mmdd, from).getFullYear() - birthYear;
}

/** Calendar grid (6 weeks) for a month, honouring the configured week start. */
export function monthMatrix(year: number, month: number, startsOn: "sunday" | "monday" = "sunday"): Date[][] {
  const first = new Date(year, month, 1);
  const offset = startsOn === "monday" ? (first.getDay() + 6) % 7 : first.getDay();
  const start = addDays(first, -offset);
  const weeks: Date[][] = [];
  for (let w = 0; w < 6; w++) {
    const row: Date[] = [];
    for (let i = 0; i < 7; i++) row.push(addDays(start, w * 7 + i));
    weeks.push(row);
  }
  return weeks;
}
export function startOfWeek(d: Date, startsOn: "sunday" | "monday" = "sunday"): Date {
  const s = startOfDay(d);
  const offset = startsOn === "monday" ? (s.getDay() + 6) % 7 : s.getDay();
  return addDays(s, -offset);
}

export const WEEKDAY_LABELS: Record<"sunday" | "monday", string[]> = {
  sunday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  monday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
};

export function getGreeting(date = new Date()): string {
  const h = date.getHours();
  if (h < 5) return "Good night";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

/* ------------------------------------------------------------------ */
/*  Numbers & strings                                                  */
/* ------------------------------------------------------------------ */
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
export const round1 = (n: number) => Math.round(n * 10) / 10;
export const average = (nums: number[]) => (nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0);
export const pluralize = (n: number, singular: string, plural = `${singular}s`) => `${n} ${n === 1 ? singular : plural}`;
export const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
export const formatNumber = (n: number) => new Intl.NumberFormat("en-US").format(n);
export const titleCase = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export function localTime(timezone: string, date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: timezone }).format(date);
  } catch {
    return "—";
  }
}

/** True when the engine can resolve the IANA identifier. */
export function isValidTimeZone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Converts a wall-clock time in an IANA zone ("2026-09-30", "18:30") to the
 * corresponding absolute instant. Iterates the zone's UTC offset to a fixed
 * point, which converges for all real zones. Falls back to the browser zone
 * when the identifier is missing or invalid.
 */
export function zonedTimeToUtc(date: string, time: string, timeZone?: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  if (!m) return null;
  const t = /^(\d{1,2}):(\d{2})/.exec(time.trim() || "00:00");
  const zone = timeZone && isValidTimeZone(timeZone) ? timeZone : undefined;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const hh = Math.min(23, Number(t?.[1] ?? 0));
  const mm = Math.min(59, Number(t?.[2] ?? 0));
  const wanted = Date.UTC(y, mo - 1, d, hh, mm);
  let utc = wanted;
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  for (let i = 0; i < 4; i++) {
    const parts = fmt.formatToParts(new Date(utc));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    const wall = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"));
    const diff = wall - wanted;
    if (diff === 0) return new Date(utc);
    utc -= diff;
  }
  return new Date(utc);
}

/** Formats an instant as wall-clock fields in an IANA zone (default: browser zone). */
export function formatInTimeZone(input: string | Date, timeZone: string | undefined, opts: Intl.DateTimeFormatOptions): string {
  const d = typeof input === "string" ? localCalendarDate(input) : input;
  if (Number.isNaN(d.getTime())) return "—";
  if(typeof input==="string" && canonicalDate(input))return displayDate(input,dateFormat);
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: timeZone && isValidTimeZone(timeZone) ? timeZone : undefined, ...opts }).format(d);
  } catch {
    return "—";
  }
}

/** Local YYYY-MM-DD for an instant in the given zone, for <input type="date">. */
export function dateInputValue(input: string | Date, timeZone?: string): string {
  const d = typeof input === "string" ? localCalendarDate(input) : input;
  if (Number.isNaN(d.getTime())) return "";
  if(typeof input==="string" && canonicalDate(input))return dayKey(input);
  const zone = timeZone && isValidTimeZone(timeZone) ? timeZone : undefined;
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Local HH:MM for an instant in the given zone, for <input type="time">. */
export function timeInputValue(input: string | Date, timeZone?: string): string {
  const d = typeof input === "string" ? localCalendarDate(input) : input;
  if (Number.isNaN(d.getTime())) return "";
  const zone = timeZone && isValidTimeZone(timeZone) ? timeZone : undefined;
  return new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
}

export function groupBy<T, K extends string>(items: T[], key: (item: T) => K): Record<K, T[]> {
  return items.reduce((acc, item) => {
    const k = key(item);
    (acc[k] ||= []).push(item);
    return acc;
  }, {} as Record<K, T[]>);
}

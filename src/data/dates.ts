/** Relative date helpers so the demo data always feels current. */
const DAY = 86_400_000;
const now = () => new Date();

export function iso(daysOffset: number, hour = 12, minute = 0): string {
  const d = new Date(now().getTime() + daysOffset * DAY);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}
export function yearsAgo(years: number, extraDays = 0): string {
  const d = now();
  d.setFullYear(d.getFullYear() - years);
  return new Date(d.getTime() + extraDays * DAY).toISOString();
}
export function monthsAgo(months: number, extraDays = 0): string {
  const d = now();
  d.setMonth(d.getMonth() - months);
  return new Date(d.getTime() + extraDays * DAY).toISOString();
}
/** MM-DD relative to today (for birthdays that should land near "now"). */
export function mmdd(daysOffset: number): string {
  const d = new Date(now().getTime() + daysOffset * DAY);
  return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

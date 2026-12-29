"use client";

import { useMemo, useState } from "react";
import { Cake, ChevronLeft, ChevronRight, PartyPopper } from "lucide-react";
import { ageTurning, cn, daysUntilBirthday, formatDate, isSameDay, monthMatrix, nextBirthday, pluralize, WEEKDAY_LABELS } from "@/lib/utils";
import { staffService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";
import { Card, CardHeader, PageHeader } from "@/components/ui/card";
import { FilterChips } from "@/components/ui/controls";
import { EmptyState, ErrorState, SkeletonGrid } from "@/components/ui/feedback";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { RoleBadge } from "@/components/domain/badges";
import { RequirePermission } from "@/components/domain/require-permission";
import Link from "next/link";

type Filter = "week" | "month" | "upcoming" | "all";

export default function BirthdaysPage() {
  return (
    <RequirePermission permission="view:birthdays">
      <Birthdays />
    </RequirePermission>
  );
}

function Birthdays() {
  const me = useCurrentUser();
  const { can } = useAuth();
  const [filter, setFilter] = useState<Filter>("upcoming");
  const today = useMemo(() => new Date(), []);
  const { appearance } = useTheme();
  const [cursor, setCursor] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const { data, loading, error, reload } = useAsync(() => staffService.list(), [], { key: "staff:list" });

  // Members who have not shared a birthday (empty value) are never listed.
  const visible = useMemo(() => (data ?? []).filter((s) => s.birthday && (s.birthdayVisible || s.id === me.id || can("view:sensitive_info"))), [data, me.id, can]);
  const sorted = useMemo(() => [...visible].sort((a, b) => daysUntilBirthday(a.birthday) - daysUntilBirthday(b.birthday)), [visible]);
  const list = useMemo(() => {
    return sorted.filter((s) => {
      const d = daysUntilBirthday(s.birthday);
      if (filter === "week") return d <= 7;
      if (filter === "month") return nextBirthday(s.birthday).getMonth() === today.getMonth() && nextBirthday(s.birthday).getFullYear() === today.getFullYear();
      if (filter === "upcoming") return d <= 60;
      return true;
    });
  }, [sorted, filter, today]);
  const todays = sorted.filter((s) => daysUntilBirthday(s.birthday) === 0);
  const weeks = monthMatrix(cursor.getFullYear(), cursor.getMonth(), appearance.weekStartsOn);
  const inMonth = (d: Date) => d.getMonth() === cursor.getMonth();
  const birthdaysOn = (d: Date) => visible.filter((s) => s.birthday?.slice(0,5) === `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);

  return (
    <div>
      <PageHeader eyebrow="Staff" title="Staff Birthdays" description="Celebrate the people who make Pride Haven feel like home. Birthdays are visible to the staff team only." />

      {todays.length > 0 && (
        <div className="mb-6 flex flex-col gap-4 overflow-hidden rounded-3xl border border-pink-500/30 bg-gradient-to-r from-pink-500/15 via-fuchsia-500/10 to-violet-500/15 p-5 sm:flex-row sm:items-center sm:p-6">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white/70 text-pink-500 shadow dark:bg-white/10" aria-hidden><PartyPopper className="h-7 w-7" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-pink-600 dark:text-pink-300">Today</p>
            <h2 className="mt-0.5 font-display text-xl font-semibold text-fg">
              It&apos;s {todays.map((s) => s.displayName.split(" ")[0]).join(" and ")}&#39;s birthday{todays.length > 1 ? "s" : ""}!
            </h2>
            <p className="mt-1 text-sm text-muted">Drop a message in #staff-lounge and make their day. </p>
          </div>
          <div className="flex -space-x-3">
            {todays.map((s) => <Avatar key={s.id} name={s.displayName} src={s.avatar} size="lg" ring />)}
          </div>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div>
          <FilterChips<Filter>
            className="mb-4"
            ariaLabel="Filter birthdays"
            value={filter}
            onChange={(v) => setFilter(v)}
            options={[
              { value: "week", label: "This week", count: sorted.filter((s) => daysUntilBirthday(s.birthday) <= 7).length },
              { value: "month", label: "This month", count: sorted.filter((s) => nextBirthday(s.birthday).getMonth() === today.getMonth() && nextBirthday(s.birthday).getFullYear() === today.getFullYear()).length },
              { value: "upcoming", label: "Upcoming", count: sorted.filter((s) => daysUntilBirthday(s.birthday) <= 60).length },
              { value: "all", label: "All", count: sorted.length },
            ]}
          />
          {loading ? (
            <SkeletonGrid count={6} lines={1} />
          ) : error ? (
            <ErrorState onRetry={reload} />
          ) : list.length === 0 ? (
            <EmptyState icon={Cake} title="No birthdays in this range" description="Try a wider range; there's always something to celebrate." action={<Button variant="secondary" onClick={() => setFilter("all")}>Show all</Button>} />
          ) : (
            <div className="stagger grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
              {list.map((s) => {
                const days = daysUntilBirthday(s.birthday);
                const age = ageTurning(s.birthYear, s.birthday);
                const date = nextBirthday(s.birthday);
                return (
                  <Link key={s.id} href={s.id === me.id ? "/dashboard/profile" : `/dashboard/directory/${s.id}`} className="group rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60">
                    <article className={cn("card-hover relative h-full overflow-hidden rounded-2xl border bg-surface p-5 shadow-card", days === 0 ? "border-pink-500/50 ring-1 ring-pink-500/25" : "border-border")}>
                      <div className="pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full bg-gradient-to-br from-pink-500/20 to-violet-500/20 blur-2xl" aria-hidden />
                      <div className="flex items-center gap-4">
                        <Avatar name={s.displayName} src={s.avatar} size="lg" rank={s.role} />
                        <div className="min-w-0 flex-1">
                          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-pink-600 dark:text-pink-300"><Cake className="h-3.5 w-3.5" /> {formatDate(date, "monthDay")}</p>
                          <h3 className="mt-0.5 truncate text-base font-semibold text-fg">{s.displayName}</h3>
                          <p className="text-sm text-muted">{age ? `Turning ${age}` : "Birthday"}{!s.birthdayVisible && <span className="ml-1 text-xs text-subtle">(private)</span>}</p>
                        </div>
                      </div>
                      <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
                        <RoleBadge role={s.role} size="sm" short />
                        <span className={cn("text-xs font-semibold", days === 0 ? "text-pink-600 dark:text-pink-300" : days <= 7 ? "text-accent" : "text-subtle")}>
                          {days === 0 ? "Today" : days === 1 ? "Tomorrow" : `in ${pluralize(days, "day")}`}
                        </span>
                      </div>
                    </article>
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        <Card className="h-fit xl:sticky xl:top-24">
          <CardHeader
            title={cursor.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
            action={
              <div className="flex gap-1">
                <Button size="icon-sm" variant="ghost" aria-label="Previous month" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}><ChevronLeft className="h-4 w-4" /></Button>
                <Button size="icon-sm" variant="ghost" aria-label="Next month" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}><ChevronRight className="h-4 w-4" /></Button>
              </div>
            }
          />
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase text-subtle">
            {WEEKDAY_LABELS[appearance.weekStartsOn].map((d, i) => <span key={i} className="py-1">{d[0]}</span>)}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {weeks.flat().map((d) => {
              const people = birthdaysOn(d);
              const isToday = isSameDay(d, today);
              return (
                <div key={d.toISOString()} className={cn("relative aspect-square rounded-xl p-1 text-center text-sm", inMonth(d) ? "text-fg" : "text-subtle/50", isToday && "bg-accent/12 font-semibold text-accent", people.length > 0 && inMonth(d) && "bg-pink-500/10")} title={people.map((p) => p.displayName).join(", ")}>
                  <span className="block leading-6">{d.getDate()}</span>
                  {people.length > 0 && (
                    <span className="absolute inset-x-0 bottom-1 flex justify-center -space-x-1">
                      {people.slice(0, 2).map((p) => <Avatar key={p.id} name={p.displayName} src={p.avatar} size="xs" className="[&>span]:h-4 [&>span]:w-4 [&>span]:rounded-md [&>span]:text-[8px]" />)}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          <p className="mt-4 flex items-center gap-2 text-xs text-muted"><PartyPopper className="h-3.5 w-3.5 text-pink-500" /> Days with a pink tint have a staff birthday.</p>
        </Card>
      </div>
    </div>
  );
}

"use client";

import Link from "next/link";
import { ArrowRight, Award, BookOpen, Cake, ClipboardList, GraduationCap, Inbox, Shield, Users } from "lucide-react";
import { standingMeta, standingScoreLabel } from "@/lib/permissions";
import { daysUntilBirthday, formatDate, formatRelative, getGreeting, pluralize } from "@/lib/utils";
import { LiveStaffPanel } from "@/components/dashboard/live-staff-panel";
import { IS_DEMO } from "@/config/app.config";
import { dashboardService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useCurrentUser } from "@/providers/auth-provider";
import { Card, CardHeader, StatCard } from "@/components/ui/card";
import { DemoBanner, ErrorState, SkeletonCard, SkeletonList, SkeletonStats } from "@/components/ui/feedback";
import { LinkButton } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { RadialProgress } from "@/components/ui/progress";
import { AnnouncementCard } from "@/components/domain/cards";
import { EVENT_TYPE_META } from "@/config/event-meta";
import { RequirePermission } from "@/components/domain/require-permission";
import { IconText } from "@/components/ui/icon";

export default function DashboardPage() {
  return (
    <RequirePermission permission="view:dashboard">
      <Dashboard />
    </RequirePermission>
  );
}

function Dashboard() {
  const user = useCurrentUser();
  const { get } = useStaffDirectory();
  const { data, loading, error, reload } = useAsync(() => dashboardService.getSummary(user.id), [user.id], { key: `dashboard:${user.id}`, enabled: IS_DEMO });
  const standing = standingMeta(user.standing);
  const score = user.standingScore;

  return (
    <div className="space-y-6 sm:space-y-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-muted">{formatDate(new Date(), "weekday")}</p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-fg sm:text-4xl">
            {getGreeting()}, {user.displayName.split(" ")[0]} <span className="inline-block animate-[float_6s_ease-in-out_infinite]"></span>
          </h1>
          <p className="mt-2 text-sm text-muted sm:text-[15px]">Here&apos;s what&apos;s happening across the Pride Haven staff team.</p>
        </div>
        {IS_DEMO && <DemoBanner className="sm:max-w-sm" />}
      </header>

      {!IS_DEMO ? <LiveStaffPanel key={user.id} actorId={user.id} /> : loading ? (
        <SkeletonStats />
      ) : error || !data ? (
        <ErrorState onRetry={reload} />
      ) : (
        <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <StatCard label="Staff Online" value={data.staffOnline} icon={Users} tone="success" hint={`of ${data.staffTotal} staff members`}  />
          <StatCard label="Evaluations" value={data.evaluationsPending} icon={ClipboardList} tone="accent" hint={`${data.evaluationsCompletedThisQuarter} completed this quarter`} />
          <StatCard label="Training Progress" value={`${data.trainingProgress}%`} icon={GraduationCap} tone="info" hint={data.trainingProgress >= 100 ? "All modules complete" : "Keep going; you're close"} />
          <StatCard label="Upcoming Birthdays" value={data.upcomingBirthdays} icon={Cake} tone="pink" hint={data.nextBirthday ? `${data.nextBirthday.displayName.split(" ")[0]} ${daysUntilBirthday(data.nextBirthday.birthday) === 0 ? "today " : `in ${pluralize(daysUntilBirthday(data.nextBirthday.birthday), "day")}`}` : "Next 30 days"} />
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader title="Recent Staff Activity" description="What the team has been up to" action={<LinkButton href="/dashboard/activity" size="sm" variant="ghost" rightIcon={<ArrowRight className="h-4 w-4" />}>Activity</LinkButton>} />
            {loading ? (
              <SkeletonList rows={5} />
            ) : data ? (
              <ul className="divide-y divide-border">
                {data.activity.map((a) => {
                  const actor = get(a.staffId);
                  const inner = (
                    <>
                      <Avatar name={actor?.displayName ?? "Staff"} src={actor?.avatar} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm leading-5 text-fg">{a.message}</p>
                        <p className="mt-0.5 text-xs text-subtle">{formatRelative(a.createdAt)}</p>
                      </div>
                    </>
                  );
                  return (
                    <li key={a.id}>
                      {a.href ? (
                        <Link href={a.href} className="-mx-2 flex items-start gap-3 rounded-xl px-2 py-3 transition hover:bg-surface-2">{inner}</Link>
                      ) : (
                        <div className="-mx-2 flex items-start gap-3 px-2 py-3">{inner}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : <p className="text-sm text-muted">Summary unavailable.</p>}
          </Card>

          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-fg sm:text-[17px]">Latest Announcements</h2>
              <LinkButton href="/dashboard/announcements" size="sm" variant="ghost" rightIcon={<ArrowRight className="h-4 w-4" />}>All announcements</LinkButton>
            </div>
            {loading ? (
              <div className="space-y-3"><SkeletonCard lines={2} /><SkeletonCard lines={2} /></div>
            ) : data ? (
              <div className="space-y-3">
                {data.announcements.map((a) => (
                  <AnnouncementCard key={a.id} announcement={a} author={get(a.authorId)} read={a.readBy.includes(user.id)} compact />
                ))}
              </div>
            ) : <p className="text-sm text-muted">Summary unavailable.</p>}
          </section>
        </div>

        <div className="space-y-6">
          <Card className="relative overflow-hidden">
            <div className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-brand opacity-20 blur-3xl" aria-hidden />
            <CardHeader title="Your Standing" action={<LinkButton href="/dashboard/standing" size="xs" variant="ghost" rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>Details</LinkButton>} />
            <div className="flex items-center gap-4">
              <RadialProgress value={score ?? 0} max={10} size={84} stroke={8} color={standing.hex} label={`Standing ${standing.label}`}>
                <span className="font-display text-xl font-semibold text-fg">{standingScoreLabel(score)}</span>
              </RadialProgress>
              <div className="min-w-0">
                <IconText icon={standing.icon} className="text-lg font-semibold text-fg">{standing.label}</IconText>
                <p className="mt-1 text-[13px] leading-5 text-muted">{standing.meaning}</p>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="Upcoming" description="Next few days at a glance" action={<LinkButton href="/dashboard/calendar" size="xs" variant="ghost" rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>Calendar</LinkButton>} />
            {loading ? (
              <SkeletonList rows={4} />
            ) : data ? (
              <ul className="space-y-1">
                {data.upcoming.map((e) => {
                  const meta = EVENT_TYPE_META[e.type];
                  const d = new Date(e.start);
                  return (
                    <li key={e.id} className="flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-surface-2">
                      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border bg-surface-2 text-center leading-none">
                        <span className="block text-[10px] font-semibold uppercase text-subtle">{d.toLocaleDateString("en-US", { month: "short" })}</span>
                        <span className="block font-display text-base font-semibold text-fg">{d.getDate()}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-fg">{e.title}</span>
                        <IconText icon={meta.icon} truncate className="block text-xs text-muted">{meta.label}{!e.allDay && ` · ${formatDate(e.start, "time")}`}</IconText>
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="text-sm text-muted">Summary unavailable.</p>}
          </Card>

          <Card padding="sm" className="p-4">
            <p className="mb-2 px-1 text-xs font-semibold uppercase tracking-[0.12em] text-subtle">Quick actions</p>
            <div className="grid gap-1">
              {[
                { href: "/dashboard/moderation", icon: Shield, label: "Moderation guide", text: "Punishments & procedures" },
                { href: "/dashboard/handbook", icon: BookOpen, label: "Staff handbook", text: "Policies and expectations" },
                { href: "/dashboard/requests", icon: Inbox, label: "Submit a request", text: "Leave, schedule, concerns" },
                { href: "/dashboard/standing", icon: Award, label: "Standing scale", text: "How standings work" },
              ].map((q) => (
                <Link key={q.href} href={q.href} className="flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-surface-2">
                  <span className="grid h-9 w-9 place-items-center rounded-lg bg-accent/10 text-accent"><q.icon className="h-4 w-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-fg">{q.label}</span>
                    <span className="block text-xs text-muted">{q.text}</span>
                  </span>
                  <ArrowRight className="h-4 w-4 text-subtle" />
                </Link>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

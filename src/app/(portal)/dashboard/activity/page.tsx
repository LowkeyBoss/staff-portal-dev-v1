"use client";

import { useState } from "react";
import { Activity, BarChart3, Flag, GraduationCap, ShieldCheck, Ticket, Users, Zap } from "lucide-react";
import { formatRelative } from "@/lib/utils";
import { evaluationService, staffService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { Card, CardHeader, PageHeader, StatCard } from "@/components/ui/card";
import { Tabs } from "@/components/ui/tabs";
import { BarChart, LineChart } from "@/components/ui/charts";
import { RadialProgress } from "@/components/ui/progress";
import { Avatar } from "@/components/ui/avatar";
import { ErrorState, SkeletonCard, SkeletonStats } from "@/components/ui/feedback";
import { RequirePermission } from "@/components/domain/require-permission";

type Scope = "me" | "team";
const WEEKS = ["8w", "7w", "6w", "5w", "4w", "3w", "2w", "Now"];

export default function ActivityPage() {
  return (
    <RequirePermission permission="view:activity">
      <ActivityView />
    </RequirePermission>
  );
}

function ActivityView() {
  const user = useCurrentUser();
  const { can } = useAuth();
  const [scope, setScope] = useState<Scope>("me");
  const canTeam = can("view:analytics");

  return (
    <div>
      <PageHeader eyebrow="Performance" title="Staff Activity" description="Reports, tickets, moderations and engagement over time. The same figures evaluators see." />
      {canTeam && <Tabs<Scope> variant="pills" className="mb-6 w-fit" ariaLabel="Scope" value={scope} onChange={(v) => setScope(v)} items={[{ value: "me", label: "My activity" }, { value: "team", label: "Team analytics", icon: Users }]} />}
      {scope === "me" ? <MyActivity /> : <TeamActivity />}
    </div>
  );
}

function MyActivity() {
  const user = useCurrentUser();
  const s = user.statistics;
  const { get } = useStaffDirectory();
  const { data, loading, error, reload } = useAsync(async () => {
    const [evals, feed] = await Promise.all([evaluationService.listForStaff(user.id), staffService.getActivity(8, user.id)]);
    return { evals, feed };
  }, [user.id]);
  const breakdown = [
    { label: "Warnings", value: Math.round(s.moderations * 0.52), color: "#22c55e" },
    { label: "Mutes", value: Math.round(s.moderations * 0.31), color: "#3b82f6" },
    { label: "Kicks", value: Math.round(s.moderations * 0.09), color: "#f59e0b" },
    { label: "Bans", value: Math.max(0, s.moderations - Math.round(s.moderations * 0.52) - Math.round(s.moderations * 0.31) - Math.round(s.moderations * 0.09)), color: "#ef4444" },
  ];

  return (
    <div className="space-y-6">
      <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Reports handled" value={s.reportsHandled} icon={Flag} tone="accent" hint="All time" />
        <StatCard label="Tickets handled" value={s.ticketsHandled} icon={Ticket} tone="info" hint="All time" />
        <StatCard label="Moderations" value={s.moderations} icon={ShieldCheck} tone="warning" hint="Warnings, mutes, kicks, bans" />
        <StatCard label="Activity score" value={`${s.activityScore}`} icon={Zap} tone={s.activityScore >= 80 ? "success" : "pink"} hint="out of 100 · last 7 days" delta={{ value: s.activityTrend[7]! - s.activityTrend[6]!, label: " vs last week" }} />
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Activity over time" description="Weekly activity score, last 8 weeks" icon={Activity} />
          <LineChart data={s.activityTrend} labels={WEEKS} height={240} min={0} max={100} formatValue={(v) => `${v} / 100`} />
        </Card>
        <Card>
          <CardHeader title="Moderation breakdown" icon={BarChart3} />
          <BarChart data={breakdown} horizontal />
          <div className="mt-6 grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl border border-border bg-surface-2/60 p-3"><p className="text-xs text-muted">Messages (30d)</p><p className="mt-0.5 font-display text-lg font-semibold text-fg">{s.messages30d.toLocaleString()}</p></div>
            <div className="rounded-xl border border-border bg-surface-2/60 p-3"><p className="text-xs text-muted">Voice hours (30d)</p><p className="mt-0.5 font-display text-lg font-semibold text-fg">{s.voiceHours30d}h</p></div>
          </div>
        </Card>
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="flex items-center gap-5">
          <RadialProgress value={user.trainingProgress} size={88} stroke={9} color="#22c55e"><span className="font-display text-lg font-semibold text-fg">{user.trainingProgress}%</span></RadialProgress>
          <div><p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-subtle"><GraduationCap className="h-3.5 w-3.5" /> Training</p><p className="mt-1 text-base font-semibold text-fg">Completion for your rank</p><p className="text-sm text-muted">Counts toward the Activity category in evaluations.</p></div>
        </Card>
        <Card>
          <CardHeader title="Evaluations" />
          {loading ? <SkeletonCard /> : error ? <ErrorState onRetry={reload} /> : (
            <ul className="space-y-2">
              {data!.evals.filter((e) => e.status === "completed").slice(0, 4).map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 text-sm"><span className="text-muted">{e.period}</span><span className="font-semibold tabular-nums text-fg">{e.overallScore === null ? "—" : e.overallScore.toFixed(1)}</span></li>
              ))}
              {data!.evals.length === 0 && <li className="text-sm text-muted">No evaluations yet.</li>}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Recent activity" />
          {loading ? <SkeletonCard /> : (
            <ul className="space-y-2.5">
              {(data?.feed ?? []).slice(0, 5).map((a) => (
                <li key={a.id} className="flex items-start gap-2.5 text-sm"><Avatar name={get(a.staffId)?.displayName ?? user.displayName} src={get(a.staffId)?.avatar} size="xs" /><span className="min-w-0"><span className="block leading-5 text-fg">{a.message}</span><span className="text-xs text-subtle">{formatRelative(a.createdAt)}</span></span></li>
              ))}
              {data && data.feed.length === 0 && <li className="text-sm text-muted">Nothing logged yet.</li>}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function TeamActivity() {
  const { data, loading, error, reload } = useAsync(() => staffService.getTeamAnalytics(), []);
  if (loading) return <div className="space-y-6"><SkeletonStats /><SkeletonCard lines={6} /></div>;
  if (error || !data) return <ErrorState onRetry={reload} />;
  return (
    <div className="space-y-6">
      <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Reports handled" value={data.totals.reports.toLocaleString()} icon={Flag} tone="accent" hint="Team · all time" />
        <StatCard label="Tickets handled" value={data.totals.tickets.toLocaleString()} icon={Ticket} tone="info" hint="Team · all time" />
        <StatCard label="Moderations" value={data.totals.moderations.toLocaleString()} icon={ShieldCheck} tone="warning" hint="Team · all time" />
        <StatCard label="Average standing" value={data.averageScore.toFixed(1)} icon={Zap} tone="success" hint={`${data.active} of ${data.total} active`} />
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Team activity" description="Average weekly activity score across all staff" icon={Activity} />
          <LineChart data={data.weeklyTeamActivity} labels={WEEKS} height={240} min={0} max={100} formatValue={(v) => `${v} / 100`} />
        </Card>
        <Card>
          <CardHeader title="Top report handlers" />
          <BarChart horizontal data={data.topReportHandlers.map((t) => ({ label: t.staff.displayName, value: t.value }))} />
        </Card>
      </div>
      <Card>
        <CardHeader title="Training completion by track" icon={GraduationCap} />
        <BarChart data={data.trainingByTrack.map((t) => ({ label: `${t.title.split(" ")[0]}`, value: t.completion }))} height={180} formatValue={(v) => `${v}%`} />
      </Card>
    </div>
  );
}

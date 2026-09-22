"use client";

import { useState } from "react";
import { Activity, Award, BarChart3, Download, Gauge, GraduationCap, RefreshCw, ShieldCheck, Sparkles, Users } from "lucide-react";
import { STANDING_META } from "@/lib/permissions";
import { formatNumber, formatDate } from "@/lib/utils";
import { analyticsService, evaluationService, staffService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { Card, CardHeader, PageHeader, StatCard } from "@/components/ui/card";
import { Tabs } from "@/components/ui/tabs";
import { BarChart, DonutChart, LineChart, RadarChart } from "@/components/ui/charts";
import { ProgressBar } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ErrorState, SkeletonCard, SkeletonStats } from "@/components/ui/feedback";
import { TBody, Td, Th, THead, TableShell, Tr } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import Link from "next/link";
import { Avatar } from "@/components/ui/avatar";
import { LinkButton } from "@/components/ui/button";
import { RoleBadge, StandingBadge } from "@/components/domain/badges";
import { Can, RequirePermission } from "@/components/domain/require-permission";

type Section = "overview" | "team" | "moderation" | "performance" | "engagement" | "security" | "portal";

export default function AnalyticsPage() {
  return (
    <RequirePermission permission="view:analytics">
      <Analytics />
    </RequirePermission>
  );
}

function download(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function Analytics() {
  const [section, setSection] = useState<Section>("overview");
  const toast = useToast();
  const { data, loading, error, reload } = useAsync(async () => {
    const [metrics, staff, evaluations] = await Promise.all([analyticsService.getMetrics(), staffService.list(), evaluationService.listAll()]);
    return { metrics, staff, scheduled: evaluations.filter((e) => e.status !== "completed").sort((a, b) => a.evaluationDate.localeCompare(b.evaluationDate)) };
  }, [], { key: "analytics:metrics" });

  if (loading) return <div className="space-y-6"><PageHeader eyebrow="Management" title="Analytics & Overview" /><SkeletonStats count={4} /><div className="grid gap-6 xl:grid-cols-2"><SkeletonCard lines={6} /><SkeletonCard lines={6} /></div></div>;
  if (error || !data) return <ErrorState onRetry={reload} />;
  const m = data.metrics;
  const attention = [...data.staff].filter((s) => ["needs_improvement", "probation", "unsatisfactory"].includes(s.standing ?? "")).sort((a, b) => (a.standingScore ?? 0) - (b.standingScore ?? 0));

  const exportJson = () => {
    download(`pridehaven-analytics-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(m, null, 2), "application/json");
    toast.success("Analytics exported", "A JSON snapshot has been downloaded.");
  };
  const exportCsv = () => {
    const rows: string[][] = [["Section", "Metric", "Value"]];
    rows.push(["Team", "Total staff", String(m.team.total)], ["Team", "Active", String(m.team.active)], ["Team", "Average tenure (months)", String(m.team.avgTenureMonths)]);
    rows.push(["Standing", "Average score", String(m.standing.average)]);
    m.standing.distribution.forEach((d) => rows.push(["Standing", d.label, String(d.value)]));
    rows.push(["Moderation", "Reports", String(m.moderation.reports)], ["Moderation", "Tickets", String(m.moderation.tickets)], ["Moderation", "Actions", String(m.moderation.actions)], ["Moderation", "Avg response (min)", String(m.moderation.avgResponseMinutes)]);
    m.moderation.mix.forEach((d) => rows.push(["Moderation", d.label, String(d.value)]));
    rows.push(["Training", "Completion %", String(m.training.completion)], ["Training", "Quiz average %", String(m.training.quizAverage)], ["Training", "Overdue", String(m.training.overdue)]);
    rows.push(["Evaluations", "Completed", String(m.evaluations.completed)], ["Evaluations", "Average score", String(m.evaluations.avgScore)], ["Evaluations", "Acknowledgement %", String(m.evaluations.acknowledgementRate)]);
    m.evaluations.byCategory.forEach((d) => rows.push(["Evaluations", d.label, String(d.value)]));
    rows.push(["Security", "Active sessions", String(m.security.sessionsActive)], ["Security", "Failed logins", String(m.security.failedLogins)], ["Security", "Audit events", String(m.security.auditEvents)]);
    m.portal.pageViews.forEach((d) => rows.push(["Portal", `Page views · ${d.label}`, String(d.value)]));
    download(`pridehaven-analytics-${new Date().toISOString().slice(0, 10)}.csv`, rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n"), "text/csv");
    toast.success("CSV exported");
  };

  const sections = [
    { value: "overview" as Section, label: "Overview", icon: Gauge },
    { value: "team" as Section, label: "Team", icon: Users },
    { value: "moderation" as Section, label: "Moderation", icon: ShieldCheck },
    { value: "performance" as Section, label: "Performance", icon: Award },
    { value: "engagement" as Section, label: "Engagement", icon: Activity },
    { value: "security" as Section, label: "Security", icon: BarChart3 },
    { value: "portal" as Section, label: "Portal usage", icon: Sparkles },
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Management"
        title="Analytics & Overview"
        description={`Team health plus deep, comprehensive metrics across the staff team, moderation workload, training, evaluations, engagement, security and portal usage. Generated ${formatDate(m.generatedAt, "datetime")}.`}
        actions={<><Can permission="export:data"><Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={exportCsv}>CSV</Button></Can><Can permission="export:data"><Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={exportJson}>JSON</Button></Can><Button variant="ghost" leftIcon={<RefreshCw className="h-4 w-4" />} onClick={reload}>Refresh</Button></>}
      />

      <Tabs<Section> variant="pills" ariaLabel="Analytics section" value={section} onChange={(v) => setSection(v)} items={sections} className="mb-6" />

      {section === "overview" && (
        <div className="space-y-6">
          <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <StatCard label="Staff members" value={m.team.total} icon={Users} tone="accent" hint={`${m.team.active} active · ${m.team.onLeave} on leave`} />
            <StatCard label="Reports handled" value={formatNumber(m.moderation.reports)} icon={ShieldCheck} tone="info" hint={`${formatNumber(m.moderation.tickets)} tickets`} />
            <StatCard label="Average standing" value={m.standing.average.toFixed(1)} icon={Award} tone="success" hint="Across all staff" />
            <StatCard label="Training completion" value={`${m.training.completion}%`} icon={GraduationCap} tone="pink" hint={`${m.training.overdue} overdue assignments`} />
          </div>
          <div className="grid gap-6 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader title="Team activity" description="Average weekly activity score" />
              <LineChart data={m.moderation.weekly} labels={m.moderation.weekly.map((_, i) => `W${i + 1}`)} height={240} min={0} max={100} formatValue={(v) => `${v} / 100`} />
            </Card>
            <Card>
              <CardHeader title="Standing distribution" />
              <DonutChart centerValue={String(m.team.total)} centerLabel="staff" data={m.standing.distribution.filter((d) => d.value > 0).map((d) => ({ label: d.label, value: d.value, color: d.hex }))} />
            </Card>
          </div>
          {/* Team-health section merged from the former Staff Overview page */}
          <div className="grid gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader title="Staff needing support" description="Standing below satisfactory" action={<LinkButton href="/dashboard/management" size="xs" variant="ghost">Manage</LinkButton>} />
              {attention.length === 0 ? <p className="text-sm text-muted">Everyone is at Satisfactory or above.</p> : (
                <ul className="space-y-2">
                  {attention.map((s) => (
                    <li key={s.id}>
                      <Link href={`/dashboard/directory/${s.id}`} className="flex items-center gap-3 rounded-xl border border-border p-3 transition hover:bg-surface-2">
                        <Avatar name={s.displayName} src={s.avatar} size="sm" status={s.status} rank={s.role} />
                        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-fg">{s.displayName}</span><span className="block text-xs text-muted">activity {s.statistics.activityScore}/100</span></span>
                        <RoleBadge role={s.role} size="xs" short className="hidden sm:inline-flex" />
                        <StandingBadge standing={s.standing} score={s.standingScore} size="xs" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card>
              <CardHeader title="Upcoming evaluations" action={<LinkButton href="/dashboard/evaluations" size="xs" variant="ghost">All</LinkButton>} />
              {data.scheduled.length === 0 ? <p className="text-sm text-muted">No evaluations scheduled.</p> : (
                <ul className="space-y-2">
                  {data.scheduled.slice(0, 6).map((e) => {
                    const s = data.staff.find((x) => x.id === e.staffId);
                    return (
                      <li key={e.id} className="flex items-center gap-3 rounded-xl border border-border p-3">
                        {s && <Avatar name={s.displayName} src={s.avatar} size="sm" rank={s.role} />}
                        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-fg">{s?.displayName ?? "Staff"} · {e.period}</span><span className="block text-xs text-muted">with {data.staff.find((x) => x.id === e.evaluatorId)?.displayName ?? "evaluator"}</span></span>
                        <span className="shrink-0 text-xs font-medium text-fg">{formatDate(e.evaluationDate, "short")}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>
          <div className="grid gap-6 xl:grid-cols-3">
            <Card><CardHeader title="Moderation mix" /><DonutChart centerValue={formatNumber(m.moderation.actions)} centerLabel="actions" data={m.moderation.mix.map((d) => ({ label: d.label, value: d.value, color: d.hex }))} /></Card>
            <Card><CardHeader title="Evaluation categories" description={`Average ${m.evaluations.avgScore.toFixed(1)} / 10`} /><RadarChart size={230} data={m.evaluations.byCategory.map((c) => ({ label: c.label.split(" ")[0]!, value: c.value }))} /></Card>
            <Card><CardHeader title="Training funnel" />{m.training.funnel.map((f) => (<div key={f.label} className="mb-3 last:mb-0"><div className="mb-1 flex items-center justify-between text-xs"><span className="truncate font-medium text-fg">{f.label}</span><span className="text-muted">{f.completed}/{f.total}</span></div><ProgressBar value={f.completed} max={Math.max(f.total, 1)} size="sm" /></div>))}</Card>
          </div>
        </div>
      )}

      {section === "team" && (
        <div className="grid gap-6 xl:grid-cols-2">
          <Card><CardHeader title="Composition by rank" /><DonutChart centerValue={String(m.team.total)} centerLabel="staff" data={m.team.byRole.filter((r) => r.value > 0).map((r) => ({ label: r.label, value: r.value, color: r.hex }))} /></Card>
          <Card>
            <CardHeader title="Presence" description={`${m.team.active} active · ${m.team.away} away · ${m.team.onLeave} on leave · ${m.team.inactive} inactive`} />
            <DonutChart centerValue={`${Math.round((m.team.active / Math.max(m.team.total, 1)) * 100)}%`} centerLabel="active" data={[{ label: "Active", value: m.team.active, color: "#34d399" }, { label: "Away", value: m.team.away, color: "#fbbf24" }, { label: "On leave", value: m.team.onLeave, color: "#38bdf8" }, { label: "Inactive", value: m.team.inactive, color: "#a1a1aa" }]} />
          </Card>
          <Card className="xl:col-span-2">
            <CardHeader title="Tenure & growth" description={`Average tenure ${m.team.avgTenureMonths} months · ${m.team.newThisQuarter} joined this quarter`} />
            <div className="grid gap-6 md:grid-cols-2">
              <BarChart data={m.team.byRole.filter((r) => r.value > 0).map((r) => ({ label: r.label.split(" ")[0]!, value: r.value, color: r.hex }))} height={200} />
              <BarChart horizontal data={m.team.byTimezone.map((t) => ({ label: t.label, value: t.value }))} />
            </div>
          </Card>
          <Card className="xl:col-span-2">
            <CardHeader title="Standing migrations" description="How standings moved between evaluation cycles" />
            {m.standing.migrations.length === 0 ? <p className="text-sm text-muted">No standing changes recorded.</p> : (
              <TableShell className="shadow-none">
                <THead><tr><Th>From</Th><Th>To</Th><Th className="text-right">Staff</Th></tr></THead>
                <TBody>{m.standing.migrations.map((mig, i) => (<Tr key={`${mig.from}-${mig.to}-${i}`}><Td>{mig.from.replace("_", " ")}</Td><Td>{mig.to.replace("_", " ")}</Td><Td className="text-right font-semibold text-fg">{mig.count}</Td></Tr>))}</TBody>
              </TableShell>
            )}
          </Card>
        </div>
      )}

      {section === "moderation" && (
        <div className="space-y-6">
          <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <StatCard label="Reports" value={formatNumber(m.moderation.reports)} icon={ShieldCheck} tone="accent" />
            <StatCard label="Tickets" value={formatNumber(m.moderation.tickets)} icon={Activity} tone="info" />
            <StatCard label="Actions taken" value={formatNumber(m.moderation.actions)} icon={BarChart3} tone="warning" />
            <StatCard label="Avg first response" value={`${m.moderation.avgResponseMinutes}m`} icon={Gauge} tone="success" hint="Across the team" />
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            <Card><CardHeader title="Activity by hour of day" description="When the team is actually working" /><BarChart data={m.moderation.hourly.map((v, i) => ({ label: i % 3 === 0 ? `${String(i).padStart(2, "0")}` : "", value: v }))} height={200} /></Card>
            <Card><CardHeader title="Action mix" /><DonutChart centerValue={formatNumber(m.moderation.actions)} centerLabel="actions" data={m.moderation.mix.map((d) => ({ label: d.label, value: d.value, color: d.hex }))} /></Card>
          </div>
          <Card><CardHeader title="Workload by member" description="Reports plus tickets handled" /><BarChart horizontal data={m.moderation.perMember.map((p) => ({ label: p.label, value: p.value }))} /></Card>
          <Card><CardHeader title="Weekly volume" /><LineChart data={m.moderation.weekly} labels={m.moderation.weekly.map((_, i) => `W${i + 1}`)} height={220} min={0} formatValue={(v) => `${v}`} /></Card>
        </div>
      )}

      {section === "performance" && (
        <div className="space-y-6">
          <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <StatCard label="Evaluations completed" value={m.evaluations.completed} icon={Award} tone="accent" />
            <StatCard label="Scheduled" value={m.evaluations.scheduled} icon={Gauge} tone="info" />
            <StatCard label="Average score" value={m.evaluations.avgScore.toFixed(1)} icon={Sparkles} tone="success" hint="out of 10" />
            <StatCard label="Acknowledged" value={`${m.evaluations.acknowledgementRate}%`} icon={BarChart3} tone="pink" hint="Staff have read their evaluation" />
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            <Card><CardHeader title="Score distribution" description="Completed evaluations by overall score" /><BarChart data={m.evaluations.scoreDistribution.map((v, i) => ({ label: `${i}`, value: v }))} height={200} /></Card>
            <Card><CardHeader title="Category averages" /><RadarChart size={240} data={m.evaluations.byCategory.map((c) => ({ label: c.label.split(" ")[0]!, value: c.value }))} /></Card>
            <Card><CardHeader title="Standing trend" description="Team average over recent cycles" /><LineChart data={m.standing.trend} labels={m.standing.trend.map((_, i) => `C${i + 1}`)} min={5} max={10} height={200} formatValue={(v) => v.toFixed(1)} /></Card>
            <Card>
              <CardHeader title="Standing bands" description="How many staff sit in each band" />
              <div className="space-y-3">
                {m.standing.distribution.map((d) => (
                  <div key={d.label} className="flex items-center gap-3">
                    <span className="w-36 shrink-0 truncate text-xs font-medium text-fg">{d.label}</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-3"><span className="block h-full rounded-full transition-all duration-700" style={{ width: `${(d.value / Math.max(...m.standing.distribution.map((x) => x.value), 1)) * 100}%`, background: d.hex }} /></span>
                    <span className="w-6 shrink-0 text-right text-xs font-semibold tabular-nums text-fg">{d.value}</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}

      {section === "engagement" && (
        <div className="space-y-6">
          <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <StatCard label="Messages (30d)" value={formatNumber(m.engagement.messages)} icon={Activity} tone="accent" />
            <StatCard label="Voice hours (30d)" value={formatNumber(m.engagement.voiceHours)} icon={Users} tone="info" />
            <StatCard label="Training completion" value={`${m.training.completion}%`} icon={GraduationCap} tone="success" />
            <StatCard label="Quiz average" value={`${m.training.quizAverage}%`} icon={Sparkles} tone="pink" />
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            <Card><CardHeader title="Activity score by rank" /><BarChart data={m.engagement.activityByRole.map((r) => ({ label: r.label, value: r.value }))} height={200} formatValue={(v) => `${v}`} /></Card>
            <Card><CardHeader title="Most active members" description="Messages in the last 30 days" /><BarChart horizontal data={m.engagement.busiest.map((b) => ({ label: b.label, value: b.value }))} /></Card>
            <Card><CardHeader title="Training by track" /><BarChart data={m.training.byTrack.map((t) => ({ label: t.label, value: t.value }))} height={200} formatValue={(v) => `${v}%`} /></Card>
            <Card>
              <CardHeader title="Requests & suggestions" />
              <div className="grid gap-4 sm:grid-cols-2">
                <div><p className="mb-2 text-xs font-semibold uppercase tracking-wider text-subtle">Requests by status</p><BarChart horizontal data={m.requests.byStatus.map((s) => ({ label: s.label, value: s.value }))} /></div>
                <div><p className="mb-2 text-xs font-semibold uppercase tracking-wider text-subtle">Suggestions by status</p><BarChart horizontal data={m.suggestions.byStatus.map((s) => ({ label: s.label, value: s.value }))} /></div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4 text-xs">
                <Badge tone="neutral">Request SLA breaches: {m.requests.slaBreaches}</Badge>
                <Badge tone="neutral">Avg resolution: {m.requests.avgResolutionHours}h</Badge>
                <Badge tone="success">Suggestion implementation rate: {m.suggestions.implementationRate}%</Badge>
                <Badge tone="neutral">Total votes: {m.suggestions.totalVotes}</Badge>
              </div>
            </Card>
          </div>
        </div>
      )}

      {section === "security" && (
        <div className="space-y-6">
          <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <StatCard label="Active sessions" value={m.security.sessionsActive} icon={ShieldCheck} tone="success" hint={`${m.security.sessionsExpired} expired`} />
            <StatCard label="Failed sign-ins" value={m.security.failedLogins} icon={BarChart3} tone="warning" />
            <StatCard label="Audit events" value={formatNumber(m.security.auditEvents)} icon={Gauge} tone="accent" hint={`${m.security.criticalEvents} critical`} />
            <StatCard label="Impersonations" value={m.security.impersonations} icon={Users} tone="pink" hint="All read-only and logged" />
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader title="Account governance" />
              <div className="grid grid-cols-2 gap-3">
                {[{ label: "Disabled accounts", value: m.security.accountsDisabled, hex: STANDING_META.probation.hex }, { label: "Terminated accounts", value: m.security.accountsTerminated, hex: STANDING_META.unsatisfactory.hex }, { label: "Permission overrides", value: m.security.permissionOverrides, hex: "#60a5fa" }, { label: "Active warnings", value: m.security.warnings, hex: "#fbbf24" }].map((x) => (
                  <div key={x.label} className="rounded-xl border border-border bg-surface-2/60 p-3">
                    <p className="text-xs text-muted">{x.label}</p>
                    <p className="mt-1 font-display text-2xl font-semibold" style={{ color: x.hex }}>{x.value}</p>
                  </div>
                ))}
              </div>
            </Card>
            <Card><CardHeader title="Top actions in the audit log" /><BarChart horizontal data={m.security.auditEvents ? [{ label: "See audit log", value: 0 }] : []} />
              <ul className="mt-2 space-y-1.5 text-sm">{["auth.login", "staff.role_changed", "evaluation.completed", "permission.override_changed"].map((a) => (<li key={a} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 hover:bg-surface-2"><code className="text-xs text-muted">{a}</code><Badge tone="neutral" size="sm">tracked</Badge></li>))}</ul>
            </Card>
          </div>
        </div>
      )}

      {section === "portal" && (
        <div className="grid gap-6 xl:grid-cols-2">
          <Card><CardHeader title="Page views" description="Last 30 days" /><BarChart horizontal data={m.portal.pageViews.map((p) => ({ label: p.label, value: p.value }))} /></Card>
          <Card><CardHeader title="Top search queries" /><BarChart horizontal data={m.portal.searchQueries.map((q) => ({ label: q.label, value: q.value }))} /></Card>
          <Card><CardHeader title="Feature adoption" />{m.portal.featureAdoption.map((f) => (<div key={f.label} className="mb-3 last:mb-0"><ProgressBar value={f.value} label={f.label} showValue size="sm" /></div>))}</Card>
          <Card><CardHeader title="Device mix" /><DonutChart centerValue="100%" centerLabel="sessions" data={m.portal.deviceMix.map((d, i) => ({ label: d.label, value: d.value, color: ["#a78bfa", "#60a5fa", "#34d399"][i]! }))} /></Card>
        </div>
      )}
    </div>
  );
}

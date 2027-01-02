"use client";

import { Activity, Award, Download, FileText, Gauge, GraduationCap, Lightbulb, RefreshCw, ShieldCheck, Users } from "lucide-react";
import { ROLE_META } from "@/lib/permissions";
import type { Role } from "@/lib/types";
import { formatDate, formatNumber } from "@/lib/utils";
import { analyticsService, evaluationService, staffService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { Card, CardHeader, StatCard } from "@/components/ui/card";
import { ToolPage } from "@/components/domain/tool-page";
import { DonutChart, BarChart } from "@/components/ui/charts";
import { ProgressBar } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { ErrorState, SkeletonCard, SkeletonStats } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import Link from "next/link";
import { Avatar } from "@/components/ui/avatar";
import { LinkButton } from "@/components/ui/button";
import { RoleBadge, StandingBadge } from "@/components/domain/badges";
import { Can, RequirePermission } from "@/components/domain/require-permission";
import { useAuth } from "@/providers/auth-provider";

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

const KNOWN_RANKS = new Set(Object.keys(ROLE_META));
function rankMeta(rank: string): { label: string; hex: string } {
  if (KNOWN_RANKS.has(rank)) return ROLE_META[rank as Role];
  // Ranks outside the built-in set come through as raw ids — render them verbatim.
  return { label: rank.replace(/_/g, " "), hex: "#a1a1aa" };
}

function Analytics() {
  const toast = useToast();
  const { can } = useAuth();
  // GET /evaluations is caller-scoped without the team-wide grant (FE alias of view:evaluations_all).
  // Fetching it anyway would render the viewer's own schedule as portal-wide; when the grant is
  // missing we skip the request and say so, instead of presenting partial data as complete.
  const canSeeAllEvaluations = can("view:team_evaluations");
  // Standings/activity scores ride on the private-staff projection (FE alias of view:staff_private).
  // Without the grant the backend omits them entirely, so the section must not claim "everyone is
  // satisfactory" — it must say the data is not visible.
  const canSeePrivateStaff = can("view:sensitive_info");
  const { data, loading, error, reload } = useAsync(async () => {
    const [metrics, staff, evaluations] = await Promise.all([
      analyticsService.getMetrics(),
      staffService.list(),
      canSeeAllEvaluations ? evaluationService.listAll() : Promise.resolve(null),
    ]);
    const scheduled = evaluations === null ? null : evaluations
      .filter((e) => e.status !== "completed")
      .sort((a, b) => (a.evaluationDate ?? a.nextEvaluationDate ?? "").localeCompare(b.evaluationDate ?? b.nextEvaluationDate ?? ""));
    return { metrics, staff, scheduled };
  }, [], { key: "analytics:metrics" });

  if (loading) return <ToolPage title="Analytics & Overview" icon={Gauge}><SkeletonStats count={4} /><div className="grid gap-6 xl:grid-cols-2"><SkeletonCard lines={6} /><SkeletonCard lines={6} /></div></ToolPage>;
  if (error || !data) return <ErrorState onRetry={reload} />;
  const m = data.metrics;
  const rankRows = Object.entries(m.staff.byRank).map(([rank, value]) => ({ rank, label: rankMeta(rank).label, value, hex: rankMeta(rank).hex })).sort((a, b) => b.value - a.value);
  const attention = [...data.staff].filter((s) => ["needs_improvement", "probation", "unsatisfactory"].includes(s.standing ?? "")).sort((a, b) => (a.standingScore ?? 0) - (b.standingScore ?? 0));
  const scheduled = data.scheduled;
  const trainingPercent = m.training.assignments > 0 ? Math.round((m.training.completed / m.training.assignments) * 100) : 0;

  const exportJson = () => {
    download(`pridehaven-analytics-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(m, null, 2), "application/json");
    toast.success("Analytics exported", "A JSON snapshot has been downloaded.");
  };
  const exportCsv = () => {
    const rows: string[][] = [["Section", "Metric", "Value"]];
    rows.push(["Staff", "Total", String(m.staff.total)], ["Staff", "Active", String(m.staff.active)], ["Staff", "Suspended", String(m.staff.suspended)], ["Staff", "Good standing", String(m.staff.goodStanding)], ["Staff", "Joined last 30 days", String(m.staff.joinedLast30)]);
    rankRows.forEach((r) => rows.push(["Staff", `Rank · ${r.label}`, String(r.value)]));
    rows.push(["Documents", "Total", String(m.documents.total)], ["Documents", "Published", String(m.documents.published)], ["Documents", "Drafts", String(m.documents.drafts)]);
    rows.push(["Training", "Assignments", String(m.training.assignments)], ["Training", "Completed", String(m.training.completed)]);
    rows.push(["Evaluations", "Total", String(m.evaluations.total)], ["Evaluations", "Completed last 90 days", String(m.evaluations.completedLast90)], ["Evaluations", "Average score", m.evaluations.averageScore === null ? "n/a" : String(m.evaluations.averageScore)]);
    rows.push(["Applications", "Total", String(m.applications.total)], ["Applications", "Last 30 days", String(m.applications.last30)], ["Applications", "Accepted", String(m.applications.accepted)]);
    rows.push(["Suggestions", "Total", String(m.suggestions.total)], ["Suggestions", "Open", String(m.suggestions.open)], ["Suggestions", "Implemented", String(m.suggestions.implemented)]);
    if (m.sensitive) {
      rows.push(["Sensitive", "Logins (7d)", String(m.sensitive.logins.last7)], ["Sensitive", "Failed logins (7d)", String(m.sensitive.logins.failedLast7)], ["Sensitive", "Audit events (7d)", String(m.sensitive.audit.last7)], ["Sensitive", "Critical audit events", String(m.sensitive.audit.critical)], ["Sensitive", "Warnings", String(m.sensitive.records.warnings)], ["Sensitive", "Records (30d)", String(m.sensitive.records.last30)]);
    }
    download(`pridehaven-analytics-${new Date().toISOString().slice(0, 10)}.csv`, rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n"), "text/csv");
    toast.success("CSV exported");
  };

  return (
    <ToolPage
      title="Analytics & Overview"
      icon={Gauge}
      description={`Live metrics computed by the backend across staff, documents, training, evaluations, applications and suggestions. Generated ${formatDate(m.generatedAt, "datetime")}.`}
      actions={<><Can permission="export:data"><Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={exportCsv}>CSV</Button></Can><Can permission="export:data"><Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={exportJson}>JSON</Button></Can><Button variant="ghost" leftIcon={<RefreshCw className="h-4 w-4" />} onClick={reload}>Refresh</Button></>}
    >
      <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Staff members" value={m.staff.total} icon={Users} tone="accent" hint={`${m.staff.active} active · ${m.staff.suspended} suspended`} />
        <StatCard label="Good standing" value={m.staff.goodStanding} icon={ShieldCheck} tone="success" hint={`${m.staff.joinedLast30} joined in 30d`} />
        <StatCard label="Training completed" value={`${trainingPercent}%`} icon={GraduationCap} tone="pink" hint={`${m.training.completed}/${m.training.assignments} assignments`} />
        <StatCard label="Avg evaluation score" value={m.evaluations.averageScore ?? "—"} icon={Award} tone="info" hint={`${m.evaluations.completedLast90} completed in 90d`} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Composition by rank" />
          {rankRows.length === 0 ? <p className="text-sm text-muted">No staff on record.</p> : <BarChart data={rankRows.map((r) => ({ label: r.label.split(" ")[0]!, value: r.value, color: r.hex }))} height={220} />}
        </Card>
        <Card>
          <CardHeader title="Documents" />
          <DonutChart centerValue={String(m.documents.total)} centerLabel="documents" data={[{ label: "Published", value: m.documents.published, color: "#34d399" }, { label: "Drafts", value: m.documents.drafts, color: "#fbbf24" }].filter((d) => d.value > 0)} />
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Training" description={`${m.training.completed} of ${m.training.assignments} assignments completed`} />
          <ProgressBar value={m.training.completed} max={Math.max(m.training.assignments, 1)} label="Completion" showValue size="md" />
        </Card>
        <Card>
          <CardHeader title="Evaluations" description={`${m.evaluations.total} evaluations on record`} />
          <div className="grid grid-cols-2 gap-3">
            {[{ label: "Total", value: m.evaluations.total }, { label: "Completed (90d)", value: m.evaluations.completedLast90 }].map((x) => (
              <div key={x.label} className="rounded-xl border border-border bg-surface-2/60 p-3">
                <p className="text-xs text-muted">{x.label}</p>
                <p className="mt-1 font-display text-2xl font-semibold text-fg">{x.value}</p>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader title="Applications" />
          <div className="grid grid-cols-3 gap-3">
            {[{ label: "Total", value: m.applications.total }, { label: "Last 30 days", value: m.applications.last30 }, { label: "Accepted", value: m.applications.accepted }].map((x) => (
              <div key={x.label} className="rounded-xl border border-border bg-surface-2/60 p-3">
                <p className="text-xs text-muted">{x.label}</p>
                <p className="mt-1 font-display text-2xl font-semibold text-fg">{x.value}</p>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader title="Suggestions" />
          <div className="grid grid-cols-3 gap-3">
            {[{ label: "Total", value: m.suggestions.total }, { label: "Open", value: m.suggestions.open }, { label: "Implemented", value: m.suggestions.implemented }].map((x) => (
              <div key={x.label} className="rounded-xl border border-border bg-surface-2/60 p-3">
                <p className="text-xs text-muted">{x.label}</p>
                <p className="mt-1 font-display text-2xl font-semibold text-fg">{x.value}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {m.sensitive && (
        <Card className="mt-6 border-danger/30">
          <CardHeader title="Sensitive activity" description="Visible only with view:analytics_sensitive. Counts only — the audit log holds the detail." action={<LinkButton href="/dashboard/audit" size="xs" variant="ghost">Audit log</LinkButton>} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[{ label: "Logins (7d)", value: m.sensitive.logins.last7 }, { label: "Failed logins (7d)", value: m.sensitive.logins.failedLast7 }, { label: "Audit events (7d)", value: m.sensitive.audit.last7 }, { label: "Critical events", value: m.sensitive.audit.critical }, { label: "Warnings on record", value: m.sensitive.records.warnings }, { label: "Records (30d)", value: m.sensitive.records.last30 }].map((x) => (
              <div key={x.label} className="rounded-xl border border-border bg-surface-2/60 p-3">
                <p className="text-xs text-muted">{x.label}</p>
                <p className="mt-1 font-display text-2xl font-semibold text-fg">{x.value}</p>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Team-health section merged from the former Staff Overview page */}
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Staff needing support" description="Standing below satisfactory" action={<LinkButton href="/dashboard/management" size="xs" variant="ghost">Manage</LinkButton>} />
          {!canSeePrivateStaff ? <p className="text-sm text-muted">Standings and activity scores are visible to Admin ranks and above.</p> : attention.length === 0 ? <p className="text-sm text-muted">Everyone is at Satisfactory or above.</p> : (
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
          {scheduled === null ? <p className="text-sm text-muted">The team-wide evaluation schedule is visible to Senior Moderators and above.</p> : scheduled.length === 0 ? <p className="text-sm text-muted">No evaluations scheduled.</p> : (
            <ul className="space-y-2">
              {scheduled.slice(0, 6).map((e) => {
                const s = data.staff.find((x) => x.id === e.staffId);
                return (
                  <li key={e.id} className="flex items-center gap-3 rounded-xl border border-border p-3">
                    {s && <Avatar name={s.displayName} src={s.avatar} size="sm" rank={s.role} />}
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-fg">{s?.displayName ?? "Staff"} · {e.period}</span><span className="block text-xs text-muted">with {data.staff.find((x) => x.id === e.evaluatorId)?.displayName ?? "evaluator"}</span></span>
                    <span className="shrink-0 text-xs font-medium text-fg">{formatDate(e.evaluationDate ?? e.nextEvaluationDate, "short")}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
      <p className="mt-6 flex items-center gap-2 text-xs text-subtle"><Activity className="h-3.5 w-3.5" />Numbers come straight from the backend — nothing on this page is estimated.<FileText className="hidden" /><Lightbulb className="hidden" /></p>
    </ToolPage>
  );
}

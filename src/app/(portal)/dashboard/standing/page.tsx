"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Info, Users } from "lucide-react";
import type { Standing } from "@/lib/types";
import { ROLE_META, STANDING_META, STANDING_ORDER, standingMeta, standingScoreLabel } from "@/lib/permissions";
import { cn, formatDate } from "@/lib/utils";
import { evaluationService, staffService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { Card, CardHeader, PageHeader } from "@/components/ui/card";
import { Tabs } from "@/components/ui/tabs";
import { LineChart } from "@/components/ui/charts";
import { LinkButton } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { ErrorState, SkeletonCard, SkeletonList } from "@/components/ui/feedback";
import { TBody, Td, Th, THead, TableShell, Tr } from "@/components/ui/table";
import { StandingBadge, RoleBadge } from "@/components/domain/badges";
import { RequirePermission } from "@/components/domain/require-permission";
import { MetaIcon } from "@/components/ui/icon";

type Tab = "me" | "team";

export default function StandingPage() {
  return (
    <RequirePermission permission="view:standing">
      <StandingView />
    </RequirePermission>
  );
}

function StandingView() {
  const user = useCurrentUser();
  const { can } = useAuth();
  const [tab, setTab] = useState<Tab>("me");
  const standing = standingMeta(user.standing);
  const score = user.standingScore;
  const { data, loading, error, reload } = useAsync(() => evaluationService.listForStaff(user.id), [user.id], { key: `standing:${user.id}` });
  const latest = data?.find((e) => e.status === "completed") ?? null;
  const history = user.standingHistory;

  return (
    <div>
      <PageHeader eyebrow="Performance" title="My Standing" description="Your standing reflects your most recent evaluations, activity and conduct. It is reviewed every quarter." />
      {can("view:team_standings") && <Tabs<Tab> variant="pills" className="mb-6 w-fit" ariaLabel="Standing view" value={tab} onChange={(v) => setTab(v)} items={[{ value: "me", label: "My standing" }, { value: "team", label: "Team standings", icon: Users }]} />}

      {tab === "me" ? (
        <div className="grid gap-6 xl:grid-cols-3">
          <div className="space-y-6 xl:col-span-2">
            <Card className="relative overflow-hidden" padding="lg">
              <div className="pointer-events-none absolute inset-x-0 top-0 h-1.5" style={{ background: `linear-gradient(90deg, ${standing.hex}, color-mix(in oklab, ${standing.hex} 35%, transparent))` }} aria-hidden />
              <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full opacity-25 blur-3xl" style={{ background: standing.hex }} aria-hidden />
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-subtle">Current standing</p>
              <div className="mt-3 flex flex-col gap-6 sm:flex-row sm:items-center">
                <div className="grid h-24 w-24 shrink-0 place-items-center rounded-3xl text-4xl shadow-glow" style={{ background: `linear-gradient(135deg, ${standing.hex}33, ${standing.hex}66)` }} aria-hidden><MetaIcon name={standing.icon} className="h-4 w-4" /></div>
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-3xl font-semibold text-fg">{standing.label}</h2>
                  <p className="mt-1 font-display text-4xl font-semibold tracking-tight text-fg">{standingScoreLabel(score)} <span className="text-lg font-medium text-muted">/ 10</span></p>
                  <p className="mt-3 max-w-lg text-sm leading-6 text-muted">{standing.meaning}</p>
                </div>
              </div>
              <div className="mt-6 grid gap-3 sm:grid-cols-3">
                <Info3 label="Rank" value={`${ROLE_META[user.role].label}`} />
                <Info3 label="Last evaluated" value={latest ? formatDate(latest.evaluationDate, "medium") : "—"} />
                <Info3 label="Next evaluation" value={latest ? formatDate(latest.nextEvaluationDate, "medium") : "To be scheduled"} />
              </div>
            </Card>

            <Card>
              <CardHeader title="Standing history" description={history.length ? history.map((p) => (p.score === null ? "decision" : p.score.toFixed(1))).join("  →  ") : "No standing decisions on record yet"} />
              {history.length > 1 ? (
                <LineChart data={history.map((p) => p.score ?? 0)} labels={history.map((p) => formatDate(p.date, "short"))} min={0} max={10} height={220} color={standing.hex} formatValue={(v) => (v === 0 ? "decision" : `${v.toFixed(1)} / 10`)} />
              ) : (
                <p className="text-sm text-muted">Your history chart will appear after your second evaluation.</p>
              )}
            </Card>

            {loading ? <SkeletonCard /> : error ? <ErrorState onRetry={reload} /> : latest && (
              <Card>
                <CardHeader title="Latest evaluation" description={`${latest.period} · ${formatDate(latest.evaluationDate, "long")}`} action={<LinkButton href={`/dashboard/evaluations?open=${latest.id}`} size="sm" variant="ghost" rightIcon={<ArrowRight className="h-4 w-4" />}>Open</LinkButton>} />
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-300">Strengths</p>
                    <ul className="mt-2 space-y-1 text-sm text-fg">{latest.strengths.slice(0, 3).map((s) => <li key={s}>• {s}</li>)}</ul>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-300">Focus areas</p>
                    <ul className="mt-2 space-y-1 text-sm text-fg">{latest.improvements.slice(0, 3).map((s) => <li key={s}>• {s}</li>)}</ul>
                  </div>
                </div>
              </Card>
            )}
          </div>

          <div className="space-y-6">
            <Card>
              <CardHeader title="Standing scale" description="What each level means" />
              <ol className="space-y-2">
                {STANDING_ORDER.map((s) => {
                  const m = STANDING_META[s];
                  const current = s === user.standing;
                  return (
                    <li key={s} className={cn("rounded-xl border p-3 transition", current ? "border-accent/50 bg-accent/8 ring-1 ring-accent/30" : "border-border")}>
                      <div className="flex items-center justify-between gap-2">
                        <p className="flex items-center gap-2 text-sm font-semibold text-fg"><span aria-hidden><MetaIcon name={m.icon} className="h-4 w-4" /></span>{m.label}{current && <span className="text-[10px] font-bold uppercase tracking-wider text-accent">You</span>}</p>
                        <span className="text-xs tabular-nums text-subtle">{m.min === 0 ? "< 5.0" : `${m.min.toFixed(1)}+`}</span>
                      </div>
                      <p className="mt-1 text-xs leading-5 text-muted">{m.description}</p>
                      <p className="mt-1 text-xs leading-5 text-subtle"><span className="font-medium text-muted">Expected action:</span> {m.action}</p>
                    </li>
                  );
                })}
              </ol>
            </Card>
            <Card padding="sm" className="flex gap-3 p-4">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              <p className="text-xs leading-5 text-muted">Standing is the average of your five evaluation categories, adjusted by administrators for conduct. Disagree with a score? Submit a <Link href="/dashboard/requests" className="font-medium text-accent hover:underline">concern request</Link>.</p>
            </Card>
          </div>
        </div>
      ) : (
        <TeamStandings />
      )}
    </div>
  );
}

function Info3({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface-2/60 p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-subtle">{label}</p>
      <p className="mt-0.5 text-sm font-medium text-fg">{value}</p>
    </div>
  );
}

function TeamStandings() {
  const { data, loading, error, reload } = useAsync(() => staffService.list(), []);
  const [filter, setFilter] = useState<Standing | "all">("all");
  const sorted = useMemo(() => [...(data ?? [])].filter((s) => filter === "all" || (s.standing ?? "") === filter).sort((a, b) => (b.standingScore ?? -1) - (a.standingScore ?? -1)), [data, filter]);
  const dist = STANDING_ORDER.map((s) => ({ s, n: (data ?? []).filter((x) => x.standing === s).length }));
  const total = data?.length ?? 0;

  if (loading) return <SkeletonList rows={8} />;
  if (error) return <ErrorState onRetry={reload} />;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Distribution" description={`${total} staff members`} />
        <div className="flex h-4 w-full overflow-hidden rounded-full bg-surface-3">
          {dist.filter((d) => d.n > 0).map((d) => <button key={d.s} type="button" onClick={() => setFilter(filter === d.s ? "all" : d.s)} className="h-full transition hover:brightness-110" style={{ width: `${(d.n / total) * 100}%`, background: STANDING_META[d.s].hex }} title={`${STANDING_META[d.s].label}: ${d.n}`} aria-label={`${STANDING_META[d.s].label}: ${d.n}`} />)}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {dist.map((d) => (
            <button key={d.s} type="button" onClick={() => setFilter(filter === d.s ? "all" : d.s)} aria-pressed={filter === d.s} className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition", filter === d.s ? "border-accent/50 bg-accent/10 text-fg" : "border-border text-muted hover:text-fg")}>
              <span className="h-2 w-2 rounded-full" style={{ background: STANDING_META[d.s].hex }} />{STANDING_META[d.s].label} <span className="text-subtle">{d.n}</span>
            </button>
          ))}
        </div>
      </Card>
      <TableShell>
        <THead><tr><Th>#</Th><Th>Staff member</Th><Th>Rank</Th><Th>Standing</Th><Th className="text-right">Score</Th><Th>Trend</Th></tr></THead>
        <TBody>
          {sorted.map((s, i) => {
            const first = s.standingHistory[0]?.score ?? s.standingScore;
            const delta = (s.standingScore ?? 0) - (first ?? 0);
            return (
              <Tr key={s.id}>
                <Td className="w-10 tabular-nums">{i + 1}</Td>
                <Td><Link href={`/dashboard/directory/${s.id}`} className="flex items-center gap-3"><Avatar name={s.displayName} src={s.avatar} size="sm" status={s.status} /><span className="font-medium text-fg">{s.displayName}</span></Link></Td>
                <Td><RoleBadge role={s.role} size="sm" short /></Td>
                <Td><StandingBadge standing={s.standing} size="sm" /></Td>
                <Td className="text-right font-semibold tabular-nums text-fg">{standingScoreLabel(s.standingScore)}</Td>
                <Td><span className={cn("text-xs font-semibold tabular-nums", delta > 0 ? "text-emerald-500" : delta < 0 ? "text-red-500" : "text-subtle")}>{delta > 0 ? "▲" : delta < 0 ? "▼" : "•"} {Math.abs(delta).toFixed(1)}</span></Td>
              </Tr>
            );
          })}
        </TBody>
      </TableShell>
    </div>
  );
}

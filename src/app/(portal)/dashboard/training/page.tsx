"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { BookOpenCheck, ChevronDown, Clock, GraduationCap, Lock, PlayCircle, RotateCcw, Sparkles } from "lucide-react";
import type { TrainingModule, TrainingProgressRecord, TrainingTrack } from "@/lib/types";
import { ROLE_META, roleRank } from "@/lib/permissions";
import { meetsRankRequirement, requiredRank, trackAccentVars } from "@/lib/training";
import { rankVars } from "@/config/ranks";
import { MetaIcon } from "@/components/ui/icon";
import { cn, daysBetween, formatDate, pluralize } from "@/lib/utils";
import { trainingService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useCurrentUser } from "@/providers/auth-provider";
import { Card, CardHeader, PageHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { ProgressBar, RadialProgress } from "@/components/ui/progress";
import { EmptyState, ErrorState, SkeletonCard } from "@/components/ui/feedback";
import { RequirePermission } from "@/components/domain/require-permission";

const TYPE_META: Record<TrainingModule["type"], { label: string; tone: "info" | "accent" | "warning" | "pink" }> = {
  lesson: { label: "Lesson", tone: "info" },
  article: { label: "Article", tone: "accent" },
  quiz: { label: "Quiz", tone: "warning" },
  assessment: { label: "Assessment", tone: "pink" },
};

export default function TrainingPage() {
  return (
    <RequirePermission permission="view:training">
      <Training />
    </RequirePermission>
  );
}

function statusOf(progress: TrainingProgressRecord[], moduleId: string) {
  return progress.find((p) => p.moduleId === moduleId) ?? null;
}

function Training() {
  const user = useCurrentUser();
  const [expanded, setExpanded] = useState<string | null>(null);
  const { data, loading, error, reload } = useAsync(async () => {
    const [tracks, progress] = await Promise.all([trainingService.getTracks(), trainingService.getProgress(user.id)]);
    return { tracks, progress };
  }, [user.id], { key: `training:${user.id}` });

  const view = useMemo(() => {
    if (!data) return null;
    const myRank = roleRank(user.role);
    const tracks = data.tracks.map((t) => {
      const done = t.modules.filter((m) => statusOf(data.progress, m.id)?.status === "completed").length;
      // Rank progression: your rank and lower are open; one rank ahead is a read-only preview.
      const required = requiredRank(t);
      const locked = required !== null && roleRank(required) > myRank + 1;
      const preview = required !== null && roleRank(required) === myRank + 1;
      return { track: t, done, total: t.modules.length, locked, preview };
    });
    const relevant = tracks.filter((t) => !t.locked && !t.preview);
    const totalDone = relevant.reduce((n, t) => n + t.done, 0);
    const total = relevant.reduce((n, t) => n + t.total, 0);
    const assigned = data.progress.filter((p) => p.dueDate && p.status !== "completed").sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
    const nextUp = data.tracks.flatMap((t) => t.modules).find((m) => statusOf(data.progress, m.id)?.status === "in_progress") ?? data.tracks.filter((t) => meetsRankRequirement(t, user.role)).flatMap((t) => t.modules).find((m) => !statusOf(data.progress, m.id) || statusOf(data.progress, m.id)!.status === "not_started");
    return { tracks, totalDone, total, pct: total ? Math.round((totalDone / total) * 100) : 0, assigned, nextUp };
  }, [data, user.role]);

  const openTrack = expanded ?? view?.tracks.find((t) => t.done < t.total && !t.locked && !t.preview)?.track.id ?? view?.tracks[0]?.track.id ?? null;
  const findModule = (id: string) => data?.tracks.flatMap((t) => t.modules).find((m) => m.id === id);

  return (
    <div>
      <PageHeader eyebrow="Knowledge" title="Training Center" description="Structured tracks for every rank: lessons, articles, quizzes and assessments. Progress is saved as you go." />

      {loading || !view || !data ? (
        error ? <ErrorState onRetry={reload} /> : <div className="grid gap-4 lg:grid-cols-3"><SkeletonCard /><SkeletonCard /><SkeletonCard /></div>
      ) : (
        <>
          <div className="mb-6 grid gap-4 lg:grid-cols-3">
            <Card className="flex items-center gap-5">
              <RadialProgress value={view.pct} size={92} stroke={9} label={`Overall training ${view.pct}% complete`}>
                <span className="font-display text-xl font-semibold text-fg">{view.pct}%</span>
              </RadialProgress>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-subtle">Overall progress</p>
                <p className="mt-1 text-lg font-semibold text-fg">{view.totalDone} / {view.total} modules</p>
                <p className="text-sm text-muted">across {pluralize(view.tracks.filter((t) => !t.locked && !t.preview).length, "track")} for {ROLE_META[user.role].label}</p>
              </div>
            </Card>
            <Card className="relative overflow-hidden">
              <div className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-brand opacity-20 blur-3xl" aria-hidden />
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-subtle"><Sparkles className="h-3.5 w-3.5 text-accent" /> Continue learning</p>
              {view.nextUp ? (
                <>
                  <p className="mt-2 text-base font-semibold text-fg">{view.nextUp.title}</p>
                  <p className="mt-0.5 text-sm text-muted">{data.tracks.find((t) => t.id === view.nextUp!.trackId)?.title} · {view.nextUp.durationMinutes} min</p>
                  <LinkButton href={`/dashboard/training/${view.nextUp.id}`} size="sm" className="mt-4" leftIcon={<PlayCircle className="h-4 w-4" />}>{statusOf(data.progress, view.nextUp.id)?.status === "in_progress" ? "Continue" : "Start"}</LinkButton>
                </>
              ) : (
                <><p className="mt-2 text-base font-semibold text-fg">You&apos;re all caught up </p><p className="text-sm text-muted">Every module for your rank is complete.</p></>
              )}
            </Card>
            <Card>
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-subtle"><Clock className="h-3.5 w-3.5" /> Assigned to you</p>
              {view.assigned.length === 0 ? (
                <p className="mt-3 text-sm text-muted">No assigned modules with deadlines.</p>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {view.assigned.slice(0, 3).map((p) => {
                    const m = findModule(p.moduleId);
                    if (!m) return null;
                    const days = daysBetween(new Date(), new Date(p.dueDate!));
                    return (
                      <li key={p.id}>
                        <Link href={`/dashboard/training/${m.id}`} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition hover:bg-surface-2">
                          <span className="truncate text-sm font-medium text-fg">{m.title}</span>
                          <span className={cn("shrink-0 text-xs font-semibold", days < 0 ? "text-danger" : days <= 3 ? "text-warning" : "text-muted")}>{days < 0 ? `${Math.abs(days)}d overdue` : days === 0 ? "Due today" : `Due in ${days}d`}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>

          <div className="space-y-4">
            {view.tracks.map(({ track, done, total, locked, preview }) => (
              <TrackCard key={track.id} track={track} done={done} total={total} locked={locked} preview={preview} open={openTrack === track.id} onToggle={() => setExpanded(openTrack === track.id ? "" : track.id)} progress={data.progress} />
            ))}
          </div>
        </>
      )}
      {!loading && view && view.tracks.length === 0 && <EmptyState icon={GraduationCap} title="No training tracks" description="Training content hasn't been published yet." />}
    </div>
  );
}

function TrackCard({ track, done, total, locked, preview, open, onToggle, progress }: { track: TrainingTrack; done: number; total: number; locked: boolean; preview: boolean; open: boolean; onToggle(): void; progress: TrainingProgressRecord[] }) {
  const pct = Math.round((done / total) * 100);
  const accentVars = trackAccentVars(track);
  const unlocksAt = requiredRank(track);
  return (
    <Card padding="none" className={cn("overflow-hidden", locked && "opacity-70")}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-4 p-5 text-left transition hover:bg-surface-2/50 sm:p-6">
        <span className="rank-gradient rank-glow grid h-14 w-14 shrink-0 place-items-center rounded-2xl text-white" style={accentVars as React.CSSProperties} aria-hidden><MetaIcon name={track.icon} className="h-4 w-4" /></span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-lg font-semibold text-fg">{track.title}</span>
            {locked && <Badge tone="neutral" size="sm"><Lock className="h-3 w-3" />Unlocks at {unlocksAt ? ROLE_META[unlocksAt].label : "Everyone"}</Badge>}
            {preview && <Badge tone="accent" size="sm">Preview · next rank</Badge>}
            {done === total && <Badge tone="success" size="sm"><BookOpenCheck className="h-3 w-3" />Complete</Badge>}
          </span>
          <span className="mt-0.5 block text-sm text-muted">{track.description}</span>
          <span className="mt-3 block max-w-md">
            <ProgressBar value={pct} size="sm" barClassName="rank-gradient" />
            <span className="mt-1.5 block text-xs font-medium text-muted">{done} / {total} modules completed · {pct}%</span>
          </span>
        </span>
        <ChevronDown className={cn("h-5 w-5 shrink-0 text-subtle transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <ol className="divide-y divide-border border-t border-border">
          {track.modules.map((m) => {
            const rec = statusOf(progress, m.id);
            const st = rec?.status ?? "not_started";
            const t = TYPE_META[m.type];
            return (
              <li key={m.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:px-6">
                <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl text-sm font-semibold", st === "completed" ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300" : st === "in_progress" ? "bg-amber-500/15 text-amber-600 dark:text-amber-300" : "bg-surface-3 text-muted")}>
                  {st === "completed" ? "" : m.order}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-fg">{m.title}</span>
                    <Badge tone={t.tone} size="sm">{t.label}</Badge>
                    {rec?.dueDate && st !== "completed" && <Badge tone={new Date(rec.dueDate) < new Date() ? "danger" : "warning"} size="sm">Due {formatDate(rec.dueDate, "short")}</Badge>}
                  </span>
                  <span className="mt-0.5 block text-sm text-muted">{m.description}</span>
                  <span className="mt-1 block text-xs text-subtle">{m.durationMinutes} min{m.quiz.length ? ` · ${m.quiz.length} questions` : ""}{rec?.score != null ? ` · scored ${rec.score}%` : ""}{rec?.completedAt ? ` · completed ${formatDate(rec.completedAt, "short")}` : ""}</span>
                </span>
                <span className="shrink-0">
                  {locked ? (
                    <Badge tone="neutral" size="sm"><Lock className="h-3 w-3" />Locked</Badge>
                  ) : (
                    <LinkButton href={`/dashboard/training/${m.id}`} size="sm" variant={st === "completed" ? "secondary" : st === "in_progress" ? "primary" : "subtle"} leftIcon={st === "completed" ? <RotateCcw className="h-3.5 w-3.5" /> : <PlayCircle className="h-3.5 w-3.5" />}>
                      {st === "completed" ? "Review" : st === "in_progress" ? "Continue" : "Start"}
                    </LinkButton>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}

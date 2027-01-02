"use client";

import { useState } from "react";
import { CalendarClock, CheckCheck, ChevronRight, Sparkles, Target } from "lucide-react";
import type { Evaluation, StaffMember } from "@/lib/types";
import { standingMeta } from "@/lib/permissions";
import { cn, formatDate } from "@/lib/utils";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { RadarChart } from "@/components/ui/charts";
import { ProgressBar } from "@/components/ui/progress";
import { StandingBadge } from "./badges";

export const SCORE_LABELS: Array<{ key: keyof Evaluation["scores"]; label: string }> = [
  { key: "moderation", label: "Moderation" },
  { key: "communication", label: "Communication" },
  { key: "teamwork", label: "Teamwork" },
  { key: "activity", label: "Activity" },
  { key: "judgment", label: "Judgment & Responsibility" },
];

const scoreTone = (v: number): "success" | "brand" | "warning" | "danger" => (v >= 9 ? "success" : v >= 7 ? "brand" : v >= 6 ? "warning" : "danger");

export function EvaluationCard({ evaluation, staff, evaluator, onOpen, showStaff, onComplete }: { evaluation: Evaluation; staff?: StaffMember | null; evaluator?: StaffMember | null; onOpen(): void; showStaff?: boolean; onComplete?(): void }) {
  const scheduled = evaluation.status !== "completed";
  const m = standingMeta(evaluation.standing);
  return (
    <article className={cn("card-hover relative flex flex-col overflow-hidden rounded-2xl border border-border bg-surface p-5 shadow-card", !evaluation.acknowledged && !scheduled && "ring-1 ring-accent/30")}>
      {!evaluation.acknowledged && !scheduled && <span className="absolute right-4 top-4 h-2 w-2 rounded-full bg-accent shadow-glow" aria-label="Unread" />}
      <div className="flex items-start gap-4">
        {scheduled ? (
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-surface-2 text-muted">
            <CalendarClock className="h-6 w-6" />
          </span>
        ) : (
          <div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl text-white shadow-glow" style={{ background: `linear-gradient(135deg, ${m.hex}, var(--brand-from))` }}>
            <span className="font-display text-xl font-semibold leading-none">{evaluation.overallScore === null ? "—" : evaluation.overallScore.toFixed(1)}</span>
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-subtle">{evaluation.period}</p>
          {showStaff && staff ? (
            <div className="mt-0.5 flex items-center gap-2">
              <Avatar name={staff.displayName} src={staff.avatar} size="xs" />
              <p className="truncate text-base font-semibold text-fg">{staff.displayName}</p>
            </div>
          ) : (
            <p className="mt-0.5 text-base font-semibold text-fg">{scheduled ? "Scheduled evaluation" : `${m.label}`}</p>
          )}
          <p className="mt-1 truncate text-[13px] text-muted">
            {scheduled ? `Scheduled for ${formatDate(evaluation.nextEvaluationDate, "long")}` : `Evaluated ${formatDate(evaluation.evaluationDate, "medium")}`}
            {evaluator && ` · by ${evaluator.displayName}`}
          </p>
        </div>
      </div>

      {!scheduled && (
        <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
          {SCORE_LABELS.slice(0, 4).map(({ key, label }) => (
            <div key={key} className="flex items-center gap-3 text-xs">
              <span className="w-28 shrink-0 truncate text-muted">{label}</span>
              <ProgressBar value={evaluation.scores[key] ?? 0} max={10} size="xs" tone={scoreTone(evaluation.scores[key] ?? 0)} className="flex-1" />
              <span className="w-7 text-right font-semibold tabular-nums text-fg">{evaluation.scores[key]?.toFixed(1) ?? "—"}</span>
            </div>
          ))}
        </div>
      )}

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-3.5">
        <span className="text-xs text-subtle">
          {scheduled ? "Awaiting completion" : `Next: ${formatDate(evaluation.nextEvaluationDate, "short")}`}
        </span>
        <div className="flex items-center gap-2">
          {scheduled && onComplete && (
            <Button size="xs" variant="subtle" onClick={onComplete}>Complete now</Button>
          )}
          {!scheduled && (
            <Button size="xs" variant="ghost" rightIcon={<ChevronRight className="h-3.5 w-3.5" />} onClick={onOpen}>View details</Button>
          )}
        </div>
      </div>
    </article>
  );
}

export function EvaluationDetailModal({ evaluation, staff, evaluator, open, onClose, onAcknowledge, canAcknowledge }: { evaluation: Evaluation | null; staff?: StaffMember | null; evaluator?: StaffMember | null; open: boolean; onClose(): void; onAcknowledge?(id: string): Promise<void>; canAcknowledge?: boolean }) {
  const [busy, setBusy] = useState(false);
  if (!evaluation) return null;
  const m = standingMeta(evaluation.standing);
  const ack = async () => {
    if (!onAcknowledge) return;
    setBusy(true);
    try {
      await onAcknowledge(evaluation.id);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`${evaluation.period}${staff ? `: ${staff.displayName}` : ""}`}
      description={evaluation.status === "completed"
        ? `Evaluated ${formatDate(evaluation.evaluationDate, "long")}${evaluator ? ` by ${evaluator.displayName}` : ""}`
        : `Scheduled for ${formatDate(evaluation.nextEvaluationDate, "long")}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Close</Button>
          {canAcknowledge && !evaluation.acknowledged && (
            <Button leftIcon={<CheckCheck className="h-4 w-4" />} onClick={ack} loading={busy}>Mark as read</Button>
          )}
        </>
      }
    >
      <div className="grid gap-6 md:grid-cols-[240px_1fr]">
        <div className="flex flex-col items-center rounded-2xl border border-border bg-surface-2/60 p-4 text-center">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-subtle">Overall score</p>
          <p className="mt-1 font-display text-5xl font-semibold text-fg">{evaluation.overallScore === null ? "—" : evaluation.overallScore.toFixed(1)}</p>
          <p className="text-sm text-muted">out of 10</p>
          <StandingBadge standing={evaluation.standing} className="mt-3" />
          <RadarChart size={210} data={SCORE_LABELS.map(({ key, label }) => ({ label: label.split(" ")[0]!, value: evaluation.scores[key] ?? 0 }))} color={m.hex} className="mt-2" />
        </div>
        <div className="space-y-5">
          <div className="space-y-2.5">
            {SCORE_LABELS.map(({ key, label }) => (
              <div key={key} className="flex items-center gap-3 text-sm">
                <span className="w-44 shrink-0 text-muted">{label}</span>
                <ProgressBar value={evaluation.scores[key] ?? 0} max={10} size="sm" tone={scoreTone(evaluation.scores[key] ?? 0)} className="flex-1" />
                <span className="w-8 text-right font-semibold tabular-nums text-fg">{evaluation.scores[key]?.toFixed(1) ?? "—"}</span>
              </div>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-300"><Sparkles className="h-3.5 w-3.5" /> Strengths</p>
              <ul className="mt-2 space-y-1.5 text-sm text-fg">
                {evaluation.strengths.map((s) => <li key={s} className="flex gap-2"><span className="text-emerald-500">•</span>{s}</li>)}
              </ul>
            </div>
            <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-300"><Target className="h-3.5 w-3.5" /> Areas for improvement</p>
              <ul className="mt-2 space-y-1.5 text-sm text-fg">
                {evaluation.improvements.map((s) => <li key={s} className="flex gap-2"><span className="text-amber-500">•</span>{s}</li>)}
              </ul>
            </div>
          </div>
          {evaluation.notes && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-subtle">Evaluator notes</p>
              <p className="mt-1.5 text-sm leading-6 text-muted">{evaluation.notes}</p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <Badge tone="neutral" size="sm">Next evaluation · {formatDate(evaluation.nextEvaluationDate, "long")}</Badge>
            {evaluation.acknowledged && <Badge tone="success" size="sm">Acknowledged</Badge>}
          </div>
        </div>
      </div>
    </Modal>
  );
}

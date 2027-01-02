"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { Evaluation, EvaluationScores, StaffMember } from "@/lib/types";
import { ROLE_META, standingMeta } from "@/lib/permissions";
import { overallFromScores } from "@/data/evaluations";
import { evaluationService } from "@/services";
import { useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Field, Input, ScoreSlider, Textarea } from "@/components/ui/form";
import { SelectMenu } from "@/components/ui/select-menu";
import { Avatar } from "@/components/ui/avatar";
import { SCORE_LABELS } from "./evaluation-card";
import { StandingIcon } from "@/components/domain/badges";

export function ScheduleEvaluationModal({ open, onClose, staff, initialStaffId, onScheduled }: { open: boolean; onClose(): void; staff: StaffMember[]; initialStaffId?: string; onScheduled(e: Evaluation): void }) {
  const me = useCurrentUser();
  const toast = useToast();
  const [staffId, setStaffId] = useState(initialStaffId ?? "");
  const [date, setDate] = useState("");
  const [period, setPeriod] = useState("Q3 Review");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Opening a schedule dialog initializes its draft from the selected staff member.
      setStaffId(initialStaffId ?? staff[0]?.id ?? "");
      const d = new Date(Date.now() + 7 * 86_400_000);
      setDate(d.toISOString().slice(0, 10));
      setError(null);
    }
  }, [open, initialStaffId, staff]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!staffId) return setError("Choose a staff member.");
    if (!date || new Date(date) < new Date(new Date().toDateString())) return setError("Pick a date in the future.");
    if (period.trim().length < 3) return setError("Give the evaluation a period name.");
    setBusy(true);
    try {
      const created = await evaluationService.schedule({ staffId, evaluatorId: me.id, date: new Date(`${date}T17:00:00`).toISOString(), period: period.trim() });
      toast.success("Evaluation scheduled", `${staff.find((s) => s.id === staffId)?.displayName} has been notified.`);
      onScheduled(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to schedule.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Schedule an evaluation" description="The staff member is notified and the date is added to the calendar." size="sm" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" form="schedule-eval" loading={busy}>Schedule</Button></>}>
      <form id="schedule-eval" onSubmit={submit} noValidate className="space-y-4">
        {error && <p role="alert" className="rounded-xl border border-danger/30 bg-danger/8 px-3 py-2 text-sm text-danger">{error}</p>}
        <Field label="Staff member" htmlFor="ev-staff" required>
          <SelectMenu ariaLabel="Staff member" value={staffId} onChange={setStaffId} options={staff.map((s) => ({ value: s.id, label: s.displayName, description: `${s.modId} · ${standingMeta(s.standing).label}`, color: ROLE_META[s.role].hex }))} />
        </Field>
        <Field label="Date" htmlFor="ev-date" required><Input id="ev-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Period" htmlFor="ev-period" required hint="e.g. Q3 Review, Probationary Review"><Input id="ev-period" value={period} onChange={(e) => setPeriod(e.target.value)} /></Field>
      </form>
    </Modal>
  );
}

type ScoreInput = Record<keyof EvaluationScores, number>;
const DEFAULT_SCORES: ScoreInput = { moderation: 8, communication: 8, teamwork: 8, activity: 8, judgment: 8 };

export function CompleteEvaluationModal({ evaluation, staff, open, onClose, onCompleted }: { evaluation: Evaluation | null; staff: StaffMember | null; open: boolean; onClose(): void; onCompleted(e: Evaluation): void }) {
  const toast = useToast();
  const [scores, setScores] = useState<ScoreInput>(DEFAULT_SCORES);
  const [strengths, setStrengths] = useState("");
  const [improvements, setImprovements] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Each evaluation completion starts with fresh answers rather than the previous form.
      setScores(DEFAULT_SCORES);
      setStrengths("");
      setImprovements("");
      setNotes("");
      setError(null);
    }
  }, [open]);

  if (!evaluation) return null;
  const overall = overallFromScores(scores);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const s = strengths.split("\n").map((x) => x.trim()).filter(Boolean);
    const i = improvements.split("\n").map((x) => x.trim()).filter(Boolean);
    if (s.length < 1) return setError("List at least one strength (one per line).");
    if (i.length < 1) return setError("List at least one area for improvement (one per line).");
    if (overall < 6 && notes.trim().length < 20) return setError("Scores below 6.0 require an improvement plan in the notes.");
    setBusy(true);
    try {
      const done = await evaluationService.complete(evaluation.id, { scores, strengths: s, improvements: i, notes: notes.trim() });
      toast.success("Evaluation completed", `${staff?.displayName ?? "Staff member"} received an overall of ${done.overallScore}/10. Standing is unchanged and stays a separate decision.`);
      onCompleted(done);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save the evaluation.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} size="lg" title={`Complete evaluation: ${evaluation.period}`} description="Scores are 1–10. Anchor them to behaviour, not impressions." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" form="complete-eval" loading={busy}>Submit evaluation</Button></>}>
      <form id="complete-eval" onSubmit={submit} noValidate className="space-y-6">
        {staff && (
          <div className="flex items-center gap-3 rounded-2xl border border-border bg-surface-2/60 p-3">
            <Avatar name={staff.displayName} src={staff.avatar} size="md" />
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-fg">{staff.displayName}</p><p className="text-xs text-muted">Current: <StandingIcon standing={staff.standing} className="h-4 w-4" /> {standingMeta(staff.standing).label}</p></div>
            <div className="text-right"><p className="text-[11px] uppercase tracking-wider text-subtle">New overall</p><p className="font-display text-xl font-semibold text-fg">{overall.toFixed(1)} <span className="text-sm text-muted">/ 10</span></p></div>
          </div>
        )}
        {error && <p role="alert" className="rounded-xl border border-danger/30 bg-danger/8 px-3 py-2 text-sm text-danger">{error}</p>}
        <div className="grid gap-5 sm:grid-cols-2">
          {SCORE_LABELS.map(({ key, label }) => (
            <ScoreSlider key={key} label={label} value={scores[key]} onChange={(v) => setScores((s) => ({ ...s, [key]: v }))} />
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Strengths" htmlFor="ev-strengths" hint="One per line" required><Textarea id="ev-strengths" rows={4} value={strengths} onChange={(e) => setStrengths(e.target.value)} placeholder={"Calm under pressure\nGreat documentation"} /></Field>
          <Field label="Areas for improvement" htmlFor="ev-improvements" hint="One per line, phrased as goals" required><Textarea id="ev-improvements" rows={4} value={improvements} onChange={(e) => setImprovements(e.target.value)} placeholder={"Escalate borderline cases earlier"} /></Field>
        </div>
        <Field label="Notes" htmlFor="ev-notes" hint={overall < 6 ? "Required: include a concrete improvement plan for scores below 6.0." : "Context the next evaluator needs."}><Textarea id="ev-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </form>
    </Modal>
  );
}

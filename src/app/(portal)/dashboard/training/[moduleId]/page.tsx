"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Clock, RotateCcw, XCircle } from "lucide-react";
import type { TrainingProgressRecord } from "@/lib/types";
import { cn } from "@/lib/utils";
import { trainingService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { Markdown } from "@/components/ui/markdown";
import { ProgressBar } from "@/components/ui/progress";
import { EmptyState, ErrorState, Skeleton, SkeletonText } from "@/components/ui/feedback";
import { RequirePermission } from "@/components/domain/require-permission";
import { IconText } from "@/components/ui/icon";

export default function ModulePage() {
  return (
    <RequirePermission permission="view:training">
      <ModuleViewer />
    </RequirePermission>
  );
}

function ModuleViewer() {
  const { moduleId } = useParams<{ moduleId: string }>();
  const user = useCurrentUser();
  const toast = useToast();
  const [record, setRecord] = useState<TrainingProgressRecord | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<{ score: number; passed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const { data, loading, error, reload } = useAsync(async () => {
    const found = await trainingService.getModule(moduleId);
    if (!found) return null;
    const progress = await trainingService.getProgress(user.id);
    return { ...found, progress };
  }, [moduleId, user.id]);

  useEffect(() => {
    if (!data) return;
    const rec = data.progress.find((p) => p.moduleId === moduleId) ?? null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- A route change loads module progress into the assessment form.
    setRecord(rec);
    setAnswers({});
    setResult(null);
    if (!rec || rec.status === "not_started") void trainingService.startModule(user.id, moduleId).then(setRecord);
  }, [data, moduleId, user.id]);

  const next = useMemo(() => (data ? data.track.modules.find((m) => m.order === data.module.order + 1) ?? null : null), [data]);

  if (loading) return <Card padding="lg" className="mx-auto max-w-3xl"><Skeleton className="h-4 w-40" /><Skeleton className="mt-4 h-9 w-2/3" /><SkeletonText lines={10} className="mt-8" /></Card>;
  if (error) return <ErrorState onRetry={reload} />;
  if (!data) return <EmptyState emoji="" title="Module not found" description="This training module doesn't exist." action={<LinkButton href="/dashboard/training" variant="primary">Back to training</LinkButton>} />;

  const { module: mod, track } = data;
  const hasQuiz = mod.quiz.length > 0;
  const completed = record?.status === "completed";
  const answered = Object.keys(answers).length;

  const complete = async (score: number | null) => {
    setBusy(true);
    try {
      const rec = await trainingService.completeModule(user.id, mod.id, score);
      setRecord(rec);
      toast.success("Module completed ", next ? `Up next: ${next.title}` : `You've finished ${track.title}!`);
    } catch (e) {
      toast.error("Couldn't save progress", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const submitQuiz = async () => {
    if (answered < mod.quiz.length) {
      toast.warning("Answer every question", `${mod.quiz.length - answered} left to go.`);
      return;
    }
    const correct = mod.quiz.filter((q) => answers[q.id] === q.answerIndex).length;
    const score = Math.round((correct / mod.quiz.length) * 100);
    const passed = score >= mod.passingScore;
    setResult({ score, passed });
    if (passed) await complete(score);
    else toast.warning(`Scored ${score}% of ${mod.passingScore}% needed`, "Review the explanations and try again.");
    document.getElementById("quiz")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/dashboard/training" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-muted transition hover:text-fg"><ArrowLeft className="h-4 w-4" /> Training Center</Link>
      <Card padding="lg" className="animate-fade-in">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <IconText icon={track.icon} className="font-semibold text-accent">{track.title}</IconText>
          <span aria-hidden>·</span>
          <span>Module {mod.order} of {track.modules.length}</span>
          <Badge tone="neutral" size="sm" className="capitalize">{mod.type}</Badge>
          <span className="ml-auto flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{mod.durationMinutes} min</span>
        </div>
        <ProgressBar value={mod.order - (completed ? 0 : 1)} max={track.modules.length} size="xs" className="mt-3" />
        <h1 className="mt-5 font-display text-3xl font-semibold tracking-tight text-fg">{mod.title}</h1>
        <p className="mt-2 text-base text-muted">{mod.description}</p>
        {completed && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3.5 py-2.5 text-sm text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4" /> Completed{record?.score != null ? ` with ${record.score}%` : ""}. You can review it any time.
          </div>
        )}

        {mod.sections.map((s) => (
          <section key={s.id} className="mt-8">
            <h2 className="text-xl font-semibold text-fg">{s.heading}</h2>
            <Markdown content={s.body} className="mt-2" />
          </section>
        ))}

        {hasQuiz ? (
          <section id="quiz" className="mt-10 scroll-mt-24 border-t border-border pt-8">
            <h2 className="font-display text-2xl font-semibold text-fg">{mod.type === "assessment" ? "Assessment" : "Knowledge check"}</h2>
            <p className="mt-1 text-sm text-muted">{mod.quiz.length} questions · {mod.passingScore}% to pass · unlimited retakes.</p>
            {result && (
              <div className={cn("mt-4 flex items-start gap-3 rounded-2xl border p-4", result.passed ? "border-emerald-500/30 bg-emerald-500/8" : "border-amber-500/30 bg-amber-500/8")}>
                {result.passed ? <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-500" /> : <XCircle className="mt-0.5 h-5 w-5 text-amber-500" />}
                <div>
                  <p className="font-semibold text-fg">{result.passed ? `Passed with ${result.score}% ` : `${result.score}%. Not quite yet`}</p>
                  <p className="text-sm text-muted">{result.passed ? "Great work. This module is now marked complete." : `You need ${mod.passingScore}%. Check the explanations below and retake when ready.`}</p>
                </div>
              </div>
            )}
            <ol className="mt-6 space-y-6">
              {mod.quiz.map((q, qi) => {
                const chosen = answers[q.id];
                return (
                  <li key={q.id}>
                    <fieldset>
                      <legend className="text-[15px] font-semibold text-fg"><span className="mr-2 text-accent">{qi + 1}.</span>{q.prompt}</legend>
                      <div className="mt-3 grid gap-2">
                        {q.options.map((opt, oi) => {
                          const selected = chosen === oi;
                          const reveal = !!result;
                          const isCorrect = oi === q.answerIndex;
                          return (
                            <label key={oi} className={cn("flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm transition", reveal && isCorrect ? "border-emerald-500/50 bg-emerald-500/8" : reveal && selected && !isCorrect ? "border-red-500/50 bg-red-500/8" : selected ? "border-accent/60 bg-accent/8" : "border-border hover:border-border-strong hover:bg-surface-2")}>
                              <input type="radio" name={q.id} className="sr-only" checked={selected} disabled={!!result?.passed} onChange={() => setAnswers((a) => ({ ...a, [q.id]: oi }))} />
                              <span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-full border text-[10px] font-bold", selected ? "border-accent bg-accent text-white" : "border-border-strong text-transparent")}></span>
                              <span className="text-fg">{opt}</span>
                            </label>
                          );
                        })}
                      </div>
                      {result && <p className="mt-2 text-xs leading-5 text-muted"><span className="font-semibold text-fg">Why:</span> {q.explanation}</p>}
                    </fieldset>
                  </li>
                );
              })}
            </ol>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-muted">{answered} / {mod.quiz.length} answered</p>
              <div className="flex gap-2">
                {result && !result.passed && <Button variant="secondary" leftIcon={<RotateCcw className="h-4 w-4" />} onClick={() => { setAnswers({}); setResult(null); }}>Retake</Button>}
                {!result?.passed && <Button onClick={() => void submitQuiz()} loading={busy}>Submit answers</Button>}
              </div>
            </div>
          </section>
        ) : (
          !completed && (
            <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6">
              <p className="text-sm text-muted">Finished reading? Mark this module complete to record your progress.</p>
              <Button leftIcon={<CheckCircle2 className="h-4 w-4" />} onClick={() => void complete(null)} loading={busy}>Mark as complete</Button>
            </div>
          )
        )}

        <nav className="mt-8 flex flex-col-reverse gap-3 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
          <LinkButton href="/dashboard/training" variant="ghost" leftIcon={<ArrowLeft className="h-4 w-4" />}>All tracks</LinkButton>
          {next ? <LinkButton href={`/dashboard/training/${next.id}`} variant={completed ? "primary" : "secondary"} rightIcon={<ArrowRight className="h-4 w-4" />}>Next: {next.title}</LinkButton> : completed ? <Badge tone="success">Track complete </Badge> : null}
        </nav>
      </Card>
    </div>
  );
}

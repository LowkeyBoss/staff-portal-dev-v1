"use client";

import { useState } from "react";
import type { ApplicationProfileHistoryItem } from "@/lib/applications";
import { applicationSourceLabel } from "@/lib/application-sources";
import type { ApplicationHistoryViewState } from "@/lib/application-history-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { EmptyState, ErrorState, SkeletonCard } from "@/components/ui/feedback";
import { formatDate } from "@/lib/utils";
import { ClipboardList, LockKeyhole, ShieldCheck } from "lucide-react";

const STATUS_LABEL: Record<ApplicationProfileHistoryItem["status"], string> = {
  new: "New", reviewing: "Reviewing", shortlisted: "Shortlisted", declined: "Declined", accepted: "Accepted", withdrawn: "Withdrawn",
};

export function ApplicationHistoryPanel({
  state,
  isSelf,
  onRetry,
  retryEnabled = true,
}: {
  state: ApplicationHistoryViewState;
  isSelf: boolean;
  onRetry(): void;
  retryEnabled?: boolean;
}) {
  if (state.kind === "pending") {
    return <div role="status" aria-label="Loading application history" aria-busy="true"><SkeletonCard lines={4} /></div>;
  }
  if (state.kind === "privacy-denied") {
    return <AccessState
      icon={LockKeyhole}
      title="Application history is not shared"
      description="This profile's current privacy settings do not allow this history to be viewed. No response data was returned."
      onRetry={retryEnabled ? onRetry : undefined}
    />;
  }
  if (state.kind === "impersonation-blocked") {
    return <AccessState
      icon={LockKeyhole}
      title="Application history is hidden during impersonation"
      description="This is a read-only impersonation view. Application responses are not requested or displayed, even when the target would otherwise have access."
    />;
  }
  if (state.kind === "permission-denied") {
    return <AccessState
      icon={ShieldCheck}
      title="You can’t view this application history"
      description="Your current access does not allow this history to be viewed. No response data was returned."
      onRetry={retryEnabled ? onRetry : undefined}
    />;
  }
  if (state.kind === "error") {
    return <ErrorState title="Application history unavailable" description={state.message} onRetry={retryEnabled ? onRetry : undefined} />;
  }
  if (state.kind === "empty") {
    return <EmptyState
      icon={ClipboardList}
      compact
      title="No linked application history"
      description={isSelf ? "Your submitted application snapshots will appear here when one is linked to your staff profile." : "No application history is currently linked to this staff profile."}
    />;
  }
  return <div className="space-y-4" aria-label={`${state.items.length} application history ${state.items.length === 1 ? "record" : "records"}`}>
    {state.items.map((item) => <ApplicationHistoryCard key={item.submissionId} item={item} />)}
  </div>;
}

function AccessState({ icon: Icon, title, description, onRetry }: { icon: typeof LockKeyhole; title: string; description: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center rounded-2xl border border-border bg-surface-2/30 px-5 py-8 text-center">
      <span className="grid h-11 w-11 place-items-center rounded-xl bg-surface-2 text-muted"><Icon className="h-5 w-5" aria-hidden="true" /></span>
      <h3 className="mt-3 text-sm font-semibold text-fg">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm leading-6 text-muted">{description}</p>
      {onRetry && <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>Recheck access</Button>}
    </div>
  );
}

export function ApplicationHistoryCard({ item }: { item: ApplicationProfileHistoryItem }) {
  const [expanded, setExpanded] = useState(false);
  const formSourceVersion = sourceMetadataText(item.formSourceMetadata, "sourceVersion");
  const responseSourceVersion = sourceMetadataText(item.sourceMetadata, "sourceVersion");
  const formSourceId = sourceMetadataText(item.formSourceMetadata, "sourceId");
  const responseSourceId = sourceMetadataText(item.sourceMetadata, "sourceId");
  return (
    <article className="rounded-2xl border border-border bg-surface-2/35 p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-fg">{item.formTitle}</h3>
            <Badge tone="neutral" size="sm">Form · {applicationSourceLabel(item.formSource)}</Badge>
            <Badge tone="info" size="sm">Response · {applicationSourceLabel(item.source)}</Badge>
            <Badge tone={item.status === "accepted" ? "success" : item.status === "declined" ? "danger" : item.status === "new" ? "info" : "neutral"}>{STATUS_LABEL[item.status]}</Badge>
            {item.isDemo && <Badge tone="warning" size="sm">Synthetic demo</Badge>}
          </div>
          <p className="mt-1 text-xs text-muted">Version {item.formVersion}{formSourceVersion ? ` · original form version ${formSourceVersion}` : ""}{responseSourceVersion ? ` · response source version ${responseSourceVersion}` : ""} · submitted {formatDate(item.submittedAt, "long")} · {item.responseCount} {item.responseCount === 1 ? "response" : "responses"}{formSourceId ? ` · original form record ${formSourceId}` : ""}{responseSourceId ? ` · response record ${responseSourceId}` : ""}</p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setExpanded(true)}
          aria-haspopup="dialog"
          className="shrink-0"
        >
          View answers
        </Button>
      </div>
      {item.isDemo && <p className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/8 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">Fictional synthetic sample data only. This is not a real staff application or employment history.</p>}
      <Modal open={expanded} onClose={() => setExpanded(false)} title={`Historical application · ${item.formTitle}`} description={`Version ${item.formVersion} · submitted ${formatDate(item.submittedAt, "long")}`} size="lg">
        <div className="space-y-3" aria-label={`Answers for ${item.formTitle}, version ${item.formVersion}`}>
          {item.answers.map((answer) => <div key={answer.questionId}>
            <p className="text-xs font-medium text-muted">{answer.prompt}</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-fg">{renderAnswer(answer.answer)}</p>
          </div>)}
        </div>
      </Modal>
    </article>
  );
}

function sourceMetadataText(metadata: ApplicationProfileHistoryItem["sourceMetadata"], key: string): string | null {
  const value = metadata?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function renderAnswer(value: unknown): string {
  if (value === null || value === undefined || value === "") return "No answer";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.map((item) => String(item)).join(", ");
  if (typeof value === "object") return "Answer unavailable";
  return String(value);
}

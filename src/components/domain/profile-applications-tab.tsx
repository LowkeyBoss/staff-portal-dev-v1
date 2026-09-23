"use client";

import { useState } from "react";
import { ClipboardList, LockKeyhole, ShieldCheck } from "lucide-react";
import type { ApplicationProfileHistoryItem, ApplicationPrivacySetting } from "@/lib/applications";
import { applicationsService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useToast } from "@/components/ui/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Switch } from "@/components/ui/form";
import { ErrorState, SkeletonCard } from "@/components/ui/feedback";
import { formatDate } from "@/lib/utils";
import { IS_PRODUCTION } from "@/config/app.config";

const STATUS_LABEL: Record<ApplicationProfileHistoryItem["status"], string> = {
  new: "New", reviewing: "Reviewing", shortlisted: "Shortlisted", declined: "Declined", accepted: "Accepted", withdrawn: "Withdrawn",
};

export function ProfileApplicationsTab({ staffId, isSelf, readOnly }: { staffId: string; isSelf: boolean; readOnly: boolean }) {
  const toast = useToast();
  // Do not cache sensitive responses in the shared navigation cache.
  const history = useAsync(() => applicationsService.getProfileHistory(staffId), [staffId]);
  const privacy = useAsync(() => applicationsService.getPrivacy(), [staffId], { enabled: isSelf });
  const [saving, setSaving] = useState(false);

  const setVisibility = async (showHistory: boolean) => {
    setSaving(true);
    try {
      const next: ApplicationPrivacySetting = await applicationsService.setPrivacy(showHistory);
      privacy.setData(next);
      toast.success(showHistory ? "Application history shared" : "Application history hidden", showHistory ? "Authorized staff can now view your past application answers." : "Your past application answers are private to you again.");
      history.reload();
    } catch (error) {
      toast.error("Unable to update privacy", error instanceof Error ? error.message : undefined);
    } finally { setSaving(false); }
  };

  return (
    <div className="space-y-5">
      {isSelf && <Card>
        <CardHeader title="Application history privacy" description="Your submitted answers are private by default. Sharing makes them available only to staff with the application-history permission; explicit bypass permission is separately audited." icon={ShieldCheck} />
        {privacy.loading && !privacy.data ? <p className="text-sm text-muted">Loading your privacy setting…</p>
          : privacy.error && !privacy.data ? <ErrorState compact title="Privacy setting unavailable" description={privacy.error} onRetry={privacy.reload} />
            : privacy.data ? <>
              <Switch checked={privacy.data.showHistory} onChange={(value) => void setVisibility(value)} disabled={saving || readOnly || !privacy.data.editable} label="Let authorized staff view my application history" description="This can be changed at any time. Turning it off hides the history from viewers without bypass permission." />
              {readOnly && <p className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/8 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">Privacy settings cannot be changed during read-only impersonation.</p>}
            </> : null}
      </Card>}

      <Card>
        <CardHeader title={isSelf ? "Your application history" : "Application history"} description="Each response remains tied to the exact manual form version and question IDs used when it was submitted." icon={ClipboardList} />
        {!isSelf && <p className="mb-4 flex items-start gap-2 rounded-xl border border-border bg-surface-2/50 px-3.5 py-3 text-xs leading-5 text-muted"><LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-accent" />This history is visible only when the profile owner has opted in, or the viewer has the explicit audited privacy-bypass permission.</p>}
        {history.loading && !history.data ? <SkeletonCard lines={4} />
          : history.error && !history.data ? <ErrorState title="Application history unavailable" description={isSelf ? history.error : "The profile owner has not shared this history, or you do not have the required permission."} onRetry={history.reload} />
            : !history.data?.length ? <div className="rounded-xl border border-dashed border-border-strong bg-surface-2/30 px-4 py-8 text-center"><ClipboardList className="mx-auto h-7 w-7 text-subtle" /><p className="mt-2 text-sm font-medium text-fg">No linked application history</p><p className="mt-1 text-xs text-muted">Applications linked to this profile will appear here when access is allowed.</p></div>
              : <div className="space-y-4">{history.data.map((item) => <ApplicationHistoryCard key={item.submissionId} item={item} />)}</div>}
      </Card>
    </div>
  );
}

function ApplicationHistoryCard({ item }: { item: ApplicationProfileHistoryItem }) {
  return (
    <article className="rounded-2xl border border-border bg-surface-2/35 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="font-semibold text-fg">{item.formTitle}</h3><p className="mt-1 text-xs text-muted">Version {item.formVersion} · submitted {formatDate(item.submittedAt, "long")}</p></div>
        <div className="flex items-center gap-2"><Badge tone={item.status === "accepted" ? "success" : item.status === "declined" ? "danger" : item.status === "new" ? "info" : "neutral"}>{STATUS_LABEL[item.status]}</Badge>{item.isDemo && !IS_PRODUCTION && <Badge tone="warning" size="sm">Sample</Badge>}</div>
      </div>
      {item.isDemo && !IS_PRODUCTION && <p className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/8 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">Fictional sample data. This is not a real Pride Haven application record.</p>}
      <div className="mt-4 space-y-3 border-t border-border pt-4">
        {item.answers.map((answer) => <div key={answer.questionId}><p className="text-xs font-medium text-muted">{answer.prompt}</p><p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-fg">{renderAnswer(answer.answer)}</p></div>)}
      </div>
    </article>
  );
}

function renderAnswer(value: unknown): string {
  if (value === null || value === undefined || value === "") return "No answer";
  if (Array.isArray(value)) return value.map((item) => String(item)).join(", ");
  if (typeof value === "object") return "Answer unavailable";
  return String(value);
}

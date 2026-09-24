"use client";

import { ClipboardList } from "lucide-react";
import { ApplicationHistoryPanel } from "@/components/domain/application-history-panel";
import { Card, CardHeader } from "@/components/ui/card";
import { useAsync } from "@/hooks/use-async";
import { classifyApplicationHistory } from "@/lib/application-history-state";
import { applicationsService } from "@/services";

export function ProfileApplicationsTab({ staffId, isSelf, readOnly }: { staffId: string; isSelf: boolean; readOnly: boolean }) {
  // Responses are sensitive and deliberately bypass the shared navigation cache.
  // Impersonation is denied server-side and also avoids issuing an unnecessary read.
  const history = useAsync(() => applicationsService.getProfileHistory(staffId), [staffId], { enabled: !readOnly });
  const state = readOnly
    ? { kind: "impersonation-blocked" as const }
    : classifyApplicationHistory(history);
  const retry = () => {
    // Never leave stale response values on screen while rechecking authorization.
    history.setData(() => null);
    history.reload();
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title={isSelf ? "Your application history" : "Application history"}
          description="Each response is shown with the exact form version and question labels used when it was submitted."
          icon={ClipboardList}
        />
        {!isSelf && <p className="mb-4 rounded-xl border border-border bg-surface-2/50 px-3.5 py-3 text-xs leading-5 text-muted">
          This history is available only when the profile owner has opted in, or when the viewer has explicit audited bypass permission.
        </p>}
        <ApplicationHistoryPanel state={state} isSelf={isSelf} onRetry={retry} retryEnabled={!readOnly} />
      </Card>
    </div>
  );
}

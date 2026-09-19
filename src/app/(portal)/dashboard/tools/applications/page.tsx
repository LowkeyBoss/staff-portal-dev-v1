"use client";

import { useEffect, useState } from "react";
import { ClipboardList, DoorClosed, DoorOpen } from "lucide-react";
import { formatDate, formatRelative } from "@/lib/utils";
import { applicationsService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Switch, Textarea } from "@/components/ui/form";
import { ErrorState, SkeletonCard } from "@/components/ui/feedback";
import { cn } from "@/lib/utils";
import { RequirePermission } from "@/components/domain/require-permission";
import { ToolPage } from "@/components/domain/tool-page";

export default function ApplicationsToolPage() {
  return (
    <RequirePermission permission="manage:applications">
      <ToolPage title="Staff Applications" description="Control whether community members can submit staff applications, and what they're told while applications are closed." icon={ClipboardList}>
        <Applications />
      </ToolPage>
    </RequirePermission>
  );
}

function Applications() {
  const me = useCurrentUser();
  const toast = useToast();
  const { get } = useStaffDirectory();
  const { data, loading, error, reload, setData } = useAsync(() => applicationsService.get(), []);
  const [message, setMessage] = useState("");
  const [opensAt, setOpensAt] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data) {
      setMessage(data.closedMessage);
      setOpensAt(data.opensAt ? data.opensAt.slice(0, 10) : "");
    }
  }, [data]);

  if (loading) return <SkeletonCard lines={4} />;
  if (error || !data) return <ErrorState onRetry={reload} />;

  const toggle = async (open: boolean) => {
    setBusy(true);
    try {
      setData(await applicationsService.set({ open }, me.id));
      toast.success(open ? "Applications opened" : "Applications closed", open ? "Members can now submit staff applications." : "New applications are blocked.");
    } catch (e) {
      toast.error("Unable to update", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const saveDetails = async () => {
    setBusy(true);
    try {
      setData(await applicationsService.set({ closedMessage: message.trim(), opensAt: opensAt ? new Date(opensAt).toISOString() : null }, me.id));
      toast.success("Application settings saved");
    } catch (e) {
      toast.error("Unable to save", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card className={cn("border-2", data.open ? "border-emerald-500/40 bg-emerald-500/5" : "border-amber-500/40 bg-amber-500/5")}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <span className={cn("grid h-14 w-14 shrink-0 place-items-center rounded-2xl", data.open ? "bg-emerald-500/15 text-emerald-500" : "bg-amber-500/15 text-amber-500")}>
            {data.open ? <DoorOpen className="h-7 w-7" /> : <DoorClosed className="h-7 w-7" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-xl font-semibold text-fg">Applications are {data.open ? "open" : "closed"}</p>
            <p className="mt-0.5 text-sm text-muted">
              {data.open ? "Community members can submit staff applications right now." : "Members who try to apply see your closed message instead."}
            </p>
            <p className="mt-1 text-xs text-subtle">Last changed by {get(data.updatedBy)?.displayName ?? "an administrator"} · {formatRelative(data.updatedAt)}</p>
          </div>
          <Button variant={data.open ? "danger" : "primary"} loading={busy} onClick={() => void toggle(!data.open)} leftIcon={data.open ? <DoorClosed className="h-4 w-4" /> : <DoorOpen className="h-4 w-4" />}>
            {data.open ? "Close applications" : "Open applications"}
          </Button>
        </div>
      </Card>

      <Card>
        <CardHeader title="Closed message" description="Shown to members when they try to apply while applications are closed." />
        <Textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} aria-label="Closed message" />
        <div className="mt-4 grid gap-4 sm:grid-cols-[220px_minmax(0,1fr)] sm:items-end">
          <Field label="Reopening date (optional)" htmlFor="ap-date" hint="Displayed alongside the message.">
            <Input id="ap-date" type="date" value={opensAt} onChange={(e) => setOpensAt(e.target.value)} />
          </Field>
          <div className="flex justify-end"><Button loading={busy} onClick={() => void saveDetails()}>Save message</Button></div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Preview" description="What a member sees on the application form." />
        <div className="rounded-2xl border border-border bg-surface-2/60 p-5 text-center">
          {data.open ? (
            <>
              <Badge tone="success" className="mb-3">Now accepting applications</Badge>
              <p className="font-display text-lg font-semibold text-fg">Apply to join the Pride Haven staff team</p>
              <p className="mt-1 text-sm text-muted">Tell us why you'd be a great fit. Applications are reviewed by administrators.</p>
              <Button className="mt-4" disabled>Start application</Button>
            </>
          ) : (
            <>
              <Badge tone="warning" className="mb-3">Applications closed</Badge>
              <p className="text-sm leading-6 text-fg">{message || "Staff applications are currently closed."}</p>
              {opensAt && <p className="mt-2 text-xs text-muted">Reopening {formatDate(new Date(opensAt).toISOString(), "long")}</p>}
            </>
          )}
        </div>
      </Card>
    </div>
  );
}

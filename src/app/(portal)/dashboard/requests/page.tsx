"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Check, Inbox, MessageSquare, Plus, Search, X } from "lucide-react";
import type { RequestStatus, RequestType, StaffRequest } from "@/lib/types";
import { REQUEST_STATUS_META, REQUEST_TYPE_META } from "@/data/community";
import { cn, formatDate, formatRelative } from "@/lib/utils";
import { requestService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/tabs";
import { FilterChips } from "@/components/ui/controls";
import { Modal, ConfirmDialog } from "@/components/ui/modal";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/feedback";
import { RequestStatusBadge, RoleBadge } from "@/components/domain/badges";
import { Can, RequirePermission } from "@/components/domain/require-permission";
import { MetaIcon } from "@/components/ui/icon";

type Tab = "mine" | "queue";
type StatusFilter = RequestStatus | "all";
const TYPES = Object.keys(REQUEST_TYPE_META) as RequestType[];
const STATUSES = Object.keys(REQUEST_STATUS_META) as RequestStatus[];

export default function RequestsPage() {
  return (
    <RequirePermission permission="view:requests">
      <Requests />
    </RequirePermission>
  );
}

function Requests() {
  const user = useCurrentUser();
  const { can } = useAuth();
  const toast = useToast();
  const { get } = useStaffDirectory();
  const canReview = can("manage:requests");
  const [tab, setTab] = useState<Tab>("mine");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [composeOpen, setComposeOpen] = useState(false);
  const [decision, setDecision] = useState<{ request: StaffRequest; status: RequestStatus } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const { data, loading, error, reload, setData } = useAsync(() => (canReview ? requestService.listAll() : requestService.listMine(user.id)), [user.id, canReview], { key: `requests:${user.id}:${canReview}` });
  const mine = useMemo(() => (data ?? []).filter((r) => r.staffId === user.id), [data, user.id]);
  const queue = useMemo(() => (data ?? []).filter((r) => r.staffId !== user.id), [data, user.id]);
  const shown = (tab === "mine" ? mine : queue).filter((r) => status === "all" || r.status === status);
  const pendingCount = queue.filter((r) => r.status === "pending" || r.status === "under_review").length;

  const decide = async () => {
    if (!decision) return;
    if ((decision.status === "denied" || decision.status === "approved") && note.trim().length < 5) {
      toast.warning("Add a short note", "The requester will see it; a sentence is enough.");
      return;
    }
    setBusy(true);
    try {
      const updated = await requestService.updateStatus(decision.request.id, decision.status, user.id, note.trim());
      setData((d) => d?.map((r) => (r.id === updated.id ? updated : r)) ?? d);
      toast.success(`Request ${REQUEST_STATUS_META[decision.status].label.toLowerCase()}`, `${get(decision.request.staffId)?.displayName ?? "The requester"} has been notified.`);
      setDecision(null);
      setNote("");
    } catch (e) {
      toast.error("Unable to update request", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader eyebrow="Community" title="Staff Requests" description="Leave, schedule changes, promotion requests, concerns and technical issues, tracked from submission to decision." actions={<Can permission="create:requests"><Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setComposeOpen(true)}>New request</Button></Can>} />

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        {canReview ? (
          <Tabs<Tab> variant="pills" className="w-fit" ariaLabel="Request scope" value={tab} onChange={(v) => setTab(v)} items={[{ value: "mine", label: "My requests", count: mine.length }, { value: "queue", label: "Review queue", icon: Inbox, count: pendingCount }]} />
        ) : <div />}
        <FilterChips<StatusFilter> ariaLabel="Status" value={status} onChange={(v) => setStatus(v)} options={[{ value: "all", label: "All" }, ...STATUSES.map((s) => ({ value: s as StatusFilter, label: REQUEST_STATUS_META[s].label }))]} />
      </div>

      {loading ? (
        <SkeletonList rows={5} />
      ) : error ? (
        <ErrorState onRetry={reload} />
      ) : shown.length === 0 ? (
        <EmptyState icon={Inbox} emoji="" title={tab === "mine" ? "No requests yet" : "Queue is clear"} description={tab === "mine" ? "Need time off or want to raise something? Submit a request and track it here." : "No requests match this filter."} action={tab === "mine" && can("create:requests") ? <Button onClick={() => setComposeOpen(true)}>New request</Button> : undefined} />
      ) : (
        <ul className="stagger mx-auto max-w-4xl space-y-3">
          {shown.map((r) => {
            const t = REQUEST_TYPE_META[r.type];
            const requester = get(r.staffId);
            const reviewer = get(r.reviewerId);
            const actionable = tab === "queue" && canReview && (r.status === "pending" || r.status === "under_review");
            return (
              <li key={r.id} className="rounded-2xl border border-border bg-surface p-4 shadow-card sm:p-5">
                <div className="flex items-start gap-4">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-surface-2 text-xl" aria-hidden><MetaIcon name={t.icon} className="h-4 w-4" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-subtle">{t.label}</span>
                      <RequestStatusBadge status={r.status} />
                      <span className="ml-auto text-xs text-subtle" title={formatDate(r.createdAt, "long")}>{formatRelative(r.createdAt)}</span>
                    </div>
                    <h3 className="mt-1.5 text-base font-semibold text-fg">{r.title}</h3>
                    <p className="mt-1 text-sm leading-6 text-muted">{r.description}</p>
                    {(r.startDate || r.endDate) && <p className="mt-2 text-xs text-muted">{r.startDate ? formatDate(r.startDate, "medium") : "—"} → {r.endDate ? formatDate(r.endDate, "medium") : "—"}</p>}
                    {tab === "queue" && requester && (
                      <div className="mt-3 flex items-center gap-2 text-xs text-muted"><Avatar name={requester.displayName} src={requester.avatar} size="xs" />{requester.displayName}<RoleBadge role={requester.role} size="sm" short /></div>
                    )}
                    {r.reviewerNote && (
                      <div className="mt-3 flex gap-2.5 rounded-xl border border-border bg-surface-2/60 p-3">
                        <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                        <div className="min-w-0 text-sm"><p className="text-fg">{r.reviewerNote}</p><p className="mt-1 text-xs text-subtle">{reviewer?.displayName ?? "Reviewer"} · {formatDate(r.updatedAt, "medium")}</p></div>
                      </div>
                    )}
                    {actionable && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {r.status === "pending" && <Button size="xs" variant="secondary" leftIcon={<Search className="h-3.5 w-3.5" />} onClick={() => setDecision({ request: r, status: "under_review" })}>Mark under review</Button>}
                        <Button size="xs" variant="subtle" leftIcon={<Check className="h-3.5 w-3.5" />} onClick={() => setDecision({ request: r, status: "approved" })}>Approve</Button>
                        <Button size="xs" variant="ghost" className="text-danger hover:bg-danger/10" leftIcon={<X className="h-3.5 w-3.5" />} onClick={() => setDecision({ request: r, status: "denied" })}>Deny</Button>
                        <Button size="xs" variant="ghost" onClick={() => setDecision({ request: r, status: "resolved" })}>Resolve</Button>
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={!!decision}
        onClose={() => { setDecision(null); setNote(""); }}
        onConfirm={decide}
        loading={busy}
        tone={decision?.status === "denied" ? "danger" : "primary"}
        confirmLabel={decision ? `Mark as ${REQUEST_STATUS_META[decision.status].label}` : "Confirm"}
        title={decision ? `${REQUEST_STATUS_META[decision.status].label}: ${decision.request.title}` : ""}
        description={decision ? `From ${get(decision.request.staffId)?.displayName ?? "a staff member"}. They'll be notified of your decision.` : ""}
      >
        <Field label="Note to requester" htmlFor="rq-note" hint={decision?.status === "approved" || decision?.status === "denied" ? "Required" : "Optional"}>
          <Textarea id="rq-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add context for your decision…" />
        </Field>
      </ConfirmDialog>

      <ComposeRequest open={composeOpen} onClose={() => setComposeOpen(false)} onCreated={(r) => { setData((d) => [r, ...(d ?? [])]); setComposeOpen(false); setTab("mine"); }} />
    </div>
  );
}

function ComposeRequest({ open, onClose, onCreated }: { open: boolean; onClose(): void; onCreated(r: StaffRequest): void }) {
  const user = useCurrentUser();
  const toast = useToast();
  const [type, setType] = useState<RequestType>("leave");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const needsDates = type === "leave" || type === "schedule";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (title.trim().length < 5) errs.title = "Give your request a clear title (5+ characters).";
    if (description.trim().length < 20) errs.description = "Add a little more detail (20+ characters).";
    if (needsDates) {
      if (!startDate) errs.startDate = "Choose a start date.";
      if (type === "leave" && !endDate) errs.endDate = "Choose an expected return date.";
      if (startDate && endDate && endDate < startDate) errs.endDate = "Return date must be after the start date.";
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const created = await requestService.create({ staffId: user.id, type, title: title.trim(), description: description.trim(), startDate: needsDates && startDate ? new Date(startDate).toISOString() : null, endDate: needsDates && endDate ? new Date(endDate).toISOString() : null });
      toast.success("Request submitted", "Administration has been notified. You'll get an update here.");
      setTitle(""); setDescription(""); setStartDate(""); setEndDate(""); setType("leave");
      onCreated(created);
    } catch (err) {
      toast.error("Unable to submit request", err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="New request" description="Requests are reviewed by senior staff and administrators." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" form="compose-request" loading={busy}>Submit request</Button></>}>
      <form id="compose-request" onSubmit={submit} noValidate className="space-y-5">
        <fieldset>
          <legend className="mb-2 text-[13px] font-medium text-fg">Request type</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {TYPES.map((t) => {
              const m = REQUEST_TYPE_META[t];
              const active = type === t;
              return (
                <label key={t} className={cn("flex cursor-pointer items-start gap-2 rounded-xl border p-2.5 text-left transition", active ? "border-accent/60 bg-accent/8 ring-1 ring-accent/30" : "border-border hover:border-border-strong hover:bg-surface-2")}>
                  <input type="radio" name="request-type" className="sr-only" checked={active} onChange={() => setType(t)} />
                  <span className="text-lg leading-none" aria-hidden><MetaIcon name={m.icon} className="h-4 w-4" /></span>
                  <span className="min-w-0"><span className="block text-[13px] font-semibold leading-tight text-fg">{m.label}</span><span className="mt-0.5 hidden text-[11px] leading-4 text-muted sm:block">{m.description}</span></span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <Field label="Title" htmlFor="rq-title" required error={errors.title}><Input id="rq-title" value={title} onChange={(e) => setTitle(e.target.value)} invalid={!!errors.title} placeholder={type === "leave" ? "e.g. Exam leave, two weeks" : "Summarise your request"} /></Field>
        {needsDates && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={type === "leave" ? "Start date" : "Effective from"} htmlFor="rq-start" required error={errors.startDate}><Input id="rq-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} invalid={!!errors.startDate} /></Field>
            <Field label={type === "leave" ? "Expected return" : "Until (optional)"} htmlFor="rq-end" required={type === "leave"} error={errors.endDate}><Input id="rq-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} invalid={!!errors.endDate} /></Field>
          </div>
        )}
        <Field label="Details" htmlFor="rq-desc" required error={errors.description} hint={type === "leave" ? "Mention whether you can be pinged for emergencies and anything that needs cover." : undefined}><Textarea id="rq-desc" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} invalid={!!errors.description} /></Field>
      </form>
    </Modal>
  );
}

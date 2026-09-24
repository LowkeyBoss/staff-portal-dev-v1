"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowLeft, Clock, Crown, Flag, Globe, Hash, Heart, Mail, Pencil, ShieldCheck, Ticket, Zap } from "lucide-react";
import type { Evaluation, HistoryEvent, HistoryEventType, StaffRecord } from "@/lib/types";
import { IS_PRODUCTION } from "@/config/app.config";
import { mergeHistorySources, type StaffHistoryEntry } from "@/lib/staff-history";
import { recordTypeFromLegacy, severityFromLegacyWarning } from "@/lib/staff-records";
import type { IconName } from "@/config/icons";
import { rankVars } from "@/config/ranks";
import { ROLE_META, STANDING_META, canManageRole, roleRank, standingMeta, standingScoreLabel } from "@/lib/permissions";
import { formatDate, formatRelative, localTime, pluralize } from "@/lib/utils";
import { evaluationService, recordsService, settingsService, staffHistoryService, staffRecordsService, staffService, teamService, trainingService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";
import { useToast } from "@/components/ui/toast";
import { Avatar } from "@/components/ui/avatar";
import { Card, CardHeader } from "@/components/ui/card";
import { LinkButton } from "@/components/ui/button";
import { Tabs, type TabItem } from "@/components/ui/tabs";
import { EmptyState, ErrorState, Skeleton, SkeletonCard } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";
import { SelectMenu } from "@/components/ui/select-menu";
import { Modal } from "@/components/ui/modal";
import { LineChart } from "@/components/ui/charts";
import { ProgressBar, RadialProgress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { StaffHistoryTimeline } from "@/components/domain/staff-history-timeline";
import { RoleBadge, StandingBadge, StatusBadge, ToneChip } from "./badges";
import { EvaluationCard, EvaluationDetailModal } from "./evaluation-card";
import { IconText } from "@/components/ui/icon";
import { CoverImage } from "@/components/ui/media";
import { ProfileApplicationsTab } from "@/components/domain/profile-applications-tab";

type Tab = "overview" | "evaluations" | "training" | "records" | "history" | "applications";

export const HISTORY_META: Record<HistoryEventType, { label: string; icon: IconName; hex: string }> = {
  promotion: { label: "Promotion", icon: "historyPromotion", hex: "#34d399" },
  demotion: { label: "Demotion", icon: "historyDemotion", hex: "#fbbf24" },
  added: { label: "Joined staff", icon: "historyAdded", hex: "#a78bfa" },
  removed: { label: "Removed", icon: "historyRemoved", hex: "#f87171" },
  standing_change: { label: "Standing change", icon: "historyStanding", hex: "#60a5fa" },
  leave: { label: "Leave", icon: "historyLeave", hex: "#38bdf8" },
  return: { label: "Returned", icon: "historyReturn", hex: "#22d3ee" },
  milestone: { label: "Milestone", icon: "historyMilestone", hex: "#f472b6" },
};

export function historyTitle(type: HistoryEventType, from: string | null, to: string | null): string {
  const roleLabel = (v: string | null) => (v && v in ROLE_META ? ROLE_META[v as keyof typeof ROLE_META].label : v ?? "");
  const standingLabel = (v: string | null) => (v && v in STANDING_META ? STANDING_META[v as keyof typeof STANDING_META].label : v ?? "");
  switch (type) {
    case "promotion":
    case "demotion":
      return `${roleLabel(from)} → ${roleLabel(to)}`;
    case "standing_change":
      return `${standingLabel(from)} → ${standingLabel(to)}`;
    case "added":
      return `Joined as ${roleLabel(to)}`;
    case "removed":
      return `Removed from ${roleLabel(from)}`;
    case "leave":
      return "Placed on leave";
    case "return":
      return "Returned from leave";
    default:
      return "Milestone";
  }
}

export const RELATIONSHIP_LABELS: Record<string, string> = {
  partner: "Partner",
  spouse: "Spouse",
  queerplatonic: "Queerplatonic partner",
  best_friend: "Best friend",
  sibling: "Sibling",
  mentor: "Mentor",
  duo: "Moderation duo",
};

/**
 * Administrative records tab (Phase 4E). Holders of view:staff_records see
 * everything (warnings, concerns, private notes) and manage:staff_records can
 * write and resolve; members see their own warnings only, and can acknowledge.
 */
function RecordsTab({ staffId, records, canSeeAll, canWrite, onChanged }: { staffId: string; records: StaffRecord[]; canSeeAll: boolean; canWrite: boolean; onChanged(): void }) {
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  /**
   * Records written from a profile go through the same Staff Records service the
   * management tool uses, so they carry a type and severity level too. The legacy
   * warnings service is only used when a member is looking at their own file in
   * production (it is the surface that allows self-acknowledgement).
   */
  const create = async (input: { kind: "warning" | "concern" | "note"; severity: "verbal" | "documented" | "final" | null; title: string; body: string; reviewAt: string | null }) => {
    if (canSeeAll || !IS_PRODUCTION) {
      await staffRecordsService.create({
        staffId,
        recordType: recordTypeFromLegacy(input.kind, input.severity),
        severityLevel: severityFromLegacyWarning(input.severity),
        title: input.title,
        body: input.body,
        followUpAt: input.reviewAt,
        occurredAt: new Date().toISOString(),
        occurredHasTime: true,
      });
    } else {
      await recordsService.create({ staffId, ...input });
    }
    setCreating(false);
    onChanged();
    toast.success("Record saved");
  };
  const resolve = async (id: string, note: string) => {
    if (canSeeAll || !IS_PRODUCTION) await staffRecordsService.resolve(id, note);
    else await recordsService.resolve(id, note);
    onChanged();
    toast.success("Record resolved");
  };
  const acknowledge = async (id: string) => {
    if (canSeeAll || !IS_PRODUCTION) await staffRecordsService.acknowledge(id);
    else await recordsService.acknowledge(id);
    onChanged();
    toast.success("Acknowledged");
  };
  const open = records.filter((r) => r.status === "open");
  const closed = records.filter((r) => r.status !== "open");
  return (
    <div className="space-y-4">
      {!canSeeAll && <p className="rounded-xl border border-border bg-surface-2/60 p-3 text-sm text-muted">You are seeing your own warnings. Concerns and administrative notes are visible only to authorized staff.</p>}
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-fg">Open records ({open.length})</h2>
        {canWrite && <Button size="sm" variant="primary" onClick={() => setCreating(true)}>New record</Button>}
      </div>
      {open.length === 0 ? (
        <EmptyState compact emoji="" title="Nothing open" description="No open records for this member." />
      ) : (
        <div className="space-y-3">
          {open.map((record) => <RecordCard key={record.id} record={record} canSeeAll={canSeeAll} canWrite={canWrite} canAcknowledge={record.staffId === staffId} onResolve={resolve} onAcknowledge={acknowledge} />)}
        </div>
      )}
      {closed.length > 0 && (
        <Card padding="sm">
          <CardHeader title="Resolved" description={`${closed.length} record${closed.length === 1 ? "" : "s"} in the archive.`} />
          <div className="space-y-3">
            {closed.map((record) => <RecordCard key={record.id} record={record} canSeeAll={canSeeAll} canWrite={false} canAcknowledge={false} onResolve={resolve} onAcknowledge={acknowledge} />)}
          </div>
        </Card>
      )}
      {creating && <RecordForm onClose={() => setCreating(false)} onSave={create} />}
    </div>
  );
}

const RECORD_KIND_META = {
  warning: { label: "Warning", hex: "#fb923c" },
  concern: { label: "Concern", hex: "#fbbf24" },
  note: { label: "Admin note", hex: "#a78bfa" },
} as const;

function RecordCard({ record, canSeeAll, canWrite, canAcknowledge, onResolve, onAcknowledge }: {
  record: StaffRecord; canSeeAll: boolean; canWrite: boolean; canAcknowledge: boolean;
  onResolve(id: string, note: string): Promise<void>; onAcknowledge(id: string): Promise<void>;
}) {
  const [resolving, setResolving] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const kind = RECORD_KIND_META[record.kind];
  return (
    <Card padding="sm" className="p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider" style={{ background: `${kind.hex}22`, color: kind.hex }}>{kind.label}</span>
        {record.severity && <Badge tone={record.severity === "final" ? "danger" : record.severity === "documented" ? "warning" : "neutral"} size="sm">{record.severity}</Badge>}
        {record.status === "resolved" && <Badge tone="success" size="sm">Resolved</Badge>}
        {record.acknowledgedAt ? <Badge tone="info" size="sm">Acknowledged</Badge> : record.status === "open" && <Badge tone="warning" size="sm">Unacknowledged</Badge>}
      </div>
      <p className="mt-2 text-sm font-semibold text-fg">{record.title}</p>
      <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-muted">{record.body}</p>
      <p className="mt-2 text-xs text-subtle">
        Recorded {formatDate(record.createdAt, "medium")}
        {record.reviewAt ? ` · Review by ${formatDate(record.reviewAt, "medium")}` : ""}
        {record.status === "resolved" && record.resolutionNote ? ` · Resolution: ${record.resolutionNote}` : ""}
      </p>
      <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
        {canAcknowledge && !record.acknowledgedAt && (
          <Button size="xs" variant="secondary" onClick={() => void onAcknowledge(record.id)}>Acknowledge</Button>
        )}
        {canWrite && record.status === "open" && (
          <Button size="xs" variant="ghost" onClick={() => setResolving((r) => !r)}>{resolving ? "Cancel" : "Resolve"}</Button>
        )}
      </div>
      {resolving && (
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="How was this resolved?" aria-label="Resolution note" />
          <Button size="sm" loading={busy} disabled={note.trim().length < 4} onClick={async () => { setBusy(true); try { await onResolve(record.id, note.trim()); } finally { setBusy(false); } }}>Save</Button>
        </div>
      )}
    </Card>
  );
}

function RecordForm({ onClose, onSave }: { onClose(): void; onSave(input: { kind: "warning" | "concern" | "note"; severity: "verbal" | "documented" | "final" | null; title: string; body: string; reviewAt: string | null }): Promise<void> }) {
  const [kind, setKind] = useState<"warning" | "concern" | "note">("warning");
  const [severity, setSeverity] = useState<"verbal" | "documented" | "final">("documented");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [reviewAt, setReviewAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal open onClose={onClose} title="New record" description="Warnings, concerns and private admin notes. Notes are never shown to the member." size="sm"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" form="record-form" loading={busy}>Save record</Button></>}>
      <form id="record-form" onSubmit={async (e) => { e.preventDefault(); if (title.trim().length < 4 || body.trim().length < 4) return setError("Give the record a title and details."); setError(null); setBusy(true); try { await onSave({ kind, severity: kind === "warning" ? severity : null, title: title.trim(), body: body.trim(), reviewAt: reviewAt || null }); } catch (err) { setError(err instanceof Error ? err.message : "Unable to save."); setBusy(false); } }} noValidate className="space-y-4">
        {error && <p role="alert" className="rounded-xl border border-danger/30 bg-danger/8 px-3 py-2 text-sm text-danger">{error}</p>}
        <Field label="Kind" htmlFor="rec-kind">
          <SelectMenu ariaLabel="Record kind" id="rec-kind" value={kind} onChange={(v: string) => setKind(v as "warning" | "concern" | "note")} options={[{ value: "warning", label: "Warning" }, { value: "concern", label: "Concern" }, { value: "note", label: "Admin note (private)" }]} />
        </Field>
        {kind === "warning" && (
          <Field label="Severity" htmlFor="rec-sev" hint="Verbal: a recorded chat. Documented: formal written warning. Final: last step before demotion or removal.">
            <SelectMenu ariaLabel="Severity" id="rec-sev" value={severity} onChange={(v: string) => setSeverity(v as "verbal" | "documented" | "final")} options={[{ value: "verbal", label: "Verbal" }, { value: "documented", label: "Documented" }, { value: "final", label: "Final" }]} />
          </Field>
        )}
        <Field label="Title" htmlFor="rec-title" required><Input id="rec-title" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Details" htmlFor="rec-body" required><Textarea id="rec-body" rows={4} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
        <Field label="Review date (optional)" htmlFor="rec-review"><Input id="rec-review" type="date" value={reviewAt} onChange={(e) => setReviewAt(e.target.value)} /></Field>
      </form>
    </Modal>
  );
}

export function StaffProfileView({ staffId, backHref }: { staffId: string; backHref?: string }) {
  const me = useCurrentUser();
  const { appearance } = useTheme();
  const { can, readOnly } = useAuth();
  const toast = useToast();
  const { get } = useStaffDirectory();
  const isSelf = me.id === staffId;
  const canSeeEvaluations = isSelf || can("view:team_evaluations");
  const canSeeAllRecords = can("view:staff_records") && !readOnly;
  const canSeeHistory = isSelf || can("view:staff_history");
  // Follows the viewer's 12/24-hour preference wherever the portal shows a clock.
  const hourFormat: "12h" | "24h" = appearance.timeFormat === "24h" ? "24h" : "12h";
  const canSeeScore = isSelf || can("view:team_standings");
  const canSeeSensitive = isSelf || can("view:sensitive_info");
  const [tab, setTab] = useState<Tab>("overview");
  const [openEval, setOpenEval] = useState<Evaluation | null>(null);

  const { data, loading, error, reload, setData } = useAsync(async () => {
    const staff = await staffService.getById(staffId);
    if (!staff) return null;
    const [evaluations, tracks, progress, legacyHistory, links, records, managedHistory] = await Promise.all([
      canSeeEvaluations ? evaluationService.listForStaff(staffId) : Promise.resolve([] as Evaluation[]),
      trainingService.getTracks(),
      // Viewing another member's module detail needs a wider permission; the
      // profile still renders with a neutral training state instead of failing.
      trainingService.getProgress(staffId).catch(() => []),
      staffService.getHistory(staffId).catch(() => [] as HistoryEvent[]),
      settingsService.listLinks(staffId),
      // Staff Records are sensitive: without the permission the call fails
      // closed and the tab stays empty rather than leaking the file.
      (canSeeAllRecords || !IS_PRODUCTION
        ? staffRecordsService.list({ staffId })
        : recordsService.list(staffId)).catch(() => [] as StaffRecord[]),
      canSeeHistory
        ? staffHistoryService.list({ staffId }).catch(() => [] as StaffHistoryEntry[])
        : Promise.resolve([] as StaffHistoryEntry[]),
    ]);
    const team = await teamService.getForStaff(staffId).catch(() => null);
    // One ordering rule for the whole product: newest → oldest, by the stored
    // event moment, with a deterministic tiebreak. Insertion order is ignored.
    const history = mergeHistorySources(managedHistory, legacyHistory);
    return { staff, evaluations, tracks, progress, history, links, records, team };
  }, [staffId, canSeeEvaluations, canSeeAllRecords, canSeeHistory]);

  const acknowledge = async (id: string) => {
    const updated = await evaluationService.acknowledge(id);
    setData((d) => (d ? { ...d, evaluations: d.evaluations.map((e) => (e.id === id ? updated : e)) } : d));
    setOpenEval(updated);
    toast.success("Evaluation marked as read");
  };

  const relevantTracks = useMemo(() => (data ? data.tracks.filter((t) => roleRank(t.role) <= roleRank(data.staff.role)) : []), [data]);

  if (loading) return <ProfileSkeleton />;
  if (error) return <ErrorState onRetry={reload} />;
  if (!data) return <EmptyState emoji="" title="Staff member not found" description="They may have left the team or the link is out of date." action={<LinkButton href="/dashboard/directory" variant="primary">Back to directory</LinkButton>} />;

  const { staff, evaluations, progress, history, links, team } = data;
  const historyEmptyLabel = isSelf
    ? "Your promotions, milestones and recognition will appear here."
    : "Promotions, milestones and recognition recorded for this member will appear here.";
  const standing = standingMeta(staff.standing);
  const role = ROLE_META[staff.role];
  const completedEvals = evaluations.filter((e) => e.status === "completed");
  const canManage = !isSelf && can("manage:staff") && canManageRole(me.role, staff.role);

  const recordsVisible = isSelf || can("view:staff_records");
  const applicationsVisible = isSelf || can("view:staff_applications") || can("view:staff_applications_bypass");
  const tabs: TabItem<Tab>[] = [
    { value: "overview", label: "Overview" },
    ...(canSeeEvaluations ? [{ value: "evaluations" as const, label: "Evaluations", count: completedEvals.length }] : []),
    { value: "training", label: "Training" },
    ...(recordsVisible ? [{ value: "records" as const, label: "Records", count: data.records.length }] : []),
    { value: "history", label: "History", count: history.length },
    ...(applicationsVisible ? [{ value: "applications" as const, label: "Applications" }] : []),
  ];

  return (
    <div className="space-y-6">
      {backHref && (
        <Link href={backHref} className="inline-flex items-center gap-1.5 text-sm font-medium text-muted transition hover:text-fg">
          <ArrowLeft className="h-4 w-4" /> Back to directory
        </Link>
      )}

      {/* Header */}
      <Card padding="none" className="overflow-hidden">
        <div className="rank-gradient relative h-28 overflow-hidden sm:h-36" style={rankVars(staff.role)}>
          {staff.banner && <CoverImage src={staff.banner} className="absolute inset-0 opacity-60 mix-blend-luminosity" />}
          <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/25 to-transparent" aria-hidden />
        </div>
        <div className="px-5 pb-5 sm:px-8 sm:pb-7">
          {/* `relative` keeps the overlap row painted above the banner image. */}
          <div className="relative -mt-12 flex flex-col gap-4 sm:-mt-14 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-end gap-4">
              <Avatar name={staff.displayName} src={staff.avatar} size="2xl" status={staff.status} rank={staff.role} ring />
              <div className="pb-1">
                <h1 className="font-display text-2xl font-semibold tracking-tight text-fg sm:text-3xl">{staff.displayName}</h1>
                <p className="text-sm text-muted">@{staff.username}{staff.pronouns ? ` · ${staff.pronouns}` : ""}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 sm:pb-1">
              {isSelf && <LinkButton href="/dashboard/settings" variant="secondary" size="sm" leftIcon={<Pencil className="h-4 w-4" />}>Edit profile</LinkButton>}
              {canManage && <LinkButton href={`/dashboard/management?staff=${staff.id}`} variant="primary" size="sm" leftIcon={<Crown className="h-4 w-4" />}>Manage</LinkButton>}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <RoleBadge role={staff.role} />
            {team && (
              <Link href="/dashboard/teams" className="transition hover:opacity-80">
                <ToneChip color={team.color} icon="rankModerator" size="md">{team.name}{team.mentorIds.includes(staff.id) ? " · Mentor" : ""}</ToneChip>
              </Link>
            )}
            <StatusBadge status={staff.status} />
            <StandingBadge standing={staff.standing} score={canSeeScore ? staff.standingScore : undefined} />
          </div>
          {staff.bio && <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">{staff.bio}</p>}
          <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 text-sm md:grid-cols-4">
            <Meta icon={Hash} label="Mod ID" value={staff.modId} />
            <Meta icon={Clock} label="Staff since" value={`${formatDate(staff.staffSince, "medium")} · ${formatRelative(staff.staffSince).replace(" ago", "")}`} />
            {staff.timezone ? (
              <Meta icon={Globe} label="Local time" value={`${localTime(staff.timezone)} · ${staff.timezone.split("/").pop()?.replace(/_/g, " ")}`} />
            ) : (
              <Meta icon={Globe} label="Local time" value="Not shared" muted />
            )}
            {canSeeSensitive ? <Meta icon={Mail} label="Email" value={staff.email} /> : <Meta icon={Mail} label="Email" value="Restricted" muted />}
          </dl>
        </div>
      </Card>

      <Tabs<Tab> items={tabs} value={tab} onChange={(v) => setTab(v)} ariaLabel="Profile sections" />

      {tab === "overview" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader title="Activity trend" description="Weekly activity score, last 8 weeks" />
            <LineChart data={staff.statistics.activityTrend} labels={["8w", "7w", "6w", "5w", "4w", "3w", "2w", "Now"]} height={200} formatValue={(v) => `${v} pts`} />
            <div className="mt-5 grid grid-cols-3 gap-3">
              <Stat icon={Flag} label="Reports" value={staff.statistics.reportsHandled} />
              <Stat icon={Ticket} label="Tickets" value={staff.statistics.ticketsHandled} />
              <Stat icon={ShieldCheck} label="Moderations" value={staff.statistics.moderations} />
            </div>
          </Card>
          <div className="space-y-6">
            <Card>
              <CardHeader title="Standing" />
              <div className="flex items-center gap-4">
                <RadialProgress value={canSeeScore ? staff.standingScore ?? 0 : 0} max={10} size={80} stroke={8} color={standing.hex}>
                  <span className="font-display text-lg font-semibold text-fg">{canSeeScore ? standingScoreLabel(staff.standingScore) : "—"}</span>
                </RadialProgress>
                <div>
                  <IconText icon={standing.icon} className="font-semibold text-fg">{standing.label}</IconText>
                  <p className="mt-0.5 text-xs text-muted">{standing.description}</p>
                </div>
              </div>
              {canSeeScore && staff.standingHistory.filter((p) => p.score !== null).length > 1 && (
                <div className="mt-4">
                  <p className="mb-1 text-xs text-subtle">Performance history</p>
                  <p className="text-sm font-medium text-fg">{staff.standingHistory.filter((p) => p.score !== null).map((p) => p.score!.toFixed(1)).join("  →  ")}</p>
                </div>
              )}
            </Card>
            <Card>
              <CardHeader title="Training" />
              <ProgressBar value={staff.trainingProgress} label="Overall completion" showValue size="md" />
              <p className="mt-3 text-xs text-muted">{progress.filter((p) => p.status === "completed").length} modules completed across {pluralize(relevantTracks.length, "track")}.</p>
            </Card>
            {links.length > 0 && (
              <Card>
                <CardHeader title="Connections" description="Profiles linked to this staff member" icon={Heart} />
                <ul className="space-y-2">
                  {links.map((l) => {
                    const partner = l.staffId ? get(l.staffId) : null;
                    const label = RELATIONSHIP_LABELS[l.relationship] ?? "Connected";
                    const inner = (
                      <>
                        <span className="relative inline-flex">
                          <Avatar name={l.displayName} src={partner?.avatar ?? l.avatar} size="sm" rank={partner?.role} />
                          <span className="absolute -bottom-1 -right-1 grid h-4 w-4 place-items-center rounded-full bg-surface text-pink-500 ring-1 ring-border"><Heart className="h-2.5 w-2.5 fill-current" /></span>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-fg">{l.displayName}</span>
                          <span className="block truncate text-xs text-muted">{label}{l.since ? ` · since ${formatDate(l.since, "medium")}` : ""}{!l.staffId ? " · not on the team" : ""}</span>
                        </span>
                        {!l.confirmed && <Badge tone="warning" size="sm">Pending</Badge>}
                      </>
                    );
                    return (
                      <li key={l.id}>
                        {partner ? (
                          <Link href={`/dashboard/directory/${partner.id}`} className="flex items-center gap-3 rounded-xl border border-border p-2.5 transition hover:bg-surface-2">{inner}</Link>
                        ) : (
                          <div className="flex items-center gap-3 rounded-xl border border-border p-2.5">{inner}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {isSelf && <p className="mt-3 text-xs text-subtle">Manage your connections in Settings → Account.</p>}
              </Card>
            )}
            <Card>
              <CardHeader title="Engagement" />
              <div className="space-y-3 text-sm">
                <Row label="Activity score" value={<Badge tone={staff.statistics.activityScore >= 80 ? "success" : staff.statistics.activityScore >= 60 ? "info" : "warning"} size="sm"><Zap className="h-3 w-3" />{staff.statistics.activityScore}/100</Badge>} />
                <Row label="Messages (30d)" value={staff.statistics.messages30d.toLocaleString()} />
                <Row label="Voice hours (30d)" value={`${staff.statistics.voiceHours30d}h`} />
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === "evaluations" && (
        completedEvals.length === 0 ? (
          <EmptyState emoji="" title="No evaluations yet" description={isSelf ? "Your first evaluation will appear here once it's completed." : "This staff member hasn't been evaluated yet."} />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {completedEvals.map((e) => (
              <EvaluationCard key={e.id} evaluation={e} evaluator={get(e.evaluatorId)} onOpen={() => setOpenEval(e)} />
            ))}
          </div>
        )
      )}

      {tab === "training" && (
        <div className="grid gap-4 md:grid-cols-2">
          {relevantTracks.map((t) => {
            const done = t.modules.filter((m) => progress.some((p) => p.moduleId === m.id && p.status === "completed")).length;
            return (
              <Card key={t.id}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <IconText icon={t.icon} className="text-base font-semibold text-fg">{t.title}</IconText>
                    <p className="text-xs text-muted">{done} / {t.modules.length} modules completed</p>
                  </div>
                  {isSelf && <LinkButton href="/dashboard/training" size="xs" variant="ghost">Open</LinkButton>}
                </div>
                <ProgressBar value={done} max={t.modules.length} className="mt-3" />
                <ul className="mt-4 space-y-1.5">
                  {t.modules.map((m) => {
                    const rec = progress.find((p) => p.moduleId === m.id);
                    const st = rec?.status ?? "not_started";
                    return (
                      <li key={m.id} className="flex items-center justify-between gap-3 text-sm">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className={`h-2 w-2 shrink-0 rounded-full ${st === "completed" ? "bg-emerald-500" : st === "in_progress" ? "bg-amber-400" : "bg-surface-3 ring-1 ring-border-strong"}`} aria-hidden />
                          <span className="truncate text-fg">{m.title}</span>
                        </span>
                        <span className="shrink-0 text-xs text-subtle">{st === "completed" ? (rec?.score != null ? `${rec.score}%` : "Done") : st === "in_progress" ? "In progress" : "—"}</span>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            );
          })}
        </div>
      )}

      {tab === "records" && <RecordsTab staffId={staffId} records={data.records} canSeeAll={canSeeAllRecords} canWrite={can("manage:staff_records") && !readOnly} onChanged={reload} />}

      {tab === "history" && (
        history.length === 0 ? (
          <EmptyState emoji="" title="No history yet" description={historyEmptyLabel} />
        ) : (
          <Card>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-fg">Timeline</h2>
              <span className="text-xs text-subtle">Newest first · {history.length} event{history.length === 1 ? "" : "s"}</span>
            </div>
            <StaffHistoryTimeline
              entries={history}
              timeFormat={hourFormat}
              actorName={(id) => get(id ?? "")?.displayName ?? "Administration"}
              empty={<EmptyState emoji="" title="No history yet" description={historyEmptyLabel} />}
            />
          </Card>
        )
      )}

      {tab === "applications" && <ProfileApplicationsTab staffId={staffId} isSelf={isSelf} readOnly={readOnly} />}

      <EvaluationDetailModal evaluation={openEval} evaluator={openEval ? get(openEval.evaluatorId) : null} open={!!openEval} onClose={() => setOpenEval(null)} canAcknowledge={isSelf} onAcknowledge={acknowledge} />
    </div>
  );
}

function Meta({ icon: Icon, label, value, muted }: { icon: typeof Hash; label: string; value: string; muted?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-subtle"><Icon className="h-3 w-3" />{label}</dt>
      <dd className={`mt-0.5 truncate text-sm ${muted ? "italic text-subtle" : "text-fg"}`}>{value}</dd>
    </div>
  );
}
function Stat({ icon: Icon, label, value }: { icon: typeof Hash; label: string; value: number }) {
  return (
    <div className="rounded-xl border border-border bg-surface-2/60 p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted"><Icon className="h-3.5 w-3.5" />{label}</p>
      <p className="mt-1 font-display text-xl font-semibold text-fg">{value.toLocaleString()}</p>
    </div>
  );
}
function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted">{label}</span>
      <span className="font-medium text-fg">{value}</span>
    </div>
  );
}
function ProfileSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading profile">
      <Card padding="none" className="overflow-hidden">
        <Skeleton className="h-28 rounded-none sm:h-32" />
        <div className="px-5 pb-5 sm:px-8">
          <div className="-mt-12 flex items-end gap-4">
            <Skeleton className="h-28 w-28 rounded-[1.5rem]" />
            <div className="space-y-2 pb-1"><Skeleton className="h-6 w-48" /><Skeleton className="h-4 w-28" /></div>
          </div>
          <div className="mt-4 flex gap-2"><Skeleton className="h-6 w-28 rounded-full" /><Skeleton className="h-6 w-20 rounded-full" /><Skeleton className="h-6 w-32 rounded-full" /></div>
          <Skeleton className="mt-4 h-4 w-2/3" />
        </div>
      </Card>
      <Skeleton className="h-10 w-full max-w-md" />
      <div className="grid gap-6 lg:grid-cols-3"><SkeletonCard className="lg:col-span-2" lines={5} /><SkeletonCard /></div>
    </div>
  );
}

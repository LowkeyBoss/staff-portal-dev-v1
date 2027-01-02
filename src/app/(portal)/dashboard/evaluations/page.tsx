"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { CalendarPlus, ClipboardList, Users } from "lucide-react";
import type { Evaluation } from "@/lib/types";
import { canManageRole } from "@/lib/permissions";
import { evaluationService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { PageHeader, StatCard } from "@/components/ui/card";
import { Tabs } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { FilterChips, SearchInput } from "@/components/ui/controls";
import { EmptyState, ErrorState, SkeletonGrid } from "@/components/ui/feedback";
import { EvaluationCard, EvaluationDetailModal } from "@/components/domain/evaluation-card";
import { CompleteEvaluationModal, ScheduleEvaluationModal } from "@/components/domain/evaluation-forms";
import { RequirePermission } from "@/components/domain/require-permission";
import { Award, CalendarClock } from "lucide-react";

type Tab = "mine" | "team";
type StatusFilter = "all" | "completed" | "scheduled" | "unacknowledged";

export default function EvaluationsPage() {
  return (
    <RequirePermission permission="view:evaluations">
      <Suspense fallback={null}>
        <Evaluations />
      </Suspense>
    </RequirePermission>
  );
}

function Evaluations() {
  const user = useCurrentUser();
  const { can } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const params = useSearchParams();
  const { staff, get } = useStaffDirectory();
  const canTeam = can("view:team_evaluations");
  const canManage = can("manage:evaluations");
  const [tab, setTab] = useState<Tab>("mine");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Evaluation | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [completing, setCompleting] = useState<Evaluation | null>(null);

  const { data, loading, error, reload, setData } = useAsync(() => (canTeam ? evaluationService.listAll() : evaluationService.listForStaff(user.id)), [user.id, canTeam], { key: `evaluations:${user.id}:${canTeam}` });

  useEffect(() => {
    const id = params.get("open");
    if (id && data) {
      const found = data.find((e) => e.id === id);
      if (found) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- A deep-linked evaluation opens after the asynchronous evaluation list is available.
        setOpen(found);
        if (found.staffId !== user.id && canTeam) setTab("team");
      }
    }
  }, [params, data, user.id, canTeam]);

  const mine = useMemo(() => (data ?? []).filter((e) => e.staffId === user.id), [data, user.id]);
  const team = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data ?? []).filter((e) => {
      if (status === "completed" && e.status !== "completed") return false;
      if (status === "scheduled" && e.status === "completed") return false;
      if (status === "unacknowledged" && (e.acknowledged || e.status !== "completed")) return false;
      if (q && !`${get(e.staffId)?.displayName ?? ""} ${e.period}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data, status, query, get]);

  const shown = tab === "mine" ? mine : team;
  const unread = mine.filter((e) => e.status === "completed" && !e.acknowledged).length;
  const latest = mine.find((e) => e.status === "completed");

  const acknowledge = async (id: string) => {
    const updated = await evaluationService.acknowledge(id);
    setData((d) => d?.map((e) => (e.id === id ? updated : e)) ?? d);
    setOpen(updated);
    toast.success("Evaluation marked as read");
  };
  const closeModal = () => {
    setOpen(null);
    if (params.get("open")) router.replace("/dashboard/evaluations");
  };
  const manageable = staff.filter((s) => s.id !== user.id && canManageRole(user.role, s.role));

  return (
    <div>
      <PageHeader eyebrow="Performance" title="Evaluations" description="Quarterly reviews across moderation, communication, teamwork, activity and judgment." actions={canManage && tab === "team" ? <Button leftIcon={<CalendarPlus className="h-4 w-4" />} onClick={() => setScheduleOpen(true)}>Schedule evaluation</Button> : undefined} />

      {!loading && !error && tab === "mine" && (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <StatCard label="Latest score" value={latest && latest.overallScore !== null ? latest.overallScore.toFixed(1) : "—"} icon={Award} tone="accent" hint={latest ? latest.period : "No evaluations yet"} />
          <StatCard label="Completed" value={mine.filter((e) => e.status === "completed").length} icon={ClipboardList} tone="info" hint="All time" />
          <StatCard label="Awaiting your read" value={unread} icon={ClipboardList} tone={unread ? "warning" : "success"} hint={unread ? "Open to acknowledge" : "All acknowledged"} />
          <StatCard label="Next evaluation" value={latest?.nextEvaluationDate ? new Date(latest.nextEvaluationDate).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "TBD"} icon={CalendarClock} tone="pink" hint="Scheduled by your evaluator" />
        </div>
      )}

      {canTeam && (
        <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <Tabs<Tab> variant="pills" className="w-fit" ariaLabel="Evaluation scope" value={tab} onChange={(v) => setTab(v)} items={[{ value: "mine", label: "My evaluations", count: mine.length }, { value: "team", label: "Team evaluations", icon: Users, count: data?.length }]} />
          {tab === "team" && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <SearchInput value={query} onChange={setQuery} placeholder="Search by staff or period…" className="sm:w-64" />
              <FilterChips<StatusFilter> ariaLabel="Status" value={status} onChange={(v) => setStatus(v)} options={[{ value: "all", label: "All" }, { value: "completed", label: "Completed" }, { value: "scheduled", label: "Scheduled" }, { value: "unacknowledged", label: "Unread by staff" }]} />
            </div>
          )}
        </div>
      )}

      {loading ? (
        <SkeletonGrid count={4} className="xl:grid-cols-2" lines={4} />
      ) : error ? (
        <ErrorState onRetry={reload} />
      ) : shown.length === 0 ? (
        <EmptyState emoji="" title={tab === "mine" ? "No evaluations yet" : "No evaluations match"} description={tab === "mine" ? "Your first evaluation will appear here once your evaluator completes it." : "Try a different filter or schedule a new evaluation."} />
      ) : (
        <div className="stagger grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {shown.map((e) => (
            <EvaluationCard key={e.id} evaluation={e} staff={get(e.staffId)} evaluator={get(e.evaluatorId)} showStaff={tab === "team"} onOpen={() => setOpen(e)} onComplete={canManage && e.status !== "completed" ? () => setCompleting(e) : undefined} />
          ))}
        </div>
      )}

      <EvaluationDetailModal evaluation={open} staff={open && open.staffId !== user.id ? get(open.staffId) : null} evaluator={open ? get(open.evaluatorId) : null} open={!!open} onClose={closeModal} canAcknowledge={!!open && (open.staffId === user.id || canManage)} onAcknowledge={acknowledge} />
      <ScheduleEvaluationModal open={scheduleOpen} onClose={() => setScheduleOpen(false)} staff={manageable} onScheduled={(e) => setData((d) => [e, ...(d ?? [])])} />
      <CompleteEvaluationModal evaluation={completing} staff={completing ? get(completing.staffId) : null} open={!!completing} onClose={() => setCompleting(null)} onCompleted={(e) => setData((d) => d?.map((x) => (x.id === e.id ? e : x)) ?? d)} />
    </div>
  );
}

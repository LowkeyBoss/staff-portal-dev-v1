"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle, ArrowUpDown, ClipboardList, Crown, Eye, GraduationCap, History, KeyRound, MoreHorizontal, Pause, Play,
  Search, ShieldAlert, Trash2, UserCircle, UserPlus, Users,
} from "lucide-react";
import type { AccountStatus, Role, StaffMember, StaffStatus, Standing } from "@/lib/types";
import { ACCOUNT_STATUS_META, ROLE_META, ROLE_ORDER, STANDING_META, STANDING_ORDER, assignableRoles, canManageRole, compareStaff, roleRank } from "@/lib/permissions";
import { checkModuleAssignable, isWithinRankProgression, requirementLabel } from "@/lib/training";
import { formatDate } from "@/lib/utils";
import { sessionService, staffService, trainingService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useDebouncedValue, useMediaQuery } from "@/hooks/use-misc";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { PageHeader, StatCard } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/controls";
import { SelectMenu } from "@/components/ui/select-menu";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/form";
import { Avatar } from "@/components/ui/avatar";
import { Dropdown, DropdownItem, DropdownLabel, DropdownSeparator } from "@/components/ui/dropdown";
import { ProgressBar } from "@/components/ui/progress";
import { EmptyState, ErrorState, SkeletonList, SkeletonStats } from "@/components/ui/feedback";
import { TBody, Td, Th, THead, TableShell, Tr } from "@/components/ui/table";
import { AccountStatusBadge, RoleBadge, StandingBadge, StatusBadge } from "@/components/domain/badges";
import { ScheduleEvaluationModal } from "@/components/domain/evaluation-forms";
import { RequirePermission } from "@/components/domain/require-permission";
import { CoverImage } from "@/components/ui/media";

type Action =
  | { kind: "role" | "standing" | "leave" | "return" | "remove" | "training" | "evaluation" | "impersonate" | "disable" | "terminate" | "enable" | "rotate"; staff: StaffMember };

export default function ManagementPage() {
  return (
    <RequirePermission permission="view:management">
      <Suspense fallback={null}>
        <Management />
      </Suspense>
    </RequirePermission>
  );
}

function Management() {
  const me = useCurrentUser();
  const { can, readOnly, startImpersonation } = useAuth();
  const toast = useToast();
  const params = useSearchParams();
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<Role | "all">("all");
  const [status, setStatus] = useState<StaffStatus | "all">("all");
  const [sort, setSort] = useState<"rank" | "name">("rank");
  const [action, setAction] = useState<Action | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  // The Actions overlay opens at full size with no internal scroll. On narrow or
  // short viewports the items reflow into two columns instead of scrolling.
  const narrow = useMediaQuery("(max-width: 430px)");
  const short = useMediaQuery("(max-height: 720px)");
  const compactMenu = narrow || short;
  const debounced = useDebouncedValue(query, 200);
  const { data, loading, error, reload, setData } = useAsync(() => staffService.list({ includeTerminated: can("view:sensitive_info") }), [can], { key: "management:staff" });

  useEffect(() => {
    const id = params.get("staff");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- The URL can supply a staff search after client-side navigation.
    if (id) setQuery(id);
  }, [params]);

  const list = useMemo(() => {
    const q = debounced.trim().toLowerCase();
    return (data ?? [])
      .filter((s) => (role === "all" || s.role === role) && (status === "all" || s.status === status) && (!q || `${s.displayName} ${s.username} ${s.discordUsername} ${s.modId}`.toLowerCase().includes(q)))
      .sort((a, b) => (sort === "name" ? a.displayName.localeCompare(b.displayName) : compareStaff(a, b)));
  }, [data, debounced, role, status, sort]);

  const patch = (updated: StaffMember) => setData((d) => d?.map((s) => (s.id === updated.id ? updated : s)) ?? d);
  const stats = {
    total: data?.length ?? 0,
    active: data?.filter((s) => s.status === "active").length ?? 0,
    onLeave: data?.filter((s) => s.status === "on_leave").length ?? 0,
    attention: data?.filter((s) => roleRank(s.role) < roleRank("admin") && ["needs_improvement", "probation", "unsatisfactory"].includes(s.standing ?? "")).length ?? 0,
  };

  const impersonate = async (staff: StaffMember) => {
    try {
      await startImpersonation(staff.id);
      toast.success(`Now viewing as ${staff.displayName}`, "Read-only mode. A banner shows while impersonating.");
    } catch (e) {
      toast.error("Unable to start impersonation", e instanceof Error ? e.message : undefined);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Management"
        title="Staff Management"
        description="Roles, standing, leave, accounts, evaluations and training. Every sensitive action is confirmed and written to the audit log."
        actions={<Button leftIcon={<UserPlus className="h-4 w-4" />} onClick={() => setAddOpen(true)} disabled={readOnly || !can("manage:staff")}>Add staff member</Button>}
      />

      {loading ? <SkeletonStats /> : (
        <div className="stagger mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <StatCard label="Total staff" value={stats.total} icon={Users} tone="accent" />
          <StatCard label="Active" value={stats.active} icon={Play} tone="success" hint={`${Math.round((stats.active / Math.max(stats.total, 1)) * 100)}% of the team`} />
          <StatCard label="On leave" value={stats.onLeave} icon={Pause} tone="info" />
          <StatCard label="Needs attention" value={stats.attention} icon={AlertTriangle} tone={stats.attention ? "warning" : "success"} hint="Below satisfactory standing" />
        </div>
      )}

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchInput value={query} onChange={setQuery} placeholder="Search by name, username or mod ID…" className="lg:w-80" />
        {/* Rank filtering uses a select to match the Presence / Sort controls on small screens. */}
        <div className="grid gap-2 min-[420px]:grid-cols-3 lg:ml-auto lg:w-[30rem]">
          <SelectMenu<Role | "all"> ariaLabel="Filter by rank" value={role} onChange={(v) => setRole(v)} options={[{ value: "all", label: "All ranks" }, ...[...ROLE_ORDER].reverse().map((r) => ({ value: r as Role | "all", label: ROLE_META[r].short, icon: ROLE_META[r].icon, iconSrc: ROLE_META[r].customIcon, color: ROLE_META[r].hex }))]} />
          <SelectMenu ariaLabel="Filter by presence" value={status} onChange={(v) => setStatus(v)} options={[{ value: "all", label: "All presence" }, { value: "active", label: "Active", color: "#34d399" }, { value: "away", label: "Away", color: "#fbbf24" }, { value: "on_leave", label: "On leave", color: "#38bdf8" }, { value: "inactive", label: "Inactive", color: "#a1a1aa" }]} />
          <SelectMenu ariaLabel="Sort staff" value={sort} onChange={(v) => setSort(v)} options={[{ value: "rank", label: "Sort: Rank" }, { value: "name", label: "Sort: Name" }]} />
        </div>
      </div>

      {loading ? (
        <SkeletonList rows={8} />
      ) : error ? (
        <ErrorState onRetry={reload} />
      ) : list.length === 0 ? (
        <EmptyState icon={Search} title="No staff match" description="Try a different search or filter." action={<Button variant="secondary" onClick={() => { setQuery(""); setRole("all"); setStatus("all"); }}>Clear filters</Button>} />
      ) : (
        <TableShell>
          <THead><tr><Th>Staff member</Th><Th>Rank</Th><Th>Presence</Th><Th>Account</Th><Th>Standing</Th><Th>Training</Th><Th>Since</Th><Th className="text-right">Actions</Th></tr></THead>
          <TBody>
            {list.map((s) => {
              const manageable = s.id !== me.id && canManageRole(me.role, s.role);
              return (
                <Tr key={s.id}>
                  <Td>
                    <Link href={`/dashboard/directory/${s.id}`} className="flex items-center gap-3">
                      <Avatar name={s.displayName} src={s.avatar} size="sm" status={s.status} rank={s.role} />
                      <span className="min-w-0"><span className="block truncate font-medium text-fg">{s.displayName}{s.id === me.id && <span className="ml-1 text-xs text-accent">(you)</span>}</span><span className="block text-xs text-subtle">@{s.username} · {s.modId}</span></span>
                    </Link>
                  </Td>
                  <Td><RoleBadge role={s.role} size="sm" /></Td>
                  <Td><StatusBadge status={s.status} size="sm" /></Td>
                  <Td><AccountStatusBadge status={s.account.status} size="sm" /></Td>
                  <Td><StandingBadge standing={s.standing} score={s.standingScore} size="sm" /></Td>
                  <Td className="min-w-[120px]"><ProgressBar value={s.trainingProgress} size="xs" /><span className="mt-1 block text-[11px] text-subtle">{s.trainingProgress}%</span></Td>
                  <Td className="whitespace-nowrap text-xs">{formatDate(s.staffSince, "medium")}</Td>
                  <Td className="text-right">
                    {manageable && !readOnly ? (
                      <Dropdown
                        draggable
                        fit
                        static
                        title={s.displayName}
                        width={252}
                        menuClassName={compactMenu ? "grid grid-cols-2 gap-0.5" : undefined}
                        trigger={() => <Button size="icon-sm" variant="ghost" aria-label={`Actions for ${s.displayName}`}><MoreHorizontal className="h-4 w-4" /></Button>}
                      >
                        <DropdownLabel className="col-span-full">{s.displayName}</DropdownLabel>
                        <DropdownItem icon={UserCircle} href={`/dashboard/directory/${s.id}`}>View profile</DropdownItem>
                        <DropdownItem icon={History} href={`/dashboard/audit?target=${s.id}`}>View audit trail</DropdownItem>
                        <DropdownItem icon={Users} href={`/dashboard/teams`}>View team</DropdownItem>
                        <DropdownItem icon={Eye} onSelect={() => (can("view:impersonation") ? setAction({ kind: "impersonate", staff: s }) : undefined)} disabled={!can("view:impersonation")}>Impersonate (read-only)</DropdownItem>
                        <DropdownSeparator className="col-span-full" />
                        {/* Every sensitive item is gated by its own permission so a
                            partial grant can never leak a forbidden action. */}
                        <DropdownItem icon={ArrowUpDown} disabled={!can("manage:staff")} onSelect={() => (can("manage:staff") ? setAction({ kind: "role", staff: s }) : undefined)}>Change rank</DropdownItem>
                        <DropdownItem icon={Crown} disabled={!can("manage:standing")} onSelect={() => (can("manage:standing") ? setAction({ kind: "standing", staff: s }) : undefined)}>Change standing</DropdownItem>
                        <DropdownItem icon={ClipboardList} disabled={!can("manage:evaluations")} onSelect={() => (can("manage:evaluations") ? setAction({ kind: "evaluation", staff: s }) : undefined)}>Assign evaluation</DropdownItem>
                        <DropdownItem icon={GraduationCap} disabled={!(can("manage:training") || can("team:assign_training"))} onSelect={() => (can("manage:training") || can("team:assign_training") ? setAction({ kind: "training", staff: s }) : undefined)}>Assign training</DropdownItem>
                        <DropdownSeparator className="col-span-full" />
                        {s.status === "on_leave" ? <DropdownItem icon={Play} disabled={!can("manage:staff")} onSelect={() => (can("manage:staff") ? setAction({ kind: "return", staff: s }) : undefined)}>Return from leave</DropdownItem> : <DropdownItem icon={Pause} disabled={!can("manage:staff")} onSelect={() => (can("manage:staff") ? setAction({ kind: "leave", staff: s }) : undefined)}>Place on leave</DropdownItem>}
                        <DropdownItem icon={ShieldAlert} disabled={!can("manage:account_status")} onSelect={() => (can("manage:account_status") ? setAction({ kind: s.account.status === "disabled" ? "enable" : "disable", staff: s }) : undefined)}>{s.account.status === "disabled" ? "Re-enable account" : "Disable account"}</DropdownItem>
                        <DropdownItem icon={KeyRound} disabled={!can("manage:sessions")} onSelect={() => (can("manage:sessions") ? setAction({ kind: "rotate", staff: s }) : undefined)}>Rotate token version</DropdownItem>
                        <DropdownItem icon={ShieldAlert} danger disabled={!can("manage:account_status")} onSelect={() => (can("manage:account_status") ? setAction({ kind: "terminate", staff: s }) : undefined)}>Terminate account</DropdownItem>
                        <DropdownItem icon={Trash2} danger disabled={!can("manage:staff")} onSelect={() => (can("manage:staff") ? setAction({ kind: "remove", staff: s }) : undefined)}>Remove from staff</DropdownItem>
                      </Dropdown>
                    ) : (
                      <span className="text-xs text-subtle" title={readOnly ? "Read-only while impersonating" : s.id === me.id ? "You can't manage your own account" : "Above your management authority"}>—</span>
                    )}
                  </Td>
                </Tr>
              );
            })}
          </TBody>
        </TableShell>
      )}

      <ActionDialogs action={action} onClose={() => setAction(null)} onUpdated={patch} onRemoved={(id) => setData((d) => d?.filter((s) => s.id !== id) ?? d)} allStaff={data ?? []} onImpersonate={(s) => void impersonate(s)} />
      <AddStaffModal open={addOpen} onClose={() => setAddOpen(false)} allStaff={data ?? []} onAdded={(s) => { setData((d) => [...(d ?? []), s]); setAddOpen(false); toast.success(`${s.displayName} added to the team`, `${ROLE_META[s.role].label} · temporary password must be changed at first sign-in.`); }} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Action dialogs                                                     */
/* ------------------------------------------------------------------ */
function ActionDialogs({ action, onClose, onUpdated, onRemoved, allStaff, onImpersonate }: { action: Action | null; onClose(): void; onUpdated(s: StaffMember): void; onRemoved(id: string): void; allStaff: StaffMember[]; onImpersonate(s: StaffMember): void }) {
  const me = useCurrentUser();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [newRole, setNewRole] = useState<Role>("moderator");
  const [newStanding, setNewStanding] = useState<Standing>("satisfactory");
  const [trackId, setTrackId] = useState("");
  const [moduleIds, setModuleIds] = useState<string[]>([]);
  const [dueDate, setDueDate] = useState("");
  const [confirmRole, setConfirmRole] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  // The assignable curriculum comes from the live catalog, so a newly published
  // track is assignable here without a redeploy.
  const { data: catalog } = useAsync(async () => trainingService.getTracks(), [], { key: "management:training-catalog", enabled: action?.kind === "training" });

  useEffect(() => {
    if (!action) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Switching the management action resets its independent form fields.
    setBusy(false);
    setNote("");
    setConfirmRole(false);
    if (action.kind === "role") {
      const options = assignableRoles(me.role).filter((r) => r !== action.staff.role);
      const idx = roleRank(action.staff.role) + 1;
      setNewRole(options.find((r) => roleRank(r) === idx) ?? options[0] ?? "moderator");
    }
    if (action.kind === "standing") {
      setNewStanding(action.staff.standing ?? "satisfactory");
    }
    setActionError(null);
    setModuleIds([]);
    setTrackId("");
    if (action.kind === "training") {
      setDueDate(new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10));
    }
  }, [action, me.role]);

  // Default to the first track this member can actually receive. Derived during
  // render (not in an effect) so the select is already correct on first paint.
  const activeTrackId = trackId || (action?.kind === "training"
    ? ((catalog ?? []).find((t) => checkModuleAssignable(t, action.staff).ok && isWithinRankProgression(t, action.staff.role))?.id ?? "")
    : "");

  const run = async (fn: () => Promise<void>, success: string) => {
    setBusy(true);
    setActionError(null);
    try {
      await fn();
      toast.success(success);
      onClose();
    } catch (e) {
      // The dialog is still open: the failure belongs beside the action that
      // caused it, not in a toast behind the overlay.
      setActionError(e instanceof Error ? e.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  };

  if (!action) return null;
  const { staff } = action;
  const setStatus = (s: StaffStatus, label: string) => run(async () => onUpdated(await staffService.setStatus(staff.id, s, me.id, note)), label);

  return (
    <>
      <Modal open={action.kind === "role" && !confirmRole} onClose={onClose} size="sm" title={`Change rank: ${staff.displayName}`} description={`Currently ${ROLE_META[staff.role].label}.`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={() => setConfirmRole(true)} disabled={newRole === staff.role}>Continue</Button></>}>
        <div className="space-y-4">
          <Field label="New rank" htmlFor="mg-role">
            <SelectMenu<Role> ariaLabel="New rank" value={newRole} onChange={setNewRole} options={assignableRoles(me.role).filter((r) => r !== staff.role).map((r) => ({ value: r, label: ROLE_META[r].label, icon: ROLE_META[r].icon, iconSrc: ROLE_META[r].customIcon, color: ROLE_META[r].hex, description: ROLE_META[r].description }))} />
          </Field>
          <Field label="Reason (recorded in the audit log)" htmlFor="mg-note"><Textarea id="mg-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Completed the Academy with 92% and two strong evaluations." /></Field>
        </div>
      </Modal>
      <ConfirmDialog open={action.kind === "role" && confirmRole} onClose={() => setConfirmRole(false)} loading={busy} tone={roleRank(newRole) < roleRank(staff.role) ? "danger" : "primary"} confirmLabel={roleRank(newRole) > roleRank(staff.role) ? "Promote" : "Change rank"} title={`Are you sure you want to ${roleRank(newRole) > roleRank(staff.role) ? "promote" : "demote"} ${staff.displayName}?`} description={<span className="flex flex-wrap items-center justify-center gap-2 sm:justify-start"><RoleBadge role={staff.role} size="sm" /> <span aria-hidden>→</span> <RoleBadge role={newRole} size="sm" /></span>} error={actionError} onConfirm={() => run(async () => onUpdated(await staffService.changeRole(staff.id, newRole, me.id, note)), `${staff.displayName} is now ${ROLE_META[newRole].label}`)} />

      <Modal open={action.kind === "standing"} onClose={onClose} size="sm" error={actionError} title={`Change standing: ${staff.displayName}`} description="A standing decision is its own record: pick the level and state the reason. Evaluations never change standing." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={() => { if (note.trim().length < 4) { setActionError("Give a short reason (at least 4 characters) for this standing decision."); return; } void run(async () => onUpdated(await staffService.changeStanding(staff.id, newStanding, 0, me.id, note.trim())), `Standing updated to ${STANDING_META[newStanding].label}`); }}>Save standing</Button></>}>
        <div className="space-y-4">
          <Field label="Standing" htmlFor="mg-standing" hint={staff.standing ? `Currently ${STANDING_META[staff.standing].label}.` : "No standing on record yet."}>
            <SelectMenu<Standing> ariaLabel="Standing" value={newStanding} onChange={(v) => setNewStanding(v)} options={STANDING_ORDER.map((s) => ({ value: s, label: STANDING_META[s].label, icon: STANDING_META[s].icon, color: STANDING_META[s].hex, description: STANDING_META[s].description }))} />
          </Field>
          <Field label="Reason (required, recorded in the audit log)" htmlFor="mg-snote" required><Textarea id="mg-snote" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Missed two consecutive shifts without notice; probation with a four week review." /></Field>
        </div>
      </Modal>

      <ConfirmDialog open={action.kind === "leave"} onClose={onClose} loading={busy} confirmLabel="Place on leave" title={`Place ${staff.displayName} on leave?`} description="Activity minimums pause and their standing is frozen until they return." onConfirm={() => setStatus("on_leave", `${staff.displayName} placed on leave`)}>
        <Field label="Note" htmlFor="mg-lnote"><Input id="mg-lnote" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Expected return, reason…" /></Field>
      </ConfirmDialog>
      <ConfirmDialog open={action.kind === "return"} onClose={onClose} loading={busy} confirmLabel="Mark as returned" title={`Welcome ${staff.displayName} back?`} description="Their presence returns to Active and activity tracking resumes." onConfirm={() => setStatus("active", `${staff.displayName} marked as returned`)} />
      <ConfirmDialog open={action.kind === "remove"} onClose={onClose} loading={busy} error={actionError} tone="danger" confirmLabel="Remove from staff" title={`Remove ${staff.displayName} from the staff team?`} description="This removes their rank and portal access. The removal is written to the audit log and cannot be undone from the portal." onConfirm={() => run(async () => { await staffService.remove(staff.id, me.id, note); onRemoved(staff.id); }, `${staff.displayName} removed from staff`)}>
        <Field label="Reason (required)" htmlFor="mg-rnote"><Textarea id="mg-rnote" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </ConfirmDialog>

      <ConfirmDialog open={action.kind === "impersonate"} onClose={onClose} loading={busy} confirmLabel="Start impersonation" title={`View the portal as ${staff.displayName}?`} description="Impersonation is strictly read-only: every management action is blocked, sensitive fields are hidden unless you are the Owner, and the session is recorded in the audit log with a persistent banner." onConfirm={async () => { onClose(); onImpersonate(staff); }} />

      <ConfirmDialog open={action.kind === "disable"} onClose={onClose} loading={busy} error={actionError} tone="danger" confirmLabel="Disable account" title={`Disable ${staff.displayName}'s account?`} description="They keep their rank but cannot sign in. Their token version is rotated, so any active session is closed immediately. They'll see a 'temporarily disabled' screen with your reason." onConfirm={() => run(async () => onUpdated(await sessionService.setAccountStatus(staff.id, "disabled", note || "Temporarily disabled pending administrator review.", me.id)), "Account disabled")}>
        <Field label="Reason shown to the member" htmlFor="mg-dnote"><Textarea id="mg-dnote" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Pending review of extended inactivity." /></Field>
      </ConfirmDialog>
      <ConfirmDialog open={action.kind === "terminate"} onClose={onClose} loading={busy} error={actionError} tone="danger" confirmLabel="Terminate account" title={`Terminate ${staff.displayName}'s account?`} description="Access is permanently revoked and the reason and date are shown to them at sign-in." onConfirm={() => run(async () => onUpdated(await sessionService.setAccountStatus(staff.id, "terminated", note, me.id)), "Account terminated")}>
        <Field label="Reason and date (required)" htmlFor="mg-tnote"><Textarea id="mg-tnote" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </ConfirmDialog>
      <ConfirmDialog open={action.kind === "enable"} onClose={onClose} loading={busy} confirmLabel="Re-enable account" title={`Re-enable ${staff.displayName}'s account?`} description="They'll be able to sign in again with their existing credentials." onConfirm={() => run(async () => onUpdated(await sessionService.setAccountStatus(staff.id, "active", "", me.id)), "Account re-enabled")} />
      <ConfirmDialog open={action.kind === "rotate"} onClose={onClose} loading={busy} error={actionError} tone="danger" confirmLabel="Rotate token version" title={`Rotate ${staff.displayName}'s token version?`} description="Every access token currently issued to this account becomes invalid immediately. They'll be signed out on all devices and must authenticate again." onConfirm={() => run(async () => { await sessionService.rotateTokenVersion(staff.id, me.id); }, "Token version rotated. All sessions closed")} />

      <Modal
        open={action.kind === "training"}
        onClose={onClose}
        size="md"
        error={actionError}
        title={`Assign training: ${staff.displayName}`}
        description="They'll be notified and the deadline appears in their Training Centre. Rank progression is enforced by the server as well as this picker."
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button
              loading={busy}
              disabled={!activeTrackId || moduleIds.length === 0}
              onClick={() => {
                if (!dueDate) { setActionError("Pick a due date."); return; }
                void run(async () => {
                  await trainingService.assign({
                    staffId: staff.id, trackId: activeTrackId, moduleIds,
                    dueDate: new Date(`${dueDate}T23:00:00`).toISOString(), note: null,
                  });
                }, "Training assigned");
              }}
            >
              Assign {moduleIds.length || ""} module{moduleIds.length === 1 ? "" : "s"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Training track" htmlFor="mg-track">
            <SelectMenu
              ariaLabel="Training track"
              value={activeTrackId}
              onChange={(v) => { setTrackId(v); setModuleIds([]); }}
              options={(catalog ?? []).map((t) => ({ value: t.id, label: t.title, description: `${t.modules.length} modules · ${requirementLabel(t)}` }))}
            />
          </Field>
          <Field label="Modules" htmlFor="mg-module" hint="Only modules at this member's rank or below can be selected.">
            {(() => {
              const track = (catalog ?? []).find((t) => t.id === activeTrackId) ?? null;
              if (!track) return <p className="text-sm text-muted">Loading the training catalog…</p>;
              const check = checkModuleAssignable(track, staff);
              if (!check.ok) return <p role="alert" className="rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">{check.reason}</p>;
              const options = track.modules.filter((m) => m.status !== "archived" && isWithinRankProgression(track, staff.role));
              if (options.length === 0) return <p className="text-sm text-muted">No assignable modules for this member in that track.</p>;
              return (
                <ul className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                  {options.map((m) => (
                    <li key={m.id}>
                      <Checkbox
                        checked={moduleIds.includes(m.id)}
                        onChange={() => setModuleIds((prev) => (prev.includes(m.id) ? prev.filter((x) => x !== m.id) : [...prev, m.id]))}
                        label={<span className="min-w-0"><span className="block truncate font-medium text-fg">{m.order}. {m.title}</span><span className="block text-[11px] text-subtle">{m.durationMinutes} min · {m.type}</span></span>}
                        className="w-full rounded-xl border border-border bg-surface-2/40 p-2.5 transition hover:border-accent/40"
                      />
                    </li>
                  ))}
                </ul>
              );
            })()}
          </Field>
          <Field label="Due date" htmlFor="mg-due"><Input id="mg-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>
        </div>
      </Modal>

      <ScheduleEvaluationModal open={action.kind === "evaluation"} onClose={onClose} staff={allStaff.filter((s) => canManageRole(me.role, s.role) && s.id !== me.id)} initialStaffId={staff.id} onScheduled={() => undefined} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  Add staff member                                                   */
/* ------------------------------------------------------------------ */
function readFileAsDataUrl(file: File, limitMb = 1.5): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > limitMb * 1_000_000) return reject(new Error(`Keep images under ${limitMb} MB.`));
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.readAsDataURL(file);
  });
}

function AddStaffModal({ open, onClose, onAdded, allStaff }: { open: boolean; onClose(): void; onAdded(s: StaffMember): void; allStaff: StaffMember[] }) {
  const me = useCurrentUser();
  const toast = useToast();
  const empty = { displayName: "", username: "", discordUsername: "", discordId: "", birthday: "", birthYear: "", staffSince: "", role: "junior_mod" as Role, pronouns: "they/them", timezone: "America/New_York", tempPassword: "", avatar: "", banner: "", sendWelcome: true };
  const [form, setForm] = useState(empty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Form-level failures (validation summary or a refused create) stay in the modal.
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof empty>(key: K, value: (typeof empty)[K]) => setForm((f) => ({ ...f, [key]: value }));

  useEffect(() => {
    if (open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Each opening starts a fresh new-staff form with a new temporary password.
      setForm({ ...empty, staffSince: new Date().toISOString().slice(0, 10), tempPassword: `PH-${Math.random().toString(36).slice(2, 8).toUpperCase()}!2026` });
      setErrors({});
      setFormError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);


  const submit = async () => {
    const e: Record<string, string> = {};
    if (form.displayName.trim().length < 2) e.displayName = "Enter the member's display name.";
    if (!/^[a-z0-9_.]{3,20}$/i.test(form.username.trim())) e.username = "3–20 characters: letters, numbers, dots or underscores.";
    if (form.discordUsername.trim().length < 2) e.discordUsername = "Enter their Discord username.";
    if (!/^\d{15,20}$/.test(form.discordId.trim())) e.discordId = "Discord ID must be the 15–20 digit snowflake.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.birthday)) e.birthday = "Use MM-DD (e.g. 09-12).";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.staffSince)) e.staffSince = "Use MM-DD-YYYY (e.g. 09-12-2026).";
    if (form.tempPassword.length < 10) e.tempPassword = "At least 10 characters; they must change it at first sign-in.";
    if (form.avatar && !/^https?:\/\//.test(form.avatar) && !form.avatar.startsWith("data:")) e.avatar = "Use a URL or upload a file.";
    setErrors(e);
    setFormError(null);
    if (Object.keys(e).length) {
      setFormError(`Check the highlighted fields: ${Object.keys(e).length} need attention.`);
      return;
    }
    setBusy(true);
    try {
      const [mm, dd] = form.birthday.split("-");
      const [smm, sdd, syyyy] = form.staffSince.split("-");
      const created = await staffService.add(
        {
          displayName: form.displayName.trim(),
          username: form.username.trim(),
          discordUsername: form.discordUsername.trim(),
          discordId: form.discordId.trim(),
          role: form.role,
          pronouns: form.pronouns.trim(),
          timezone: form.timezone,
          birthday: `${mm}-${dd}`,
          birthYear: form.birthYear ? Number(form.birthYear) : null,
          staffSince: new Date(`${syyyy}-${smm}-${sdd}T12:00:00`).toISOString(),
          tempPassword: form.tempPassword,
          avatar: form.avatar || null,
          banner: form.banner || null,
        },
        me.id,
      );
      toast.success("Staff member created", `${created.displayName} can now sign in with their temporary password.`);
      onAdded(created);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Unable to create this staff member. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const upload = async (key: "avatar" | "banner", file: File | undefined) => {
    if (!file) return;
    try {
      set(key, await readFileAsDataUrl(file));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "That file could not be read.");
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      error={formError}
      title="Add staff member"
      description="Creates their account, assigns a rank and issues a temporary password they must change at first sign-in."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} leftIcon={<UserPlus className="h-4 w-4" />} onClick={() => void submit()}>Create account</Button></>}
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_240px]">
        <div className="space-y-6">
          <fieldset className="space-y-4">
            <legend className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-subtle">Identity</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Display name" htmlFor="add-display" required error={errors.displayName}><Input id="add-display" value={form.displayName} onChange={(e) => set("displayName", e.target.value)} invalid={!!errors.displayName} placeholder="Alex Rivera" /></Field>
              <Field label="Pronouns" htmlFor="add-pronouns"><Input id="add-pronouns" value={form.pronouns} onChange={(e) => set("pronouns", e.target.value)} /></Field>
              <Field label="Website username" htmlFor="add-username" required error={errors.username} hint="Used to sign in to the portal."><Input id="add-username" value={form.username} onChange={(e) => set("username", e.target.value)} invalid={!!errors.username} placeholder="alex" /></Field>
              <Field label="Time zone" htmlFor="add-tz"><SelectMenu ariaLabel="Time zone" value={form.timezone} onChange={(v) => set("timezone", v)} options={["America/Los_Angeles", "America/Denver", "America/Chicago", "America/New_York", "America/Vancouver", "Europe/London", "Europe/Dublin", "Europe/Paris", "Europe/Berlin", "Europe/Stockholm", "Asia/Kolkata", "Asia/Tokyo", "Africa/Lagos", "Australia/Sydney", "Pacific/Honolulu", "UTC"].map((tz) => ({ value: tz, label: tz.replace(/_/g, " ") }))} /></Field>
            </div>
          </fieldset>

          <fieldset className="space-y-4 border-t border-border pt-5">
            <legend className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-subtle">Discord</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Discord username" htmlFor="add-du" required error={errors.discordUsername}><Input id="add-du" value={form.discordUsername} onChange={(e) => set("discordUsername", e.target.value)} invalid={!!errors.discordUsername} placeholder="alexrivera" /></Field>
              <Field label="Discord ID" htmlFor="add-did" required error={errors.discordId} hint="Right-click their profile → Copy User ID."><Input id="add-did" value={form.discordId} onChange={(e) => set("discordId", e.target.value)} invalid={!!errors.discordId} placeholder="123456789012345678" /></Field>
            </div>
          </fieldset>

          <fieldset className="space-y-4 border-t border-border pt-5">
            <legend className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-subtle">Role & dates</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Rank" htmlFor="add-role" required>
                <SelectMenu<Role> ariaLabel="Rank" value={form.role} onChange={(v) => set("role", v)} options={assignableRoles(me.role).map((r) => ({ value: r, label: ROLE_META[r].label, icon: ROLE_META[r].icon, iconSrc: ROLE_META[r].customIcon, color: ROLE_META[r].hex, description: ROLE_META[r].description }))} />
              </Field>
              <Field label="Birthday (MM-DD)" htmlFor="add-bday" required error={errors.birthday}>
                <Input id="add-bday" value={form.birthday} onChange={(ev) => set("birthday", ev.target.value)} invalid={!!errors.birthday} placeholder="09-12" />
              </Field>
              <Field label="Birth year (optional)" htmlFor="add-byear" hint="Used to show the age they're turning.">
                <Input id="add-byear" value={form.birthYear} onChange={(ev) => set("birthYear", ev.target.value.replace(/[^\d]/g, "").slice(0, 4))} placeholder="2005" />
              </Field>
              <Field label="Staff join date (MM-DD-YYYY)" htmlFor="add-since" required error={errors.staffSince} className="sm:col-span-2">
                <Input id="add-since" value={form.staffSince} onChange={(ev) => set("staffSince", ev.target.value)} invalid={!!errors.staffSince} placeholder="09-12-2026" />
              </Field>
            </div>
          </fieldset>

          <fieldset className="space-y-4 border-t border-border pt-5">
            <legend className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-subtle">Credentials</legend>
            <Field label="Temporary password" htmlFor="add-pw" required error={errors.tempPassword} hint="Share it privately. They must change it at first sign-in.">
              <div className="flex gap-2">
                <Input id="add-pw" value={form.tempPassword} onChange={(e) => set("tempPassword", e.target.value)} invalid={!!errors.tempPassword} className="font-mono" />
                <Button variant="secondary" onClick={() => set("tempPassword", `PH-${Math.random().toString(36).slice(2, 8).toUpperCase()}!${new Date().getFullYear()}`)}>Generate</Button>
              </div>
            </Field>
            <Checkbox checked={form.sendWelcome} onChange={(v) => set("sendWelcome", v)} label="Notify administrators that a new staff account was created" />
          </fieldset>

          <fieldset className="space-y-4 border-t border-border pt-5">
            <legend className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-subtle">Images (optional)</legend>
            <p className="text-xs text-muted">Leave empty and we&apos;ll generate a themed avatar and banner for them automatically.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Profile picture" htmlFor="add-avatar" error={errors.avatar}>
                <Input id="add-avatar" value={form.avatar.startsWith("data:") ? "(uploaded file)" : form.avatar} onChange={(e) => set("avatar", e.target.value)} placeholder="https://…" invalid={!!errors.avatar} />
              </Field>
              <Field label="Banner image" htmlFor="add-banner"><Input id="add-banner" value={form.banner.startsWith("data:") ? "(uploaded file)" : form.banner} onChange={(e) => set("banner", e.target.value)} placeholder="https://…" /></Field>
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-border-strong px-3 text-sm font-medium text-fg transition hover:bg-surface-2">
                Upload picture<input type="file" accept="image/*" className="sr-only" onChange={(e) => void upload("avatar", e.target.files?.[0])} />
              </label>
              <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-border-strong px-3 text-sm font-medium text-fg transition hover:bg-surface-2">
                Upload banner<input type="file" accept="image/*" className="sr-only" onChange={(e) => void upload("banner", e.target.files?.[0])} />
              </label>
              {(form.avatar || form.banner) && <Button variant="ghost" size="sm" onClick={() => { set("avatar", ""); set("banner", ""); }}>Clear images</Button>}
            </div>
          </fieldset>
        </div>

        {/* Live preview */}
        <aside className="lg:sticky lg:top-0 lg:self-start">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-subtle">Preview</p>
          <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-card">
            <div className="rank-gradient relative h-20" style={{ "--rank": ROLE_META[form.role].hex, "--rank-2": ROLE_META[form.role].hex2 } as React.CSSProperties}>
              {form.banner && <CoverImage src={form.banner} className="absolute inset-0 opacity-70" />}
            </div>
            <div className="p-4">
              <span className="-mt-10 inline-flex"><Avatar name={form.displayName || "New Staff"} src={form.avatar || null} size="lg" rank={form.role} ring /></span>
              <p className="mt-2 truncate font-display text-base font-semibold text-fg">{form.displayName || "Display name"}</p>
              <p className="truncate text-xs text-muted">@{form.username || "username"}{form.pronouns ? ` · ${form.pronouns}` : ""}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <RoleBadge role={form.role} size="sm" />
                <AccountStatusBadge status="active" size="sm" />
              </div>
              <dl className="mt-4 space-y-1.5 border-t border-border pt-3 text-xs text-muted">
                <div className="flex justify-between gap-2"><dt>Discord</dt><dd className="truncate text-fg">{form.discordUsername || "—"}</dd></div>
                <div className="flex justify-between gap-2"><dt>Discord ID</dt><dd className="truncate font-mono text-fg">{form.discordId || "—"}</dd></div>
                <div className="flex justify-between gap-2"><dt>Birthday</dt><dd className="text-fg">{form.birthday || "—"}</dd></div>
                <div className="flex justify-between gap-2"><dt>Joined</dt><dd className="text-fg">{form.staffSince || "—"}</dd></div>
              </dl>
            </div>
          </div>
          <p className="mt-3 flex items-start gap-2 text-[11px] leading-5 text-subtle"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> The account is created with status <span className="font-medium text-fg">{ACCOUNT_STATUS_META.active.label}</span> and token version 1.</p>
        </aside>
      </div>
    </Modal>
  );
}

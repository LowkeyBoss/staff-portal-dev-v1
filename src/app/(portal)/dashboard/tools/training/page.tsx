"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Archive, ArchiveRestore, ArrowDown, ArrowUp, ChevronRight, Eye, FileText, GripVertical, ListChecks, Plus, Save,
  Trash2, TriangleAlert, X,
} from "lucide-react";
import type { QuizQuestion, Role, StaffMember, TrainingContentStatus, TrainingModule, TrainingModuleType, TrainingRequirement, TrainingTrack } from "@/lib/types";
import { ROLE_META, ROLE_ORDER, roleRank } from "@/lib/permissions";
import { TRAINING_MODULE_TYPES, TRACK_STATUS_META, estimateModuleMinutes, requirementLabel, trackAccentVars, trainingModuleTypeMeta } from "@/lib/training";
import { cn, formatDate, pluralize } from "@/lib/utils";
import { staffService, trainingService } from "@/services";
import type { TrainingModuleInput, TrainingTrackInput } from "@/services/types";
import { useAsync } from "@/hooks/use-async";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { SearchInput } from "@/components/ui/controls";
import { SelectMenu } from "@/components/ui/select-menu";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/form";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/feedback";
import { ToolPage } from "@/components/domain/tool-page";
import { RequirePermission } from "@/components/domain/require-permission";
import { MetaIcon } from "@/components/ui/icon";

const ACCENTS = ["#a78bfa", "#60a5fa", "#34d399", "#fbbf24", "#f472b6", "#22d3ee", "#f87171", "#a1a1aa"];
const ICON_KEYS = ["graduation", "eventTraining", "statusNeedsImprovement", "resources", "handbook", "shield", "sparkles", "clipboard"];

type StatusFilter = "all" | TrainingContentStatus;

export default function TrainingBuilderPage() {
  return (
    <RequirePermission permission="view:training_builder">
      <TrainingBuilder />
    </RequirePermission>
  );
}

function TrainingBuilder() {
  const { can, readOnly } = useAuth();
  const toast = useToast();
  const { data, loading, error, reload } = useAsync(async () => trainingService.listCatalog(), [], { key: "tool:training-builder" });
  const { data: directory } = useAsync(async () => staffService.list(), [], { key: "tool:training-builder:directory" });
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [trackDraft, setTrackDraft] = useState<TrainingTrack | "new" | null>(null);
  const [moduleDraft, setModuleDraft] = useState<{ track: TrainingTrack; module: TrainingModule | null } | null>(null);
  const [preview, setPreview] = useState<{ track: TrainingTrack; module?: TrainingModule } | null>(null);
  const [deleting, setDeleting] = useState<TrainingTrack | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);

  const mayEdit = !readOnly && can("edit:training_tracks");
  const mayCreate = !readOnly && can("create:training_tracks");
  const mayPublish = !readOnly && (can("publish:training_tracks") || can("publish:training_modules"));
  const mayArchive = !readOnly && (can("archive:training_tracks") || can("archive:training_modules"));

  const tracks = data ?? [];
  const q = query.trim().toLowerCase();
  const visible = tracks
    .filter((track) => (status === "all" ? true : track.status === status))
    .filter((track) => !q || `${track.title} ${track.description} ${track.modules.map((module) => module.title).join(" ")}`.toLowerCase().includes(q));

  const act = async (fn: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await fn();
      reload();
      toast.success(success);
      return true;
    } catch (e) {
      toast.error("Action failed", e instanceof Error ? e.message : undefined);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const moveTrack = async (trackId: string, direction: -1 | 1) => {
    const order = tracks.map((track) => track.id);
    const index = order.indexOf(trackId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target]!, order[index]!];
    await act(() => trainingService.reorderTracks(order), "Order updated");
  };

  const moveModule = async (track: TrainingTrack, moduleId: string, direction: -1 | 1) => {
    const order = [...track.modules].sort((a, b) => a.order - b.order).map((module) => module.id);
    const index = order.indexOf(moduleId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target]!, order[index]!];
    await act(() => trainingService.reorderModules(track.id, order), "Module order updated");
  };

  const dropOn = async (targetId: string) => {
    if (!dragging || dragging === targetId) return;
    const order = tracks.map((track) => track.id);
    const from = order.indexOf(dragging);
    const to = order.indexOf(targetId);
    if (from < 0 || to < 0) return;
    order.splice(to, 0, ...order.splice(from, 1));
    setDragging(null);
    await act(() => trainingService.reorderTracks(order), "Order updated");
  };

  return (
    <ToolPage
      title="Training Builder"
      description="Author the curriculum: tracks, modules, requirements and lifecycle. Drafts and archived content live here only — members only ever see published training."
      icon={ListChecks}
      actions={mayCreate ? <Button variant="primary" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setTrackDraft("new")}>New track</Button> : undefined}
    >
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <SelectMenu
            ariaLabel="Filter by status"
            className="w-44"
            value={status}
            onChange={(value) => setStatus(value as StatusFilter)}
            options={[
              { value: "all", label: "All statuses" },
              { value: "published", label: "Published" },
              { value: "draft", label: "Draft" },
              { value: "archived", label: "Archived" },
            ]}
          />
          <span className="text-xs text-subtle">{pluralize(tracks.length, "track")} · {tracks.reduce((count, track) => count + track.modules.length, 0)} modules</span>
        </div>
        <SearchInput value={query} onChange={setQuery} placeholder="Search tracks and modules…" className="lg:w-72" ariaLabel="Search the curriculum" />
      </div>

      {loading && tracks.length === 0 && <SkeletonList rows={4} />}
      {error && <ErrorState onRetry={reload} />}
      {!loading && !error && visible.length === 0 && (
        <EmptyState
          icon={ListChecks}
          title={tracks.length === 0 ? "No training tracks yet" : "Nothing matches that filter"}
          description={tracks.length === 0 ? "Create the first track to start building the curriculum." : "Try a different search or status filter."}
          action={mayCreate && tracks.length === 0 ? <Button variant="primary" onClick={() => setTrackDraft("new")}>New track</Button> : undefined}
        />
      )}

      <div className="space-y-3">
        {visible.map((track) => {
          const open = expanded === track.id;
          const meta = TRACK_STATUS_META[track.status];
          return (
            <Card
              key={track.id}
              padding="sm"
              className={cn("p-4 transition", dragging === track.id && "opacity-60")}
              style={trackAccentVars(track) as React.CSSProperties}
              {...(mayEdit ? {
                onDragOver: (event: React.DragEvent) => event.preventDefault(),
                onDrop: () => void dropOn(track.id),
              } : {})}
            >
              <div className="flex flex-wrap items-start gap-3">
                {mayEdit && (
                  <span
                    draggable
                    onDragStart={() => setDragging(track.id)}
                    onDragEnd={() => setDragging(null)}
                    role="button"
                    tabIndex={0}
                    aria-label={`Drag ${track.title} to reorder`}
                    title="Drag to reorder"
                    className="mt-1 cursor-grab rounded-lg border border-border p-1 text-subtle hover:text-fg active:cursor-grabbing"
                  >
                    <GripVertical className="h-4 w-4" />
                  </span>
                )}
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white" style={{ background: `linear-gradient(135deg, ${track.accent}, color-mix(in oklab, ${track.accent} 45%, #0b0a12))` }}>
                  <MetaIcon name={track.icon} className="h-4.5 w-4.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate font-display text-base font-semibold text-fg">{track.title}</h2>
                    <Badge tone={meta.tone} size="sm">{meta.label}</Badge>
                    <Badge tone="neutral" size="sm">{requirementLabel(track)}</Badge>
                    {track.eligibleStaffIds.length > 0 && <Badge tone="info" size="sm">{pluralize(track.eligibleStaffIds.length, "named person", "named people")}</Badge>}
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm text-muted">{track.description || "No description yet."}</p>
                  <p className="mt-1 text-xs text-subtle">
                    Order {track.order} · {pluralize(track.modules.length, "module")} · updated {formatDate(track.updatedAt, "short")}
                    {track.modules.some((module) => module.status !== "published") ? " · contains unpublished modules" : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {mayEdit && <>
                    <Button size="xs" variant="ghost" aria-label={`Move ${track.title} up`} disabled={busy} onClick={() => void moveTrack(track.id, -1)}><ArrowUp className="h-3.5 w-3.5" /></Button>
                    <Button size="xs" variant="ghost" aria-label={`Move ${track.title} down`} disabled={busy} onClick={() => void moveTrack(track.id, 1)}><ArrowDown className="h-3.5 w-3.5" /></Button>
                  </>}
                  <Button size="xs" variant="ghost" leftIcon={<Eye className="h-3.5 w-3.5" />} onClick={() => setPreview({ track })}>Preview</Button>
                  {mayEdit && <Button size="xs" variant="subtle" onClick={() => setTrackDraft(track)}>Edit</Button>}
                  {mayPublish && track.status !== "published" && track.status !== "archived" && (
                    <Button size="xs" variant="primary" disabled={busy} onClick={() => void act(() => trainingService.setTrackStatus(track.id, "published"), "Track published")}>Publish</Button>
                  )}
                  {mayPublish && track.status === "published" && (
                    <Button size="xs" variant="ghost" disabled={busy} onClick={() => void act(() => trainingService.setTrackStatus(track.id, "draft"), "Returned to draft")}>Unpublish</Button>
                  )}
                  {mayArchive && track.status !== "archived" && (
                    <Button size="xs" variant="ghost" leftIcon={<Archive className="h-3.5 w-3.5" />} disabled={busy} onClick={() => void act(() => trainingService.setTrackStatus(track.id, "archived"), "Track archived")}>Archive</Button>
                  )}
                  {mayArchive && track.status === "archived" && (
                    <Button size="xs" variant="ghost" leftIcon={<ArchiveRestore className="h-3.5 w-3.5" />} disabled={busy} onClick={() => void act(() => trainingService.setTrackStatus(track.id, "draft"), "Track restored to draft")}>Restore</Button>
                  )}
                  {mayArchive && (
                    <Button size="xs" variant="ghost" aria-label={`Delete ${track.title}`} disabled={busy} onClick={() => { setDeleting(track); setDeleteError(null); }}><Trash2 className="h-3.5 w-3.5" /></Button>
                  )}
                  <Button size="xs" variant="ghost" aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} modules of ${track.title}`} onClick={() => setExpanded(open ? null : track.id)}>
                    <ChevronRight className={cn("h-4 w-4 transition-transform motion-reduce:transition-none", open && "rotate-90")} />
                  </Button>
                </div>
              </div>

              {open && (
                <div className="mt-4 border-t border-border pt-3">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-subtle">Modules</p>
                    {mayEdit && can("create:training_modules") && (
                      <Button size="xs" variant="subtle" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setModuleDraft({ track, module: null })}>Add module</Button>
                    )}
                  </div>
                  {track.modules.length === 0 ? (
                    <p className="text-sm text-muted">No modules yet. A track publishes only once at least one module is published.</p>
                  ) : (
                    <ul className="space-y-2">
                      {[...track.modules].sort((a, b) => a.order - b.order).map((module) => {
                        const typeMeta = trainingModuleTypeMeta(module.type);
                        const moduleStatus = TRACK_STATUS_META[module.status];
                        return (
                          <li key={module.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface-2/40 p-2.5">
                            <span className="text-xs font-semibold text-subtle">{module.order}</span>
                            <MetaIcon name={typeMeta.quiz ? "clipboard" : "handbook"} className="h-4 w-4 text-muted" />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-fg">{module.title}</p>
                              <p className="truncate text-[11px] text-subtle">{typeMeta.label} · {estimateModuleMinutes(module)} min · {module.sections.length} section{module.sections.length === 1 ? "" : "s"}{module.quiz.length ? ` · ${pluralize(module.quiz.length, "question")}` : ""}</p>
                            </div>
                            <Badge tone={moduleStatus.tone} size="sm">{moduleStatus.label}</Badge>
                            {mayEdit && <>
                              <Button size="xs" variant="ghost" aria-label={`Move ${module.title} up`} disabled={busy} onClick={() => void moveModule(track, module.id, -1)}><ArrowUp className="h-3.5 w-3.5" /></Button>
                              <Button size="xs" variant="ghost" aria-label={`Move ${module.title} down`} disabled={busy} onClick={() => void moveModule(track, module.id, 1)}><ArrowDown className="h-3.5 w-3.5" /></Button>
                            </>}
                            <Button size="xs" variant="ghost" leftIcon={<Eye className="h-3.5 w-3.5" />} onClick={() => setPreview({ track, module })}>Preview</Button>
                            {mayEdit && <Button size="xs" variant="subtle" onClick={() => setModuleDraft({ track, module })}>Edit</Button>}
                            {mayPublish && module.status !== "published" && (
                              <Button size="xs" variant="primary" disabled={busy} onClick={() => void act(() => trainingService.setModuleStatus(module.id, "published"), "Module published")}>Publish</Button>
                            )}
                            {mayPublish && module.status === "published" && (
                              <Button size="xs" variant="ghost" disabled={busy} onClick={() => void act(() => trainingService.setModuleStatus(module.id, "draft"), "Returned to draft")}>Unpublish</Button>
                            )}
                            {mayArchive && module.status !== "archived" && (
                              <Button size="xs" variant="ghost" disabled={busy} onClick={() => void act(() => trainingService.setModuleStatus(module.id, "archived"), "Module archived")}>Archive</Button>
                            )}
                            {mayArchive && module.status === "archived" && (
                              <Button size="xs" variant="ghost" disabled={busy} onClick={() => void act(() => trainingService.setModuleStatus(module.id, "draft"), "Module restored")}>Restore</Button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </Card>
          );
        })}
      </div>

      {trackDraft && (
        <TrackEditor
          track={trackDraft === "new" ? null : trackDraft}
          directory={directory ?? []}
          onClose={() => setTrackDraft(null)}
          onSaved={() => { setTrackDraft(null); reload(); }}
        />
      )}
      {moduleDraft && (
        <ModuleEditor
          track={moduleDraft.track}
          module={moduleDraft.module}
          onClose={() => setModuleDraft(null)}
          onSaved={() => { setModuleDraft(null); reload(); }}
        />
      )}
      {preview && <PreviewDialog track={preview.track} module={preview.module} onClose={() => setPreview(null)} />}

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        loading={busy}
        error={deleteError}
        tone="danger"
        confirmLabel="Delete track"
        title={deleting ? `Delete “${deleting.title}”?` : "Delete track"}
        description="Deleting removes the track and its modules. Archive instead if you want the history kept. A track with active assignments cannot be deleted."
        onConfirm={async () => {
          if (!deleting) return;
          setBusy(true);
          setDeleteError(null);
          try {
            await trainingService.deleteTrack(deleting.id);
            setDeleting(null);
            reload();
            toast.success("Track deleted");
          } catch (e) {
            setDeleteError(e instanceof Error ? e.message : "Unable to delete the track.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="text-sm text-muted">{deleting ? `${pluralize(deleting.modules.length, "module")} are deleted with it. Completions already recorded stay in staff records.` : null}</p>
      </ConfirmDialog>
    </ToolPage>
  );
}

/* ------------------------------------------------------------------ */
/*  Track editor                                                       */
/* ------------------------------------------------------------------ */

function TrackEditor({ track, directory, onClose, onSaved }: { track: TrainingTrack | null; directory: StaffMember[]; onClose(): void; onSaved(): void }) {
  const { can, readOnly } = useAuth();
  const [title, setTitle] = useState(track?.title ?? "");
  const [description, setDescription] = useState(track?.description ?? "");
  const [icon, setIcon] = useState(track?.icon ?? "graduation");
  const [accent, setAccent] = useState(track?.accent ?? ACCENTS[0]!);
  const [kind, setKind] = useState<TrainingRequirement["kind"]>(track?.requirement.kind ?? "everyone");
  const [rank, setRank] = useState<Role>(track?.requirement.kind === "rank" ? track.requirement.role : "junior_mod");
  const [eligible, setEligible] = useState<string[]>(track?.eligibleStaffIds ?? []);
  const [order, setOrder] = useState(String(track?.order ?? ""));
  const [metadata, setMetadata] = useState<Array<{ key: string; value: string }>>(Object.entries(track?.metadata ?? {}).map(([key, value]) => ({ key, value })));
  const [peopleQuery, setPeopleQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const mayPublishTrack = !readOnly && can("publish:training_tracks");
  const mark = <T,>(setter: (value: T) => void) => (value: T) => { setter(value); setDirty(true); setError(null); };
  const people = directory.filter((member) => member.account.status !== "terminated" && member.role !== "owner");
  const filtered = people.filter((member) => !peopleQuery.trim() || `${member.displayName} ${member.username ?? ""} ${ROLE_META[member.role].label}`.toLowerCase().includes(peopleQuery.trim().toLowerCase()));

  const save = async (publish = false) => {
    setError(null);
    setBusy(true);
    try {
      const input: TrainingTrackInput = {
        id: track?.id,
        title, description, icon, accent,
        requirement: kind === "rank" ? { kind: "rank", role: rank } : { kind: "everyone" },
        eligibleStaffIds: kind === "rank" ? eligible : [],
        order: order.trim() ? Number(order) : undefined,
        metadata: Object.fromEntries(metadata.filter((row) => row.key.trim()).map((row) => [row.key.trim(), row.value])),
        ...(publish ? { status: "published" as TrainingContentStatus } : {}),
      };
      if (publish) await trainingService.saveTrack({ ...input, status: "published" });
      else await trainingService.saveTrack(input);
      setDirty(false);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save the track.");
    } finally {
      setBusy(false);
    }
  };

  // Unsaved-change protection: closing an edited track asks first.
  const requestClose = () => {
    if (dirty && !window.confirm("Discard your unsaved changes to this track?")) return;
    onClose();
  };

  return (
    <Modal
      open
      onClose={requestClose}
      size="xl"
      error={error}
      title={track ? `Edit track: ${track.title}` : "New training track"}
      description="Tracks group modules. Requirements decide who can be assigned the track; rank progression is always enforced again on the server."
      loading={false}
      footer={
        <>
          <Button variant="ghost" onClick={requestClose}>Cancel</Button>
          <Button variant="secondary" loading={busy} leftIcon={<Save className="h-4 w-4" />} onClick={() => void save(false)}>Save draft</Button>
          {mayPublishTrack && <Button variant="primary" loading={busy} disabled={!title.trim()} onClick={() => void save(true)}>Save & publish</Button>}
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" htmlFor="tb-title" required><Input id="tb-title" value={title} onChange={(e) => mark(setTitle)(e.target.value)} placeholder="e.g. Junior Moderator Academy" /></Field>
          <Field label="Order" htmlFor="tb-order" hint="Position in the training centre."><Input id="tb-order" inputMode="numeric" value={order} onChange={(e) => mark(setOrder)(e.target.value.replace(/[^\d]/g, ""))} placeholder="1" /></Field>
        </div>
        <Field label="Description" htmlFor="tb-desc"><Textarea id="tb-desc" rows={3} value={description} onChange={(e) => mark(setDescription)(e.target.value)} placeholder="What this track covers and who it is for." /></Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Icon" htmlFor="tb-icon">
            <SelectMenu ariaLabel="Icon" value={icon} onChange={mark(setIcon)} options={ICON_KEYS.map((key) => ({ value: key, label: key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()), icon: key as never }))} />
          </Field>
          <Field label="Accent colour" htmlFor="tb-accent">
            <div className="flex flex-wrap items-center gap-2">
              {ACCENTS.map((color) => (
                <button key={color} type="button" aria-label={`Use ${color}`} aria-pressed={accent === color} onClick={() => mark(setAccent)(color)}
                  className={cn("h-8 w-8 rounded-xl border transition", accent === color ? "border-fg ring-2 ring-accent/50" : "border-border")} style={{ background: color }} />
              ))}
              <Input value={accent} onChange={(e) => mark(setAccent)(e.target.value)} aria-label="Custom accent colour" className="w-28" />
            </div>
          </Field>
        </div>

        <fieldset className="rounded-2xl border border-border p-4">
          <legend className="px-1 text-[11px] font-semibold uppercase tracking-wider text-subtle">Requirement</legend>
          <div className="space-y-3">
            <SelectMenu
              ariaLabel="Requirement"
              value={kind}
              onChange={(value) => mark(setKind)(value as TrainingRequirement["kind"])}
              options={[
                { value: "everyone", label: "Unrestricted — everyone", description: "No rank requirement at all." },
                { value: "rank", label: "Specific rank", description: "Unlocks from the chosen rank upward." },
              ]}
            />
            {kind === "rank" && (
              <>
                <Field label="Unlocks at" htmlFor="tb-rank">
                  <SelectMenu<Role> ariaLabel="Unlocks at" value={rank} onChange={mark(setRank)} options={ROLE_ORDER.map((role) => ({ value: role, label: ROLE_META[role].label, description: ROLE_META[role].description }))} />
                </Field>
                <Field label="Named eligibility (optional)" htmlFor="tb-people" hint="These people may receive the track even if they are below the rank above. Nobody is removed automatically — review this list when ranks change.">
                  <div className="space-y-2">
                    <SearchInput value={peopleQuery} onChange={setPeopleQuery} placeholder="Search staff…" />
                    <ul className="max-h-44 space-y-1 overflow-y-auto rounded-xl border border-border p-2">
                      {filtered.map((member) => (
                        <li key={member.id}>
                          <Checkbox
                            checked={eligible.includes(member.id)}
                            onChange={() => mark(setEligible)(eligible.includes(member.id) ? eligible.filter((id) => id !== member.id) : [...eligible, member.id])}
                            label={<span className="min-w-0"><span className="block truncate text-sm text-fg">{member.displayName}</span><span className="block text-[11px] text-subtle">{member.modId} · {ROLE_META[member.role].label}</span></span>}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                </Field>
              </>
            )}
          </div>
        </fieldset>

        <fieldset className="rounded-2xl border border-border p-4">
          <legend className="px-1 text-[11px] font-semibold uppercase tracking-wider text-subtle">Metadata</legend>
          <div className="space-y-2">
            {metadata.map((row, index) => (
              <div key={index} className="flex items-center gap-2">
                <Input value={row.key} aria-label={`Metadata key ${index + 1}`} placeholder="owner" onChange={(e) => { const next = [...metadata]; next[index] = { ...row, key: e.target.value }; mark(setMetadata)(next); }} />
                <Input value={row.value} aria-label={`Metadata value ${index + 1}`} placeholder="L&D" onChange={(e) => { const next = [...metadata]; next[index] = { ...row, value: e.target.value }; mark(setMetadata)(next); }} />
                <Button size="xs" variant="ghost" aria-label={`Remove metadata row ${index + 1}`} onClick={() => mark(setMetadata)(metadata.filter((_, i) => i !== index))}><X className="h-3.5 w-3.5" /></Button>
              </div>
            ))}
            <Button size="xs" variant="subtle" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => mark(setMetadata)([...metadata, { key: "", value: "" }])}>Add metadata</Button>
          </div>
        </fieldset>

        {dirty && <p role="status" className="flex items-center gap-2 text-xs text-warning"><TriangleAlert className="h-3.5 w-3.5" /> Unsaved changes — closing asks for confirmation.</p>}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/*  Module editor                                                      */
/* ------------------------------------------------------------------ */

function ModuleEditor({ track, module, onClose, onSaved }: { track: TrainingTrack; module: TrainingModule | null; onClose(): void; onSaved(): void }) {
  const { can, readOnly } = useAuth();
  const [type, setType] = useState<TrainingModuleType>(module?.type ?? "lesson");
  const [title, setTitle] = useState(module?.title ?? "");
  const [description, setDescription] = useState(module?.description ?? "");
  const [instructions, setInstructions] = useState(module?.instructions ?? "");
  const [sections, setSections] = useState<Array<{ id: string; heading: string; body: string }>>(module?.sections.map((section) => ({ id: section.id, heading: section.heading, body: section.body })) ?? [{ id: "s1", heading: "", body: "" }]);
  const [quiz, setQuiz] = useState<QuizQuestion[]>(module?.quiz ?? []);
  const [passingScore, setPassingScore] = useState(String(module?.passingScore ?? 70));
  const [completionRule, setCompletionRule] = useState(module?.completionRule ?? "read");
  const [metadata, setMetadata] = useState<Array<{ key: string; value: string }>>(Object.entries(module?.metadata ?? {}).map(([key, value]) => ({ key, value })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  const mayPublishModule = !readOnly && can("publish:training_modules");
  const draft: TrainingModule = useMemo(() => ({
    id: module?.id ?? "draft", trackId: track.id, order: module?.order ?? track.modules.length + 1,
    title, description, instructions, type, durationMinutes: 1, sections, quiz,
    passingScore: Number(passingScore) || 0, completionRule, status: module?.status ?? "draft",
    metadata: {}, createdAt: module?.createdAt ?? new Date().toISOString(), createdBy: module?.createdBy ?? null,
    updatedAt: new Date().toISOString(), updatedBy: null, archivedAt: module?.archivedAt ?? null,
  }), [module, track.id, track.modules.length, title, description, instructions, type, sections, quiz, passingScore, completionRule]);
  const derivedMinutes = estimateModuleMinutes(draft);
  const mark = <T,>(setter: (value: T) => void) => (value: T) => { setter(value); setDirty(true); setError(null); };

  const save = async (publish = false) => {
    setError(null);
    if (!title.trim()) return setError("Give the module a title.");
    setBusy(true);
    try {
      const input: TrainingModuleInput = {
        id: module?.id, trackId: track.id, title, description, instructions, type,
        sections: sections.map((section, index) => ({ id: section.id || `s${index + 1}`, heading: section.heading, body: section.body })),
        quiz, passingScore: Number(passingScore) || 0, completionRule,
        metadata: Object.fromEntries(metadata.filter((row) => row.key.trim()).map((row) => [row.key.trim(), row.value])),
        ...(publish ? { status: "published" as TrainingContentStatus } : {}),
      };
      await trainingService.saveModule(input);
      setDirty(false);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save the module.");
    } finally {
      setBusy(false);
    }
  };

  const requestClose = () => {
    if (dirty && !window.confirm("Discard your unsaved changes to this module?")) return;
    onClose();
  };

  const needsQuiz = type === "quiz" || type === "assessment";

  return (
    <Modal
      open
      onClose={requestClose}
      size="xl"
      error={error}
      title={module ? `Edit module: ${module.title}` : `New module in “${track.title}”`}
      description={`Estimated completion time is derived from the content: ${derivedMinutes} min. It updates as you edit and is never typed in by hand.`}
      footer={
        <>
          <Button variant="ghost" onClick={() => setShowPreview((value) => !value)} leftIcon={<Eye className="h-4 w-4" />}>{showPreview ? "Hide preview" : "Preview"}</Button>
          <Button variant="ghost" onClick={requestClose}>Cancel</Button>
          <Button variant="secondary" loading={busy} leftIcon={<Save className="h-4 w-4" />} onClick={() => void save(false)}>Save draft</Button>
          {mayPublishModule && <Button variant="primary" loading={busy} onClick={() => void save(true)}>Save & publish</Button>}
        </>
      }
    >
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Type" htmlFor="mb-type">
              <SelectMenu ariaLabel="Module type" value={type} onChange={(value) => mark(setType)(value as TrainingModuleType)} options={TRAINING_MODULE_TYPES.map((meta) => ({ value: meta.id, label: meta.label, description: meta.description }))} />
            </Field>
            <Field label="Passing score" htmlFor="mb-pass" hint="Used by quizzes and assessments.">
              <Input id="mb-pass" inputMode="numeric" value={passingScore} onChange={(e) => mark(setPassingScore)(e.target.value.replace(/[^\d]/g, "").slice(0, 3))} />
            </Field>
          </div>
          <Field label="Title" htmlFor="mb-title" required><Input id="mb-title" value={title} onChange={(e) => mark(setTitle)(e.target.value)} placeholder="e.g. Handling appeals" /></Field>
          <Field label="Description" htmlFor="mb-desc"><Textarea id="mb-desc" rows={2} value={description} onChange={(e) => mark(setDescription)(e.target.value)} /></Field>
          <Field label="Instructions" htmlFor="mb-instr" hint="Shown above the content, e.g. what to do before starting.">
            <Textarea id="mb-instr" rows={2} value={instructions} onChange={(e) => mark(setInstructions)(e.target.value)} />
          </Field>
          <Field label="Completion rule" htmlFor="mb-rule">
            <SelectMenu
              ariaLabel="Completion rule"
              value={completionRule}
              onChange={(value) => mark(setCompletionRule)(value as TrainingModule["completionRule"])}
              options={[
                { value: "read", label: "Read to complete", description: "Members confirm they have read the content." },
                { value: "quiz", label: "Pass the quiz", description: "Requires the passing score above." },
                { value: "manual", label: "Marked by a mentor", description: "A mentor records completion after reviewing the work." },
              ]}
            />
          </Field>

          <fieldset className="rounded-2xl border border-border p-4">
            <legend className="px-1 text-[11px] font-semibold uppercase tracking-wider text-subtle">Content sections</legend>
            <div className="space-y-3">
              {sections.map((section, index) => (
                <div key={index} className="space-y-2 rounded-xl border border-border p-3">
                  <div className="flex items-center gap-2">
                    <Input value={section.heading} aria-label={`Section ${index + 1} heading`} placeholder="Heading" onChange={(e) => { const next = [...sections]; next[index] = { ...section, heading: e.target.value }; mark(setSections)(next); }} />
                    <Button size="xs" variant="ghost" aria-label={`Remove section ${index + 1}`} onClick={() => mark(setSections)(sections.filter((_, i) => i !== index))}><X className="h-3.5 w-3.5" /></Button>
                  </div>
                  <Textarea rows={3} value={section.body} aria-label={`Section ${index + 1} body`} placeholder="Section content…" onChange={(e) => { const next = [...sections]; next[index] = { ...section, body: e.target.value }; mark(setSections)(next); }} />
                </div>
              ))}
              <Button size="xs" variant="subtle" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => mark(setSections)([...sections, { id: `s${sections.length + 1}`, heading: "", body: "" }])}>Add section</Button>
            </div>
          </fieldset>

          {needsQuiz && (
            <fieldset className="rounded-2xl border border-border p-4">
              <legend className="px-1 text-[11px] font-semibold uppercase tracking-wider text-subtle">Questions</legend>
              <div className="space-y-3">
                {quiz.length === 0 && <p className="text-xs text-subtle">A quiz needs at least one question with two options and one correct answer.</p>}
                {quiz.map((question, qIndex) => (
                  <div key={qIndex} className="space-y-2 rounded-xl border border-border p-3">
                    <div className="flex items-center gap-2">
                      <Input value={question.prompt} aria-label={`Question ${qIndex + 1} prompt`} placeholder="Question" onChange={(e) => { const next = [...quiz]; next[qIndex] = { ...question, prompt: e.target.value }; mark(setQuiz)(next); }} />
                      <Button size="xs" variant="ghost" aria-label={`Remove question ${qIndex + 1}`} onClick={() => mark(setQuiz)(quiz.filter((_, i) => i !== qIndex))}><X className="h-3.5 w-3.5" /></Button>
                    </div>
                    {question.options.map((option, oIndex) => (
                      <div key={oIndex} className="flex items-center gap-2">
                        <input
                          type="radio"
                          aria-label={`Mark option ${oIndex + 1} correct`}
                          checked={question.answerIndex === oIndex}
                          onChange={() => { const next = [...quiz]; next[qIndex] = { ...question, answerIndex: oIndex }; mark(setQuiz)(next); }}
                          className="h-4 w-4 accent-[var(--accent)]"
                        />
                        <Input value={option} aria-label={`Question ${qIndex + 1} option ${oIndex + 1}`} placeholder={`Option ${oIndex + 1}`} onChange={(e) => { const next = [...quiz]; const options = [...question.options]; options[oIndex] = e.target.value; next[qIndex] = { ...question, options }; mark(setQuiz)(next); }} />
                        <Button size="xs" variant="ghost" aria-label={`Remove option ${oIndex + 1}`} disabled={question.options.length <= 2} onClick={() => { const next = [...quiz]; const options = question.options.filter((_, i) => i !== oIndex); next[qIndex] = { ...question, options, answerIndex: Math.min(question.answerIndex, options.length - 1) }; mark(setQuiz)(next); }}><X className="h-3.5 w-3.5" /></Button>
                      </div>
                    ))}
                    <Button size="xs" variant="subtle" leftIcon={<Plus className="h-3.5 w-3.5" />} disabled={question.options.length >= 8} onClick={() => { const next = [...quiz]; next[qIndex] = { ...question, options: [...question.options, ""] }; mark(setQuiz)(next); }}>Add option</Button>
                    <Input value={question.explanation} aria-label={`Question ${qIndex + 1} explanation`} placeholder="Explanation shown after answering (optional)" onChange={(e) => { const next = [...quiz]; next[qIndex] = { ...question, explanation: e.target.value }; mark(setQuiz)(next); }} />
                  </div>
                ))}
                <Button size="xs" variant="subtle" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => mark(setQuiz)([...quiz, { id: `q${quiz.length + 1}`, prompt: "", options: ["", ""], answerIndex: 0, explanation: "" }])}>Add question</Button>
              </div>
            </fieldset>
          )}

          <fieldset className="rounded-2xl border border-border p-4">
            <legend className="px-1 text-[11px] font-semibold uppercase tracking-wider text-subtle">Metadata</legend>
            <div className="space-y-2">
              {metadata.map((row, index) => (
                <div key={index} className="flex items-center gap-2">
                  <Input value={row.key} aria-label={`Module metadata key ${index + 1}`} placeholder="source" onChange={(e) => { const next = [...metadata]; next[index] = { ...row, key: e.target.value }; mark(setMetadata)(next); }} />
                  <Input value={row.value} aria-label={`Module metadata value ${index + 1}`} placeholder="Handbook ch. 4" onChange={(e) => { const next = [...metadata]; next[index] = { ...row, value: e.target.value }; mark(setMetadata)(next); }} />
                  <Button size="xs" variant="ghost" aria-label={`Remove module metadata row ${index + 1}`} onClick={() => mark(setMetadata)(metadata.filter((_, i) => i !== index))}><X className="h-3.5 w-3.5" /></Button>
                </div>
              ))}
              <Button size="xs" variant="subtle" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => mark(setMetadata)([...metadata, { key: "", value: "" }])}>Add metadata</Button>
            </div>
          </fieldset>

          {dirty && <p role="status" className="flex items-center gap-2 text-xs text-warning"><TriangleAlert className="h-3.5 w-3.5" /> Unsaved changes — closing asks for confirmation.</p>}
        </div>

        {showPreview && (
          <div className="lg:sticky lg:top-4">
            <Card padding="sm" className="h-fit">
              <CardHeader title="Preview" description="How a member sees this module" icon={FileText} />
              <div className="space-y-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-subtle">{track.title} · {trainingModuleTypeMeta(type).label} · {derivedMinutes} min</p>
                <h3 className="font-display text-lg font-semibold text-fg">{title || "Untitled module"}</h3>
                {description && <p className="text-sm text-muted">{description}</p>}
                {instructions && <p className="rounded-xl border border-border bg-surface-2/50 p-3 text-sm text-muted">{instructions}</p>}
                {sections.map((section, index) => (
                  <div key={index}>
                    {section.heading && <h4 className="text-sm font-semibold text-fg">{section.heading}</h4>}
                    <p className="whitespace-pre-wrap text-sm leading-6 text-muted">{section.body || "…"}</p>
                  </div>
                ))}
                {needsQuiz && quiz.length > 0 && (
                  <div className="space-y-2 border-t border-border pt-3">
                    {quiz.map((question, index) => (
                      <div key={index}>
                        <p className="text-sm font-medium text-fg">{index + 1}. {question.prompt || "Untitled question"}</p>
                        <ul className="mt-1 space-y-1 text-sm text-muted">
                          {question.options.map((option, oIndex) => <li key={oIndex} className={cn(oIndex === question.answerIndex && "text-success")}>{option || "—"}{oIndex === question.answerIndex ? " ✓" : ""}</li>)}
                        </ul>
                      </div>
                    ))}
                    <p className="text-xs text-subtle">Passing score {passingScore || 0}%</p>
                  </div>
                )}
              </div>
            </Card>
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/*  Preview (member view)                                              */
/* ------------------------------------------------------------------ */

function PreviewDialog({ track, module, onClose }: { track: TrainingTrack; module?: TrainingModule; onClose(): void }) {
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Preview: ${module ? module.title : track.title}`}
      description="This is exactly what an eligible member sees. Preview does not change the content's status, and drafts or archived content stays hidden from members."
      footer={<Button variant="secondary" onClick={onClose}>Close preview</Button>}
    >
      <div className="space-y-4" style={trackAccentVars(track) as React.CSSProperties}>
        {!module && <p className="text-xs text-subtle">{pluralize(track.modules.filter((entry) => entry.status === "published").length, "published module")} · {requirementLabel(track)}</p>}
        {module ? (
          <>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-subtle">{track.title} · {trainingModuleTypeMeta(module.type).label} · {estimateModuleMinutes(module)} min</p>
            {module.description && <p className="text-sm text-muted">{module.description}</p>}
            {module.instructions && <p className="rounded-xl border border-border bg-surface-2/50 p-3 text-sm text-muted">{module.instructions}</p>}
            {module.sections.map((section) => (
              <div key={section.id}>
                {section.heading && <h3 className="text-sm font-semibold text-fg">{section.heading}</h3>}
                <p className="whitespace-pre-wrap text-sm leading-6 text-muted">{section.body}</p>
              </div>
            ))}
          </>
        ) : (
          <ul className="space-y-2">
            {[...track.modules].sort((a, b) => a.order - b.order).map((entry) => (
              <li key={entry.id} className="flex items-center gap-2 rounded-xl border border-border bg-surface-2/40 p-3">
                <span className="text-xs font-semibold text-subtle">{entry.order}</span>
                <span className="min-w-0 flex-1 truncate text-sm text-fg">{entry.title}</span>
                <Badge tone={TRACK_STATUS_META[entry.status].tone} size="sm">{TRACK_STATUS_META[entry.status].label}</Badge>
                <span className="text-[11px] text-subtle">{estimateModuleMinutes(entry)} min</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

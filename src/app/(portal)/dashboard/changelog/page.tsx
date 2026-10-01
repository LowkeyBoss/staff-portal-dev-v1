"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Archive, BookOpen, CheckCircle2, Clock3, GitBranch, MinusCircle, Pencil, Plus, PlusCircle, ShieldCheck, Sparkles, Trash2, Wrench } from "lucide-react";
import { DASHBOARD_VERSION, IS_PRODUCTION } from "@/config/app.config";
import { BUILT_IN_LOG } from "@/data/changelog-legacy";
import { DEVELOPMENT_CATEGORIES, newestChangesFirst, type DevelopmentLogEntry, type DevelopmentLogInput } from "@/lib/development-log";
import type { ChangelogCategory } from "@/lib/types";
import { changelogService } from "@/services";
import { useAuth } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Modal, ConfirmDialog } from "@/components/ui/modal";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { RequirePermission } from "@/components/domain/require-permission";

type Meta = { label: string; tone: BadgeTone; icon: typeof PlusCircle };
const CATEGORY_META: Record<ChangelogCategory, Meta> = {
  added: { label: "Added", tone: "success", icon: PlusCircle },
  changed: { label: "Changed", tone: "info", icon: Sparkles },
  fixed: { label: "Fixed", tone: "accent", icon: Wrench },
  improved: { label: "Improved", tone: "accent", icon: Sparkles },
  security: { label: "Security", tone: "danger", icon: ShieldCheck },
  deprecated: { label: "Deprecated", tone: "neutral", icon: Archive },
  removed: { label: "Removed", tone: "warning", icon: MinusCircle },
  infrastructure: { label: "Infrastructure", tone: "info", icon: GitBranch },
};

function recordedLabel(entry: DevelopmentLogEntry): string {
  if (!entry.recordedAt || !entry.precision) return "Date not recorded";
  const date = new Date(entry.recordedAt);
  if (Number.isNaN(date.getTime())) return "Date not recorded";
  // Older release dates were date-only. Never render their UTC midnight as a time.
  return entry.precision === "date"
    ? date.toLocaleDateString(undefined, { timeZone: "UTC", dateStyle: "medium" })
    : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export default function ChangelogPage() {
  return <RequirePermission permission="view:dashboard"><DevelopmentLog /></RequirePermission>;
}

function DevelopmentLog() {
  const { can, readOnly } = useAuth();
  const manage = can("manage:changelog") && !readOnly;
  const toast = useToast();
  const [entries, setEntries] = useState<DevelopmentLogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editor, setEditor] = useState<DevelopmentLogEntry | "new" | null>(null);
  const [deleting, setDeleting] = useState<DevelopmentLogEntry | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const reload = useCallback(() => {
    changelogService.list().then((rows) => { setEntries(rows); setError(null); })
      .catch((cause) => { setError(cause instanceof Error ? cause.message : "The development log is unavailable."); });
  }, []);
  useEffect(() => { reload(); }, [reload]);
  const timeline = useMemo(() => {
    const seed = IS_PRODUCTION ? [] : BUILT_IN_LOG;
    return newestChangesFirst([...new Map([...seed, ...(entries ?? [])].map((entry) => [entry.id, entry])).values()].filter((entry) => entry.status === "published"));
  }, [entries]);
  const unpublished = useMemo(() => newestChangesFirst((entries ?? []).filter((entry) => entry.status !== "published")), [entries]);

  const changeStatus = async (entry: DevelopmentLogEntry, status: DevelopmentLogEntry["status"]) => {
    setBusyId(entry.id); setActionError(null);
    try { await changelogService.update(entry.id, { status }); reload(); toast.success(status === "published" ? "Entry published" : "Entry archived"); }
    catch (cause) { setActionError(cause instanceof Error ? cause.message : "Unable to update entry."); }
    finally { setBusyId(null); }
  };

  return <div>
    <PageHeader eyebrow="Portal · development" title="Development log"
      description="A continuous record of dashboard changes, newest first. Dates and exact times are recorded when a change is logged; unknown older history is left unknown. Versions are optional metadata, not separate archives."
      actions={<><Badge tone="neutral" size="sm">Build version {DASHBOARD_VERSION}</Badge>{manage && <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setEditor("new")}>Log a change</Button>}</>} />
    <Card padding="sm" className="mb-6 border-accent/20 bg-accent/5"><div className="flex items-start gap-3"><BookOpen className="mt-0.5 h-5 w-5 shrink-0 text-accent" /><div><h2 className="text-sm font-semibold text-fg">A living timeline, not a release archive</h2><p className="mt-0.5 text-sm leading-6 text-muted">The earlier dashboard existed around February–June 2026, but its individual changes were not preserved. Built-in V2 context below has no confirmed date or time. New entries are timestamped by the server when recorded.</p></div></div></Card>
    {error && <ErrorState compact title="Couldn't load changes" description={error} onRetry={reload} className="mb-5" />}
    {actionError && !deleting && <p role="alert" className="mb-4 text-sm text-danger">{actionError}</p>}
    {!entries ? error ? null : <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-32 w-full rounded-2xl" />)}</div> : (
      <>
        <ol aria-label="Development timeline — newest first" className="relative space-y-4 before:absolute before:bottom-5 before:left-[15px] before:top-4 before:w-px before:bg-border-strong">
          {timeline.map((entry) => <li key={entry.id} className="relative pl-10">
            <span aria-hidden className="absolute left-0 top-5 grid h-8 w-8 place-items-center rounded-full border border-accent/30 bg-surface text-accent shadow-card"><Clock3 className="h-4 w-4" /></span>
            <ChangeCard entry={entry} manage={manage && !entry.id.startsWith("builtin-")} busy={busyId === entry.id} onEdit={() => setEditor(entry)} onDelete={() => setDeleting(entry)} onArchive={() => void changeStatus(entry, "archived")} />
          </li>)}
        </ol>
        {timeline.length === 0 && <EmptyState icon={Clock3} title="No changes recorded yet" description="New changes will appear here in chronological order." />}
        {manage && unpublished.length > 0 && <section aria-label="Draft and archived changes" className="mt-8"><h2 className="mb-3 text-xs font-semibold uppercase tracking-widest text-subtle">Drafts & archived · {unpublished.length}</h2><div className="space-y-3">
              {unpublished.map((entry) => <ChangeCard key={entry.id} entry={entry} manage={!entry.id.startsWith("builtin-")} busy={busyId === entry.id} onEdit={() => setEditor(entry)} onDelete={() => setDeleting(entry)} onArchive={() => void changeStatus(entry, "published")} />)}
        </div></section>}
      </>
    )}
    {editor && <ChangeEditor entry={editor === "new" ? null : editor} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); reload(); toast.success("Change recorded"); }} />}
    <ConfirmDialog open={!!deleting} loading={busyId === deleting?.id} onClose={() => { setDeleting(null); setActionError(null); }} variant="danger" title={`Remove “${deleting?.title ?? "entry"}”?`} description={actionError ?? "This permanently removes the log entry; the action is audited."} confirmLabel="Remove entry" onConfirm={async () => {
      if (!deleting) return;
      setBusyId(deleting.id); setActionError(null);
      try { await changelogService.remove(deleting.id); setDeleting(null); reload(); toast.success("Entry removed"); }
      catch (cause) { setActionError(cause instanceof Error ? cause.message : "Unable to remove entry."); }
      finally { setBusyId(null); }
    }} />
  </div>;
}

function ChangeCard({ entry, manage, busy, onEdit, onArchive, onDelete }: { entry: DevelopmentLogEntry; manage: boolean; busy: boolean; onEdit(): void; onArchive(): void; onDelete(): void }) {
  const category = entry.category ? CATEGORY_META[entry.category] : null;
  const Icon = category?.icon ?? BookOpen;
  return <Card padding="sm" className="overflow-hidden">
    <div className="flex flex-wrap items-center gap-2 text-xs text-subtle">
      <time dateTime={entry.recordedAt ?? undefined} title={entry.precision === "time" ? entry.recordedAt ?? undefined : undefined} className="font-medium text-muted">{recordedLabel(entry)}</time>
      {category && <Badge size="sm" tone={category.tone}><Icon className="h-3 w-3" />{category.label}</Badge>}
      {entry.status !== "published" && <Badge tone={entry.status === "draft" ? "warning" : "neutral"} size="sm">{entry.status}</Badge>}
    </div>
    <h2 className="mt-2 font-display text-base font-semibold text-fg sm:text-[17px]">{entry.title}</h2>
    {entry.description && <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-muted">{entry.description}</p>}
    {entry.sections && entry.sections.length > 0 && <div className="mt-4 grid gap-3 sm:grid-cols-2">{entry.sections.map((section, index) => <div key={index} className="rounded-xl border border-border bg-surface-2/50 p-3"><Badge size="sm" tone={CATEGORY_META[section.category]?.tone ?? "neutral"}>{CATEGORY_META[section.category]?.label ?? section.category}</Badge><ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-muted">{section.items.map((item, i) => <li key={i}>{item}</li>)}</ul></div>)}</div>}
    <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-subtle">
      {entry.version && <span>Version {entry.version}</span>}{entry.build && <span>Build {entry.build}</span>}
      {entry.author && <span>by {entry.author}</span>}{entry.source && <span>Source: {entry.source}</span>}
    </div>
    {manage && <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3"><Button size="xs" variant="secondary" leftIcon={<Pencil className="h-3 w-3" />} onClick={onEdit}>Edit</Button><Button size="xs" variant="secondary" loading={busy} leftIcon={entry.status === "published" ? <Archive className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />} onClick={onArchive}>{entry.status === "published" ? "Archive" : "Publish"}</Button><Button size="xs" variant="danger" leftIcon={<Trash2 className="h-3 w-3" />} onClick={onDelete}>Remove</Button></div>}
  </Card>;
}

/** Bundle mode (new entries and sectioned bundles): title + summary + semantic
 * sections, one entry = one version. Single-category mode remains as a fallback
 * for editing legacy individual rows. */
function ChangeEditor({ entry, onClose, onSaved }: { entry: DevelopmentLogEntry | null; onClose(): void; onSaved(): void }) {
  const bundleMode = entry ? !!entry.sections?.length : true;
  const [title, setTitle] = useState(entry?.title ?? "");
  const [category, setCategory] = useState<ChangelogCategory>(entry?.category ?? "added");
  const [description, setDescription] = useState(entry?.description ?? "");
  const [version, setVersion] = useState(entry?.version ?? "");
  const [build, setBuild] = useState(entry?.build ?? "");
  const [source, setSource] = useState(entry?.source ?? "");
  const [status, setStatus] = useState<DevelopmentLogEntry["status"]>(entry?.status ?? "published");
  const [sections, setSections] = useState<Array<{ category: ChangelogCategory; text: string }>>(
    entry?.sections?.length
      ? entry.sections.map((section) => ({ category: section.category, text: section.items.join("\n") }))
      : [{ category: "added", text: "" }],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(null);
    if (!title.trim() || !description.trim()) return setError("Add a title and a summary of the change.");
    if (version && !/^\d+\.\d+\.\d+$/.test(version.trim())) return setError("Optional version metadata must be semantic (for example 2.1.0).");
    const base = { title, description, version: version || null, build: build || null, source: source || null };
    let fields: Omit<DevelopmentLogInput, "status">;
    if (bundleMode) {
      const parsed = sections.map((section) => ({
        category: section.category,
        items: section.text.split("\n").map((line) => line.trim()).filter(Boolean),
      }));
      if (!parsed.length || parsed.some((section) => section.items.length === 0)) return setError("Each section needs at least one change — one per line.");
      if (parsed.length > 12 || parsed.some((section) => section.items.length > 60 || section.items.some((item) => item.length > 2000))) {
        return setError("A bundle holds 1–12 sections of 1–60 changes, each up to 2,000 characters.");
      }
      fields = { ...base, category: null, sections: parsed };
    } else {
      fields = { ...base, category };
    }
    setBusy(true);
    try {
      if (entry) await changelogService.update(entry.id, { ...fields, status });
      else await changelogService.create({ ...fields, status: status === "archived" ? "draft" : status } satisfies DevelopmentLogInput);
      onSaved();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to record this change."); setBusy(false); }
  };
  const updateSection = (index: number, patch: Partial<{ category: ChangelogCategory; text: string }>) =>
    setSections((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  return <Modal open onClose={onClose} closeDisabled={busy} title={entry ? "Edit development log entry" : "Log a change"} description={bundleMode ? "One entry = one version: a summary plus semantic change sections, exactly like the built-in releases. The date, exact time and author are assigned automatically — never backdated." : "The date, exact time and author are assigned automatically when the entry is created. Never backdate history."} size="lg" error={error}
    footer={<><Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" form="change-editor" loading={busy}>{entry ? "Save changes" : "Record change"}</Button></>}>
    <form id="change-editor" onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Title" htmlFor="cl-title" required><Input id="cl-title" value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} /></Field>
        {!bundleMode && <Field label="Category" htmlFor="cl-category" required><Select id="cl-category" value={category} onChange={(e) => setCategory(e.target.value as ChangelogCategory)}>{DEVELOPMENT_CATEGORIES.map((value) => <option key={value} value={value}>{CATEGORY_META[value].label}</option>)}</Select></Field>}
        {bundleMode && <Field label="Version (optional)" htmlFor="cl-version" hint="Metadata, not a release grouping."><Input id="cl-version" placeholder="e.g. 2.2.0" value={version} onChange={(e) => setVersion(e.target.value)} /></Field>}
      </div>
      <Field label={bundleMode ? "Summary" : "Description"} htmlFor="cl-description" required><Textarea id="cl-description" rows={bundleMode ? 3 : 4} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      {bundleMode ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-fg">Change sections</span>
            <Button type="button" size="xs" variant="secondary" disabled={sections.length >= 12 || busy} leftIcon={<Plus className="h-3 w-3" />} onClick={() => setSections((rows) => [...rows, { category: "added", text: "" }])}>Add section</Button>
          </div>
          <p className="text-xs text-subtle">Semantic categories with change lists — one change per line, matching the built-in release format.</p>
          {sections.map((section, index) => (
            <div key={index} className="space-y-2 rounded-xl border border-border bg-surface-2/40 p-3">
              <div className="flex items-center gap-2">
                <Select aria-label={`Section ${index + 1} category`} value={section.category} onChange={(e) => updateSection(index, { category: e.target.value as ChangelogCategory })}>
                  {DEVELOPMENT_CATEGORIES.map((value) => <option key={value} value={value}>{CATEGORY_META[value].label}</option>)}
                </Select>
                <Button type="button" size="xs" variant="ghost" disabled={sections.length <= 1 || busy} onClick={() => setSections((rows) => rows.filter((_, i) => i !== index))}>Remove</Button>
              </div>
              <Textarea aria-label={`Section ${index + 1} changes`} rows={3} placeholder={"One change per line"} value={section.text} onChange={(e) => updateSection(index, { text: e.target.value })} />
            </div>
          ))}
        </div>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-3">
        {!bundleMode && <Field label="Version (optional)" htmlFor="cl-version" hint="Metadata, not a release grouping."><Input id="cl-version" placeholder="e.g. 2.1.0" value={version} onChange={(e) => setVersion(e.target.value)} /></Field>}
        <Field label="Build (optional)" htmlFor="cl-build"><Input id="cl-build" value={build} maxLength={120} onChange={(e) => setBuild(e.target.value)} /></Field>
        <Field label="Source (optional)" htmlFor="cl-source"><Input id="cl-source" value={source} maxLength={120} onChange={(e) => setSource(e.target.value)} /></Field>
      </div>
      <Field label="Visibility" htmlFor="cl-status"><Select id="cl-status" value={status} onChange={(e) => setStatus(e.target.value as DevelopmentLogEntry["status"])}><option value="published">Published</option><option value="draft">Draft (managers only)</option>{entry && <option value="archived">Archived (managers only)</option>}</Select></Field>
    </form>
  </Modal>;
}

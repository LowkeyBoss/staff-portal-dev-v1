"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Archive, BookOpen, ChevronDown, Clock, History, MinusCircle, Pencil, Plus, PlusCircle, RefreshCw, ShieldCheck, Sparkles,
  Trash2, Wrench, Layers,
} from "lucide-react";
import type { IconName } from "@/config/icons";
import type { ChangelogEntry } from "@/lib/types";
import {
  CHANGELOG_CATEGORIES, categoryMeta, changelogMoment, compareChangelogNewestFirst, groupChangelogByDay, isChangelogCategory,
  matchesChangelogQuery, normalizeChangelogEntry, type ChangelogCategory, type ChangelogTimelineEntry,
} from "@/lib/changelog";
import { DASHBOARD_VERSION } from "@/config/app.config";
import { changelogService } from "@/services";
import { useAuth } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";
import { SelectMenu } from "@/components/ui/select-menu";
import { ConfirmDialog, Modal, ModalActions, ModalSection } from "@/components/ui/modal";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { MetaIcon } from "@/components/ui/icon";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { SearchInput, FilterChips, Pagination } from "@/components/ui/controls";
import { RequirePermission } from "@/components/domain/require-permission";
import { cn } from "@/lib/utils";

/**
 * The one historical fact set that is actually known. Recorded verbatim here
 * instead of reconstructed: exact V1 release details were not carried over,
 * so nothing is invented for them.
 */
const V2_INITIAL: ChangelogEntry = {
  id: "builtin-v2-0-0",
  version: "2.0.0",
  title: "Dashboard Launched",
  summary: "The Pride Haven staff portal moves to its new V2 dashboard, built around a persistent shell, the centralized permissions manager and a refreshed design system.",
  sections: [
    { category: "added", items: [
      "New V2 dashboard for the Pride Haven staff team, with a refreshed, persistent shell.",
      "Built-in versioning guide on this page.",
    ] },
    { category: "changed", items: [
      "V2 replaces the original dashboard, which was created in February 2026 and remained active until June 2026. Precise per-release changes from that period are unknown and are intentionally not listed.",
    ] },
  ],
  status: "published",
  releasedAt: null,
  createdBy: null,
  createdAt: "",
  updatedAt: "",
};

/** Improvement pass shipped on top of the V2 launch. */
const V2_1: ChangelogEntry = {
  id: "builtin-v2-1-0",
  version: "2.1.0",
  title: "Profile Media, Time Zones & Session Administration",
  summary: "An improvement pass across account media, the time zone picker, image rendering, the sidebar and the Tools area.",
  sections: [
    { category: "added", items: [
      "Profile picture and banner can now be edited by clicking the image itself — hover or focus either one to open a single editor that handles uploads, image URLs, live preview and removal.",
      "Images can be dragged straight onto your profile picture or banner to start editing.",
      "Tools › Sessions & Tokens is now an administrative session manager: review the active sessions of every account you're permitted to administer, see device, sign-in time, last activity, expiry and token status, revoke an individual session or every session on an account, and rotate an account's token version.",
    ] },
    { category: "changed", items: [
      "The time zone selector now lists friendly place names with the current local time in each zone, following your 12 or 24-hour preference, and disambiguates places that share a name.",
      "The time zone list's Filter box is now a Search box that actually searches place names, regions and countries.",
      "Images across the portal — avatars, banners, team art, content images and dashboard backgrounds — now render through a shared system that keeps each image's proportions correct for the shape it's displayed in, with no stretching or unexpected cropping.",
      "The sidebar header and every sidebar icon now share one alignment grid, so the logo, navigation, collapse control and footer controls line up in both the expanded and collapsed states.",
    ] },
    { category: "removed", items: [
      "The separate Change, Use URL and Remove buttons under Account › Profile — every one of those actions now lives in the image editor you get by clicking the picture or banner.",
    ] },
    { category: "fixed", items: [
      "Actions that were visible without the matching permission — creating suggestions and requests, and data exports — are now shown only to members who hold the relevant permission.",
    ] },
  ],
  status: "published",
  releasedAt: null,
  createdBy: null,
  createdAt: "",
  updatedAt: "",
};

/**
 * Legacy release entries. Neither has a recorded release time, so both keep
 * `timePrecision: "date"` and the timeline shows the day without inventing one.
 */
const BUILT_IN: ChangelogEntry[] = [V2_1, V2_INITIAL];

/** Semantic category → shared icon registry key (configurable in one place). */
const CATEGORY_ICON: Record<string, IconName> = {
  added: "changeAdded",
  changed: "changeChanged",
  improved: "changeImproved",
  fixed: "changeFixed",
  security: "changeSecurity",
  deprecated: "changeDeprecated",
  removed: "changeRemoved",
  infrastructure: "changeInfrastructure",
};
const CATEGORY_TONE: Record<string, BadgeTone> = {
  added: "success",
  changed: "info",
  improved: "accent",
  fixed: "violet",
  security: "danger",
  deprecated: "warning",
  removed: "warning",
  infrastructure: "neutral",
};

/** Entries rendered per page — keeps very long logs responsive. */
const PAGE_SIZE = 40;

export default function ChangelogPage() {
  return (
    <RequirePermission permission="view:dashboard">
      <ChangelogView />
    </RequirePermission>
  );
}

function ChangelogView() {
  const { can } = useAuth();
  const manage = can("manage:changelog");
  const toast = useToast();

  const [remote, setRemote] = useState<ChangelogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ChangelogCategory | "all">("all");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<ChangelogEntry | "new" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ChangelogEntry | null>(null);

  const reload = useCallback(() => {
    changelogService.list()
      .then((rows) => {
        setRemote(rows);
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Unable to load the changelog.");
        setRemote((prev) => prev ?? []);
      });
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  /** Built-in history + recorded changes, merged and sorted newest → oldest. */
  const all = useMemo(() => {
    const rows = [...BUILT_IN, ...(remote ?? [])];
    const unique = new Map<string, ChangelogEntry>();
    for (const row of rows) unique.set(row.id, row);
    return [...unique.values()].sort(compareChangelogNewestFirst).map(normalizeChangelogEntry);
  }, [remote]);

  const visible = useMemo(() => {
    const published = all.filter((entry) => manage || entry.status === "published");
    return published.filter((entry) => {
      if (category !== "all" && entry.category !== category) return false;
      return matchesChangelogQuery(entry, query);
    });
  }, [all, manage, category, query]);

  const drafts = useMemo(() => (remote ?? []).filter((entry) => entry.status !== "published"), [remote]);

  // A filter change must never leave the reader on an empty page.
  useEffect(() => {
    setPage(1);
  }, [query, category]);

  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageItems = useMemo(
    () => visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [visible, currentPage],
  );
  const days = useMemo(() => groupChangelogByDay(pageItems), [pageItems]);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of all) {
      const key = entry.category ?? "changed";
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [all]);

  const toggle = (id: string) => setExpanded((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const loading = !remote;

  return (
    <div>
      <PageHeader
        eyebrow="Portal"
        title="Changelog"
        description="A chronological log of how the staff portal evolves — newest change first. Versions are recorded when they're meaningful; otherwise a change simply stands on its own date."
        actions={
          <>
            <Badge tone="accent" dot="bg-accent" className="px-3 py-1 text-[13px]">Current version {DASHBOARD_VERSION}</Badge>
            {manage && <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setEditor("new")}>Record change</Button>}
          </>
        }
      />

      {error && (
        <div className="mb-6">
          <ErrorState compact title="Couldn't load the changelog" description={error} onRetry={reload} />
        </div>
      )}

      <Card className="mb-5">
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,260px)]">
          <SearchInput value={query} onChange={setQuery} placeholder="Search changes, versions, areas…" ariaLabel="Search the changelog" />
          <SelectMenu
            value={category}
            onChange={(value) => setCategory(value as ChangelogCategory | "all")}
            ariaLabel="Filter by category"
            options={[
              { value: "all", label: `All categories (${all.length})` },
              ...CHANGELOG_CATEGORIES.map((c) => ({ value: c.id, label: `${c.label} (${counts.get(c.id) ?? 0})`, icon: CATEGORY_ICON[c.id], description: c.description })),
            ]}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <FilterChips
            ariaLabel="Quick category filters"
            value={category}
            onChange={(value) => setCategory(value as ChangelogCategory | "all")}
            options={[{ value: "all", label: "Everything" }, ...CHANGELOG_CATEGORIES.filter((c) => (counts.get(c.id) ?? 0) > 0).map((c) => ({ value: c.id, label: c.label }))]}
          />
        </div>
      </Card>

      {loading ? (
        <div className="space-y-4">
          {[0, 1, 2].map((i) => (
            <Card key={i} className="overflow-hidden" aria-busy>
              <div className="flex items-center gap-3 p-4 sm:p-5">
                <Skeleton className="h-9 w-9 rounded-xl" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState
          icon={History}
          title="No changes match"
          description={query || category !== "all" ? "Try a different search or clear the filters." : "Nothing has been recorded yet. When something changes it appears here, newest first."}
        />
      ) : (
        <div className="space-y-6">
          {days.map((day) => (
            <section key={day.key} aria-label={day.key === "unknown" ? "Undated changes" : `Changes on ${day.at ?? ""}`}>
              <DateSeparator at={day.at} count={day.entries.length} />
              <ol className="relative space-y-3 before:absolute before:bottom-4 before:left-[15px] before:top-4 before:w-px before:bg-border">
                {day.entries.map((entry) => (
                  <ChangeRow
                    key={entry.id}
                    entry={entry}
                    expanded={expanded.has(entry.id)}
                    onToggle={() => toggle(entry.id)}
                    manage={manage}
                    builtIn={entry.id.startsWith("builtin-")}
                    onEdit={() => setEditor(entry)}
                    onDelete={() => setConfirmDelete(entry)}
                    onChanged={reload}
                  />
                ))}
              </ol>
            </section>
          ))}

          {pageCount > 1 && (
            <Pagination page={currentPage} pageCount={pageCount} onChange={setPage} className="justify-center" />
          )}

          {/* Known context: what is and isn't recorded before tracking started. */}
          <Card padding="sm">
            <div className="flex items-start gap-3 p-4">
              <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent/12 text-accent"><BookOpen className="h-5 w-5" /></span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-fg">About this record</span>
                  <Badge tone="neutral" size="sm">February 2026 – June 2026</Badge>
                </div>
                <p className="mt-1 text-[13px] leading-6 text-muted">
                  The original dashboard was created around February 2026 and remained active until around June 2026, when V2
                  launched. Its release-by-release history was not carried over, so there are no entries for that period — and
                  none are reconstructed. Entries without a recorded time show their date only; the portal never invents a
                  timestamp it does not have.
                </p>
              </div>
            </div>
          </Card>

          {manage && drafts.length > 0 && (
            <section aria-label="Drafts and archived entries">
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-subtle">Drafts &amp; archived ({drafts.length})</h2>
              <div className="space-y-3">
                {drafts.map((entry) => (
                  <ChangeRow
                    key={entry.id}
                    entry={normalizeChangelogEntry(entry)}
                    expanded={expanded.has(entry.id)}
                    onToggle={() => toggle(entry.id)}
                    manage={manage}
                    onEdit={() => setEditor(entry)}
                    onDelete={() => setConfirmDelete(entry)}
                    onChanged={reload}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {editor && (
        <ChangeEditor
          entry={editor === "new" ? null : editor}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            reload();
            toast.success("Change recorded");
          }}
        />
      )}
      <ConfirmDialog
        open={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (!confirmDelete) return;
          await changelogService.remove(confirmDelete.id);
          setConfirmDelete(null);
          reload();
          toast.success("Entry removed");
        }}
        title={confirmDelete ? `Remove “${confirmDelete.title}”?` : "Remove entry?"}
        description="This permanently removes the entry. The removal is recorded in the audit log."
        confirmLabel="Remove entry"
        tone="danger"
      >
        {confirmDelete?.title ?? ""}
      </ConfirmDialog>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Timeline pieces                                                    */
/* ------------------------------------------------------------------ */

function DateSeparator({ at, count }: { at: string | null; count: number }) {
  if (!at) {
    return (
      <div className="mb-3 flex items-center gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-subtle">Date not recorded</h2>
        <span className="text-[11px] text-subtle">{count} change{count === 1 ? "" : "s"}</span>
      </div>
    );
  }
  const date = new Date(at);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return (
    <div className="mb-3 flex items-center gap-3">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-border bg-surface-2 text-subtle" aria-hidden>
        <Clock className="h-4 w-4" />
      </span>
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-fg">
          {date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
          {sameDay && <span className="ml-2 text-xs font-medium text-accent">Today</span>}
        </h2>
        <p className="text-xs text-subtle">{count} change{count === 1 ? "" : "s"}</p>
      </div>
      <span className="ml-auto hidden h-px flex-1 bg-border sm:block" aria-hidden />
    </div>
  );
}

function ChangeRow({
  entry, expanded, onToggle, manage, builtIn, onEdit, onDelete, onChanged,
}: {
  entry: ChangelogTimelineEntry;
  expanded: boolean;
  onToggle(): void;
  manage: boolean;
  builtIn?: boolean;
  onEdit(): void;
  onDelete(): void;
  onChanged(): void;
}) {
  const toast = useToast();
  const meta = categoryMeta(entry.category);
  const icon = CATEGORY_ICON[meta.id] ?? "changeChanged";
  const { at, precision } = changelogMoment(entry);
  const items = (entry.sections ?? []).flatMap((section) => section.items);
  const hasBody = !!entry.description || items.length > 0;

  const publish = async (status: "published" | "archived" | "draft") => {
    try {
      await changelogService.update(entry.id, { status });
      onChanged();
      toast.success(status === "published" ? "Entry published" : status === "archived" ? "Entry archived" : "Entry moved to drafts");
    } catch (err) {
      toast.error("Update failed", err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <li className="relative pl-10">
      <span
        className="absolute left-0 top-4 grid h-8 w-8 place-items-center rounded-full border border-border bg-surface"
        style={{ color: `var(--${meta.id === "added" ? "success" : meta.id === "fixed" ? "accent" : meta.id === "security" ? "danger" : "accent"})` }}
        aria-hidden
      >
        <MetaIcon name={icon} className="h-4 w-4" />
      </span>
      <Card className={cn("overflow-hidden", entry.source === "system" && "border-accent/20")} padding="none">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-controls={`cl-body-${entry.id}`}
          className="flex w-full items-start gap-3 p-4 text-left transition hover:bg-surface-2/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60"
        >
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <Badge tone={CATEGORY_TONE[meta.id] ?? "info"} size="sm">
                <MetaIcon name={icon} className="h-3 w-3" />
                {meta.label}
              </Badge>
              <span className="text-[15px] font-semibold text-fg">{entry.title}</span>
              {entry.version && <span className="rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-muted">v{entry.version}</span>}
              {builtIn && <Badge tone="neutral" size="sm">Built-in</Badge>}
              {entry.status === "draft" && <Badge tone="warning" size="sm">Draft</Badge>}
              {entry.status === "archived" && <Badge tone="neutral" size="sm">Archived</Badge>}
            </span>
            <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-subtle">
              {/* Time only when it is genuinely known — never a fabricated midnight. */}
              {at ? (
                <time dateTime={at}>
                  {precision === "datetime"
                    ? new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })
                    : new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                </time>
              ) : (
                <span>Date not recorded</span>
              )}
              {entry.area ? (<><span aria-hidden>·</span><span>{entry.area}</span></>) : null}
              {entry.authorName ? (<><span aria-hidden>·</span><span>{entry.authorName}</span></>) : null}
              {entry.source === "system" ? (<><span aria-hidden>·</span><span>Recorded automatically</span></>) : null}
            </span>
            {entry.summary && !expanded && <span className="mt-1.5 block truncate text-[13px] text-muted">{entry.summary}</span>}
            {!entry.summary && entry.description && !expanded && (
              <span className="mt-1.5 block truncate text-[13px] text-muted">{entry.description}</span>
            )}
          </span>
          {hasBody && (
            <ChevronDown className={cn("mt-1 h-4 w-4 shrink-0 text-subtle transition-transform duration-200 motion-reduce:transition-none", expanded && "rotate-180")} aria-hidden />
          )}
        </button>

        <div
          id={`cl-body-${entry.id}`}
          className={cn("grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none", expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}
        >
          <div className="overflow-hidden">
            <div className="border-t border-border px-4 pb-4 pt-4">
              {entry.summary && <p className="mb-3 max-w-3xl text-sm leading-6 text-muted">{entry.summary}</p>}
              {entry.description && (
                <div className="max-w-3xl whitespace-pre-wrap text-sm leading-6 text-muted">{entry.description}</div>
              )}
              {items.length > 0 && (
                <ul className="mt-3 list-disc space-y-1.5 pl-4 text-sm leading-6 text-muted marker:text-subtle">
                  {items.map((item, index) => <li key={index}>{item}</li>)}
                </ul>
              )}
              {(entry.sections ?? []).filter((section) => section.items.length > 0).length > 1 && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {(entry.sections ?? []).map((section, index) => (
                    <Badge key={index} tone={CATEGORY_TONE[section.category] ?? "info"} size="sm">{categoryMeta(section.category).label}</Badge>
                  ))}
                </div>
              )}
              {manage && !builtIn && (
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  <Button size="xs" variant="ghost" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={onEdit}>Edit</Button>
                  {entry.status !== "published" && <Button size="xs" variant="primary" onClick={() => void publish("published")}>Publish</Button>}
                  {entry.status === "published" && <Button size="xs" variant="secondary" onClick={() => void publish("archived")}>Archive</Button>}
                  {entry.status === "archived" && <Button size="xs" variant="secondary" leftIcon={<Archive className="h-3.5 w-3.5" />} onClick={() => void publish("draft")}>Back to draft</Button>}
                  <Button size="xs" variant="danger" leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={onDelete}>Remove</Button>
                </div>
              )}
            </div>
          </div>
        </div>
      </Card>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/*  Editor                                                             */
/* ------------------------------------------------------------------ */

function ChangeEditor({ entry, onClose, onSaved }: { entry: ChangelogEntry | null; onClose(): void; onSaved(): void }) {
  const [title, setTitle] = useState(entry?.title ?? "");
  const [category, setCategory] = useState<string>(entry?.category ?? "added");
  const [description, setDescription] = useState(entry?.description ?? entry?.summary ?? "");
  const [area, setArea] = useState(entry?.area ?? "");
  const [version, setVersion] = useState(entry?.version ?? "");
  const [occurredAt, setOccurredAt] = useState(entry?.occurredAt?.slice(0, 10) ?? new Date().toISOString().slice(0, 10));
  const [status, setStatus] = useState<"draft" | "published">(entry?.status === "published" ? "published" : "draft");
  const [sections, setSections] = useState<Array<{ category: ChangelogCategory; items: string }>>(
    entry?.sections.length
      ? entry.sections.map((s) => ({ category: isChangelogCategory(s.category) ? s.category : "changed", items: s.items.join("\n") }))
      : [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    if (title.trim().length < 3) return setError("Give the change a short title.");
    if (version.trim() && !/^\d+\.\d+\.\d+$/.test(version.trim())) return setError("Version must be semantic, for example 2.1.0.");
    if (!description.trim() && !sections.some((s) => s.items.trim())) return setError("Describe the change, or add at least one section.");
    const cleaned = sections
      .map((s) => ({ category: s.category, items: s.items.split("\n").map((i) => i.trim()).filter(Boolean).slice(0, 20) }))
      .filter((s) => s.items.length > 0);
    setBusy(true);
    try {
      const payload = {
        version: version.trim() || null,
        title: title.trim(),
        summary: "",
        category: isChangelogCategory(category) ? category : undefined,
        description: description.trim(),
        area: area.trim() || null,
        occurredAt: occurredAt || null,
        sections: cleaned,
        status,
      };
      if (entry) await changelogService.update(entry.id, payload);
      else await changelogService.create(payload);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save the entry.");
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      icon={History}
      eyebrow={entry ? "Edit change" : "Record a change"}
      title={entry ? "Edit changelog entry" : "Record a change"}
      description="The dashboard evolves continuously: record what changed and when. A version number is optional metadata, not a requirement."
      footer={
        <ModalActions>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button loading={busy} onClick={() => void submit()}>{entry ? "Save entry" : status === "published" ? "Record change" : "Save draft"}</Button>
        </ModalActions>
      }
    >
      <div className="space-y-5">
        {error && <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}

        <ModalSection title="Change">
          <Field label="Title" htmlFor="cl-title" required>
            <Input id="cl-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Short summary of the change" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category" required>
              <SelectMenu
                ariaLabel="Change category"
                value={category}
                onChange={setCategory}
                options={CHANGELOG_CATEGORIES.map((c) => ({ value: c.id, label: c.label, description: c.description, icon: CATEGORY_ICON[c.id] }))}
              />
            </Field>
            <Field label="Area / system" htmlFor="cl-area" hint="Optional — e.g. Staff Records, Design system.">
              <Input id="cl-area" value={area} onChange={(e) => setArea(e.target.value)} placeholder="Optional" />
            </Field>
          </div>
          <Field label="Description" htmlFor="cl-description" hint="Supports paragraphs. Shown when the entry is expanded.">
            <Textarea id="cl-description" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
        </ModalSection>

        <ModalSection title="When it happened" description="Recorded automatically when left on today's date. A date-only entry never shows a time.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date" htmlFor="cl-date">
              <Input id="cl-date" type="date" value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} />
            </Field>
            <Field label="Version (optional)" htmlFor="cl-version" hint="Leave empty when there is no meaningful build number.">
              <Input id="cl-version" value={version} onChange={(e) => setVersion(e.target.value)} placeholder="e.g. 2.2.0" />
            </Field>
          </div>
          {!entry && (
            <Field label="Visibility">
              <SelectMenu
                ariaLabel="Visibility"
                value={status}
                onChange={(value) => setStatus(value as "draft" | "published")}
                options={[{ value: "draft", label: "Draft (managers only)" }, { value: "published", label: "Published (everyone)" }]}
              />
            </Field>
          )}
        </ModalSection>

        <ModalSection title="Legacy sections" description="Optional — only for grouping a batch of bullet changes under semantic headings.">
          {sections.map((section, index) => (
            <div key={index} className="rounded-xl border border-border bg-surface-2/40 p-3">
              <div className="flex items-end gap-2">
                <Field label={`Section ${index + 1}`}>
                  <SelectMenu
                    ariaLabel={`Category for section ${index + 1}`}
                    value={section.category}
                    onChange={(value) => setSections((prev) => prev.map((s, j) => (j === index ? { ...s, category: value as ChangelogCategory } : s)))}
                    options={CHANGELOG_CATEGORIES.map((c) => ({ value: c.id, label: c.label }))}
                  />
                </Field>
                <Button type="button" variant="ghost" size="sm" onClick={() => setSections((prev) => prev.filter((_, j) => j !== index))}>Remove</Button>
              </div>
              <Field label="Changes (one per line)" className="mt-2">
                <Textarea
                  rows={3}
                  value={section.items}
                  onChange={(e) => setSections((prev) => prev.map((s, j) => (j === index ? { ...s, items: e.target.value } : s)))}
                />
              </Field>
            </div>
          ))}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => setSections((prev) => [...prev, { category: "changed", items: "" }])}
          >
            Add section
          </Button>
        </ModalSection>
      </div>
    </Modal>
  );
}

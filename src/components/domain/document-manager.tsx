"use client";

import { useCallback, useMemo, useState } from "react";
import { ArrowLeft, ChevronDown, ChevronUp, FileText, Plus, Search as SearchIcon } from "lucide-react";
import type { DocumentType, PortalDocument } from "@/lib/documents";
import { documentsAdminService } from "@/services/api/documents";
import { staffService } from "@/services";
import { useAsync, invalidateAsyncCache } from "@/hooks/use-async";
import { cn, formatDate } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SearchInput } from "@/components/ui/controls";
import { SelectMenu } from "@/components/ui/select-menu";
import { Modal } from "@/components/ui/modal";
import { Field, Input } from "@/components/ui/form";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/feedback";
import { Avatar } from "@/components/ui/avatar";
import { useToast } from "@/components/ui/toast";
import { DocumentWorkbench } from "./document-workbench";

type StatusFilter = "all" | "published" | "draft" | "hidden" | "archived";

/**
 * Shared list-and-edit shell for the documentation tools.
 *
 * `scope` only changes what the tool is for; it never changes what the caller
 * is allowed to do. The server filters the list and rejects mutations, so a
 * user who reaches the Article Manager without oversight permission simply
 * sees their own documents.
 */
export function DocumentManager({
  type,
  scope,
  title,
  description,
  canCreate,
}: {
  type: DocumentType;
  scope: "own" | "all";
  title: string;
  description: string;
  canCreate: boolean;
}) {
  const toast = useToast();
  const cacheKey = `docs:manage:${type}`;
  const { data, error, loading, reload } = useAsync(() => documentsAdminService.list(type), [type], { key: cacheKey });
  const { data: staff } = useAsync(() => staffService.list(), [], { key: "staff:list" });

  const [selected, setSelected] = useState<PortalDocument | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [author, setAuthor] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [reordering, setReordering] = useState(false);

  const byId = useMemo(() => new Map((staff ?? []).map((s) => [s.id, s])), [staff]);

  const refresh = useCallback(() => { invalidateAsyncCache(cacheKey); reload(); }, [cacheKey, reload]);

  const docs = useMemo(() => data ?? [], [data]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return docs.filter((d) => {
      // Archived documents are only ever shown under the archived filter.
      if (status === "archived" ? !d.archivedAt : !!d.archivedAt) return false;
      if (status === "published" && d.status !== "published") return false;
      // "Draft" covers both never-published documents and published ones
      // carrying unpublished edits, since both need someone to act on them.
      if (status === "draft" && d.status !== "draft" && !d.hasDraft) return false;
      if (status === "hidden" && !d.hidden) return false;
      if (author !== "all" && d.authorId !== author) return false;
      if (!q) return true;
      const haystack = [
        d.title, d.description, d.slug, d.tags.join(" "),
        d.content, d.sections.map((s) => `${s.heading} ${s.body}`).join(" "),
      ].join(" ").toLowerCase();
      return haystack.includes(q);
    });
  }, [author, docs, query, status]);

  const create = useCallback(async () => {
    setCreating(true);
    try {
      const doc = await documentsAdminService.create({ type, title: newTitle.trim() });
      toast.success("Created as a draft. It stays hidden from staff until you publish it.");
      setCreateOpen(false);
      setNewTitle("");
      refresh();
      setSelected(doc);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCreating(false);
    }
  }, [newTitle, refresh, toast, type]);

  /** Persists a new explicit ordering rather than relying on array position. */
  const move = useCallback(
    async (index: number, delta: number) => {
      const target = index + delta;
      if (target < 0 || target >= filtered.length) return;
      const next = [...filtered];
      [next[index], next[target]] = [next[target], next[index]];
      setReordering(true);
      try {
        await documentsAdminService.reorder(type, next.map((d) => d.id));
        refresh();
      } catch (e) {
        toast.error((e as Error).message);
      } finally {
        setReordering(false);
      }
    },
    [filtered, refresh, toast, type],
  );

  if (selected) {
    return (
      <div className="space-y-3">
        <Button variant="ghost" size="sm" onClick={() => { setSelected(null); refresh(); }}>
          <ArrowLeft className="h-4 w-4" /><span className="ml-1.5">Back to all {type === "handbook" ? "chapters" : "resources"}</span>
        </Button>
        <div>
          <h2 className="text-lg font-semibold text-fg">{selected.title}</h2>
          <p className="text-xs text-subtle">{selected.slug}</p>
        </div>
        <DocumentWorkbench document={selected} onChanged={setSelected} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <SearchInput
          value={query}
          onChange={setQuery}
          ariaLabel={`Search ${title}`}
          placeholder="Search titles, descriptions and body text"
          className="min-w-52 flex-1"
        />
        <SelectMenu<StatusFilter>
          ariaLabel="Filter by status"
          value={status}
          onChange={setStatus}
          size="sm"
          options={[
            { value: "all", label: "All statuses" },
            { value: "published", label: "Published" },
            { value: "draft", label: "Draft or unpublished edits" },
            { value: "hidden", label: "Hidden" },
            { value: "archived", label: "Archived" },
          ]}
        />
        {scope === "all" ? (
          <SelectMenu
            ariaLabel="Filter by author"
            value={author}
            onChange={setAuthor}
            size="sm"
            searchable
            options={[
              { value: "all", label: "All authors" },
              ...[...new Set(docs.map((d) => d.authorId))].map((id) => ({
                value: id, label: byId.get(id)?.displayName ?? id,
              })),
            ]}
          />
        ) : null}
        {canCreate ? (
          <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" /><span className="ml-1.5">New {type === "handbook" ? "chapter" : "resource"}</span>
          </Button>
        ) : null}
      </div>

      <p className="text-xs text-subtle">{description}</p>

      {error ? <ErrorState description={error} onRetry={reload} /> : null}
      {loading && !data ? <div className="flex justify-center py-12"><Spinner /></div> : null}

      {data && filtered.length === 0 ? (
        <EmptyState
          icon={query || status !== "all" ? SearchIcon : FileText}
          title={query || status !== "all" ? "Nothing matches those filters" : "Nothing here yet"}
          description={query || status !== "all" ? "Try a different search or clear the filters." : canCreate ? "Create the first one to get started." : "You do not have anything to manage here yet."}
          compact
        />
      ) : null}

      <div className="space-y-1.5">
        {filtered.map((doc, index) => {
          const person = byId.get(doc.authorId);
          return (
            <Card key={doc.id} className="flex flex-wrap items-center gap-3 p-3">
              {type === "handbook" && status === "all" && !query ? (
                <div className="flex shrink-0 flex-col">
                  <Button variant="ghost" size="icon-sm" onClick={() => move(index, -1)} disabled={index === 0 || reordering} aria-label={`Move ${doc.title} earlier`}>
                    <ChevronUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="ghost" size="icon-sm" onClick={() => move(index, 1)} disabled={index === filtered.length - 1 || reordering} aria-label={`Move ${doc.title} later`}>
                    <ChevronDown className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ) : null}

              <button type="button" onClick={() => setSelected(doc)} className="min-w-0 flex-1 text-left">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-medium text-fg">{doc.title}</span>
                  <span className="font-mono text-[11px] text-subtle">v{doc.version}</span>
                  {doc.archivedAt ? <Badge tone="danger" size="sm">Archived</Badge>
                    : doc.status === "published" ? <Badge tone="success" size="sm">Published</Badge>
                    : <Badge tone="warning" size="sm">Draft</Badge>}
                  {doc.hasDraft && !doc.archivedAt ? <Badge tone="info" size="sm">Unpublished edits</Badge> : null}
                  {doc.hidden ? <Badge tone="neutral" size="sm">Hidden</Badge> : null}
                </div>
                <p className="mt-0.5 truncate text-xs text-muted">{doc.description || "No description yet."}</p>
                <p className="mt-0.5 text-[11px] text-subtle">
                  Updated {formatDate(doc.updatedAt, "long")}
                  {doc.collaborators.length ? ` · ${doc.collaborators.length} collaborator${doc.collaborators.length === 1 ? "" : "s"}` : ""}
                </p>
              </button>

              <div className="flex shrink-0 items-center gap-2">
                <Avatar name={person?.displayName ?? doc.authorId} src={person?.avatar ?? null} size="xs" rank={person?.role} />
                <span className="hidden text-xs text-muted sm:inline">{person?.displayName ?? doc.authorId}</span>
              </div>
            </Card>
          );
        })}
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={`New ${type === "handbook" ? "chapter" : "resource"}`}
        description="It starts as a draft. Nobody else sees it until you publish."
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button variant="primary" size="sm" onClick={create} loading={creating} disabled={!newTitle.trim()}>Create draft</Button>
          </>
        }
      >
        <Field label="Title" required>
          <Input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && newTitle.trim()) create(); }}
            placeholder={type === "handbook" ? "Handling escalations" : "Ban appeal template"}
            autoFocus
          />
        </Field>
      </Modal>
    </div>
  );
}

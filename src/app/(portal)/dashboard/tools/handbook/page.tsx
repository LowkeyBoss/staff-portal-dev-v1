"use client";

import { useCallback, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, BookMarked, Check, GripVertical, Plus, RotateCcw } from "lucide-react";
import { documentsAdminService } from "@/services";
import type { PortalDocument } from "@/lib/documents";
import { useAsync, invalidateAsyncCache } from "@/hooks/use-async";
import { useAuth } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { RequirePermission } from "@/components/domain/require-permission";
import { ToolPage } from "@/components/domain/tool-page";
import { DocumentListRow } from "@/components/domain/document-list-row";
import { DocumentWorkbench } from "@/components/domain/document-workbench";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SearchInput } from "@/components/ui/controls";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/feedback";
import { FIELD } from "@/components/domain/document-editor";

/**
 * Handbook Manager.
 *
 * The chapter organizer shows the handbook in its real persisted order and
 * reorganizes it with drag and drop or keyboard buttons; nothing is persisted
 * until "Save order" is pressed. Selecting a chapter opens the shared document
 * workbench (edit, publish, versions, collaborators).
 */
export default function HandbookManagerPage() {
  return (
    <RequirePermission permission="view:handbook_manager">
      <HandbookManager />
    </RequirePermission>
  );
}

function HandbookManager() {
  const { can } = useAuth();
  const toast = useToast();
  const { data, loading, error, reload } = useAsync(() => documentsAdminService.list("handbook"), [], { key: "admin:documents:handbook" });
  const [documents, setDocuments] = useState<PortalDocument[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [order, setOrder] = useState<string[] | null>(null);
  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);

  const list = useMemo(() => orderMap(documents ?? data ?? [], order), [documents, data, order]);
  const selected = list.find((d) => d.id === selectedId) ?? null;
  const dirtyOrder = order !== null;

  const applyDoc = useCallback((updated: PortalDocument) => {
    invalidateAsyncCache("admin:documents");
    setDocuments((prev) => {
      const base = prev ?? [];
      return base.some((d) => d.id === updated.id) ? base.map((d) => (d.id === updated.id ? updated : d)) : [...base, updated];
    });
    reload();
  }, [reload]);

  const create = async (title: string, description: string) => {
    const doc = await documentsAdminService.create({ type: "handbook", title, description });
    toast.success("Chapter created", "It starts as an unpublished draft attributed to Carlos.");
    applyDoc(doc);
    setSelectedId(doc.id);
    setCreateOpen(false);
  };

  const saveOrder = async () => {
    if (!order) return;
    setSavingOrder(true);
    try {
      const docs = await documentsAdminService.reorder("handbook", order);
      setDocuments(docs);
      setOrder(null);
      invalidateAsyncCache("admin:documents");
      invalidateAsyncCache("handbook");
      toast.success("Chapter order saved");
    } catch (e) {
      toast.error("Couldn't save the order", e instanceof Error ? e.message : undefined);
    } finally {
      setSavingOrder(false);
    }
  };

  if (selected) {
    return (
      <DocumentWorkbench
        document={selected}
        backLabel="Back to the chapter organizer"
        onBack={() => setSelectedId(null)}
        onChanged={applyDoc}
      />
    );
  }

  return (
    <ToolPage
      title="Handbook Manager"
      description="The official staff handbook is authored by Carlos and maintained by the admin team. Create, edit, reorder, hide, publish and roll back chapters here."
      icon={BookMarked}
      actions={
        can("manage:handbook") ? (
          <Button variant="primary" size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setCreateOpen(true)}>
            New chapter
          </Button>
        ) : undefined
      }
    >
      {loading ? (
        <SkeletonList rows={8} />
      ) : error ? (
        <ErrorState description={error} onRetry={reload} />
      ) : !list.length ? (
        <EmptyState icon={BookMarked} title="No chapters yet" description="Create the first chapter to start the handbook." />
      ) : (
        <>
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <SearchInput value={query} onChange={setQuery} placeholder="Filter chapters…" className="sm:w-72" />
            <div className="flex items-center gap-2 sm:ml-auto">
              {dirtyOrder ? (
                <>
                  <Button variant="ghost" size="sm" leftIcon={<RotateCcw className="h-4 w-4" />} onClick={() => setOrder(null)} disabled={savingOrder}>
                    Discard
                  </Button>
                  <Button variant="primary" size="sm" leftIcon={<Check className="h-4 w-4" />} onClick={() => void saveOrder()} disabled={savingOrder}>
                    {savingOrder ? "Saving…" : "Save order"}
                  </Button>
                </>
              ) : (
                <p className="text-xs text-subtle">Drag chapters or use the arrows, then save the order.</p>
              )}
            </div>
          </div>

          <ol className="space-y-2" aria-label="Handbook chapters in reading order">
            {list.filter((d) => !query.trim() || d.title.toLowerCase().includes(query.trim().toLowerCase())).map((doc) => {
              const index = list.findIndex((d) => d.id === doc.id);
              return (
                <ChapterRow
                  key={doc.id}
                  doc={doc}
                  number={index + 1}
                  canReorder={can("manage:handbook")}
                  isFirst={index === 0}
                  isLast={index === list.length - 1}
                  onMove={(id, dir) => setOrder(move(order ?? list.map((d) => d.id), id, dir))}
                  onDrop={(dragged, target) => setOrder(drop(order ?? list.map((d) => d.id), dragged, target))}
                  onClick={() => setSelectedId(doc.id)}
                />
              );
            })}
          </ol>
        </>
      )}

      <CreateChapterModal open={createOpen} onClose={() => setCreateOpen(false)} onCreate={create} />
    </ToolPage>
  );
}

/* ------------------------------------------------------------------ */
/*  Ordering helpers (pure, unit-tested behaviour)                     */
/* ------------------------------------------------------------------ */

function orderMap(docs: PortalDocument[], order: string[] | null): PortalDocument[] {
  if (!order) return docs;
  const byId = new Map(docs.map((d) => [d.id, d]));
  // A stale id (deleted elsewhere) is skipped; a missing id (created since) appends.
  const ordered = order.map((id) => byId.get(id)).filter(Boolean) as PortalDocument[];
  const rest = docs.filter((d) => !order.includes(d.id));
  return [...ordered, ...rest];
}

function move(ids: string[], id: string, direction: -1 | 1): string[] {
  const next = [...ids];
  const index = next.indexOf(id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= next.length) return next;
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

function drop(ids: string[], draggedId: string, targetId: string): string[] {
  if (draggedId === targetId) return ids;
  const next = ids.filter((id) => id !== draggedId);
  const target = next.indexOf(targetId);
  next.splice(target < 0 ? next.length : target, 0, draggedId);
  return next;
}

/* ------------------------------------------------------------------ */
/*  One chapter row with drag + keyboard reorder                       */
/* ------------------------------------------------------------------ */

function ChapterRow({
  doc,
  number,
  canReorder,
  isFirst,
  isLast,
  onMove,
  onDrop,
  onClick,
}: {
  doc: PortalDocument;
  number: number;
  canReorder: boolean;
  isFirst: boolean;
  isLast: boolean;
  onMove: (id: string, direction: -1 | 1) => void;
  onDrop: (draggedId: string, targetId: string) => void;
  onClick: () => void;
}) {
  const [over, setOver] = useState(false);

  return (
    <li
      onDragOver={(e) => {
        if (!canReorder) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const dragged = e.dataTransfer.getData("text/handbook-chapter");
        if (dragged) onDrop(dragged, doc.id);
      }}
      className={cn("rounded-xl", over && "ring-2 ring-accent/50")}
    >
      <div className="flex items-center gap-1">
        {canReorder ? (
          <span
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData("text/handbook-chapter", doc.id);
              e.dataTransfer.effectAllowed = "move";
            }}
            className="grid h-8 w-6 shrink-0 cursor-grab place-items-center rounded-lg text-subtle hover:bg-surface-2 hover:text-fg active:cursor-grabbing"
            title={`Drag to reorder “${doc.title}”`}
            aria-label={`Drag handle for chapter ${number}`}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp") onMove(doc.id, -1);
              if (e.key === "ArrowDown") onMove(doc.id, 1);
            }}
          >
            <GripVertical className="h-4 w-4" aria-hidden="true" />
          </span>
        ) : null}
        <div className="min-w-0 flex-1">
          <DocumentListRow doc={doc} number={number} onClick={onClick} />
        </div>
        {canReorder ? (
          <span className="flex shrink-0 flex-col gap-0.5">
            <Button variant="ghost" size="icon-sm" aria-label={`Move “${doc.title}” up`} disabled={isFirst} onClick={() => onMove(doc.id, -1)}>
              <ArrowUp className="h-3.5 w-3.5" />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label={`Move “${doc.title}” down`} disabled={isLast} onClick={() => onMove(doc.id, 1)}>
              <ArrowDown className="h-3.5 w-3.5" />
            </Button>
          </span>
        ) : null}
      </div>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/*  Create modal                                                       */
/* ------------------------------------------------------------------ */

function CreateChapterModal({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (title: string, description: string) => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setCreating(true);
    setError(null);
    try {
      await onCreate(title, description);
      setTitle("");
      setDescription("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create the chapter.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New handbook chapter"
      description="The chapter starts as an unpublished draft attributed to Carlos. You can write the content right after creating it."
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="sm" onClick={() => void submit()} disabled={!title.trim() || creating}>
            {creating ? "Creating…" : "Create chapter"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {error ? <p className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger" role="alert">{error}</p> : null}
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium text-muted">Chapter title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} className={FIELD} maxLength={160} placeholder="e.g. Appeals and reviews" autoFocus />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium text-muted">Description</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={400} placeholder="One or two sentences about what this chapter covers." className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg placeholder:text-subtle focus:border-accent/60 focus:outline-none" />
        </label>
      </div>
    </Modal>
  );
}

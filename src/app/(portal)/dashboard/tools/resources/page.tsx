"use client";

import { Suspense, useCallback, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { FolderOpen, Library, Plus } from "lucide-react";
import { documentsAdminService } from "@/services";
import { RESOURCE_CATEGORY_INFO, RESOURCE_CATEGORIES, type PortalDocument, type ResourceCategoryKey } from "@/lib/documents";
import { useAsync, invalidateAsyncCache } from "@/hooks/use-async";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { RequirePermission } from "@/components/domain/require-permission";
import { ToolPage } from "@/components/domain/tool-page";
import { DocumentListRow } from "@/components/domain/document-list-row";
import { DocumentWorkbench } from "@/components/domain/document-workbench";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SelectMenu } from "@/components/ui/select-menu";
import { Tabs } from "@/components/ui/tabs";
import { SearchInput } from "@/components/ui/controls";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/feedback";
import { FIELD } from "@/components/domain/document-editor";

/**
 * Resource Manager.
 *
 * Author-centric: staff see the resources they wrote and the ones they
 * collaborate on. Collaborators can edit drafts but cannot publish — the
 * workbench explains that and the API enforces it.
 */
export default function ResourceManagerPage() {
  return (
    <RequirePermission permission="view:resource_manager">
      <Suspense fallback={<SkeletonList rows={6} />}>
        <ResourceManager />
      </Suspense>
    </RequirePermission>
  );
}

type Bucket = "mine" | "collaborating" | "all";

function ResourceManager() {
  const me = useCurrentUser();
  const { can } = useAuth();
  const toast = useToast();
  const params = useSearchParams();
  const { data, loading, error, reload } = useAsync(() => documentsAdminService.list("resource"), [], { key: "admin:documents:resource" });
  const [documents, setDocuments] = useState<PortalDocument[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [bucket, setBucket] = useState<Bucket>("mine");
  const [query, setQuery] = useState("");
  // "Create resource" entry points: the Resources page links here with ?create=1.
  const [createOpen, setCreateOpen] = useState(() => params.get("create") === "1" && can("create:resources"));

  const canSeeAll = can("manage:resources");

  const list = useMemo(() => {
    const all = documents ?? data ?? [];
    const mine = all.filter((d) => d.authorId === me.id);
    const collaborating = all.filter((d) => d.authorId !== me.id && d.collaborators.some((c) => c.staffId === me.id));
    const base = bucket === "mine" ? mine : bucket === "collaborating" ? collaborating : all;
    const q = query.trim().toLowerCase();
    return q ? base.filter((d) => `${d.title} ${d.description} ${d.tags.join(" ")}`.toLowerCase().includes(q)) : base;
  }, [documents, data, bucket, me.id, query]);

  const counts = useMemo(() => {
    const all = documents ?? data ?? [];
    return {
      mine: all.filter((d) => d.authorId === me.id).length,
      collaborating: all.filter((d) => d.authorId !== me.id && d.collaborators.some((c) => c.staffId === me.id)).length,
      all: all.length,
    };
  }, [documents, data, me.id]);

  const selected = (documents ?? data ?? []).find((d) => d.id === selectedId) ?? null;

  const applyDoc = useCallback((updated: PortalDocument) => {
    invalidateAsyncCache("admin:documents");
    invalidateAsyncCache("resources:");
    setDocuments((prev) => {
      const base = prev ?? [];
      return base.some((d) => d.id === updated.id) ? base.map((d) => (d.id === updated.id ? updated : d)) : [...base, updated];
    });
    reload();
  }, [reload]);

  const create = async (input: { title: string; description: string; category: ResourceCategoryKey; tags: string[] }) => {
    const doc = await documentsAdminService.create({ type: "resource", ...input });
    toast.success("Resource created", "It starts as a draft only you can see.");
    applyDoc(doc);
    setSelectedId(doc.id);
    setCreateOpen(false);
  };

  if (selected) {
    return (
      <DocumentWorkbench
        document={selected}
        backLabel="Back to my resources"
        onBack={() => setSelectedId(null)}
        onChanged={applyDoc}
      />
    );
  }

  return (
    <ToolPage
      title="Resource Manager"
      description="Write and maintain the resource library: templates, guides and policies. You publish what you author; editors you invite can help with the draft."
      icon={Library}
      actions={
        can("create:resources") ? (
          <Button variant="primary" size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setCreateOpen(true)}>
            New resource
          </Button>
        ) : undefined
      }
    >
      <Tabs<Bucket>
        variant="pills"
        ariaLabel="Resource lists"
        value={bucket}
        onChange={setBucket}
        className="mb-4 w-fit"
        items={[
          { value: "mine", label: `My resources (${counts.mine})` },
          { value: "collaborating", label: `Collaborating (${counts.collaborating})` },
          ...(canSeeAll ? [{ value: "all" as Bucket, label: `Every resource (${counts.all})` }] : []),
        ]}
      />

      {loading ? (
        <SkeletonList rows={6} />
      ) : error ? (
        <ErrorState description={error} onRetry={reload} />
      ) : (
        <>
          <SearchInput value={query} onChange={setQuery} placeholder="Filter by title or tag…" className="mb-4 sm:w-72" />
          {list.length === 0 ? (
            <EmptyState
              icon={FolderOpen}
              title={bucket === "mine" ? "You haven't written any resources yet" : bucket === "collaborating" ? "Nobody has added you as a collaborator yet" : "No resources match"}
              description={bucket === "mine" && can("create:resources") ? "Create your first resource — a template, a guide or a policy — and publish it when it is ready." : undefined}
              action={
                bucket === "mine" && can("create:resources") ? (
                  <Button variant="secondary" size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setCreateOpen(true)}>
                    New resource
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <ol className="space-y-2">
              {list.map((doc) => (
                <li key={doc.id}>
                  <DocumentListRow doc={doc} onClick={() => setSelectedId(doc.id)} />
                </li>
              ))}
            </ol>
          )}
        </>
      )}

      <CreateResourceModal open={createOpen} onClose={() => setCreateOpen(false)} onCreate={create} />
    </ToolPage>
  );
}

function CreateResourceModal({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (input: { title: string; description: string; category: ResourceCategoryKey; tags: string[] }) => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<ResourceCategoryKey>("guides");
  const [tags, setTags] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setCreating(true);
    setError(null);
    try {
      await onCreate({
        title,
        description,
        category,
        tags: tags.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 12),
      });
      setTitle("");
      setDescription("");
      setTags("");
      setCategory("guides");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create the resource.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New resource"
      description="You become the author, which means only you can publish it and manage its lifecycle. You can invite collaborators to help write it."
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="sm" onClick={() => void submit()} disabled={!title.trim() || creating}>
            {creating ? "Creating…" : "Create resource"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {error ? <p className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger" role="alert">{error}</p> : null}
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium text-muted">Title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} className={FIELD} maxLength={160} placeholder="e.g. Partnership reply template" autoFocus />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium text-muted">Description</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={400} placeholder="What this resource is for, in one or two sentences." className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg placeholder:text-subtle focus:border-accent/60 focus:outline-none" />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-muted">Category</span>
            <SelectMenu
              value={category}
              onChange={(v) => setCategory(v as ResourceCategoryKey)}
              ariaLabel="Resource category"
              options={RESOURCE_CATEGORIES.map((c) => ({ value: c, label: RESOURCE_CATEGORY_INFO[c].label, description: RESOURCE_CATEGORY_INFO[c].description }))}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-muted">Tags (comma separated)</span>
            <input value={tags} onChange={(e) => setTags(e.target.value)} className={FIELD} placeholder="template, tickets" />
          </label>
        </div>
      </div>
    </Modal>
  );
}

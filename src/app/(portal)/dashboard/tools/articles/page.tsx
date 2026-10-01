"use client";

import { useCallback, useMemo, useState } from "react";
import { AlertTriangle, FileStack, SearchX } from "lucide-react";
import { documentsAdminService } from "@/services";
import { ApiError } from "@/services/api/client";
import { CONTENT_REVIEW_NOTES } from "@/data/documents-seed";
import {
  DOCUMENT_STATUS_INFO, RELATION_INFO, RESOURCE_CATEGORY_INFO, isResourceCategory,
  type DocumentStatus, type PortalDocument,
} from "@/lib/documents";
import { useAsync, invalidateAsyncCache } from "@/hooks/use-async";
import { useAuth } from "@/providers/auth-provider";
import { useStaffDirectory } from "@/hooks/use-staff";
import { formatDate } from "@/lib/utils";
import { RequirePermission } from "@/components/domain/require-permission";
import { ToolPage } from "@/components/domain/tool-page";
import { DocumentWorkbench } from "@/components/domain/document-workbench";
import { StatusBadges } from "@/components/domain/document-workbench";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { SearchInput, FilterChips } from "@/components/ui/controls";
import { SelectMenu } from "@/components/ui/select-menu";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/feedback";
import { StaffSelect } from "@/components/domain/staff-select";

/**
 * Article Manager — administrative oversight across every document.
 *
 * Different from the Resource Manager on purpose: this is the cross-library
 * review surface. It finds documents by any dimension (type, category, author,
 * status, hidden, archived, version age) and surfaces the content
 * contradictions the migration flagged instead of letting them hide.
 */
export default function ArticleManagerPage() {
  return (
    <RequirePermission permission="view:article_manager">
      <ArticleManager />
    </RequirePermission>
  );
}

interface Lists {
  handbook: PortalDocument[] | null;
  handbookDenied: boolean;
  resources: PortalDocument[];
}

function ArticleManager() {
  const { can } = useAuth();
  const { get } = useStaffDirectory();
  const { data, loading, error, reload } = useAsync<Lists>(async () => {
    const [handbook, resources] = await Promise.all([
      documentsAdminService.list("handbook").catch((cause: unknown) => {
        if (cause instanceof ApiError && cause.status === 403) return null;
        throw cause;
      }),
      documentsAdminService.list("resource"),
    ]);
    return { handbook, handbookDenied: handbook === null, resources };
  }, [], { key: "admin:documents:articles" });

  const [documents, setDocuments] = useState<PortalDocument[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [type, setType] = useState<"all" | "handbook" | "resource">("all");
  const [status, setStatus] = useState<"all" | DocumentStatus>("all");
  const [visibility, setVisibility] = useState<"all" | "visible" | "hidden" | "archived">("all");
  const [category, setCategory] = useState<string>("all");
  const [author, setAuthor] = useState<string>("");

  const all = useMemo(() => [...(data?.handbook ?? []), ...(data?.resources ?? [])], [data]);
  const effective = documents ?? all;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return effective.filter((d) => {
      if (type !== "all" && d.type !== type) return false;
      if (status !== "all" && d.status !== status) return false;
      if (visibility === "visible" && (d.hidden || d.archivedAt)) return false;
      if (visibility === "hidden" && !d.hidden) return false;
      if (visibility === "archived" && !d.archivedAt) return false;
      if (category !== "all" && d.category !== category) return false;
      if (author && d.authorId !== author && !d.collaborators.some((c) => c.staffId === author)) return false;
      if (q && !`${d.title} ${d.description} ${d.tags.join(" ")} ${d.slug}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [effective, type, status, visibility, category, author, query]);

  // Documents carrying a migration review note (conflicting duplicates).
  const reviewQueue = useMemo(
    () => all.filter((d) => d.relations.some((r) => r.note)),
    [all],
  );

  const selected = effective.find((d) => d.id === selectedId) ?? null;

  const applyDoc = useCallback((updated: PortalDocument) => {
    invalidateAsyncCache("admin:documents");
    setDocuments((prev) => {
      const base = prev ?? [];
      return base.some((d) => d.id === updated.id) ? base.map((d) => (d.id === updated.id ? updated : d)) : [...base, updated];
    });
    reload();
  }, [reload]);

  if (selected) {
    return (
      <DocumentWorkbench
        document={selected}
        backLabel="Back to the article manager"
        onBack={() => setSelectedId(null)}
        onChanged={applyDoc}
      />
    );
  }

  return (
    <ToolPage title="Article Manager" description="Cross-library oversight: search, review and administer every handbook chapter and resource. What you can change still follows your permissions." icon={FileStack}>
      {/* Migration review queue: contradictions stay visible until a human resolves them. */}
      {reviewQueue.length > 0 || CONTENT_REVIEW_NOTES.length > 0 ? (
        <Card padding="md" className="mb-6 border-warning/40">
          <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg">
            <AlertTriangle className="h-4 w-4 text-warning" aria-hidden="true" />
            Needs a human decision ({reviewQueue.length || CONTENT_REVIEW_NOTES.length})
          </p>
          <p className="mb-3 text-xs text-muted">
            The migration found documents that state overlapping or conflicting policy. Nothing was rewritten silently — the team decides which copy wins.
          </p>
          <ul className="space-y-2">
            {reviewQueue.map((d) => (
              <li key={d.id} className="rounded-xl border border-border bg-surface-2/60 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => setSelectedId(d.id)} className="text-sm font-semibold text-fg underline decoration-accent/40 underline-offset-4 hover:decoration-accent">
                    {d.title}
                  </button>
                  <Badge tone="neutral" size="sm">{d.type === "handbook" ? "Handbook" : "Resource"}</Badge>
                  {d.relations.filter((r) => r.note).map((r) => (
                    <Badge key={r.id} tone="warning" size="sm">{RELATION_INFO[r.kind].label}</Badge>
                  ))}
                </div>
                {d.relations.filter((r) => r.note).map((r) => (
                  <p key={r.id} className="mt-1.5 text-xs leading-5 text-muted">{r.note}</p>
                ))}
              </li>
            ))}
            {/* Notes whose documents changed beyond recognition stay listed by scope. */}
            {CONTENT_REVIEW_NOTES.filter((n) => !reviewQueue.some((d) => d.slug === n.scope)).map((note) => (
              <li key={note.scope} className="rounded-xl border border-dashed border-border p-3">
                <p className="text-sm font-medium text-fg">{note.scope}</p>
                <p className="mt-1 text-xs leading-5 text-muted">{note.summary}</p>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <SearchInput value={query} onChange={setQuery} placeholder="Search everything…" className="xl:col-span-2" />
        <SelectMenu value={type} onChange={(v) => setType(v as typeof type)} ariaLabel="Document type" options={[{ value: "all", label: "All types" }, { value: "handbook", label: "Handbook" }, { value: "resource", label: "Resources" }]} />
        <SelectMenu value={status} onChange={(v) => setStatus(v as typeof status)} ariaLabel="Status" options={[{ value: "all", label: "Any status" }, ...Object.entries(DOCUMENT_STATUS_INFO).map(([value, m]) => ({ value, label: m.label }))]} />
        <SelectMenu value={visibility} onChange={(v) => setVisibility(v as typeof visibility)} ariaLabel="Visibility" options={[{ value: "all", label: "Any visibility" }, { value: "visible", label: "Visible to readers" }, { value: "hidden", label: "Hidden" }, { value: "archived", label: "Archived" }]} />
        <StaffSelect value={author} onChange={setAuthor} includeNone noneLabel="Any author / collaborator" ariaLabel="Filter by author or collaborator" />
      </div>
      <div className="mb-4">
        <FilterChips<string>
          ariaLabel="Resource category"
          value={category}
          onChange={setCategory}
          options={[{ value: "all", label: "All categories" }, ...Object.entries(RESOURCE_CATEGORY_INFO).map(([value, m]) => ({ value, label: m.label }))]}
        />
      </div>

      {loading ? (
        <SkeletonList rows={8} />
      ) : error ? (
        <ErrorState description={error} onRetry={reload} />
      ) : filtered.length === 0 ? (
        <EmptyState icon={SearchX} title="Nothing matches" description="Adjust the filters, or search a different term." />
      ) : (
        <>
          <p className="mb-2 text-xs text-subtle">{filtered.length} of {effective.length} documents{data?.handbookDenied ? " · handbook requires the Handbook Manager permission" : ""}</p>
          <ol className="space-y-2">
            {filtered.map((d) => {
              const authorMember = get(d.authorId);
              return (
                <li key={d.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(d.id)}
                    className="flex w-full items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2.5 text-left transition-colors hover:border-border-strong hover:bg-surface-2 motion-reduce:transition-none"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-semibold text-fg">{d.title}</span>
                        <Badge tone={d.type === "handbook" ? "violet" : "info"} size="sm">{d.type === "handbook" ? "Handbook" : isResourceCategory(d.category) ? RESOURCE_CATEGORY_INFO[d.category].label : "Resource"}</Badge>
                        <StatusBadges doc={d} />
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
                        <span className="font-mono">v{d.version}</span>
                        <span className="flex items-center gap-1">
                          <Avatar name={authorMember?.displayName ?? "Staff"} src={authorMember?.avatar} size="xs" />
                          {authorMember?.displayName ?? d.authorId}
                        </span>
                        <span>created {formatDate(d.createdAt, "short")}</span>
                        <span>updated {formatDate(d.updatedAt, "short")}</span>
                        {d.publishedAt ? <span>published {formatDate(d.publishedAt, "short")}</span> : <span className="text-warning">never published</span>}
                        <span className="text-subtle">/{d.slug}</span>
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </ToolPage>
  );
}

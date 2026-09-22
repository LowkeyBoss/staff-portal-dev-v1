"use client";

import { useMemo, useState } from "react";
import { Bookmark, Library, Plus } from "lucide-react";
import type { ResourceCategory } from "@/lib/types";
import { RESOURCE_CATEGORY_META } from "@/data/knowledge";
import { resourceService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useDebouncedValue } from "@/hooks/use-misc";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/controls";
import { SelectMenu } from "@/components/ui/select-menu";
import { EmptyState, ErrorState, SkeletonGrid } from "@/components/ui/feedback";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";
import { ResourceCard } from "@/components/domain/cards";
import { RequirePermission } from "@/components/domain/require-permission";
import { MetaIcon } from "@/components/ui/icon";

type Cat = ResourceCategory | "all";
type Sort = "updated" | "title" | "readTime";
const CATS = Object.keys(RESOURCE_CATEGORY_META) as ResourceCategory[];

export default function ResourcesPage() {
  return (
    <RequirePermission permission="view:resources">
      <Resources />
    </RequirePermission>
  );
}

function Resources() {
  const user = useCurrentUser();
  const { can } = useAuth();
  // Creation lives in the Resource Manager. This only offers the shortcut to
  // people who can actually create, and the server enforces it regardless.
  const canCreate = can("create:resources");
  const toast = useToast();
  const { get } = useStaffDirectory();
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<Cat>("all");
  const [sort, setSort] = useState<Sort>("updated");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const debounced = useDebouncedValue(query, 200);

  const { data, loading, error, reload, setData } = useAsync(async () => {
    const [resources, favorites] = await Promise.all([resourceService.list(), resourceService.getFavorites(user.id)]);
    return { resources, favorites };
  }, [user.id], { key: `resources:${user.id}` });

  const list = useMemo(() => {
    if (!data) return [];
    const q = debounced.trim().toLowerCase();
    return data.resources
      .filter((r) => (cat === "all" || r.category === cat) && (!favoritesOnly || data.favorites.includes(r.id)) && (!q || `${r.title} ${r.description} ${r.tags.join(" ")} ${r.content}`.toLowerCase().includes(q)))
      .sort((a, b) => (sort === "title" ? a.title.localeCompare(b.title) : sort === "readTime" ? a.readTime - b.readTime : b.updatedAt.localeCompare(a.updatedAt)));
  }, [data, debounced, cat, sort, favoritesOnly]);

  const toggleFavorite = async (id: string) => {
    if (!data) return;
    const wasFav = data.favorites.includes(id);
    setData((d) => (d ? { ...d, favorites: wasFav ? d.favorites.filter((f) => f !== id) : [...d.favorites, id] } : d));
    await resourceService.toggleFavorite(user.id, id);
    toast.success(wasFav ? "Removed from bookmarks" : "Bookmarked", wasFav ? undefined : "Find it under “Bookmarked” any time.");
  };

  return (
    <div>
      <PageHeader
        eyebrow="Knowledge"
        title="Staff Resources"
        description="Templates, guides and policies. Searchable, versioned and always current."
        actions={canCreate ? (
          <Link href="/dashboard/tools/resources" className={buttonClasses("primary", "sm")}>
            <Plus className="h-4 w-4" />
            <span className="ml-1.5">Create resource</span>
          </Link>
        ) : undefined}
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {CATS.map((c) => {
          const m = RESOURCE_CATEGORY_META[c];
          const active = cat === c;
          return (
            <button key={c} type="button" onClick={() => setCat(active ? "all" : c)} aria-pressed={active} className={cn("card-hover flex items-center gap-3 rounded-2xl border bg-surface p-4 text-left shadow-card transition", active ? "border-accent/50 ring-1 ring-accent/30" : "border-border")}>
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-surface-2 text-2xl" aria-hidden><MetaIcon name={m.icon} className="h-4 w-4" /></span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-fg">{m.label}</span>
                <span className="block truncate text-xs text-muted">{m.description}</span>
              </span>
              <span className="ml-auto rounded-md bg-surface-3 px-1.5 py-0.5 text-xs font-semibold text-muted">{data?.resources.filter((r) => r.category === c).length ?? "–"}</span>
            </button>
          );
        })}
      </div>

      {/* Category filtering happens through the grid of category cards above;
         no second category control is repeated here. */}
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchInput value={query} onChange={setQuery} placeholder="Search resources, tags…" className="lg:w-80" />
        <div className="ml-auto flex gap-2">
          <Button variant={favoritesOnly ? "subtle" : "secondary"} size="md" leftIcon={<Bookmark className="h-4 w-4" />} onClick={() => setFavoritesOnly((f) => !f)} aria-pressed={favoritesOnly}>Bookmarked{data ? ` (${data.favorites.length})` : ""}</Button>
          <SelectMenu<Sort> ariaLabel="Sort resources" value={sort} onChange={(v) => setSort(v)} className="w-full sm:w-48" options={[{ value: "updated", label: "Recently updated" }, { value: "title", label: "Title A–Z" }, { value: "readTime", label: "Shortest read" }]} />
        </div>
      </div>

      {loading ? (
        <SkeletonGrid count={9} />
      ) : error ? (
        <ErrorState onRetry={reload} />
      ) : list.length === 0 ? (
        <EmptyState icon={Library} emoji="" title="No resources found" description="Try adjusting your search or filters." action={<Button variant="secondary" onClick={() => { setQuery(""); setCat("all"); setFavoritesOnly(false); }}>Clear filters</Button>} />
      ) : (
        <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {list.map((r) => (
            <ResourceCard key={r.id} resource={r} author={get(r.authorId)} favorite={data!.favorites.includes(r.id)} onToggleFavorite={() => void toggleFavorite(r.id)} />
          ))}
        </div>
      )}
    </div>
  );
}

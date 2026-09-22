"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Bookmark, BookmarkCheck, BookMarked, Copy } from "lucide-react";
import { RESOURCE_CATEGORY_META } from "@/data/knowledge";
import { cn } from "@/lib/utils";
import { extractHeadings } from "@/lib/documents";
import { resourceService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Card } from "@/components/ui/card";
import { Button, LinkButton } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ToneChip } from "@/components/domain/badges";
import { Markdown } from "@/components/ui/markdown";
import { DocumentMeta } from "@/components/domain/document-meta";
import { EmptyState, ErrorState, Skeleton, SkeletonText } from "@/components/ui/feedback";
import { RequirePermission } from "@/components/domain/require-permission";

export default function ResourcePage() {
  return (
    <RequirePermission permission="view:resources">
      <ResourceReader />
    </RequirePermission>
  );
}

function ResourceReader() {
  const { slug } = useParams<{ slug: string }>();
  const user = useCurrentUser();
  const toast = useToast();
  const { get } = useStaffDirectory();
  const { data, loading, error, reload, setData } = useAsync(async () => {
    const [resource, favorites, all] = await Promise.all([resourceService.getBySlug(slug), resourceService.getFavorites(user.id), resourceService.list()]);
    return { resource, favorites, related: resource ? all.filter((r) => r.category === resource.category && r.id !== resource.id).slice(0, 4) : [] };
  }, [slug, user.id]);

  if (loading) return <Card padding="lg" className="mx-auto max-w-3xl"><Skeleton className="h-5 w-24 rounded-full" /><Skeleton className="mt-4 h-9 w-2/3" /><Skeleton className="mt-3 h-4 w-1/2" /><SkeletonText lines={10} className="mt-8" /></Card>;
  if (error) return <ErrorState onRetry={reload} />;
  if (!data?.resource) return <EmptyState emoji="" title="Resource not found" description="It may have been renamed or archived." action={<LinkButton href="/dashboard/resources" variant="primary">Back to resources</LinkButton>} />;

  const { resource, favorites, related } = data;
  const cat = RESOURCE_CATEGORY_META[resource.category];
  const author = get(resource.authorId);
  const fav = favorites.includes(resource.id);
  // A table of contents for long resources — the ids come from the same
  // extractor the Markdown renderer uses, so anchors always resolve.
  const headings = extractHeadings(resource.content).filter((h) => h.level >= 2);
  const showToc = headings.length >= 2;

  const toggle = async () => {
    setData((d) => (d ? { ...d, favorites: fav ? d.favorites.filter((f) => f !== resource.id) : [...d.favorites, resource.id] } : d));
    await resourceService.toggleFavorite(user.id, resource.id);
    toast.success(fav ? "Removed from bookmarks" : "Bookmarked");
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(resource.content.replace(/```/g, ""));
      toast.success("Copied to clipboard");
    } catch {
      toast.error("Unable to copy", "Your browser blocked clipboard access.");
    }
  };

  return (
    <div className="mx-auto max-w-5xl">
      <Link href="/dashboard/resources" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-muted transition hover:text-fg"><ArrowLeft className="h-4 w-4" /> All resources</Link>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <Card padding="lg" className="animate-fade-in">
          <div className="flex flex-wrap items-center gap-2">
            <ToneChip color={cat.hex} icon={cat.icon}>{cat.label}</ToneChip>
            {resource.tags.map((t) => <Badge key={t} tone="neutral" size="sm">#{t}</Badge>)}
          </div>
          <h1 className="mt-4 font-display text-3xl font-semibold tracking-tight text-fg sm:text-4xl">{resource.title}</h1>
          <p className="mt-3 text-base leading-7 text-muted">{resource.description}</p>
          <div className="mt-5 border-y border-border py-3">
            <DocumentMeta
              authorName={author?.displayName ?? "Staff"}
              authorAvatar={author?.avatar ?? null}
              version={resource.version}
              updatedAt={resource.updatedAt}
              readMinutes={resource.readTime}
            />
          </div>
          <Markdown content={resource.content} className="mt-4" headingLinks />
        </Card>
        <aside className="space-y-4">
          <Card padding="sm" className="p-4">
            <div className="grid gap-2">
              <Button variant={fav ? "subtle" : "secondary"} leftIcon={fav ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />} onClick={() => void toggle()} aria-pressed={fav}>{fav ? "Bookmarked" : "Bookmark"}</Button>
              {resource.category === "templates" && <Button variant="secondary" leftIcon={<Copy className="h-4 w-4" />} onClick={() => void copy()}>Copy template</Button>}
              {resource.category === "handbook" && (
                <LinkButton href="/dashboard/handbook" variant="secondary" leftIcon={<BookMarked className="h-4 w-4" />}>
                  Open the Staff Handbook
                </LinkButton>
              )}
            </div>
          </Card>
          {showToc && (
            <Card padding="sm" className="hidden p-4 lg:block">
              <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-subtle">On this page</p>
              <nav aria-label="Sections in this resource">
                <ol className="space-y-0.5">
                  {headings.map((h) => (
                    <li key={h.id}>
                      <a
                        href={`#${h.id}`}
                        className={cn("block rounded-md px-2 py-1 text-xs leading-snug text-muted transition-colors hover:text-fg motion-reduce:transition-none", h.level > 2 && "pl-5")}
                      >
                        {h.text}
                      </a>
                    </li>
                  ))}
                </ol>
              </nav>
            </Card>
          )}
          {related.length > 0 && (
            <Card padding="sm" className="p-4">
              <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-subtle">More {cat.label.toLowerCase()}</p>
              <ul className="space-y-0.5">
                {related.map((r) => (
                  <li key={r.id}>
                    <Link href={`/dashboard/resources/${r.slug}`} className="block rounded-xl px-2 py-2 transition hover:bg-surface-2">
                      <span className="block text-sm font-medium text-fg">{r.title}</span>
                      <span className="block truncate text-xs text-muted">{r.readTime} min · v{r.version}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}

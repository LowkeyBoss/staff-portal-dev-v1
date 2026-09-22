"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { BookOpen, PanelLeftClose, Search } from "lucide-react";
import { handbookService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { SearchInput } from "@/components/ui/controls";
import { SelectMenu } from "@/components/ui/select-menu";
import { ErrorState, Skeleton, SkeletonText } from "@/components/ui/feedback";
import type { HandbookArticle } from "@/lib/types";

/**
 * Persistent handbook shell.
 *
 * This component lives in the handbook *layout*, so Next.js keeps it mounted
 * while the `[slug]` child route changes. The chapter list, the search box and
 * the table-of-contents column therefore never unmount, never refetch and never
 * reposition when the reader moves between chapters; only the central article
 * area is replaced.
 *
 * The chapter list is fetched once with a stable cache key, so switching
 * chapters performs no network request at all and the URL still updates through
 * real client-side navigation (deep links and refresh keep working).
 */

interface HandbookContextValue {
  articles: HandbookArticle[];
  /** Registers the current chapter's TOC into the persistent right column. */
  setToc: (toc: ReactNode) => void;
  loading: boolean;
}

const HandbookContext = createContext<HandbookContextValue | null>(null);

export function useHandbook(): HandbookContextValue {
  const ctx = useContext(HandbookContext);
  if (!ctx) throw new Error("useHandbook must be used inside the handbook layout.");
  return ctx;
}

export function HandbookShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const [toc, setToc] = useState<ReactNode>(null);

  // One fetch for the whole handbook section, cached across chapter changes.
  const { data, loading, error, reload } = useAsync(() => handbookService.list(), [], { key: "handbook:list" });
  const articles = useMemo(() => data ?? [], [data]);

  const activeSlug = useMemo(() => {
    const match = /\/dashboard\/handbook\/([^/?#]+)/.exec(pathname ?? "");
    return match?.[1] ?? articles[0]?.slug ?? null;
  }, [pathname, articles]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return articles;
    // Chapter search covers headings and body text, not just the title.
    return articles.filter((a) =>
      `${a.title} ${a.description} ${a.sections.map((s) => `${s.heading} ${s.body}`).join(" ")}`.toLowerCase().includes(q),
    );
  }, [articles, query]);

  // Prefetch neighbouring chapters so the common next/previous move is instant.
  useEffect(() => {
    if (!articles.length) return;
    const index = articles.findIndex((a) => a.slug === activeSlug);
    for (const candidate of [articles[index - 1], articles[index + 1]]) {
      if (candidate) router.prefetch(`/dashboard/handbook/${candidate.slug}`);
    }
  }, [articles, activeSlug, router]);

  const chapterHref = useCallback((slug: string) => `/dashboard/handbook/${slug}`, []);

  if (error) {
    return <ErrorState description={error} onRetry={reload} />;
  }

  return (
    <HandbookContext.Provider value={{ articles, setToc, loading }}>
      <div className="grid gap-6 xl:grid-cols-[250px_minmax(0,1fr)_230px] lg:grid-cols-[250px_minmax(0,1fr)]">
        {/* Left rail: persistent chapter navigation. */}
        <aside className="hidden lg:block">
          <div className="sticky top-24 space-y-3">
            <SearchInput value={query} onChange={setQuery} placeholder="Search the handbook" ariaLabel="Search handbook chapters" />
            <nav aria-label="Handbook chapters" className="max-h-[calc(100vh-13rem)] space-y-0.5 overflow-y-auto pr-1">
              {loading && !articles.length
                ? Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)
                : filtered.map((article, i) => {
                    const active = article.slug === activeSlug;
                    return (
                      <Link
                        key={article.id}
                        href={chapterHref(article.slug)}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex items-start gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors motion-reduce:transition-none",
                          active ? "bg-accent/12 font-medium text-fg" : "text-muted hover:bg-surface-2 hover:text-fg",
                        )}
                      >
                        <span className={cn("mt-0.5 font-mono text-[11px] tabular-nums", active ? "text-accent" : "text-subtle")}>
                          {String(articles.indexOf(article) + 1).padStart(2, "0")}
                        </span>
                        <span className="leading-snug">{article.title}</span>
                      </Link>
                    );
                  })}
              {!loading && !filtered.length ? (
                <p className="px-3 py-6 text-center text-sm text-muted">No chapter matches that search.</p>
              ) : null}
            </nav>
          </div>
        </aside>

        {/* Mobile chapter picker: same navigation, compact presentation. */}
        <div className="lg:hidden">
          <SelectMenu
            value={activeSlug ?? ""}
            onChange={(slug) => router.push(chapterHref(slug))}
            ariaLabel="Choose a handbook chapter"
            options={articles.map((a, i) => ({
              value: a.slug,
              label: `${String(i + 1).padStart(2, "0")}. ${a.title}`,
              description: a.description,
            }))}
          />
        </div>

        {/* Central reader: the only region that changes between chapters. */}
        <div className="min-w-0">{children}</div>

        {/* Right rail: stable container; contents are supplied by the chapter. */}
        <aside className="hidden xl:block">
          <div className="sticky top-24 space-y-3">
            <div className="min-h-[7rem] rounded-xl border border-border bg-surface-1/40 p-4">
              <p className="mb-2.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-subtle">
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                On this page
              </p>
              {toc ?? <p className="text-xs text-muted">Select a chapter to see its sections.</p>}
            </div>
            <div className="rounded-xl border border-border bg-surface-1/40 p-4">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-subtle">Looking for templates?</p>
              <p className="mb-2.5 text-xs leading-5 text-muted">Copy-ready messages and practical guides live in the resource library.</p>
              <Link href="/dashboard/resources" className="text-xs font-medium text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent">
                Browse resources
              </Link>
            </div>
          </div>
        </aside>
      </div>
    </HandbookContext.Provider>
  );
}

/** Localized skeleton for the central column only; the shell stays put. */
export function HandbookReaderSkeleton() {
  return (
    <Card>
      <Skeleton className="h-8 w-2/3" />
      <Skeleton className="mt-3 h-4 w-1/2" />
      <SkeletonText lines={10} className="mt-8" />
    </Card>
  );
}

export { PanelLeftClose, Search };

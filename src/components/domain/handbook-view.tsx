"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, Clock, Tag } from "lucide-react";
import { handbookService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useStaffDirectory } from "@/hooks/use-staff";
import { cn, formatDate } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { SearchInput } from "@/components/ui/controls";
import { SelectMenu } from "@/components/ui/select-menu";
import { EmptyState, ErrorState, Skeleton, SkeletonText } from "@/components/ui/feedback";
import { Markdown } from "@/components/ui/markdown";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { useRouter } from "next/navigation";

export function HandbookView({ slug }: { slug?: string }) {
  const router = useRouter();
  const { get } = useStaffDirectory();
  const [query, setQuery] = useState("");
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const { data: articles, loading, error, reload } = useAsync(() => handbookService.list(), []);

  const current = useMemo(() => articles?.find((a) => a.slug === slug) ?? articles?.[0] ?? null, [articles, slug]);
  const index = articles && current ? articles.findIndex((a) => a.id === current.id) : -1;
  const prev = index > 0 ? articles![index - 1] : null;
  const next = articles && index >= 0 && index < articles.length - 1 ? articles[index + 1] : null;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!articles) return [];
    if (!q) return articles;
    return articles.filter((a) => `${a.title} ${a.description} ${a.sections.map((s) => `${s.heading} ${s.body}`).join(" ")}`.toLowerCase().includes(q));
  }, [articles, query]);

  useEffect(() => {
    if (!current) return;
    const headings = current.sections.map((s) => document.getElementById(s.id)).filter(Boolean) as HTMLElement[];
    if (!headings.length) return;
    const obs = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible) setActiveSection(visible.target.id);
      },
      { rootMargin: "-90px 0px -70% 0px", threshold: 0 },
    );
    headings.forEach((h) => obs.observe(h));
    return () => obs.disconnect();
  }, [current]);

  if (loading) {
    return (
      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <div className="space-y-2">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
        <Card><Skeleton className="h-8 w-2/3" /><Skeleton className="mt-3 h-4 w-1/2" /><SkeletonText lines={8} className="mt-8" /></Card>
      </div>
    );
  }
  if (error) return <ErrorState onRetry={reload} />;
  if (!articles || !current) return <EmptyState icon={BookOpen} title="Handbook unavailable" description="No articles have been published yet." />;

  const author = get(current.authorId);

  return (
    <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[260px_minmax(0,1fr)_220px]">
      {/* Article navigation */}
      <aside className="lg:sticky lg:top-24 lg:h-[calc(100vh-7rem)] lg:overflow-y-auto">
        <p className="mb-3 hidden text-[11px] font-semibold uppercase tracking-[0.16em] text-subtle lg:block">Staff Handbook</p>
        <SearchInput value={query} onChange={setQuery} placeholder="Search the handbook…" className="mb-3" />
        <div className="lg:hidden">
          <SelectMenu ariaLabel="Choose handbook article" value={current.slug} onChange={(v) => router.push(`/dashboard/handbook/${v}`)} options={filtered.map((a) => ({ value: a.slug, label: a.title, description: `v${a.version}` }))} />
        </div>
        <nav className="hidden lg:block" aria-label="Handbook articles">
          {filtered.length === 0 ? (
            <p className="px-3 py-6 text-sm text-muted">No articles match “{query}”.</p>
          ) : (
            <ol className="space-y-0.5">
              {filtered.map((a) => {
                const active = a.id === current.id;
                return (
                  <li key={a.id}>
                    <Link href={`/dashboard/handbook/${a.slug}`} aria-current={active ? "page" : undefined} className={cn("flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition", active ? "bg-accent/12 font-semibold text-fg" : "text-muted hover:bg-surface-2 hover:text-fg")}>
                      <span className={cn("w-5 text-[11px] font-semibold tabular-nums", active ? "text-accent" : "text-subtle")}>{String(articles.indexOf(a) + 1).padStart(2, "0")}</span>
                      <span className="truncate">{a.title}</span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          )}
        </nav>
      </aside>

      {/* Article */}
      <article className="min-w-0">
        <Card padding="lg" className="animate-fade-in">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">Chapter {index + 1} of {articles.length}</p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-fg sm:text-4xl">{current.title}</h1>
          <p className="mt-3 text-base leading-7 text-muted">{current.description}</p>
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-y border-border py-3 text-xs text-muted">
            <span className="flex items-center gap-2">{author && <Avatar name={author.displayName} src={author.avatar} size="xs" />}<span>By <span className="font-medium text-fg">{author?.displayName ?? "Staff"}</span></span></span>
            <span className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" />Updated {formatDate(current.updatedAt, "long")}</span>
            <span className="flex items-center gap-1.5"><Tag className="h-3.5 w-3.5" />Version {current.version}</span>
            <Badge tone="neutral" size="sm" className="ml-auto">{current.sections.length} sections</Badge>
          </div>

          <div className="mt-2 rounded-2xl border border-border bg-surface-2/50 p-4 xl:hidden">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-subtle">On this page</p>
            <ol className="mt-2 grid gap-1 sm:grid-cols-2">
              {current.sections.map((s) => <li key={s.id}><a href={`#${s.id}`} className="text-sm text-muted hover:text-accent">{s.heading}</a></li>)}
            </ol>
          </div>

          {current.sections.map((s) => (
            <section key={s.id} className="mt-8 scroll-mt-28" id={s.id} aria-labelledby={`${s.id}-h`}>
              <h2 id={`${s.id}-h`} className="text-xl font-semibold text-fg">{s.heading}</h2>
              <Markdown content={s.body} className="mt-2" />
            </section>
          ))}

          <nav className="mt-10 grid gap-3 border-t border-border pt-6 sm:grid-cols-2" aria-label="Article navigation">
            {prev ? (
              <Link href={`/dashboard/handbook/${prev.slug}`} className="group flex items-center gap-3 rounded-2xl border border-border p-4 transition hover:border-border-strong hover:bg-surface-2">
                <ArrowLeft className="h-4 w-4 text-subtle transition group-hover:-translate-x-0.5 group-hover:text-accent" />
                <span className="min-w-0"><span className="block text-[11px] uppercase tracking-wider text-subtle">Previous</span><span className="block truncate text-sm font-semibold text-fg">{prev.title}</span></span>
              </Link>
            ) : <span />}
            {next && (
              <Link href={`/dashboard/handbook/${next.slug}`} className="group flex items-center justify-end gap-3 rounded-2xl border border-border p-4 text-right transition hover:border-border-strong hover:bg-surface-2">
                <span className="min-w-0"><span className="block text-[11px] uppercase tracking-wider text-subtle">Next</span><span className="block truncate text-sm font-semibold text-fg">{next.title}</span></span>
                <ArrowRight className="h-4 w-4 text-subtle transition group-hover:translate-x-0.5 group-hover:text-accent" />
              </Link>
            )}
          </nav>
        </Card>
      </article>

      {/* TOC */}
      <aside className="hidden xl:block">
        <div className="sticky top-24">
          <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-subtle">On this page</p>
          <ol className="space-y-1 border-l border-border">
            {current.sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className={cn("-ml-px block border-l-2 py-1 pl-3 text-sm transition", activeSection === s.id ? "border-accent font-medium text-fg" : "border-transparent text-muted hover:text-fg")}>{s.heading}</a>
              </li>
            ))}
          </ol>
          <Link href="/dashboard/resources" className={buttonClasses("secondary", "sm", "mt-6 w-full")}>Browse resources</Link>
        </div>
      </aside>
    </div>
  );
}

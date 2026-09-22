"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, FileWarning, Layers, Tag } from "lucide-react";
import { cn, formatDate } from "@/lib/utils";
import { useStaffDirectory } from "@/hooks/use-staff";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/feedback";
import { buttonClasses } from "@/components/ui/button";
import { Markdown } from "@/components/ui/markdown";
import { readingMinutes, slugify } from "@/lib/documents";
import { DocumentMeta } from "@/components/domain/document-meta";
import { HandbookReaderSkeleton, useHandbook } from "./handbook-shell";

/**
 * Central chapter content. Rendered inside the persistent handbook shell, so
 * changing chapters replaces only this subtree.
 */
export function HandbookReader({ slug }: { slug?: string }) {
  const { articles, setToc, loading } = useHandbook();
  const { get } = useStaffDirectory();
  const [activeSection, setActiveSection] = useState<string | null>(null);

  // An unknown slug is an explicit not-found. It must never silently fall back
  // to chapter 1, which previously made a wrong page look like the right one.
  const requested = slug ?? articles[0]?.slug;
  const current = useMemo(
    () => (requested ? articles.find((a) => a.slug === requested) ?? null : null),
    [articles, requested],
  );
  const missing = !loading && articles.length > 0 && !current;

  const index = current ? articles.findIndex((a) => a.id === current.id) : -1;
  const prev = index > 0 ? articles[index - 1] : null;
  const next = index >= 0 && index < articles.length - 1 ? articles[index + 1] : null;

  // Anchors come from the shared slugify helper so the TOC and the rendered
  // heading ids can never disagree.
  const sections = useMemo(
    () => (current?.sections ?? []).map((section) => ({ ...section, anchor: slugify(section.heading) || section.id })),
    [current],
  );

  // Publish this chapter's TOC into the shell's stable right column.
  useEffect(() => {
    if (!current) {
      setToc(null);
      return;
    }
    setToc(
      <nav aria-label="Sections in this chapter" className="space-y-1">
        {sections.map((section) => (
          <a
            key={section.anchor}
            href={`#${section.anchor}`}
            aria-current={activeSection === section.anchor ? "location" : undefined}
            className={cn(
              "block rounded-md px-2 py-1.5 text-xs leading-snug transition-colors motion-reduce:transition-none",
              activeSection === section.anchor ? "bg-accent/12 font-medium text-fg" : "text-muted hover:text-fg",
            )}
          >
            {section.heading}
          </a>
        ))}
      </nav>,
    );
    return () => setToc(null);
  }, [current, sections, activeSection, setToc]);

  // Scroll spy over the rendered section headings.
  useEffect(() => {
    if (!sections.length) return;
    const nodes = sections.map((s) => document.getElementById(s.anchor)).filter(Boolean) as HTMLElement[];
    if (!nodes.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible) setActiveSection(visible.target.id);
      },
      { rootMargin: "-90px 0px -70% 0px", threshold: 0 },
    );
    nodes.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, [sections]);

  if (loading && !articles.length) return <HandbookReaderSkeleton />;

  if (missing) {
    return (
      <Card>
        <EmptyState
          icon={FileWarning}
          title="Chapter not found"
          description="That handbook address does not match a chapter. It may have been renamed or hidden."
          action={
            <Link href="/dashboard/handbook" className={buttonClasses("secondary", "sm")}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to the handbook
            </Link>
          }
        />
      </Card>
    );
  }

  if (!current) return <HandbookReaderSkeleton />;

  const author = get(current.authorId);
  const body = current.sections.map((s) => `${s.heading} ${s.body}`).join(" ");

  return (
    <article className="min-w-0 space-y-6">
      <Card>
        <header>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-accent">
            Chapter {index + 1} of {articles.length}
          </p>
          <h1 className="text-2xl font-semibold text-fg">{current.title}</h1>
          <p className="mt-2 text-[15px] leading-7 text-muted">{current.description}</p>

          <DocumentMeta
            className="mt-5"
            authorName={author?.displayName ?? "Staff"}
            authorAvatar={author?.avatar ?? null}
            version={current.version}
            updatedAt={current.updatedAt}
            readMinutes={readingMinutes(body)}
            extra={
              <Badge tone="neutral">
                <Layers className="h-3 w-3" aria-hidden="true" />
                {current.sections.length} sections
              </Badge>
            }
          />
        </header>
      </Card>

      <Card>
        {sections.map((section) => (
          <section key={section.anchor} className="scroll-mt-28 first:mt-0" id={section.anchor}>
            <h2 className="mt-8 mb-3 scroll-mt-28 text-xl font-semibold text-fg first:mt-0">{section.heading}</h2>
            <Markdown content={section.body} headingLinks />
          </section>
        ))}
      </Card>

      <nav aria-label="Chapter navigation" className="grid gap-3 sm:grid-cols-2">
        {prev ? (
          <Link
            href={`/dashboard/handbook/${prev.slug}`}
            className="group rounded-xl border border-border bg-surface-1/40 p-4 transition-colors hover:border-accent/40 motion-reduce:transition-none"
          >
            <span className="flex items-center gap-1.5 text-xs text-subtle">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Previous
            </span>
            <span className="mt-1 block text-sm font-medium text-fg">{prev.title}</span>
          </Link>
        ) : (
          <span />
        )}
        {next ? (
          <Link
            href={`/dashboard/handbook/${next.slug}`}
            className="group rounded-xl border border-border bg-surface-1/40 p-4 text-right transition-colors hover:border-accent/40 motion-reduce:transition-none"
          >
            <span className="flex items-center justify-end gap-1.5 text-xs text-subtle">
              Next
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span className="mt-1 block text-sm font-medium text-fg">{next.title}</span>
          </Link>
        ) : null}
      </nav>
    </article>
  );
}

export { CalendarDays, Tag, Avatar, formatDate };

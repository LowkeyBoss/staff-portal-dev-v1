"use client";

import { useMemo, type ComponentPropsWithoutRef, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AlertTriangle, Check, Info, Link2, OctagonAlert, Lightbulb } from "lucide-react";
import { cn } from "@/lib/utils";
import { extractHeadings, slugify } from "@/lib/documents";

export { slugify };

/**
 * The single documentation renderer. The reader, every editor preview and the
 * version-history viewer all use this component, so a preview can never differ
 * from the published page.
 *
 * Security posture (unchanged from the previous hand-written parser):
 *  - `dangerouslySetInnerHTML` is never used.
 *  - raw HTML is NOT enabled (no rehype-raw), so markup in content is inert text.
 *  - every href/src is passed through `safeUrl`, which allows only
 *    http/https/mailto and same-document anchors. javascript:, data: and vbscript:
 *    URLs are dropped.
 *  - external links get rel="noopener noreferrer nofollow" and target="_blank".
 */

const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

/** Returns a safe href, or null when the URL scheme is not allowed. */
export function safeUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const value = raw.trim();
  if (!value) return null;
  // In-document anchors and root-relative portal links are safe by construction.
  if (value.startsWith("#") || value.startsWith("/")) return value;
  // Reject control characters used to smuggle "java\nscript:" past naive checks.
  const collapsed = value.replace(/[\u0000-\u0020]/g, "").toLowerCase();
  if (collapsed.startsWith("javascript:") || collapsed.startsWith("data:") || collapsed.startsWith("vbscript:")) return null;
  try {
    const url = new URL(value, "https://portal.invalid");
    if (!ALLOWED_PROTOCOLS.has(url.protocol)) return null;
    return value;
  } catch {
    return null;
  }
}

function isExternal(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

/* ------------------------------------------------------------------ */
/*  Callouts                                                           */
/* ------------------------------------------------------------------ */

type CalloutKind = "note" | "tip" | "important" | "warning" | "caution";

const CALLOUTS: Record<CalloutKind, { label: string; icon: typeof Info; hex: string }> = {
  note: { label: "Note", icon: Info, hex: "#60a5fa" },
  tip: { label: "Tip", icon: Lightbulb, hex: "#34d399" },
  important: { label: "Important", icon: Check, hex: "#a78bfa" },
  warning: { label: "Warning", icon: AlertTriangle, hex: "#fbbf24" },
  caution: { label: "Caution", icon: OctagonAlert, hex: "#f87171" },
};

export const CALLOUT_KINDS = Object.keys(CALLOUTS) as CalloutKind[];

function calloutFromChildren(children: ReactNode): { kind: CalloutKind; rest: ReactNode } | null {
  // GitHub syntax: a blockquote whose first text is "[!WARNING]".
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || typeof child === "boolean") continue;
    const props = (child as { props?: { children?: ReactNode } })?.props;
    const inner = props?.children;
    const first = Array.isArray(inner) ? inner[0] : inner;
    if (typeof first !== "string") continue;
    const m = /^\s*\[!(note|tip|important|warning|caution)\]\s*/i.exec(first);
    if (!m) continue;
    const kind = m[1]!.toLowerCase() as CalloutKind;
    const trimmed = first.slice(m[0].length);
    const restInner = Array.isArray(inner) ? [trimmed, ...inner.slice(1)] : trimmed;
    const rest = list.map((c) =>
      c === child
        ? { ...(child as { type: unknown; key: unknown; props: object }), props: { ...props, children: restInner } }
        : c,
    );
    return { kind, rest: rest as ReactNode };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/*  Renderer                                                           */
/* ------------------------------------------------------------------ */

const PROSE = "text-[15px] leading-7 text-fg/90";

export interface MarkdownProps {
  content: string;
  className?: string;
  /** Renders a copy-link affordance next to each heading. */
  headingLinks?: boolean;
  /** Prefix used to keep anchors unique when several documents share a page. */
  anchorPrefix?: string;
}

export function Markdown({ content, className, headingLinks = false, anchorPrefix }: MarkdownProps) {
  // Heading ids are computed with the same helper the TOC uses, so anchors and
  // the table of contents can never disagree about an id.
  const headingIds = useMemo(() => {
    const ids = extractHeadings(content).map((h) => h.id);
    let cursor = 0;
    return () => ids[cursor++] ?? "";
  }, [content]);

  const heading = (level: 1 | 2 | 3 | 4 | 5 | 6) =>
    function Heading({ children }: ComponentPropsWithoutRef<"h2">) {
      const id = headingIds();
      const anchor = anchorPrefix ? `${anchorPrefix}-${id}` : id;
      const Tag = `h${Math.min(6, level)}` as "h2";
      const size =
        level <= 1 ? "text-2xl" : level === 2 ? "text-xl" : level === 3 ? "text-lg" : "text-base";
      return (
        <Tag
          id={anchor}
          className={cn(
            "group scroll-mt-28 font-semibold text-fg first:mt-0",
            size,
            level <= 2 ? "mt-8 mb-3" : "mt-6 mb-2",
          )}
        >
          {children}
          {headingLinks && anchor ? (
            <a
              href={`#${anchor}`}
              aria-label="Copy link to this section"
              className="ml-2 inline-flex align-middle text-subtle opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100 motion-reduce:transition-none"
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          ) : null}
        </Tag>
      );
    };

  return (
    <div className={cn("max-w-none", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        // No rehype-raw: raw HTML stays inert text. Do not add it.
        skipHtml
        components={{
          h1: heading(1),
          h2: heading(2),
          h3: heading(3),
          h4: heading(4),
          h5: heading(5),
          h6: heading(6),
          p: ({ children }) => <p className={cn("my-3", PROSE)}>{children}</p>,
          strong: ({ children }) => <strong className="font-semibold text-fg">{children}</strong>,
          em: ({ children }) => <em className="italic text-fg/90">{children}</em>,
          del: ({ children }) => <del className="text-muted line-through">{children}</del>,
          hr: () => <hr className="my-6 border-0 border-t border-border" />,
          a: ({ href, children }) => {
            const safe = safeUrl(href);
            // An unsafe scheme renders as plain text rather than a dead link.
            if (!safe) return <span className="text-muted">{children}</span>;
            const external = isExternal(safe);
            return (
              <a
                href={safe}
                {...(external ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})}
                className="font-medium text-accent underline decoration-accent/40 underline-offset-4 transition-colors hover:decoration-accent break-words motion-reduce:transition-none"
              >
                {children}
              </a>
            );
          },
          ul: ({ children }) => <ul className={cn("my-3 list-disc space-y-1.5 pl-5 marker:text-accent", PROSE)}>{children}</ul>,
          ol: ({ children }) => <ol className={cn("my-3 list-decimal space-y-1.5 pl-5 marker:text-accent", PROSE)}>{children}</ol>,
          // Nested lists keep their own spacing rather than inheriting the parent margin.
          li: ({ children }) => <li className="[&>ul]:my-1.5 [&>ol]:my-1.5 [&>p]:my-0">{children}</li>,
          blockquote: ({ children }) => {
            const callout = calloutFromChildren(children);
            if (callout) {
              const { label, icon: Icon, hex } = CALLOUTS[callout.kind];
              return (
                <div
                  className="my-4 rounded-xl border border-border bg-surface-2/60 p-4"
                  style={{ borderLeftWidth: 3, borderLeftColor: hex }}
                >
                  <p className="mb-1.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide" style={{ color: hex }}>
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {label}
                  </p>
                  <div className={cn("[&>p:first-child]:mt-0 [&>p:last-child]:mb-0", PROSE)}>{callout.rest}</div>
                </div>
              );
            }
            return (
              <blockquote className="my-4 rounded-r-xl border-l-[3px] border-accent bg-accent/8 px-4 py-3 [&>p:first-child]:mt-0 [&>p:last-child]:mb-0">
                {children}
              </blockquote>
            );
          },
          code: ({ className: cls, children, ...rest }) => {
            const inline = !String(cls ?? "").includes("language-");
            if (inline) {
              return (
                <code className="rounded-md bg-surface-3 px-1.5 py-0.5 font-mono text-[0.85em] text-accent break-words" {...rest}>
                  {children}
                </code>
              );
            }
            return <code className={cls}>{children}</code>;
          },
          pre: ({ children }) => (
            // tabIndex makes the scroll region reachable by keyboard.
            <pre
              tabIndex={0}
              className="my-4 overflow-x-auto rounded-xl border border-border bg-surface-2 p-4 text-[13px] leading-6 text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {children}
            </pre>
          ),
          // Tables always get a horizontally scrollable, keyboard-focusable wrapper.
          table: ({ children }) => (
            <div
              tabIndex={0}
              role="region"
              aria-label="Table"
              className="my-4 overflow-x-auto rounded-xl border border-border focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <table className="w-full min-w-[480px] text-left text-sm">{children}</table>
            </div>
          ),
          thead: ({ children }) => <thead className="bg-surface-2 text-xs uppercase tracking-wide text-subtle">{children}</thead>,
          tbody: ({ children }) => <tbody className="divide-y divide-border">{children}</tbody>,
          tr: ({ children }) => <tr className="hover:bg-surface-2/60">{children}</tr>,
          th: ({ children, style }) => (
            <th scope="col" className="px-3.5 py-2.5 font-semibold text-fg" style={style}>
              {children}
            </th>
          ),
          td: ({ children, style }) => (
            <td className="px-3.5 py-2.5 text-fg/90" style={style}>
              {children}
            </td>
          ),
          img: ({ src, alt }) => {
            const safe = typeof src === "string" ? safeUrl(src) : null;
            if (!safe) return null;
            // eslint-disable-next-line @next/next/no-img-element
            return <img src={safe} alt={alt ?? ""} loading="lazy" className="my-4 max-w-full rounded-xl border border-border" />;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

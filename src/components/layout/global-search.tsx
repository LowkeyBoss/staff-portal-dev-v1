"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, BookOpen, CalendarDays, ClipboardList, CornerDownLeft, FileText, GraduationCap, Library, Loader2, Megaphone, Newspaper, Search, Sparkles, Users, X } from "lucide-react";
import type { SearchResult, SearchResultType } from "@/lib/types";
import { cn } from "@/lib/utils";
import { NAV_GROUPS } from "@/config/navigation";
import { searchService } from "@/services";
import { useAuth } from "@/providers/auth-provider";
import { useDebouncedValue } from "@/hooks/use-misc";
import { Modal } from "@/components/ui/modal";
import { Kbd } from "@/components/ui/controls";
import { Avatar } from "@/components/ui/avatar";
import { useStaffDirectory } from "@/hooks/use-staff";

const TYPE_META: Record<SearchResultType, { label: string; icon: typeof Users; hex: string }> = {
  staff: { label: "Staff", icon: Users, hex: "#a78bfa" },
  documents: { label: "Documents", icon: FileText, hex: "#60a5fa" },
  handbook: { label: "Handbook", icon: BookOpen, hex: "#60a5fa" },
  resource: { label: "Resources", icon: Library, hex: "#34d399" },
  announcement: { label: "Announcements", icon: Megaphone, hex: "#fbbf24" },
  training: { label: "Training", icon: GraduationCap, hex: "#22d3ee" },
  evaluation: { label: "Evaluations", icon: ClipboardList, hex: "#f472b6" },
  changelog: { label: "Changelog", icon: Newspaper, hex: "#fb923c" },
  calendar: { label: "Calendar", icon: CalendarDays, hex: "#38bdf8" },
};
// Backend search returns documents/staff/changelog/calendar; the rest are demo-only.
const ORDER: SearchResultType[] = ["staff", "documents", "handbook", "resource", "announcement", "training", "evaluation", "changelog", "calendar"];

export function GlobalSearch({ open, onClose }: { open: boolean; onClose(): void }) {
  const router = useRouter();
  const { user, can } = useAuth();
  const { get } = useStaffDirectory();
  const [query, setQuery] = useState("");
  const debounced = useDebouncedValue(query, 160);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = () => {
      setQuery("");
      setResults([]);
      setActive(0);
      setLoading(false);
      onClose();
    };
  }, [onClose]);

  const quickLinks = useMemo(
    () => NAV_GROUPS.flatMap((g) => g.items).filter((i) => can(i.permission) && i.label.toLowerCase().includes(debounced.trim().toLowerCase())).slice(0, 10).map((i) => ({ href: i.href, label: i.label, description: i.description ?? "", icon: i.icon })),
    [can, debounced],
  );

  useEffect(() => {
    if (!open || !user || debounced.trim().length < 2) return;
    let alive = true;
    searchService.search(debounced, user).then((r) => {
      if (alive) {
        setResults(r);
        setActive(0);
        setLoading(false);
      }
    }).catch(() => {
      if (alive) { setResults([]); setLoading(false); }
    });
    return () => {
      alive = false;
    };
  }, [debounced, open, user]);

  const isQuery = query.trim().length >= 2;
  const orderedResults = ORDER.flatMap((type) => results.filter((result) => result.type === type));
  const resultIndices = new Map(orderedResults.map((result, index) => [`${result.type}-${result.id}`, index] as const));
  const flat: Array<{ href: string; label: string }> = isQuery ? orderedResults.map((result) => ({ href: result.href, label: result.title })) : quickLinks;

  const closeSearch = () => onCloseRef.current();

  const go = (href: string) => {
    closeSearch();
    router.push(href);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, flat.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter" && flat[active]) {
      e.preventDefault();
      go(flat[active].href);
    }
  };

  return (
    <Modal open={open} onClose={closeSearch} title="Search the portal" size="lg" bodyClassName="!p-0">
      <div className="relative" onKeyDown={onKeyDown}>
        {/* accent aura */}
        <div className="pointer-events-none absolute -top-24 left-1/2 h-48 w-96 -translate-x-1/2 rounded-full bg-brand opacity-25 blur-3xl" aria-hidden />

        <div className="relative flex items-center gap-3 border-b border-border px-4 sm:px-5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent/12 text-accent">
            {loading ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : <Search className="h-4.5 w-4.5" />}
          </span>
          <input
            data-autofocus
            value={query}
            onChange={(e) => { const next = e.target.value; setQuery(next); setResults([]); setLoading(!!user && next.trim().length >= 2); setActive(0); }}
            placeholder="Search the portal…"
            aria-label="Search"
            className="h-16 flex-1 bg-transparent text-base text-fg placeholder:text-subtle focus:outline-none sm:text-lg"
          />
          {query ? (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="rounded-lg p-1.5 text-subtle transition hover:bg-surface-2 hover:text-fg"><X className="h-4 w-4" /></button>
          ) : (
            <button type="button" onClick={closeSearch} className="hidden sm:block"><Kbd>Esc</Kbd></button>
          )}
        </div>

        <div className="relative max-h-[58vh] overflow-y-auto no-scrollbar p-2.5">
          {!isQuery && (
            <>
              <p className="flex items-center gap-1.5 px-2.5 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wider text-subtle"><Sparkles className="h-3 w-3 text-accent" />Jump to</p>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {quickLinks.map((l, i) => {
                  const selected = i === active;
                  const Icon = l.icon;
                  return (
                    <button key={l.href} type="button" onMouseEnter={() => setActive(i)} onClick={() => go(l.href)} className={cn("flex items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition-all duration-150", selected ? "-translate-y-px border-accent/40 bg-accent/8 shadow-card" : "border-transparent hover:bg-surface-2")}>
                      <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl transition", selected ? "bg-accent/15 text-accent" : "bg-surface-2 text-subtle")}><Icon className="h-4 w-4" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-fg">{l.label}</span>
                        <span className="block truncate text-xs text-muted">{l.description}</span>
                      </span>
                      {selected && <ArrowRight className="h-4 w-4 shrink-0 text-accent" />}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {isQuery && !loading && results.length === 0 && (
            <div className="px-4 py-14 text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-surface-2 text-subtle"><Search className="h-5 w-5" /></span>
              <p className="mt-3 text-sm font-medium text-fg">No results for “{query}”</p>
              <p className="mt-1 text-xs text-muted">Try a name, a document, a calendar event or a changelog entry.</p>
            </div>
          )}

          {isQuery &&
            ORDER.map((type) => {
              const group = results.filter((r) => r.type === type);
              if (!group.length) return null;
              const meta = TYPE_META[type];
              const Icon = meta.icon;
              return (
                <section key={type} className="mb-1.5 animate-fade-up">
                  <p className="flex items-center gap-1.5 px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider" style={{ color: meta.hex }}>
                    <Icon className="h-3 w-3" />
                    {meta.label}
                    <span className="ml-auto rounded-md bg-surface-2 px-1.5 text-[10px] text-subtle">{group.length}</span>
                  </p>
                  {group.map((r) => {
                    const i = resultIndices.get(`${r.type}-${r.id}`) ?? -1;
                    const selected = i === active;
                    const staff = r.type === "staff" ? get(r.id) : null;
                    return (
                      <button key={`${r.type}-${r.id}`} type="button" onMouseEnter={() => setActive(i)} onClick={() => go(r.href)} className={cn("flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-all duration-150", selected ? "-translate-y-px bg-accent/8 shadow-card ring-1 ring-accent/25" : "hover:bg-surface-2")}>
                        {staff ? (
                          <Avatar name={staff.displayName} src={staff.avatar} size="sm" rank={staff.role} />
                        ) : (
                          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl" style={{ background: `color-mix(in oklab, ${meta.hex} 15%, transparent)`, color: meta.hex }}><Icon className="h-4 w-4" /></span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-fg">{r.title}</span>
                          {r.subtitle && <span className="block truncate text-xs text-muted">{r.subtitle}</span>}
                        </span>
                        {selected && <CornerDownLeft className="h-4 w-4 shrink-0 text-accent" />}
                      </button>
                    );
                  })}
                </section>
              );
            })}
        </div>

        <div className="relative flex items-center gap-4 border-t border-border bg-surface-2/50 px-4 py-2.5 text-[11px] text-subtle">
          <span className="hidden items-center gap-1 sm:flex"><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span>
          <span className="hidden items-center gap-1 sm:flex"><Kbd>↵</Kbd> open</span>
          <span className="flex items-center gap-1"><Kbd>Esc</Kbd> close</span>
          {isQuery && <span className="ml-auto">{results.length} result{results.length === 1 ? "" : "s"}</span>}
        </div>
      </div>
    </Modal>
  );
}

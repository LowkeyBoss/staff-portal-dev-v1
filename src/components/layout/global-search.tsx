"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, BookOpen, ClipboardList, CornerDownLeft, GraduationCap, Library, Loader2, Megaphone, Search, Sparkles, Users, X } from "lucide-react";
import type { SearchResult, SearchResultType } from "@/lib/types";
import { cn } from "@/lib/utils";
import { IS_PRODUCTION } from "@/config/app.config";
import { NAV_GROUPS } from "@/config/navigation";
import { searchService } from "@/services";
import { useAuth } from "@/providers/auth-provider";
import { useDebouncedValue, useLockBodyScroll } from "@/hooks/use-misc";
import { OverlayParent, trapTabInOverlay, useOverlayLayer } from "@/components/ui/overlay-manager";
import { Kbd } from "@/components/ui/controls";
import { Avatar } from "@/components/ui/avatar";
import { useStaffDirectory } from "@/hooks/use-staff";

const TYPE_META: Record<SearchResultType, { label: string; icon: typeof Users; hex: string }> = {
  staff: { label: "Staff", icon: Users, hex: "#a78bfa" },
  handbook: { label: "Handbook", icon: BookOpen, hex: "#60a5fa" },
  resource: { label: "Resources", icon: Library, hex: "#34d399" },
  announcement: { label: "Announcements", icon: Megaphone, hex: "#fbbf24" },
  training: { label: "Training", icon: GraduationCap, hex: "#22d3ee" },
  evaluation: { label: "Evaluations", icon: ClipboardList, hex: "#f472b6" },
};
const ORDER: SearchResultType[] = ["staff", "handbook", "resource", "announcement", "training", "evaluation"];

export function GlobalSearch({ open, onClose }: { open: boolean; onClose(): void }) {
  const router = useRouter();
  const { user, can } = useAuth();
  const { get } = useStaffDirectory();
  const [query, setQuery] = useState("");
  const debounced = useDebouncedValue(query, 160);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { id: layerId, zIndex, activate, setElements, setOnEscape, setOnOutside, setOnTab } = useOverlayLayer();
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
  useLockBodyScroll(open);

  const quickLinks = useMemo(
    () => NAV_GROUPS.flatMap((g) => g.items).filter((i) => can(i.permission) && (!IS_PRODUCTION || i.label.toLowerCase().includes(debounced.trim().toLowerCase()))).slice(0, 10).map((i) => ({ href: i.href, label: i.label, description: i.description ?? "", icon: i.icon })),
    [can, debounced],
  );

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 30);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setElements(() => [panelRef.current]);
    setOnEscape(() => onCloseRef.current());
    setOnOutside(undefined);
    setOnTab((event) => trapTabInOverlay(event, [panelRef.current]));
    const deactivate = activate("search");
    return () => {
      deactivate();
      setOnEscape(undefined);
      setOnTab(undefined);
      if (previous?.isConnected) requestAnimationFrame(() => previous.focus({ preventScroll: true }));
    };
  }, [open, activate, setElements, setOnEscape, setOnOutside, setOnTab]);

  useEffect(() => {
    if (!open || !user || IS_PRODUCTION || debounced.trim().length < 2) return;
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

  const isQuery = !IS_PRODUCTION && query.trim().length >= 2;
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

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <OverlayParent id={layerId}>
      <div className="fixed inset-0 flex items-start justify-center p-3 pt-[9vh] sm:p-6 sm:pt-[12vh]" style={{ zIndex: zIndex || 1200 }} data-overlay-kind="search">
        <button type="button" className="absolute inset-0 animate-fade-in bg-black/60 backdrop-blur-md" onClick={closeSearch} aria-label="Close search" />

      <div ref={panelRef} role="dialog" aria-modal="true" aria-label="Search the portal" tabIndex={-1} className="modal-panel relative w-full max-w-2xl animate-scale-in overflow-hidden rounded-3xl border border-border-strong bg-surface/95 shadow-pop backdrop-blur-2xl outline-none" onKeyDown={onKeyDown}>
        <span className="modal-sheen pointer-events-none absolute inset-x-0 top-0 h-px" aria-hidden="true" />
        {/* accent aura */}
        <div className="pointer-events-none absolute -top-24 left-1/2 h-48 w-96 -translate-x-1/2 rounded-full bg-brand opacity-25 blur-3xl" aria-hidden />

        <div className="relative flex items-center gap-3 border-b border-border px-4 sm:px-5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent/12 text-accent">
            {loading ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : <Search className="h-4.5 w-4.5" />}
          </span>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => { const next = e.target.value; setQuery(next); setResults([]); setLoading(!IS_PRODUCTION && !!user && next.trim().length >= 2); setActive(0); }}
            placeholder={IS_PRODUCTION ? "Find a page (content search pending)…" : "Search the portal…"}
            aria-label="Search"
            className="h-16 flex-1 bg-transparent text-base text-fg placeholder:text-subtle focus:outline-none sm:text-lg"
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="rounded-lg p-1.5 text-subtle transition hover:bg-surface-2 hover:text-fg"><X className="h-4 w-4" /></button>
          )}
          {/* Consistent with every other dialog: an explicit, labelled close control. */}
          <button
            type="button"
            onClick={closeSearch}
            aria-label="Close search"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-muted transition hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            <X className="h-4 w-4" />
          </button>
          <span className="hidden sm:block"><Kbd>Esc</Kbd></span>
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
              <p className="mt-1 text-xs text-muted">Try a staff name, a handbook topic or a template.</p>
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
      </div>
    </OverlayParent>,
    document.body,
  );
}

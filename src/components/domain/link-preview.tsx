"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTheme } from "@/providers/theme-provider";

/**
 * In-app destination preview for internal portal links.
 *
 * Scope, stated plainly: this renders a small card *inside the dashboard* that
 * names the page a link opens. It is opt-in, disabled by default, and it cannot
 * touch the browser's own link UI (status bar, tab previews, context menu) —
 * the portal has no access to that, and this component never claims to.
 *
 * Implementation: one delegated listener per document instead of per-link
 * wrappers, so it costs nothing when the preference is off (no listener is
 * attached at all) and nothing has to be re-rendered for it to work.
 */

const HREF_PATTERN = /^\/[a-z0-9\-/[\]]*$/i;

/** Human name for a portal path, derived from the path itself (never invented). */
function describe(href: string): { title: string; detail: string } {
  const clean = href.split("?")[0]!.split("#")[0]!.replace(/\/$/, "");
  const segments = clean.split("/").filter(Boolean);
  const label = segments
    .slice(segments[0] === "dashboard" ? 1 : 0)
    .map((segment) => segment.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()))
    .join(" › ");
  return {
    title: label || "Dashboard",
    detail: clean === "/dashboard/tools" ? "Tools hub" : `Portal path ${clean}`,
  };
}

export function LinkPreviewLayer() {
  const { appearance } = useTheme();
  const enabled = appearance.linkPreviewBehavior === "hover";
  const [preview, setPreview] = useState<{ href: string; x: number; y: number } | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (!enabled || typeof document === "undefined") return;
    // Touch and other coarse pointers never get a hover card: there is no hover.
    if (typeof window !== "undefined" && window.matchMedia?.("(hover: none)").matches) return;

    // Duck-typed on purpose: this handler runs in browsers, in jsdom-based
    // tests and in SSR-adjacent environments where `Element` may be absent.
    const anchorFrom = (target: EventTarget | null): { getAttribute(name: string): string | null; target?: string; hasAttribute(name: string): boolean } | null => {
      const candidate = target as unknown as { closest?: (selector: string) => unknown } | null;
      return candidate && typeof candidate.closest === "function" ? (candidate.closest("a[href]") as never) : null;
    };
    const show = (target: EventTarget | null, x: number, y: number) => {
      const anchor = anchorFrom(target);
      if (!anchor) return;
      const href = anchor.getAttribute("href") ?? "";
      // Internal destinations only, and never a link that opens in a new tab.
      if (!HREF_PATTERN.test(href) || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setPreview({ href, x, y }), 160);
    };
    const clear = () => {
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = null;
      setPreview(null);
    };
    const onPointerOver = (event: PointerEvent) => show(event.target, event.clientX, event.clientY);
    const onFocusIn = (event: FocusEvent) => {
      const anchor = anchorFrom(event.target) as unknown as { getBoundingClientRect(): { left: number; width: number; bottom: number } } | null;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      show(event.target, rect.left + rect.width / 2, rect.bottom);
    };

    document.addEventListener("pointerover", onPointerOver, { passive: true });
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("pointerdown", clear, { passive: true });
    document.addEventListener("scroll", clear, { passive: true, capture: true });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") clear(); });
    return () => {
      document.removeEventListener("pointerover", onPointerOver);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("pointerdown", clear);
      document.removeEventListener("scroll", clear, { capture: true } as EventListenerOptions);
      clear();
    };
  }, [enabled]);

  if (!enabled || !preview || typeof document === "undefined") return null;
  const { title, detail } = describe(preview.href);
  // Keep the card on screen without ever covering the link itself.
  const left = Math.min(Math.max(preview.x + 12, 12), Math.max(window.innerWidth - 268, 12));
  const top = Math.min(preview.y + 18, Math.max(window.innerHeight - 84, 12));

  return createPortal(
    <div
      role="tooltip"
      aria-hidden="true"
      data-link-preview
      className="pointer-events-none fixed z-[60] w-64 rounded-2xl border border-border-strong bg-surface/95 px-3.5 py-3 shadow-pop backdrop-blur"
      style={{ left, top }}
    >
      <p className="text-sm font-semibold text-fg">{title}</p>
      <p className="mt-0.5 text-xs text-muted">{detail}</p>
    </div>,
    document.body,
  );
}

"use client";

import { useEffect, useState } from "react";
import { ArrowUp, ChevronUp, Rocket, Triangle } from "lucide-react";
import { addPageScrollListener, getPageScrollTop, scrollPage } from "@/lib/scroll";
import { cn } from "@/lib/utils";
import { useTheme } from "@/providers/theme-provider";

const ICONS = { arrow: ArrowUp, chevron: ChevronUp, rocket: Rocket, caret: Triangle } as const;
const SHAPES = { circle: "rounded-full", rounded: "rounded-2xl", square: "rounded-md", pill: "rounded-full px-5" } as const;

/**
 * Layout-aware position for the floating control. The docked sidebar width is
 * exposed as `--sidebar-w` on <html> by the AppShell (76px collapsed / 272px
 * expanded), so no offset here is hardcoded to a single layout state:
 *
 * - bottom corners on the *sidebar side* clear the dock at every width;
 * - bottom-center is centred on the content area, not the full viewport;
 * - below the lg breakpoint the sidebar is off-canvas and plain corner insets
 *   apply (mobile bottom navigation is avoided by the `bottom-24` base).
 */
function positionClasses(position: "bottom-left" | "bottom-center" | "bottom-right", orientation: "left" | "right"): string {
  switch (position) {
    case "bottom-left":
      return orientation === "left"
        ? "left-4 sm:left-6 lg:left-[calc(var(--sidebar-w,272px)+1.5rem)]"
        : "left-4 sm:left-6";
    case "bottom-center":
      return orientation === "left"
        ? "left-1/2 -translate-x-1/2 lg:left-[calc(50%+var(--sidebar-w,272px)/2)]"
        : "left-1/2 -translate-x-1/2 lg:left-[calc(50%-var(--sidebar-w,272px)/2)]";
    case "bottom-right":
    default:
      return orientation === "right"
        ? "right-4 sm:right-6 lg:right-[calc(var(--sidebar-w,272px)+1.5rem)]"
        : "right-4 sm:right-6";
  }
}

/**
 * Optional floating scroll-to-top control.
 * Appears after a meaningful scroll, follows the accent theme, and is positioned
 * from live layout state so it never overlaps the sidebar or mobile navigation.
 */
export function BackToTop() {
  const { appearance } = useTheme();
  const cfg = appearance.backToTop;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!cfg.enabled) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Disabling the control resets its scroll-derived visibility state.
      setVisible(false);
      return;
    }
    // Capture-phase listener so both window scrolls (public pages) and the
    // portal's own scroll container are observed.
    const onScroll = () => setVisible(getPageScrollTop() > 520);
    onScroll();
    return addPageScrollListener(onScroll);
  }, [cfg.enabled]);

  if (!cfg.enabled) return null;

  const Icon = ICONS[cfg.icon] ?? ArrowUp;

  return (
    <button
      type="button"
      aria-label="Back to top"
      title="Back to top"
      onClick={() => scrollPage({ top: 0, behavior: appearance.reduceMotion ? "auto" : "smooth" })}
      className={cn(
        "fixed bottom-24 z-40 grid h-12 place-items-center border border-border-strong bg-surface/90 text-accent shadow-pop backdrop-blur-xl transition-all duration-300 hover:-translate-y-1 hover:border-accent/50 hover:text-accent-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 lg:bottom-8",
        cfg.shape === "pill" ? "gap-2" : "w-12",
        SHAPES[cfg.shape] ?? "rounded-full",
        positionClasses(cfg.position, appearance.sidebarOrientation),
        visible ? "pointer-events-auto translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0",
      )}
    >
      <Icon className={cn("h-5 w-5", cfg.icon === "caret" && "fill-current")} />
      {cfg.shape === "pill" && <span className="text-sm font-medium">Top</span>}
    </button>
  );
}

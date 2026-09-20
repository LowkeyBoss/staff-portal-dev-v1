/**
 * Shared helpers for reading and controlling page scrolling.
 *
 * The persistent portal shell keeps the header outside the scroll region and
 * scrolls <main id="scroll-main"> instead of the window, so the scrollbar lives
 * inside the content column and never overlaps chrome. Public pages (login,
 * landing) still scroll the window. These helpers pick the active scroller so
 * components work in both layouts. All functions are client-only and safe to
 * import anywhere as long as they run inside effects/handlers.
 */

// The portal shell's <main> element is the scroll container (see app-shell.tsx).
const PORTAL_SCROLLER_ID = "main";

/** The scrollable element for the current layout (portal main scroller or window). */
export function getPageScroller(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  return document.getElementById(PORTAL_SCROLLER_ID) ?? document.scrollingElement as HTMLElement | null;
}

/** Current vertical scroll offset of the active scroller. */
export function getPageScrollTop(): number {
  const el = getPageScroller();
  return el ? el.scrollTop : 0;
}

/** Scroll the active scroller to an offset. Defaults to an instant jump to the top. */
export function scrollPage(opts: { top?: number; behavior?: ScrollBehavior } = {}) {
  const el = getPageScroller();
  el?.scrollTo({ top: opts.top ?? 0, behavior: opts.behavior ?? "auto" });
}

/**
 * Listen for scroll changes on ANY descendant (scroll events do not bubble, so
 * a capture listener on document catches both window scrolls and nested
 * scroll containers). Returns the unsubscribe function.
 */
export function addPageScrollListener(listener: () => void): () => void {
  document.addEventListener("scroll", listener, { capture: true, passive: true });
  return () => document.removeEventListener("scroll", listener, { capture: true });
}

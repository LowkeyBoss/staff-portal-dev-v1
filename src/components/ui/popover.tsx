"use client";

import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { GripHorizontal, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { OverlayParent, useOverlayLayer } from "@/components/ui/overlay-manager";

export interface AnchoredPos {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: "bottom" | "top";
}

const GAP = 8;
const MARGIN = 10;

/**
 * Positions a fixed panel relative to an anchor: flips above when there isn't room below,
 * clamps to the viewport on every edge and caps its height so it can never overflow the page.
 *
 * `followScroll=false` computes the position once on open (the panel is fixed, so it simply
 * stays put while the page scrolls under it — used by the management Actions overlay).
 * `capHeight=false` removes the max-height cap entirely: the panel is sized by its content.
 */
export function useAnchoredPosition(anchor: RefObject<HTMLElement | null>, open: boolean, desiredWidth?: number, matchAnchorWidth = false, followScroll = true, capHeight = true) {
  const [pos, setPos] = useState<AnchoredPos | null>(null);

  const compute = useEffectEvent(() => {
    const el = anchor.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;

    const width = Math.min(matchAnchorWidth ? Math.max(r.width, 180) : desiredWidth ?? 240, vw - MARGIN * 2);
    const below = vh - r.bottom - GAP - MARGIN;
    const above = r.top - GAP - MARGIN;
    const placeTop = below < 220 && above > below;
    const maxHeight = capHeight ? Math.max(160, placeTop ? above : below) : Number.MAX_SAFE_INTEGER;

    let left = matchAnchorWidth ? r.left : r.right - width;
    left = Math.min(Math.max(MARGIN, left), Math.max(MARGIN, vw - width - MARGIN));

    setPos({ top: placeTop ? r.top - GAP : r.bottom + GAP, left, width, maxHeight, placement: placeTop ? "top" : "bottom" });
  });

  useLayoutEffect(() => {
    // Resolve the fixed position before paint so the open panel never flashes at stale coordinates.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (open) compute();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onChange = () => compute();
    if (followScroll) window.addEventListener("scroll", onChange, true);
    window.addEventListener("resize", onChange);
    return () => {
      if (followScroll) window.removeEventListener("scroll", onChange, true);
      window.removeEventListener("resize", onChange);
    };
  }, [open, followScroll]);

  return open ? pos : null;
}

/**
 * Dismiss handler that understands portals: a pointerdown only counts as "outside" when it
 * lands outside BOTH the anchor and the floating panel. Without this, clicking anything in a
 * portalled menu closes it before the click registers.
 */
export function useDismiss(refs: Array<RefObject<HTMLElement | null>>, onDismiss: () => void, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const onPointerDown = (e: PointerEvent | MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (refs.some((r) => r.current && r.current.contains(target))) return;
      onDismiss();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onDismiss();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, onDismiss]);
}

/** Drag state for floating panels. Dragging never dismisses the panel. */
export function useDraggable(enabled: boolean) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const origin = useRef<{ x: number; y: number } | null>(null);

  const reset = useCallback(() => setOffset({ x: 0, y: 0 }), []);

  useEffect(() => {
    if (!enabled) return;
    const move = (e: PointerEvent) => {
      if (!origin.current) return;
      e.preventDefault();
      setOffset({ x: e.clientX - origin.current.x, y: e.clientY - origin.current.y });
    };
    const up = () => {
      origin.current = null;
      setDragging(false);
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [enabled]);

  const handleProps = enabled
    ? {
        onPointerDown: (e: React.PointerEvent) => {
          e.preventDefault();
          e.stopPropagation();
          origin.current = { x: e.clientX - offset.x, y: e.clientY - offset.y };
          setDragging(true);
        },
      }
    : {};

  return { offset, reset, handleProps, dragging };
}

export function FloatingPanel({
  open,
  anchor,
  panelRef,
  width,
  matchAnchorWidth,
  children,
  className,
  style,
  draggable,
  onClose,
  onEscape,
  title,
  fit = false,
  static: isStatic = false,
}: {
  open: boolean;
  anchor: RefObject<HTMLElement | null>;
  panelRef?: RefObject<HTMLDivElement | null>;
  width?: number;
  matchAnchorWidth?: boolean;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  draggable?: boolean;
  onClose?(): void;
  onEscape?(): void;
  title?: string;
  /** Size the panel by its content (no max-height cap, no internal scrollbar). */
  fit?: boolean;
  /** Position once on open and don't re-track page scroll (fixed panel stays put). */
  static?: boolean;
}) {
  const pos = useAnchoredPosition(anchor, open, width, matchAnchorWidth, !isStatic, !fit);
  const { offset, handleProps, reset, dragging } = useDraggable(!!draggable);
  const internal = useRef<HTMLDivElement>(null);
  const ref = panelRef ?? internal;
  const { id: overlayId, zIndex: overlayZIndex, activate, setElements, setOnEscape, setOnOutside } = useOverlayLayer();
  const onCloseRef = useRef(onClose);
  const onEscapeRef = useRef(onEscape);
  const [fitNudge, setFitNudge] = useState(0);

  useEffect(() => {
    onCloseRef.current = onClose;
    onEscapeRef.current = onEscape;
  }, [onClose, onEscape]);

  const positioned = !!pos;
  useEffect(() => {
    if (!open || !positioned) return;
    setElements(() => [ref.current, anchor.current]);
    setOnEscape(() => (onEscapeRef.current ?? onCloseRef.current)?.());
    setOnOutside(() => onCloseRef.current?.());
    const deactivate = activate("popover");
    return () => {
      deactivate();
      setOnEscape(undefined);
      setOnOutside(undefined);
    };
  }, [open, positioned, ref, anchor, activate, setElements, setOnEscape, setOnOutside]);

  useEffect(() => {
    if (open) reset();
  }, [open, reset]);

  // `fit` panels are content-sized: after paint, nudge so a tall menu can never
  // sit partly off-screen (top-clamped in both placements).
  useEffect(() => {
    if (!open || !fit || !pos) return;
    const el = ref.current;
    if (!el) return;
    const vh = window.innerHeight;
    const h = el.offsetHeight;
    setFitNudge(pos.placement === "top" ? Math.max(0, MARGIN - (pos.top - h)) : Math.min(0, vh - MARGIN - h - pos.top));
  }, [open, fit, pos, ref]);

  if (!open || !pos || typeof document === "undefined") return null;

  const moved = offset.x !== 0 || offset.y !== 0;
  const headerH = draggable ? 34 : 0;

  return createPortal(
    <OverlayParent id={overlayId}>
      <div
        ref={ref}
        data-overlay-kind="popover"
        className={cn("fixed overflow-hidden rounded-2xl border border-border-strong bg-surface shadow-pop", !moved && "animate-scale-in", className)}
        style={{
          zIndex: overlayZIndex || 100,
          top: Math.max(MARGIN, pos.top + fitNudge) + offset.y,
          left: pos.left + offset.x,
          width: pos.width,
          transform: pos.placement === "top" && !moved ? "translateY(-100%)" : undefined,
          transformOrigin: pos.placement === "top" ? "bottom center" : "top center",
          transition: dragging ? "none" : undefined,
          ...style,
        }}
      >
        {draggable && (
          <div className="flex items-center gap-2 border-b border-border bg-surface-2/60 px-2 py-1.5">
            <span className="drag-handle flex flex-1 items-center justify-center gap-1.5 py-0.5 text-subtle" {...handleProps} title="Drag to move" aria-label="Drag to move this menu">
              <GripHorizontal className="h-3.5 w-3.5" />
              {title && <span className="truncate text-[11px] font-medium">{title}</span>}
            </span>
            {onClose && (
              <button type="button" onClick={onClose} aria-label="Close menu" className="rounded-lg p-1 text-subtle transition hover:bg-surface-3 hover:text-fg">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
        {fit ? (
          <div>{children}</div>
        ) : (
          <div style={{ maxHeight: pos.maxHeight - headerH }} className="overflow-y-auto no-scrollbar">
            {children}
          </div>
        )}
      </div>
    </OverlayParent>,
    document.body,
  );
}

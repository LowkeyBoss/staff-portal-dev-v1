"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { GripHorizontal, X } from "lucide-react";
import { cn } from "@/lib/utils";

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
 */
export function useAnchoredPosition(anchor: RefObject<HTMLElement | null>, open: boolean, desiredWidth?: number, matchAnchorWidth = false) {
  const [pos, setPos] = useState<AnchoredPos | null>(null);

  const compute = useCallback(() => {
    const el = anchor.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;

    const width = Math.min(matchAnchorWidth ? Math.max(r.width, 180) : desiredWidth ?? 240, vw - MARGIN * 2);
    const below = vh - r.bottom - GAP - MARGIN;
    const above = r.top - GAP - MARGIN;
    const placeTop = below < 220 && above > below;
    const maxHeight = Math.max(160, placeTop ? above : below);

    let left = matchAnchorWidth ? r.left : r.right - width;
    left = Math.min(Math.max(MARGIN, left), Math.max(MARGIN, vw - width - MARGIN));

    setPos({ top: placeTop ? r.top - GAP : r.bottom + GAP, left, width, maxHeight, placement: placeTop ? "top" : "bottom" });
  }, [anchor, desiredWidth, matchAnchorWidth]);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    compute();
  }, [open, compute]);

  useEffect(() => {
    if (!open) return;
    const onChange = () => compute();
    window.addEventListener("scroll", onChange, true);
    window.addEventListener("resize", onChange);
    return () => {
      window.removeEventListener("scroll", onChange, true);
      window.removeEventListener("resize", onChange);
    };
  }, [open, compute]);

  return pos;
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
  title,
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
  title?: string;
}) {
  const pos = useAnchoredPosition(anchor, open, width, matchAnchorWidth);
  const { offset, handleProps, reset, dragging } = useDraggable(!!draggable);
  const internal = useRef<HTMLDivElement>(null);
  const ref = panelRef ?? internal;

  useEffect(() => {
    if (open) reset();
  }, [open, reset]);

  if (!open || !pos || typeof document === "undefined") return null;

  const moved = offset.x !== 0 || offset.y !== 0;

  return createPortal(
    <div
      ref={ref}
      className={cn("fixed z-[80] overflow-hidden rounded-2xl border border-border-strong bg-surface shadow-pop", !moved && "animate-scale-in", className)}
      style={{
        top: pos.top + offset.y,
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
      <div style={{ maxHeight: pos.maxHeight - (draggable ? 34 : 0) }} className="overflow-y-auto no-scrollbar">
        {children}
      </div>
    </div>,
    document.body,
  );
}

"use client";

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type MutableRefObject, type ReactNode } from "react";

export type OverlayKind = "dialog" | "popover" | "search" | "critical";
/**
 * Dashboard stacking contract (documented in `docs/layering.md`):
 *
 *   0 … 99      page content (cards, tables, sticky headers)
 *   100 … 899   docked shell chrome: sidebar, top bar, mobile nav
 *   1 000 +     EVERY managed overlay, allocated by `computeOverlayZIndex`
 *               (root order × 1e6 + nesting depth × 1e4 + arrival sequence), so a
 *               nested popover always sits above its parent dialog and newer
 *               root layers above older ones — never a hand-picked number.
 *   1.00001e9   toast viewport: transient, must stay readable above an open dialog
 *   2 147 483 647  impersonation viewport frame (reserved, non-interactive)
 *
 * - Managed dialogs, popovers and search layers stay at or below 1,000,000,000.
 * - The body-portalled impersonation viewport indicator reserves the browser's
 *   maximum practical CSS z-index (2,147,483,647), so it frames even active UI.
 * Keep new interactive overlays inside this manager rather than inventing
 * higher component-local z-index values.
 */
export const MAX_INTERACTIVE_OVERLAY_Z_INDEX = 1_000_000_000;
/**
 * Toasts are transient status messages: they must remain visible while a dialog
 * is open (a renewal result, for example) but must never swallow input, so they
 * are pointer-events-none except on the cards themselves.
 */
export const TOAST_Z_INDEX = MAX_INTERACTIVE_OVERLAY_Z_INDEX + 10_000;
export const IMPERSONATION_INDICATOR_Z_INDEX = 2_147_483_647;

/** Pure layer-order policy, shared by every managed portal and verified in tests. */
export function computeOverlayZIndex(rootOrder: number, depth: number, sequence: number, requested?: number): number {
  const fallback = 1000 + rootOrder * 1_000_000 + depth * 10_000 + sequence;
  return Math.min(MAX_INTERACTIVE_OVERLAY_Z_INDEX, Number.isFinite(requested) ? requested! : fallback);
}

type OverlayEntry = {
  id: string;
  kind: OverlayKind;
  parentId: string | null;
  zIndex: number;
  sequence: number;
  rootOrder: number;
  depth: number;
  attachedToParent: boolean;
  requestedZIndex?: number;
  onZIndexChange: (zIndex: number) => void;
  elements: () => (HTMLElement | null)[];
  onEscape?: () => void;
  onOutside?: () => void;
  onTab?: (event: KeyboardEvent) => boolean;
};

const OverlayParentContext = createContext<string | null>(null);
const entries = new Map<string, OverlayEntry>();
let sequence = 0;
let rootOrder = 0;
let listening = false;
const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type=hidden])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
  "[contenteditable='true']",
].join(",");

function activeEntries(): OverlayEntry[] {
  return [...entries.values()].sort((a, b) => a.zIndex - b.zIndex || a.sequence - b.sequence);
}

function topEntry(): OverlayEntry | undefined {
  return activeEntries().at(-1);
}

/** Dashboard shortcuts should never compete with an active modal or popover. */
export function hasBlockingOverlay(): boolean {
  return entries.size > 0;
}

function contains(entry: OverlayEntry, target: EventTarget | null): boolean {
  return !!target && entry.elements().some((element) => element?.contains(target as Node));
}

function focusableElements(roots: HTMLElement[]): HTMLElement[] {
  const candidates = new Set(roots.flatMap((root) => [
    ...(root.matches(FOCUSABLE) ? [root] : []),
    ...Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)),
  ]));
  return [...candidates]
    .filter((element) => element.tabIndex >= 0 && !element.closest("[inert], [hidden], [aria-hidden='true']"))
    .sort((a, b) => {
      const position = a.compareDocumentPosition(b);
      if (position & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
      if (position & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      return 0;
    });
}

function focusableWithin(entry: OverlayEntry): HTMLElement[] {
  return focusableElements(entry.elements().filter((element): element is HTMLElement => !!element));
}

function preventOverlayTab(event: KeyboardEvent) {
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
}

function overlayLineage(entry: OverlayEntry): OverlayEntry[] {
  const lineage: OverlayEntry[] = [];
  let current: OverlayEntry | undefined = entry;
  while (current) {
    lineage.unshift(current);
    if (current.kind === "dialog") break;
    current = current.parentId ? entries.get(current.parentId) : undefined;
  }
  return lineage;
}

function onDocumentKeyDown(event: KeyboardEvent) {
  const entry = topEntry();
  if (!entry) return;
  if (event.key === "Escape") {
    if (entry.onEscape) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      entry.onEscape();
    }
    return;
  }
  if (event.key !== "Tab") return;

  // Portalled menus are outside the dialog's DOM subtree. While one is open,
  // trap focus across the dialog and every overlay in the active parent chain
  // so Tab cannot escape to the dashboard behind it.
  if (entry.kind === "popover") {
    const lineage = overlayLineage(entry);
    if (lineage.some((item) => item.kind === "dialog") && trapTabInOverlay(event, lineage.flatMap((item) => item.elements()))) {
      preventOverlayTab(event);
      entry.onOutside?.();
      return;
    }
  }
  if (entry.onTab?.(event)) preventOverlayTab(event);
}

function onDocumentPointerDown(event: PointerEvent) {
  const entry = topEntry();
  if (entry?.kind === "popover" && entry.onOutside && !contains(entry, event.target)) entry.onOutside();
}

function ensureListeners() {
  if (listening || typeof document === "undefined") return;
  document.addEventListener("keydown", onDocumentKeyDown, true);
  document.addEventListener("pointerdown", onDocumentPointerDown, true);
  listening = true;
}

function removeListenersIfIdle() {
  if (!listening || entries.size !== 0 || typeof document === "undefined") return;
  document.removeEventListener("keydown", onDocumentKeyDown, true);
  document.removeEventListener("pointerdown", onDocumentPointerDown, true);
  listening = false;
}

function refreshZIndices() {
  const visited = new Set<string>();
  const layout = (entry: OverlayEntry, stack = new Set<string>()) => {
    if (visited.has(entry.id) || stack.has(entry.id)) return;
    stack.add(entry.id);
    const parent = entry.parentId ? entries.get(entry.parentId) : undefined;
    if (parent) {
      layout(parent, stack);
      entry.rootOrder = parent.rootOrder;
      entry.depth = parent.depth + 1;
      entry.attachedToParent = true;
    } else {
      if (entry.parentId && entry.attachedToParent) {
        // An orphaned child remains visible; promote it to a new root layer.
        entry.rootOrder = ++rootOrder;
        entry.attachedToParent = false;
      }
      entry.depth = 0;
    }
    const zIndex = computeOverlayZIndex(entry.rootOrder, entry.depth, entry.sequence, entry.requestedZIndex);
    if (entry.zIndex !== zIndex) {
      entry.zIndex = zIndex;
      entry.onZIndexChange(zIndex);
    }
    stack.delete(entry.id);
    visited.add(entry.id);
  };
  for (const entry of entries.values()) layout(entry);
}

function register(entry: Omit<OverlayEntry, "sequence" | "zIndex" | "rootOrder" | "depth" | "attachedToParent" | "requestedZIndex"> & { zIndex?: number }) {
  const nextSequence = ++sequence;
  const parent = entry.parentId ? entries.get(entry.parentId) : undefined;
  const nextRootOrder = parent?.rootOrder ?? ++rootOrder;
  entries.set(entry.id, {
    ...entry,
    zIndex: 0,
    sequence: nextSequence,
    rootOrder: nextRootOrder,
    depth: parent ? parent.depth + 1 : 0,
    attachedToParent: !!parent,
    ...(entry.zIndex !== undefined ? { requestedZIndex: entry.zIndex } : {}),
  });
  refreshZIndices();
  ensureListeners();
  return entries.get(entry.id)!.zIndex;
}

function unregister(id: string) {
  entries.delete(id);
  if (entries.size === 0) {
    rootOrder = 0;
    sequence = 0;
  }
  refreshZIndices();
  removeListenersIfIdle();
}

export function OverlayParent({ id, children }: { id: string; children: ReactNode }) {
  return <OverlayParentContext.Provider value={id}>{children}</OverlayParentContext.Provider>;
}

export interface OverlayLayerResult {
  id: string;
  parentId: string | null;
  layerRef: MutableRefObject<HTMLElement | null>;
  zIndex: number;
  setElements: (getElements: () => (HTMLElement | null)[]) => void;
  setOnEscape: (handler: (() => void) | undefined) => void;
  setOnOutside: (handler: (() => void) | undefined) => void;
  setOnTab: (handler: ((event: KeyboardEvent) => boolean) | undefined) => void;
  activate: (kind: OverlayKind, options?: { parentId?: string | null; zIndex?: number }) => () => void;
}

/** Owns one layer and registers it only while open, so only the topmost overlay handles Escape. */
export function useOverlayLayer(): OverlayLayerResult {
  const id = useId();
  const contextParentId = useContext(OverlayParentContext);
  const layerRef = useRef<HTMLElement | null>(null);
  const getElementsRef = useRef<() => (HTMLElement | null)[]>(() => [layerRef.current]);
  const onEscapeRef = useRef<(() => void) | undefined>(undefined);
  const onOutsideRef = useRef<(() => void) | undefined>(undefined);
  const onTabRef = useRef<((event: KeyboardEvent) => boolean) | undefined>(undefined);
  const [zIndex, setZIndex] = useState(0);

  const setElements = useCallback((getElements: () => (HTMLElement | null)[]) => { getElementsRef.current = getElements; }, []);
  const setOnEscape = useCallback((handler: (() => void) | undefined) => { onEscapeRef.current = handler; }, []);
  const setOnOutside = useCallback((handler: (() => void) | undefined) => { onOutsideRef.current = handler; }, []);
  const setOnTab = useCallback((handler: ((event: KeyboardEvent) => boolean) | undefined) => { onTabRef.current = handler; }, []);
  const activate = useCallback((kind: OverlayKind, options?: { parentId?: string | null; zIndex?: number }) => {
    const nextZ = register({
      id,
      kind,
      parentId: options?.parentId === undefined ? contextParentId : options.parentId,
      elements: () => getElementsRef.current(),
      onZIndexChange: setZIndex,
      onEscape: () => onEscapeRef.current?.(),
      onOutside: () => onOutsideRef.current?.(),
      onTab: (event) => onTabRef.current?.(event) ?? false,
      zIndex: options?.zIndex,
    });
    setZIndex(nextZ);
    return () => unregister(id);
  }, [contextParentId, id]);

  return { id, parentId: contextParentId, layerRef, zIndex, setElements, setOnEscape, setOnOutside, setOnTab, activate };
}

/** Close a portalled composite control and move Tab to the stop after/before its trigger. */
export function moveFocusFromOverlayTrigger(anchor: HTMLElement | null, panel: HTMLElement | null, backwards = false): boolean {
  if (!anchor || typeof document === "undefined") return false;
  const trigger = anchor.matches(FOCUSABLE) ? anchor : anchor.querySelector<HTMLElement>(FOCUSABLE);
  if (!trigger) return false;
  const dialog = trigger.closest<HTMLElement>("[role='dialog']");
  const scope = dialog ?? document.body;
  const stops = focusableElements([scope]).filter((element) => !panel?.contains(element));
  const index = stops.indexOf(trigger);
  if (index < 0) return false;
  const destination = stops[index + (backwards ? -1 : 1)] ?? (dialog ? (backwards ? stops.at(-1) : stops[0]) : undefined);
  if (!destination) return false;
  destination.focus({ preventScroll: true });
  return true;
}

export function trapTabInOverlay(event: KeyboardEvent, roots: (HTMLElement | null)[]): boolean {
  if (event.key !== "Tab") return false;
  const entry: OverlayEntry = {
    id: "focus-trap",
    kind: "dialog",
    parentId: null,
    zIndex: 0,
    sequence: 0,
    rootOrder: 0,
    depth: 0,
    attachedToParent: false,
    onZIndexChange: () => undefined,
    elements: () => roots,
  };
  const focusables = focusableWithin(entry);
  if (focusables.length === 0) {
    roots.find((root) => !!root)?.focus();
    return true;
  }
  const first = focusables[0]!;
  const last = focusables[focusables.length - 1]!;
  const current = document.activeElement;
  if (event.shiftKey && (current === first || !focusables.includes(current as HTMLElement))) {
    last.focus();
    return true;
  }
  if (!event.shiftKey && (current === last || !focusables.includes(current as HTMLElement))) {
    first.focus();
    return true;
  }
  return false;
}

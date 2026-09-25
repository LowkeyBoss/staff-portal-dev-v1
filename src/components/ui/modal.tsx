"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLockBodyScroll, useMounted } from "@/hooks/use-misc";
import { BASE_OVERLAY_Z_INDEX, OverlayParent, trapTabInOverlay, useOverlayLayer } from "./overlay-manager";
import { Button } from "./button";

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  ariaLabel?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  /** Navigation drawer shares the same focus, Escape, backdrop and overlay policy. */
  placement?: "center" | "drawer-left";
  className?: string;
  bodyClassName?: string;
  /** While a destructive/async action runs, keep the X visible but disabled. */
  closeDisabled?: boolean;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  loading?: boolean;
  error?: ReactNode;
  /** Extra elements (e.g. a portalled popover) within the dialog's focus boundary. */
  focusRoots?: () => (HTMLElement | null)[];
}

/** Props frozen across the exit animation so the shell never shows fallbacks. */
type ModalSnapshot = { title?: ReactNode; description?: ReactNode; children?: ReactNode; footer?: ReactNode; error?: ReactNode; loading?: boolean };

/** Dashboard dialog system. One managed portal owns stacking, scroll, focus,
 * Escape, outside dismissal and presence for every dialog, including confirms. */
export function Modal({
  open, onClose, title, description, ariaLabel, children, footer, size = "md", placement = "center",
  className, bodyClassName, closeDisabled = false, closeOnBackdrop = true,
  closeOnEscape = true, loading = false, error, focusRoots,
}: ModalProps) {
  const mounted = useMounted();
  const [present, setPresent] = useState(open);
  useEffect(() => {
    if (open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPresent(true);
      return;
    }
    if (!present) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      || document.documentElement.dataset.reduceMotion === "true"
      || document.documentElement.dataset.effects === "disabled";
    const timer = setTimeout(() => setPresent(false), reduced ? 0 : 210);
    return () => clearTimeout(timer);
  }, [open, present]);
  const active = open || present;
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const { id: layerId, zIndex, activate, setElements, setOnEscape, setOnOutside, setOnTab } = useOverlayLayer();
  const onCloseRef = useRef(onClose);
  const rootsRef = useRef(focusRoots);
  const canCloseRef = useRef(true);
  useEffect(() => {
    onCloseRef.current = onClose;
    rootsRef.current = focusRoots;
    canCloseRef.current = open && !closeDisabled;
  }, [onClose, focusRoots, open, closeDisabled]);
  useLockBodyScroll(active && mounted);

  /** Freeze the last open content for the exit transition. A dialog whose caller
   * clears its data on close (e.g. `open={!!record}` + `setRecord(null)`) must
   * never render an empty/fallback "ghost" shell while fading out — that reads
   * as a duplicate modal and confuses assistive tech. Snapshot into state during
   * render (guarded so it settles) rather than writing a ref mid-render. */
  const [frozen, setFrozen] = useState<ModalSnapshot>({ title, description, children, footer, error, loading });
  if (open && (
    frozen.title !== title || frozen.description !== description
    || frozen.children !== children || frozen.footer !== footer
    || frozen.error !== error || frozen.loading !== loading
  )) {
    setFrozen({ title, description, children, footer, error, loading });
  }
  const content: ModalSnapshot = open
    ? { title, description, children, footer, error, loading }
    : frozen;

  /** Register the overlay layer only while OPEN (not during the exit animation):
   * an exiting dialog must stop swallowing Escape/focus for the dialog beneath
   * it, and must not steal focusin once its replacement is on top. */
  useEffect(() => {
    if (!open || !mounted) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setElements(() => [panelRef.current, ...(rootsRef.current?.() ?? [])]);
    setOnEscape(() => { if (closeOnEscape && canCloseRef.current) onCloseRef.current(); });
    setOnOutside(undefined);
    setOnTab((event) => trapTabInOverlay(event, [panelRef.current, ...(rootsRef.current?.() ?? [])]));
    const deactivate = activate("dialog");
    const frame = requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const target = panel.querySelector<HTMLElement>("[autofocus], [data-autofocus]")
        ?? panel.querySelector<HTMLElement>("input:not([disabled]), select:not([disabled]), textarea:not([disabled])")
        ?? panel.querySelector<HTMLElement>("button:not([disabled]), a[href]");
      (target ?? panel).focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      deactivate();
      setOnEscape(undefined);
      setOnTab(undefined);
      // A nested dialog can close independently; never focus a disconnected trigger.
      if (previous?.isConnected) requestAnimationFrame(() => previous.focus({ preventScroll: true }));
    };
  }, [open, mounted, closeOnEscape, activate, setElements, setOnEscape, setOnOutside, setOnTab]);

  if (!mounted || !active) return null;

  const sizeClass = { sm: "max-w-md", md: "max-w-xl", lg: "max-w-3xl", xl: "max-w-5xl" }[size];

  return createPortal(
    <OverlayParent id={layerId}>
      <div className={cn("premium-modal fixed inset-0 flex", !open && "pointer-events-none", placement === "drawer-left" ? "items-stretch justify-start p-0 lg:hidden" : "items-end justify-center p-2 sm:items-center sm:p-6")} style={{ zIndex: zIndex || BASE_OVERLAY_Z_INDEX }} data-overlay-kind="dialog" data-state={open ? "open" : "closed"} data-placement={placement}>
        <div className="premium-modal-backdrop absolute inset-0 bg-black/55 dark:bg-black/75 backdrop-blur-[5px]" aria-hidden="true" onPointerDown={() => { if (closeOnBackdrop && canCloseRef.current) onCloseRef.current(); }} />
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={content.title ? titleId : undefined}
          aria-describedby={content.description ? descriptionId : undefined}
          aria-label={!content.title ? ariaLabel ?? "Dialog" : undefined}
          aria-busy={content.loading || undefined}
          tabIndex={-1}
          className={cn(
            "premium-modal-panel relative z-[1] flex flex-col overflow-hidden border border-border-strong bg-surface shadow-pop outline-none",
            placement === "drawer-left" ? "h-dvh max-h-dvh w-[min(86vw,320px)] rounded-none border-y-0 border-l-0" : "max-h-[calc(100dvh-1rem)] w-full rounded-[26px] sm:max-h-[min(90dvh,920px)] sm:rounded-[28px]",
            placement === "center" && sizeClass, className,
          )}
        >
          <header className="relative flex shrink-0 items-start gap-4 border-b border-border bg-surface-2/45 px-5 py-4 sm:px-7 sm:py-5">
            <div className="min-w-0 flex-1">
              {content.title ? <h2 id={titleId} className="font-display text-[17px] font-semibold leading-6 tracking-tight text-fg sm:text-lg">{content.title}</h2> : null}
              {content.description ? <p id={descriptionId} className="mt-1.5 text-[13px] leading-5 text-muted sm:text-sm">{content.description}</p> : null}
            </div>
            <button type="button" aria-label="Close dialog" title="Close dialog" disabled={closeDisabled || !open} onClick={() => onCloseRef.current()}
              className="-mr-1 -mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-border-strong bg-surface/80 text-muted shadow-sm transition-colors hover:border-accent/40 hover:bg-surface-3 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 disabled:opacity-50">
              <X className="h-4.5 w-4.5" aria-hidden="true" />
            </button>
          </header>
          <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 text-fg sm:px-7 sm:py-6", bodyClassName)}>
            {content.loading && <p role="status" className="mb-4 flex items-center gap-2 text-sm text-muted"><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> Loading</p>}
            {content.error && <div role="alert" className="mb-4 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">{content.error}</div>}
            {content.children}
          </div>
          {content.footer ? <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border bg-surface-2/35 px-5 py-3.5 sm:px-7">{content.footer}</footer> : null}
        </div>
      </div>
    </OverlayParent>, document.body,
  );
}

type ConfirmVariant = "danger" | "warning" | "success" | "info";
const VARIANT_META: Record<ConfirmVariant, { icon: typeof AlertTriangle; iconClass: string; button: "danger" | "primary" | "secondary" }> = {
  danger: { icon: XCircle, iconClass: "text-danger", button: "danger" },
  warning: { icon: AlertTriangle, iconClass: "text-warning", button: "danger" },
  success: { icon: CheckCircle2, iconClass: "text-success", button: "primary" },
  info: { icon: Info, iconClass: "text-info", button: "primary" },
};

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant,
  tone,
  loading = false,
  error,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: ReactNode;
  description?: ReactNode;
  /** Failure text from the last confirm attempt, shown inside the dialog. */
  error?: string | null;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: ConfirmVariant;
  /** Backward-compatible intent used by existing confirmation call sites. */
  tone?: "primary" | "danger" | "warning" | "success" | "info";
  loading?: boolean;
  children?: ReactNode;
}) {
  const resolvedVariant: ConfirmVariant = variant ?? (tone === "warning" || tone === "success" || tone === "info" ? tone : tone === "danger" ? "danger" : "info");
  const meta = VARIANT_META[resolvedVariant];
  const Icon = meta.icon;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      error={error}
      size="sm"
      closeDisabled={loading}
      closeOnBackdrop={!loading}
      closeOnEscape={!loading}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={loading}>{cancelLabel}</Button>
          <Button variant={meta.button} size="sm" onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
        </div>
      }
    >
      <div className="flex items-start gap-3">
        <Icon className={cn("mt-0.5 h-5 w-5 shrink-0", meta.iconClass)} aria-hidden="true" />
        <div className="min-w-0 text-sm leading-6 text-muted">{children}</div>
      </div>
    </Modal>
  );
}

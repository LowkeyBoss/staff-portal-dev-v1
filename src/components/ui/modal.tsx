"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { useLockBodyScroll, useMounted } from "@/hooks/use-misc";
import { OverlayParent, trapTabInOverlay, useOverlayLayer } from "@/components/ui/overlay-manager";
import { Button } from "@/components/ui/button";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  ariaLabel?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  /** Extra elements (for example an anchored popover) included in the dialog's focus boundary. */
  focusRoots?: () => (HTMLElement | null)[];
}

/** Accessible, body-portaled dialog whose layer and keyboard ownership are centrally managed. */
export function Modal({
  open,
  onClose,
  title,
  description,
  ariaLabel,
  children,
  footer,
  size = "md",
  className,
  closeOnBackdrop = true,
  closeOnEscape = true,
  focusRoots,
}: ModalProps) {
  const mounted = useMounted();
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const { id: layerId, zIndex, activate, setElements, setOnEscape, setOnOutside, setOnTab } = useOverlayLayer();
  const onCloseRef = useRef(onClose);
  const focusRootsRef = useRef(focusRoots);
  useEffect(() => {
    onCloseRef.current = onClose;
    focusRootsRef.current = focusRoots;
  }, [onClose, focusRoots]);
  useLockBodyScroll(open && mounted);

  useEffect(() => {
    if (!open || !mounted) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setElements(() => [panelRef.current, ...(focusRootsRef.current?.() ?? [])]);
    setOnEscape(closeOnEscape ? () => onCloseRef.current() : undefined);
    setOnOutside(undefined);
    setOnTab((event) => trapTabInOverlay(event, [panelRef.current, ...(focusRootsRef.current?.() ?? [])]));
    const deactivate = activate("dialog");
    const frame = requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const target = panel.querySelector<HTMLElement>("[autofocus], [data-autofocus]")
        ?? panel.querySelector<HTMLElement>("button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])");
      (target ?? panel).focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      deactivate();
      setOnEscape(undefined);
      setOnTab(undefined);
      if (previous?.isConnected) requestAnimationFrame(() => previous.focus({ preventScroll: true }));
    };
  }, [open, mounted, closeOnEscape, activate, setElements, setOnEscape, setOnOutside, setOnTab]);

  if (!mounted || !open) return null;

  const sizeClass = {
    sm: "max-w-md",
    md: "max-w-xl",
    lg: "max-w-3xl",
    xl: "max-w-5xl",
  }[size];

  return createPortal(
    <OverlayParent id={layerId}>
      <div
        className="fixed inset-0 flex items-center justify-center p-3 sm:p-6"
        style={{ zIndex: zIndex || 200 }}
        data-overlay-kind="dialog"
      >
        <div className="absolute inset-0 bg-scrim/70 backdrop-blur-[2px]" aria-hidden="true" onMouseDown={() => { if (closeOnBackdrop) onCloseRef.current(); }} />
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={title ? titleId : undefined}
          aria-describedby={description ? descriptionId : undefined}
          aria-label={!title ? ariaLabel ?? "Dialog" : undefined}
          tabIndex={-1}
          className={cn(
            "relative z-10 flex max-h-[min(90dvh,900px)] w-full flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl outline-none",
            sizeClass,
            className,
          )}
        >
          {(title || description) ? (
            <div className="shrink-0 border-b border-border px-5 py-4 sm:px-6">
              {title ? <h2 id={titleId} className="text-lg font-semibold text-fg">{title}</h2> : null}
              {description ? <p id={descriptionId} className="mt-1 text-sm leading-5 text-muted">{description}</p> : null}
            </div>
          ) : null}
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">{children}</div>
          {footer ? <div className="shrink-0 border-t border-border px-5 py-3 sm:px-6">{footer}</div> : null}
        </div>
      </div>
    </OverlayParent>,
    document.body,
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
  children,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: ReactNode;
  description?: ReactNode;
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
      size="sm"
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

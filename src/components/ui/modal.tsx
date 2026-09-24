"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLockBodyScroll, useMounted } from "@/hooks/use-misc";
import { OverlayParent, trapTabInOverlay, useOverlayLayer } from "@/components/ui/overlay-manager";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/providers/theme-provider";

export type ModalSize = "sm" | "md" | "lg" | "xl" | "full";
export type ModalTone = "default" | "danger" | "warning" | "success" | "info" | "accent";

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  /** Announced when there is no visible title. */
  ariaLabel?: string;
  /** Small label above the title. */
  eyebrow?: ReactNode;
  /** Optional leading icon chip in the header. */
  icon?: LucideIcon;
  /** Tints the icon chip and the header hairline. */
  tone?: ModalTone;
  children: ReactNode;
  footer?: ReactNode;
  size?: ModalSize;
  className?: string;
  bodyClassName?: string;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  /** Render the X button (default true — the whole point of the system). */
  showCloseButton?: boolean;
  /** Extra content on the trailing edge of the header (badges, counts). */
  headerAside?: ReactNode;
  /** Extra elements (for example an anchored popover) included in the dialog's focus boundary. */
  focusRoots?: () => (HTMLElement | null)[];
}

/** Exit animation length; mirrored by `.modal-panel[data-closing="true"]` in globals.css. */
const EXIT_MS = 150;

const SIZE_CLASS: Record<ModalSize, string> = {
  sm: "max-w-md",
  md: "max-w-xl",
  lg: "max-w-3xl",
  xl: "max-w-5xl",
  full: "max-w-[min(1200px,100vw-2rem)]",
};

const TONE_CHIP: Record<ModalTone, string> = {
  default: "bg-accent/12 text-accent",
  accent: "bg-accent/12 text-accent",
  danger: "bg-danger/12 text-danger",
  warning: "bg-warning/15 text-warning",
  success: "bg-success/12 text-success",
  info: "bg-info/12 text-info",
};

/**
 * The single dialog surface used across the dashboard.
 *
 * Behaviour contract (verified in `tests/modal-system.test.mjs`):
 *  - portals to `document.body` and registers with the overlay manager, so Escape,
 *    Tab trapping and z-index are owned centrally instead of per component;
 *  - always renders an accessible X close button in the top-right corner;
 *  - header and footer are fixed, only the body scrolls, so long content can never
 *    push the actions out of reach or create a second page scrollbar;
 *  - sizes are maximum widths inside a viewport-relative frame (`dvh`), never fixed
 *    heights, so phones, landscape and short windows stay usable;
 *  - focus moves into the panel on open and returns to the trigger on close;
 *  - entry/exit animation is suppressed under reduced motion.
 */
export function Modal(props: ModalProps) {
  const mounted = useMounted();
  // The dialog surface only exists while the dialog is open, so every piece of
  // its state (including the exit animation) starts clean on each open — there is
  // no "reset" effect to get out of step.
  if (!mounted || !props.open) return null;
  return <ModalSurface {...props} />;
}

function ModalSurface({
  onClose,
  title,
  description,
  ariaLabel,
  eyebrow,
  icon: Icon,
  tone = "default",
  children,
  footer,
  size = "md",
  className,
  bodyClassName,
  closeOnBackdrop = true,
  closeOnEscape = true,
  showCloseButton = true,
  headerAside,
  focusRoots,
}: Omit<ModalProps, "open">) {
  const { appearance } = useTheme();
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const { id: layerId, zIndex, activate, setElements, setOnEscape, setOnOutside, setOnTab } = useOverlayLayer();
  const onCloseRef = useRef(onClose);
  const focusRootsRef = useRef(focusRoots);
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const animate = !appearance.reduceMotion && appearance.effects !== "disabled" && appearance.effects !== "reduced";

  useEffect(() => {
    onCloseRef.current = onClose;
    focusRootsRef.current = focusRoots;
  }, [onClose, focusRoots]);

  /** Plays the exit animation, then hands control back to the owner. */
  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    if (!animate) {
      onCloseRef.current();
      return;
    }
    closingRef.current = true;
    setClosing(true);
    exitTimer.current = setTimeout(() => {
      exitTimer.current = null;
      closingRef.current = false;
      setClosing(false);
      onCloseRef.current();
    }, EXIT_MS);
  }, [animate]);

  useEffect(() => () => {
    if (exitTimer.current) clearTimeout(exitTimer.current);
  }, []);

  useLockBodyScroll(true);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setElements(() => [panelRef.current, ...(focusRootsRef.current?.() ?? [])]);
    setOnEscape(closeOnEscape ? () => requestClose() : undefined);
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
  }, [closeOnEscape, activate, setElements, setOnEscape, setOnOutside, setOnTab, requestClose]);

  const labelledBy = title ? titleId : undefined;

  return createPortal(
    <OverlayParent id={layerId}>
      <div
        className="modal-layer fixed inset-0 flex items-end justify-center p-0 sm:items-center sm:p-4 md:p-6"
        style={{ zIndex: zIndex || 200 }}
        data-overlay-kind="dialog"
        data-modal-size={size}
      >
        <div
          className={cn("modal-backdrop absolute inset-0", closing && "modal-backdrop-closing")}
          aria-hidden="true"
          onMouseDown={() => { if (closeOnBackdrop) requestClose(); }}
        />
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={labelledBy}
          aria-describedby={description ? descriptionId : undefined}
          aria-label={!title ? ariaLabel ?? "Dialog" : undefined}
          data-modal-panel=""
          data-closing={closing ? "true" : "false"}
          tabIndex={-1}
          className={cn(
            "modal-panel relative z-10 flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-2xl outline-none sm:max-h-[min(88dvh,940px)] sm:rounded-3xl",
            SIZE_CLASS[size],
            className,
          )}
        >
          <span className="modal-sheen pointer-events-none absolute inset-x-0 top-0 h-px" aria-hidden="true" data-tone={tone} />
          <header className="relative flex shrink-0 items-start gap-3 border-b border-border bg-surface/60 px-4 py-3.5 backdrop-blur sm:px-6 sm:py-4">
            {Icon && (
              <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-2xl", TONE_CHIP[tone])}>
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0 flex-1 pt-0.5">
              {eyebrow && <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-subtle">{eyebrow}</p>}
              {title ? <h2 id={titleId} className="text-base font-semibold leading-6 text-fg sm:text-lg">{title}</h2> : null}
              {description ? <p id={descriptionId} className="mt-1 text-sm leading-5 text-muted">{description}</p> : null}
            </div>
            {headerAside && <div className="flex shrink-0 items-center gap-2 pt-0.5">{headerAside}</div>}
            {showCloseButton && (
              <button
                type="button"
                onClick={requestClose}
                aria-label="Close dialog"
                data-modal-close=""
                className="modal-close -mr-1 -mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-xl text-muted transition hover:bg-surface-3 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 active:scale-95"
              >
                <X className="h-4.5 w-4.5" aria-hidden="true" />
              </button>
            )}
          </header>
          <div className={cn("modal-body min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5", bodyClassName)}>
            {children}
          </div>
          {footer ? (
            <div className="modal-footer shrink-0 border-t border-border bg-surface-2/40 px-4 py-3 backdrop-blur sm:px-6">
              {footer}
            </div>
          ) : null}
        </div>
      </div>
    </OverlayParent>,
    document.body,
  );
}

/** Footer action row: wraps on phones, right-aligned from `sm` up. */
export function ModalActions({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end", className)}>{children}</div>;
}

/** Titled block inside a modal body. Used to break long forms into scannable sections. */
export function ModalSection({ title, description, children, className }: { title?: ReactNode; description?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("space-y-3", className)}>
      {title && (
        <div>
          <h3 className="text-[13px] font-semibold uppercase tracking-[0.1em] text-subtle">{title}</h3>
          {description && <p className="mt-1 text-sm text-muted">{description}</p>}
        </div>
      )}
      {children}
    </section>
  );
}

type ConfirmVariant = "danger" | "warning" | "success" | "info";
const VARIANT_META: Record<ConfirmVariant, { icon: LucideIcon; iconClass: string; button: "danger" | "primary" | "secondary" }> = {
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
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size="sm"
      icon={meta.icon}
      tone={resolvedVariant === "success" ? "success" : resolvedVariant}
      closeOnBackdrop={!loading}
      closeOnEscape={!loading}
      footer={
        <ModalActions>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={loading}>{cancelLabel}</Button>
          <Button variant={meta.button} size="sm" onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
        </ModalActions>
      }
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 text-sm leading-6 text-muted">{children}</div>
      </div>
    </Modal>
  );
}

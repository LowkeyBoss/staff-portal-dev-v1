"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { cn, uid } from "@/lib/utils";
import { useTheme } from "@/providers/theme-provider";
import { TOAST_Z_INDEX } from "@/components/ui/overlay-manager";
import {
  createToastTimer, pauseToastTimer, progressRatio, remainingMs, resumeToastTimer, shouldRenderToastProgress,
  type ToastTimer,
} from "@/lib/toast-progress";

type ToastTone = "success" | "error" | "info" | "warning";
interface Toast {
  id: string;
  tone: ToastTone;
  title: string;
  description?: string;
  /** Authoritative dismissal clock. The bar and the timeout both read this. */
  timer: ToastTimer;
}
interface ToastApi {
  toast(t: Omit<Toast, "id" | "timer"> & { duration?: number }): void;
  success(title: string, description?: string): void;
  error(title: string, description?: string): void;
  info(title: string, description?: string): void;
  warning(title: string, description?: string): void;
  dismiss(id: string): void;
}

const ToastContext = createContext<ToastApi | null>(null);

const ICONS: Record<ToastTone, typeof CheckCircle2> = { success: CheckCircle2, error: XCircle, info: Info, warning: AlertTriangle };
const CHIP: Record<ToastTone, string> = {
  success: "bg-success/12 text-success",
  error: "bg-danger/12 text-danger",
  info: "bg-accent/12 text-accent",
  warning: "bg-warning/12 text-warning",
};
/** The indicator follows the dashboard semantic palette, with success on accent. */
const BAR: Record<ToastTone, string> = { success: "bg-success", error: "bg-danger", info: "bg-accent", warning: "bg-warning" };
const DEFAULT_DURATION = 4200;
const ERROR_DURATION = 6500;
const MAX_VISIBLE = 4;

/**
 * Layout-aware placement for the toast stack. Same architecture as the
 * back-to-top control: the docked sidebar width is read from the `--sidebar-w`
 * custom property (set by the AppShell from live layout state), so the stack
 * clears the sidebar on the dock side for both left and right orientations,
 * and on small screens it sits below the top bar — never over the mobile nav.
 */
function containerClasses(orientation: "left" | "right"): string {
  return cn(
    "pointer-events-none fixed flex flex-col gap-2.5",
    "inset-x-4 top-16 items-center",
    orientation === "right"
      ? "sm:inset-x-auto sm:bottom-5 sm:top-auto sm:items-end sm:right-[calc(var(--sidebar-w,272px)+1.25rem)]"
      : "sm:inset-x-auto sm:bottom-5 sm:top-auto sm:items-end sm:right-5",
  );
}

/**
 * One toast. The progress ratio lives in local state so the 60 fps repaint is
 * scoped to the 2px bar instead of re-rendering the whole dashboard subtree on
 * every animation frame.
 */
function ToastCard({
  toast,
  showProgress,
  onDismiss,
  onPause,
  onResume,
}: {
  toast: Toast;
  showProgress: boolean;
  onDismiss(id: string): void;
  onPause(id: string): void;
  onResume(id: string): void;
}) {
  const [liveRatio, setLiveRatio] = useState(1);
  const frame = useRef<number | null>(null);
  const paused = toast.timer.pausedAt !== null;
  // While paused the ratio is derived from the frozen clock, so no state update
  // (and no animation frame) is needed. `now` is unused in that branch.
  const ratio = paused ? progressRatio(toast.timer, 0) : liveRatio;

  useEffect(() => {
    if (!showProgress || paused) return;
    let active = true;
    const loop = () => {
      if (!active) return;
      setLiveRatio(progressRatio(toast.timer, Date.now()));
      frame.current = requestAnimationFrame(loop);
    };
    frame.current = requestAnimationFrame(loop);
    return () => {
      active = false;
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [toast.timer, paused, showProgress]);

  const Icon = ICONS[toast.tone];
  return (
    <div
      role="status"
      data-toast-id={toast.id}
      data-toast-tone={toast.tone}
      data-toast-paused={paused ? "true" : "false"}
      className="toast-card animate-toast-in pointer-events-auto relative w-full max-w-sm overflow-hidden rounded-2xl border border-border-strong bg-surface/95 shadow-pop backdrop-blur-xl motion-reduce:animate-none sm:w-[380px]"
      onMouseEnter={() => onPause(toast.id)}
      onMouseLeave={() => onResume(toast.id)}
      onFocus={() => onPause(toast.id)}
      onBlur={() => onResume(toast.id)}
    >
      <div className="flex items-start gap-3 py-3.5 pl-4 pr-2.5">
        <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-lg", CHIP[toast.tone])}>
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1 pt-0.5">
          <p className="truncate text-sm font-semibold leading-5 text-fg">{toast.title}</p>
          {toast.description && <p className="mt-1 text-[13px] leading-5 text-muted">{toast.description}</p>}
        </div>
        <button
          type="button"
          onClick={() => onDismiss(toast.id)}
          aria-label="Dismiss notification"
          className="rounded-lg p-1.5 text-subtle transition hover:bg-surface-3 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {/*
        Auto-dismiss indicator. Absolutely positioned so it adds no layout
        dimension and cannot resize the card; the rounded parent clips it to the
        container radius. The value is derived from the same timer that removes
        the toast, so it stays truthful at any duration.
      */}
      {showProgress && (
        <span
          aria-hidden="true"
          data-toast-progress=""
          data-toast-progress-value={ratio.toFixed(3)}
          className={cn("pointer-events-none absolute inset-x-0 bottom-0 h-0.5 origin-left", BAR[toast.tone])}
          style={{ transform: `scaleX(${ratio})` }}
        />
      )}
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const { appearance } = useTheme();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const showProgress = shouldRenderToastProgress(appearance);

  const clearTimer = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const dismiss = useCallback((id: string) => {
    setToasts((t) => t.filter((x) => x.id !== id));
    clearTimer(id);
  }, [clearTimer]);

  const toast = useCallback((t: Omit<Toast, "id" | "timer"> & { duration?: number }) => {
    const id = uid("toast");
    const duration = t.duration ?? (t.tone === "error" ? ERROR_DURATION : DEFAULT_DURATION);
    setToasts((prev) => [...prev.slice(-(MAX_VISIBLE - 1)), { ...t, id, timer: createToastTimer(duration, Date.now()) }]);
  }, []);

  /**
   * Single owner of the dismissal timeouts. A toast is armed when it appears and
   * re-armed when the pointer leaves it; pausing clears the timeout and freezes
   * the clock, so the JS timer and the progress bar always agree.
   */
  useEffect(() => {
    const live = new Set(toasts.map((t) => t.id));
    for (const id of [...timers.current.keys()]) if (!live.has(id)) clearTimer(id);
    for (const t of toasts) {
      if (t.timer.pausedAt !== null) continue;
      if (timers.current.has(t.id)) continue;
      timers.current.set(t.id, setTimeout(() => dismiss(t.id), remainingMs(t.timer, Date.now())));
    }
  }, [toasts, dismiss, clearTimer]);

  const pause = useCallback((id: string) => {
    clearTimer(id);
    setToasts((prev) => prev.map((toast) => (toast.id === id ? { ...toast, timer: pauseToastTimer(toast.timer, Date.now()) } : toast)));
  }, [clearTimer]);

  const resume = useCallback((id: string) => {
    setToasts((prev) => prev.map((toast) => (toast.id === id ? { ...toast, timer: resumeToastTimer(toast.timer, Date.now()) } : toast)));
  }, []);

  useEffect(() => {
    const map = timers.current;
    return () => { map.forEach((timer) => clearTimeout(timer)); map.clear(); };
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      toast,
      dismiss,
      success: (title, description) => toast({ tone: "success", title, description }),
      error: (title, description) => toast({ tone: "error", title, description }),
      info: (title, description) => toast({ tone: "info", title, description }),
      warning: (title, description) => toast({ tone: "warning", title, description }),
    }),
    [toast, dismiss],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        data-toast-viewport=""
        style={{ zIndex: TOAST_Z_INDEX }}
        className={containerClasses(appearance.sidebarOrientation)}
      >
        {toasts.map((t) => (
          <ToastCard
            key={t.id}
            toast={t}
            showProgress={showProgress}
            onDismiss={dismiss}
            onPause={pause}
            onResume={resume}
          />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}

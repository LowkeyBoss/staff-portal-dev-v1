"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { cn, uid } from "@/lib/utils";
import { useTheme } from "@/providers/theme-provider";

type ToastTone = "success" | "error" | "info" | "warning";
interface Toast {
  id: string;
  tone: ToastTone;
  title: string;
  description?: string;
  duration: number;
  /** Epoch ms when the toast auto-dismisses (used to pause/resume on hover). */
  endAt: number;
}
interface ToastApi {
  toast(t: Omit<Toast, "id" | "endAt" | "duration"> & { duration?: number }): void;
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
const BAR: Record<ToastTone, string> = { success: "bg-success", error: "bg-danger", info: "bg-accent", warning: "bg-warning" };
const DEFAULT_DURATION = 4200;
const ERROR_DURATION = 6500;
const MAX_VISIBLE = 4;
/** Minimum time left when the pointer re-enters, so a paused toast can't vanish instantly. */
const MIN_RESUME = 400;

/**
 * Layout-aware placement for the toast stack. Same architecture as the
 * back-to-top control: the docked sidebar width is read from the `--sidebar-w`
 * custom property (set by the AppShell from live layout state), so the stack
 * clears the sidebar on the dock side for both left and right orientations,
 * and on small screens it sits below the top bar — never over the mobile nav.
 */
function containerClasses(orientation: "left" | "right"): string {
  return cn(
    "pointer-events-none fixed z-[100] flex flex-col gap-2.5",
    "inset-x-4 top-16 items-center",
    orientation === "right"
      ? "sm:inset-x-auto sm:bottom-5 sm:top-auto sm:items-end sm:right-[calc(var(--sidebar-w,272px)+1.25rem)]"
      : "sm:inset-x-auto sm:bottom-5 sm:top-auto sm:items-end sm:right-5",
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const { appearance } = useTheme();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; remaining: number }>());
  const toastsRef = useRef<Toast[]>([]);
  // Mirror the latest toasts for the hover handlers without touching refs in render.
  useEffect(() => {
    toastsRef.current = toasts;
  }, [toasts]);

  const dismiss = useCallback((id: string) => {
    setToasts((t) => t.filter((x) => x.id !== id));
    const entry = timers.current.get(id);
    if (entry) clearTimeout(entry.timer);
    timers.current.delete(id);
  }, []);

  const schedule = useCallback(
    (id: string, duration: number) => {
      const existing = timers.current.get(id);
      if (existing) clearTimeout(existing.timer);
      timers.current.set(id, { timer: setTimeout(() => dismiss(id), duration), remaining: duration });
    },
    [dismiss],
  );

  const toast = useCallback(
    (t: Omit<Toast, "id" | "endAt" | "duration"> & { duration?: number }) => {
      const id = uid("toast");
      const duration = t.duration ?? (t.tone === "error" ? ERROR_DURATION : DEFAULT_DURATION);
      setToasts((prev) => [...prev.slice(-(MAX_VISIBLE - 1)), { ...t, id, duration, endAt: Date.now() + duration }]);
      schedule(id, duration);
    },
    [schedule],
  );

  // Hovering a card pauses both the auto-dismiss timer and the progress bar
  // (CSS pauses the animation, JS pauses the clock — they stay in step).
  const pause = useCallback((id: string) => {
    const entry = timers.current.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    const t = toastsRef.current.find((x) => x.id === id);
    if (t) entry.remaining = Math.max(MIN_RESUME, t.endAt - Date.now());
  }, []);

  const resume = useCallback(
    (id: string) => {
      const entry = timers.current.get(id);
      if (!entry) return;
      const t = toastsRef.current.find((x) => x.id === id);
      const remaining = t ? Math.max(MIN_RESUME, t.endAt - Date.now()) : entry.remaining;
      entry.timer = setTimeout(() => dismiss(id), remaining);
      entry.remaining = remaining;
    },
    [dismiss],
  );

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
      <div aria-live="polite" aria-atomic="false" className={containerClasses(appearance.sidebarOrientation)}>
        {toasts.map((t) => {
          const Icon = ICONS[t.tone];
          return (
            <div
              key={t.id}
              role="status"
              className="toast-card animate-toast-in pointer-events-auto relative w-full max-w-sm overflow-hidden rounded-2xl border border-border-strong bg-surface/95 shadow-pop backdrop-blur-xl motion-reduce:animate-none sm:w-[380px]"
              onMouseEnter={() => pause(t.id)}
              onMouseLeave={() => resume(t.id)}
            >
              <div className="flex items-start gap-3 py-3.5 pl-4 pr-2.5">
                <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-lg", CHIP[t.tone])}>
                  <Icon className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <p className="truncate text-sm font-semibold leading-5 text-fg">{t.title}</p>
                  {t.description && <p className="mt-1 text-[13px] leading-5 text-muted">{t.description}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(t.id)}
                  aria-label="Dismiss notification"
                  className="rounded-lg p-1.5 text-subtle transition hover:bg-surface-3 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <span aria-hidden className={cn("toast-progress absolute inset-x-0 bottom-0 h-0.5", BAR[t.tone])} style={{ animationDuration: `${t.duration}ms` }} />
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}

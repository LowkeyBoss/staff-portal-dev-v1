import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { AlertTriangle, Loader2, RefreshCw, SearchX } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Card } from "./card";

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} aria-hidden />;
}

export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn("space-y-2", className)} aria-hidden>
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className={cn("h-3.5", i === lines - 1 ? "w-2/3" : "w-full")} />
      ))}
    </div>
  );
}

export function SkeletonCard({ className, lines = 3 }: { className?: string; lines?: number }) {
  return (
    <Card className={className} aria-busy>
      <div className="flex items-center gap-3">
        <Skeleton className="h-10 w-10 rounded-xl" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-3 w-1/3" />
        </div>
      </div>
      <SkeletonText lines={lines} className="mt-5" />
    </Card>
  );
}

export function SkeletonGrid({ count = 6, className, lines }: { count?: number; className?: string; lines?: number }) {
  return (
    <div className={cn("grid gap-4 sm:grid-cols-2 xl:grid-cols-3", className)} role="status" aria-label="Loading">
      {Array.from({ length: count }).map((_, i) => (
        <SkeletonCard key={i} lines={lines} />
      ))}
    </div>
  );
}

export function SkeletonList({ rows = 5, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("space-y-3", className)} role="status" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3.5">
          <Skeleton className="h-9 w-9 rounded-xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-3/5" />
            <Skeleton className="h-3 w-2/5" />
          </div>
          <Skeleton className="h-6 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function SkeletonStats({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4" role="status" aria-label="Loading">
      {Array.from({ length: count }).map((_, i) => (
        <Card key={i} padding="sm" className="p-4 sm:p-5">
          <div className="flex justify-between">
            <div className="flex-1 space-y-3">
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className="h-7 w-1/3" />
            </div>
            <Skeleton className="h-10 w-10 rounded-xl" />
          </div>
        </Card>
      ))}
    </div>
  );
}

export function EmptyState({ icon: Icon = SearchX, emoji, title, description, action, className, compact }: { icon?: LucideIcon; emoji?: string; title: ReactNode; description?: ReactNode; action?: ReactNode; className?: string; compact?: boolean }) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-strong bg-surface/50 text-center", compact ? "px-4 py-8" : "px-6 py-14", className)}>
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-accent/15 to-accent-2/15 text-accent">
        {emoji ? <span className="text-2xl" aria-hidden>{emoji}</span> : <Icon className="h-6 w-6" />}
      </span>
      <h3 className="mt-4 text-base font-semibold text-fg">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ title = "Something went wrong.", description = "We couldn't load this information right now.", onRetry, compact = false, className }: { title?: ReactNode; description?: ReactNode; onRetry?(): void; compact?: boolean; className?: string }) {
  return (
    <div role="alert" className={cn(
      "flex flex-col items-center justify-center rounded-2xl border border-danger/25 bg-danger/5 text-center",
      compact ? "px-4 py-5 sm:px-6" : "px-6 py-12",
      className,
    )}>
      <span className={cn("grid place-items-center rounded-2xl bg-danger/12 text-danger", compact ? "h-9 w-9" : "h-14 w-14")}>
        <AlertTriangle className={compact ? "h-5 w-5" : "h-6 w-6"} aria-hidden />
      </span>
      <h3 className={cn("font-semibold text-fg", compact ? "mt-2.5 text-sm" : "mt-4 text-base")}>{title}</h3>
      <p className={cn("max-w-sm text-muted", compact ? "mt-1 text-[13px]" : "mt-1.5 text-sm")}>{description}</p>
      {onRetry && (
        <Button variant="secondary" size={compact ? "sm" : "md"} className={compact ? "mt-3" : "mt-5"} leftIcon={<RefreshCw className="h-4 w-4" />} onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function Spinner({ className, label = "Loading" }: { className?: string; label?: string }) {
  return (
    <span role="status" aria-label={label} className={cn("inline-flex items-center justify-center text-accent", className)}>
      <Loader2 className="h-5 w-5 animate-spin" />
    </span>
  );
}

export function DemoBanner({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2 rounded-xl border border-accent/25 bg-accent/8 px-3 py-2 text-xs text-muted", className)}>
      <span className="h-1.5 w-1.5 animate-pulse-soft rounded-full bg-accent" aria-hidden />
      <span><span className="font-semibold text-accent">Demo environment</span>. You are viewing realistic sample data; nothing here affects the live server.</span>
    </div>
  );
}

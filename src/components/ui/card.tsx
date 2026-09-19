import type { HTMLAttributes, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  hover?: boolean;
  glass?: boolean;
  padding?: "none" | "sm" | "md" | "lg";
}
const PAD = { none: "", sm: "p-4", md: "p-5 sm:p-6", lg: "p-6 sm:p-8" };

export function Card({ className, hover, glass, padding = "md", children, ...rest }: CardProps) {
  return (
    <div className={cn("rounded-2xl border border-border shadow-card", glass ? "glass" : "bg-surface", hover && "card-hover", PAD[padding], className)} {...rest}>
      {children}
    </div>
  );
}

export function CardHeader({ title, description, action, icon: Icon, className }: { title: ReactNode; description?: ReactNode; action?: ReactNode; icon?: LucideIcon; className?: string }) {
  return (
    <div className={cn("mb-4 flex items-start justify-between gap-3", className)}>
      <div className="flex min-w-0 items-start gap-3">
        {Icon && (
          <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
            <Icon className="h-4.5 w-4.5" />
          </span>
        )}
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-fg sm:text-[17px]">{title}</h2>
          {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function PageHeader({ eyebrow, title, description, actions, className, children }: { eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string; children?: ReactNode }) {
  return (
    <header className={cn("mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="min-w-0">
        {eyebrow && <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-accent">{eyebrow}</p>}
        <h1 className="text-2xl font-semibold tracking-tight text-fg sm:text-3xl">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm text-muted sm:text-[15px]">{description}</p>}
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

const TONE_BG: Record<string, string> = {
  accent: "from-violet-500/20 to-fuchsia-500/20 text-accent",
  success: "from-emerald-500/20 to-teal-500/20 text-emerald-500",
  info: "from-sky-500/20 to-blue-500/20 text-sky-500",
  warning: "from-amber-500/20 to-orange-500/20 text-amber-500",
  pink: "from-pink-500/20 to-rose-500/20 text-pink-500",
  cyan: "from-cyan-500/20 to-teal-500/20 text-cyan-500",
};

export function StatCard({ label, value, icon: Icon, hint, delta, tone = "accent", className }: { label: string; value: ReactNode; icon: LucideIcon; hint?: ReactNode; delta?: { value: number; label?: string }; tone?: keyof typeof TONE_BG; className?: string }) {
  const positive = (delta?.value ?? 0) >= 0;
  return (
    <Card hover padding="sm" className={cn("relative overflow-hidden p-4 sm:p-5", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-medium text-muted">{label}</p>
          <p className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-fg sm:text-[28px]">{value}</p>
        </div>
        <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br", TONE_BG[tone])}>
          <Icon className="h-5 w-5" />
        </span>
      </div>
      {(hint || delta) && (
        <div className="mt-3 flex items-center gap-2 text-xs">
          {delta && (
            <span className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium", positive ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-red-500/10 text-red-600 dark:text-red-400")}>
              {positive ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
              {positive ? "+" : ""}{delta.value}{delta.label ?? ""}
            </span>
          )}
          {hint && <span className="truncate text-muted">{hint}</span>}
        </div>
      )}
    </Card>
  );
}

export function SectionTitle({ children, className, action }: { children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <div className={cn("mb-3 flex items-center justify-between gap-3", className)}>
      <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-subtle">{children}</h3>
      {action}
    </div>
  );
}

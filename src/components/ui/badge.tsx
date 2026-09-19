import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger" | "info" | "pink" | "violet";

const TONES: Record<BadgeTone, string> = {
  neutral: "bg-surface-3 text-muted ring-border-strong",
  accent: "bg-accent/12 text-accent ring-accent/25",
  success: "bg-emerald-500/12 text-emerald-700 ring-emerald-500/25 dark:text-emerald-300",
  warning: "bg-amber-500/12 text-amber-700 ring-amber-500/25 dark:text-amber-300",
  danger: "bg-red-500/12 text-red-700 ring-red-500/25 dark:text-red-300",
  info: "bg-sky-500/12 text-sky-700 ring-sky-500/25 dark:text-sky-300",
  pink: "bg-pink-500/12 text-pink-700 ring-pink-500/25 dark:text-pink-300",
  violet: "bg-violet-500/12 text-violet-700 ring-violet-500/25 dark:text-violet-300",
};

interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  /** Override tone with arbitrary soft classes (e.g. from meta maps). */
  soft?: string;
  size?: "sm" | "md";
  dot?: string;
  children: ReactNode;
}

export function Badge({ tone = "neutral", soft, size = "md", dot, className, children, ...rest }: BadgeProps) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-medium ring-1 ring-inset", size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs", soft ?? TONES[tone], className)} {...rest}>
      {dot && <span className={cn("h-1.5 w-1.5 rounded-full", dot)} aria-hidden />}
      {children}
    </span>
  );
}

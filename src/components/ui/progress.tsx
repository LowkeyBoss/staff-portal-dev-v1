"use client";

import { useEffect, useState, type ReactNode } from "react";
import { cn, clamp } from "@/lib/utils";

const TONES: Record<string, string> = {
  brand: "bg-brand",
  accent: "bg-accent",
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  danger: "bg-red-500",
  info: "bg-sky-500",
};

export function ProgressBar({ value, max = 100, tone = "brand", size = "md", label, showValue, className, barClassName }: { value: number; max?: number; tone?: keyof typeof TONES; size?: "xs" | "sm" | "md" | "lg"; label?: ReactNode; showValue?: boolean; className?: string; barClassName?: string }) {
  const pct = clamp((value / max) * 100, 0, 100);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const t = requestAnimationFrame(() => setWidth(pct));
    return () => cancelAnimationFrame(t);
  }, [pct]);
  const h = { xs: "h-1", sm: "h-1.5", md: "h-2", lg: "h-3" }[size];
  return (
    <div className={className}>
      {(label || showValue) && (
        <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
          <span className="font-medium text-muted">{label}</span>
          {showValue && <span className="font-semibold tabular-nums text-fg">{Math.round(pct)}%</span>}
        </div>
      )}
      <div role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={max} className={cn("w-full overflow-hidden rounded-full bg-surface-3", h)}>
        <div className={cn("h-full rounded-full transition-[width] duration-700 ease-out", barClassName ?? TONES[tone])} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

export function RadialProgress({ value, max = 100, size = 72, stroke = 7, color = "var(--accent)", trackColor, children, className, label }: { value: number; max?: number; size?: number; stroke?: number; color?: string; trackColor?: string; children?: ReactNode; className?: string; label?: string }) {
  const pct = clamp(value / max, 0, 1);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const t = requestAnimationFrame(() => setProgress(pct));
    return () => cancelAnimationFrame(t);
  }, [pct]);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className={cn("relative inline-grid place-items-center", className)} style={{ width: size, height: size }} role="img" aria-label={label ?? `${Math.round(pct * 100)}%`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={trackColor ?? "var(--surface-3)"} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - progress)} className="transition-[stroke-dashoffset] duration-1000 ease-out" />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  );
}

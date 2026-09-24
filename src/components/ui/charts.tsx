"use client";

import { useId, useState } from "react";
import { cn } from "@/lib/utils";
import { useMeasure } from "@/hooks/use-misc";

/* ------------------------------------------------------------------ */
/*  Line / area chart                                                  */
/* ------------------------------------------------------------------ */
export function LineChart({ data, labels, height = 180, min, max, color = "var(--accent)", className, formatValue = (v: number) => String(v), showArea = true }: { data: number[]; labels?: string[]; height?: number; min?: number; max?: number; color?: string; className?: string; formatValue?(v: number): string; showArea?: boolean }) {
  const [ref, { width }] = useMeasure<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const gradId = useId();
  const pad = { top: 14, right: 12, bottom: labels ? 26 : 12, left: 12 };
  const w = Math.max(width, 10);
  const lo = min ?? Math.min(...data) - (Math.max(...data) - Math.min(...data) || 1) * 0.25;
  const hi = max ?? Math.max(...data) + (Math.max(...data) - Math.min(...data) || 1) * 0.25;
  const x = (i: number) => pad.left + (data.length > 1 ? (i / (data.length - 1)) * (w - pad.left - pad.right) : (w - pad.left - pad.right) / 2);
  const y = (v: number) => pad.top + (1 - (v - lo) / (hi - lo || 1)) * (height - pad.top - pad.bottom);
  const points = data.map((v, i) => [x(i), y(v)] as const);
  const path = points.map(([px, py], i) => `${i === 0 ? "M" : "L"}${px.toFixed(1)},${py.toFixed(1)}`).join(" ");
  const area = points.length ? `${path} L${points[points.length - 1]![0].toFixed(1)},${height - pad.bottom} L${points[0]![0].toFixed(1)},${height - pad.bottom} Z` : "";

  const onMove = (e: React.MouseEvent<SVGSVGElement> | React.TouchEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clientX = "touches" in e ? (e.touches[0]?.clientX ?? 0) : e.clientX;
    const px = clientX - rect.left;
    let best = 0;
    points.forEach(([ptx], i) => {
      if (Math.abs(ptx - px) < Math.abs(points[best]![0] - px)) best = i;
    });
    setHover(best);
  };

  return (
    <div ref={ref} className={cn("relative w-full", className)} style={{ height }}>
      {width > 0 && (
        <svg width={w} height={height} className="overflow-visible" onMouseMove={onMove} onTouchStart={onMove} onTouchMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label={`Line chart with ${data.length} points`}>
          <defs>
            <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75].map((t) => (
            <line key={t} x1={pad.left} x2={w - pad.right} y1={pad.top + t * (height - pad.top - pad.bottom)} y2={pad.top + t * (height - pad.top - pad.bottom)} stroke="var(--border)" strokeDasharray="3 4" />
          ))}
          {showArea && <path d={area} fill={`url(#${gradId})`} className="animate-fade-in" />}
          <path d={path} fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" pathLength={1} className="chart-line" />
          {points.map(([px, py], i) => (
            <g key={i}>
              <circle cx={px} cy={py} r={hover === i ? 6 : 3.5} fill="var(--surface)" stroke={color} strokeWidth={2} className="transition-all" />
              {labels && (
                <text x={px} y={height - 6} textAnchor={i === 0 ? "start" : i === data.length - 1 ? "end" : "middle"} className="fill-[var(--text-subtle)] text-[11px]">
                  {labels[i]}
                </text>
              )}
            </g>
          ))}
        </svg>
      )}
      {hover !== null && points[hover] && (
        <div className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg border border-border-strong bg-surface px-2.5 py-1.5 text-xs shadow-pop" style={{ left: points[hover][0], top: points[hover][1] - 10 }}>
          <span className="font-semibold text-fg">{formatValue(data[hover]!)}</span>
          {labels?.[hover] && <span className="ml-1.5 text-muted">{labels[hover]}</span>}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Bar chart                                                          */
/* ------------------------------------------------------------------ */
export interface BarDatum {
  label: string;
  value: number;
  color?: string;
}
export function BarChart({ data, height = 180, className, formatValue = (v: number) => String(v), horizontal }: { data: BarDatum[]; height?: number; className?: string; formatValue?(v: number): string; horizontal?: boolean }) {
  const max = Math.max(...data.map((d) => d.value), 1);
  if (horizontal) {
    return (
      <div className={cn("space-y-3", className)} role="img" aria-label="Bar chart">
        {data.map((d) => (
          <div key={d.label}>
            <div className="mb-1 flex items-center justify-between gap-3 text-xs">
              <span className="truncate font-medium text-fg">{d.label}</span>
              <span className="tabular-nums text-muted">{formatValue(d.value)}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-surface-3">
              <div className="h-full rounded-full animate-grow-x" style={{ width: `${(d.value / max) * 100}%`, background: d.color ?? "linear-gradient(90deg,var(--brand-from),var(--brand-to))" }} />
            </div>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className={cn("flex w-full items-end gap-2 sm:gap-3", className)} style={{ height }} role="img" aria-label="Bar chart">
      {data.map((d) => (
        <div key={d.label} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2">
          <span className="text-[11px] font-semibold tabular-nums text-muted opacity-0 transition group-hover:opacity-100">{formatValue(d.value)}</span>
          <div className="relative w-full max-w-[44px] flex-1">
            <div className="absolute inset-x-0 bottom-0 origin-bottom rounded-t-lg animate-grow transition-[filter] group-hover:brightness-110" style={{ height: `${(d.value / max) * 100}%`, background: d.color ?? "linear-gradient(180deg,var(--brand-from),var(--brand-to))" }} title={`${d.label}: ${formatValue(d.value)}`} />
          </div>
          <span className="w-full truncate text-center text-[11px] text-subtle">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Radar chart (evaluation categories)                                */
/* ------------------------------------------------------------------ */
export function RadarChart({ data, size = 220, max = 10, color = "var(--accent)", className }: { data: Array<{ label: string; value: number }>; size?: number; max?: number; color?: string; className?: string }) {
  const c = size / 2;
  const r = size / 2 - 34;
  const n = data.length;
  const angle = (i: number) => (Math.PI * 2 * i) / n - Math.PI / 2;
  const pt = (i: number, v: number) => [c + Math.cos(angle(i)) * r * (v / max), c + Math.sin(angle(i)) * r * (v / max)] as const;
  const poly = (v: number) => data.map((_, i) => pt(i, v).join(",")).join(" ");
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={cn("mx-auto max-w-full", className)} role="img" aria-label="Radar chart of evaluation scores">
      {[0.25, 0.5, 0.75, 1].map((t) => (
        <polygon key={t} points={poly(max * t)} fill="none" stroke="var(--border-strong)" strokeWidth={1} />
      ))}
      {data.map((_, i) => (
        <line key={i} x1={c} y1={c} x2={pt(i, max)[0]} y2={pt(i, max)[1]} stroke="var(--border)" />
      ))}
      <polygon points={data.map((d, i) => pt(i, d.value).join(",")).join(" ")} fill={color} fillOpacity={0.22} stroke={color} strokeWidth={2} strokeLinejoin="round" className="animate-scale-in" />
      {data.map((d, i) => {
        const [px, py] = pt(i, d.value);
        const [lx, ly] = pt(i, max * 1.22);
        return (
          <g key={d.label}>
            <circle cx={px} cy={py} r={3.5} fill={color} />
            <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle" className="fill-[var(--text-muted)] text-[11px] font-medium">
              {d.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Donut chart                                                        */
/* ------------------------------------------------------------------ */
export function DonutChart({ data, size = 160, stroke = 18, className, centerLabel, centerValue }: { data: Array<{ label: string; value: number; color: string }>; size?: number; stroke?: number; className?: string; centerLabel?: string; centerValue?: string }) {
  const total = data.reduce((n, d) => n + d.value, 0) || 1;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  return (
    <div className={cn("flex flex-wrap items-center gap-6", className)}>
      <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label="Donut chart">
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={stroke} />
          {data.map((d, index) => {
            const len = (d.value / total) * circ;
            const preceding = data.slice(0, index).reduce((sum, item) => sum + item.value / total * circ, 0);
            return <circle key={d.label} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={d.color} strokeWidth={stroke} strokeDasharray={`${len} ${circ - len}`} strokeDashoffset={-preceding} className="transition-all duration-700" />;
          })}
        </svg>
        <div className="absolute inset-0 grid place-items-center text-center">
          <div>
            <p className="font-display text-2xl font-semibold text-fg">{centerValue}</p>
            {centerLabel && <p className="text-[11px] text-muted">{centerLabel}</p>}
          </div>
        </div>
      </div>
      <ul className="min-w-0 flex-1 space-y-1.5 text-sm">
        {data.map((d) => (
          <li key={d.label} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2 text-muted">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: d.color }} />
              <span className="truncate">{d.label}</span>
            </span>
            <span className="font-medium tabular-nums text-fg">{d.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

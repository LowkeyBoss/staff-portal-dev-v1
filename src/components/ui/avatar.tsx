"use client";

import { useState } from "react";
import type { Role, StaffStatus } from "@/lib/types";
import { ROLE_META, STATUS_META } from "@/lib/permissions";
import { cn, gradientFor, initials } from "@/lib/utils";
import { useAvatarShape } from "@/providers/theme-provider";

type Size = "xs" | "sm" | "md" | "lg" | "xl" | "2xl";
export type AvatarShape = "circle" | "rounded" | "squircle" | "square" | "hex";

const SIZES: Record<Size, string> = {
  xs: "h-6 w-6 text-[10px]",
  sm: "h-8 w-8 text-xs",
  md: "h-10 w-10 text-sm",
  lg: "h-14 w-14 text-lg",
  xl: "h-20 w-20 text-2xl",
  "2xl": "h-28 w-28 text-3xl",
};
const RADIUS: Record<AvatarShape, Record<Size, string>> = {
  circle: { xs: "rounded-full", sm: "rounded-full", md: "rounded-full", lg: "rounded-full", xl: "rounded-full", "2xl": "rounded-full" },
  rounded: { xs: "rounded-lg", sm: "rounded-xl", md: "rounded-xl", lg: "rounded-2xl", xl: "rounded-[1.25rem]", "2xl": "rounded-[1.5rem]" },
  squircle: { xs: "rounded-[35%]", sm: "rounded-[35%]", md: "rounded-[35%]", lg: "rounded-[32%]", xl: "rounded-[30%]", "2xl": "rounded-[30%]" },
  square: { xs: "rounded-none", sm: "rounded-none", md: "rounded-none", lg: "rounded-none", xl: "rounded-none", "2xl": "rounded-none" },
  hex: { xs: "rounded-lg", sm: "rounded-xl", md: "rounded-xl", lg: "rounded-2xl", xl: "rounded-[1.25rem]", "2xl": "rounded-[1.5rem]" },
};
const DOT: Record<Size, string> = {
  xs: "h-2 w-2 -right-0.5 -bottom-0.5 ring-1",
  sm: "h-2.5 w-2.5 -right-0.5 -bottom-0.5 ring-2",
  md: "h-3 w-3 -right-0.5 -bottom-0.5 ring-2",
  lg: "h-3.5 w-3.5 right-0 bottom-0 ring-2",
  xl: "h-4 w-4 right-0.5 bottom-0.5 ring-[3px]",
  "2xl": "h-5 w-5 right-1 bottom-1 ring-[3px]",
};
const HEX_CLIP = "polygon(50% 0%, 93% 25%, 93% 75%, 50% 100%, 7% 75%, 7% 25%)";

export function Avatar({ name, src, size = "md", status, rank, className, ring, shape }: { name: string; src?: string | null; size?: Size; status?: StaffStatus; rank?: Role; className?: string; ring?: boolean; shape?: AvatarShape }) {
  const [failed, setFailed] = useState(false);
  const preferred = useAvatarShape();
  const finalShape: AvatarShape = shape ?? preferred;
  const showImage = !!src && !failed;
  const rankTheme = rank ? ROLE_META[rank] : null;
  const radius = RADIUS[finalShape][size];

  return (
    <span className={cn("relative inline-flex shrink-0", className)} style={rankTheme ? ({ "--rank": rankTheme.hex, "--rank-2": rankTheme.hex2 } as React.CSSProperties) : undefined}>
      <span
        className={cn("grid select-none place-items-center overflow-hidden font-semibold text-white", SIZES[size], radius, rankTheme ? "rank-gradient" : cn("bg-gradient-to-br", gradientFor(name)), ring && "ring-[3px] ring-bg")}
        style={finalShape === "hex" ? { clipPath: HEX_CLIP, borderRadius: 0 } : undefined}
        aria-hidden={showImage ? undefined : true}
      >
        {showImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={name} className="h-full w-full object-cover" loading="lazy" onError={() => setFailed(true)} />
        ) : (
          initials(name)
        )}
      </span>
      {status && <span className={cn("absolute rounded-full ring-surface", DOT[size])} style={{ background: STATUS_META[status].hex }} title={STATUS_META[status].label} aria-label={STATUS_META[status].label} />}
    </span>
  );
}

export function AvatarStack({ people, max = 4, size = "sm" }: { people: Array<{ name: string; avatar?: string | null; rank?: Role }>; max?: number; size?: Size }) {
  const shape: AvatarShape = useAvatarShape();
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  return (
    <span className="flex -space-x-2">
      {shown.map((p) => (
        <Avatar key={p.name} name={p.name} src={p.avatar} rank={p.rank} size={size} ring />
      ))}
      {rest > 0 && <span className={cn("grid place-items-center bg-surface-3 font-medium text-muted ring-2 ring-surface", SIZES[size], RADIUS[shape][size])}>+{rest}</span>}
    </span>
  );
}

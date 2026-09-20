"use client";

import type { ReactNode } from "react";
import { ICONS, ICON_OVERRIDES, type IconName } from "@/config/icons";
import { cn } from "@/lib/utils";

/**
 * Renders a registry icon, or a custom image (Discord CDN emoji / uploaded asset)
 * when one is configured for that icon name.
 */
export function MetaIcon({ name, src, className, size }: { name?: IconName | string; src?: string | null; className?: string; size?: number }) {
  const image = src ?? (name ? ICON_OVERRIDES[name as IconName] : null);
  if (image) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={image} alt="" aria-hidden className={cn("inline-block shrink-0 object-contain", className)} style={{ width: size ?? 16, height: size ?? 16 }} />;
  }
  const Component = name ? ICONS[name as IconName] : undefined;
  if (!Component) return null;
  return <Component className={className} style={size ? { width: size, height: size } : undefined} aria-hidden />;
}

/** Convenience for a rank/standing/status icon at a common size. */
export function Chip({ icon, src, className }: { icon: IconName; src?: string | null; className?: string }) {
  return <MetaIcon name={icon} src={src} className={cn("h-3.5 w-3.5", className)} />;
}

/**
 * Renders a leading icon beside a text label. The icon and text form a single
 * flex row, so the icon never ends up stacked above the text: on narrow layouts
 * the pair wraps as one unit, the label wraps internally, and the icon stays
 * centred against the label block (the icon never shrinks or detaches).
 * Registry icons render via MetaIcon; any other icon node can be passed via
 * `iconNode`.
 */
export function IconText({
  icon,
  src,
  iconNode,
  truncate = false,
  className,
  iconClassName,
  children,
}: {
  /** Registry icon name/shared icon-alias. Omit when passing `iconNode`. */
  icon?: IconName | string | null;
  /** Optional image override for registry icons. */
  src?: string | null;
  /** Rendered icon node (e.g. a Lucide icon) when not using the registry. */
  iconNode?: ReactNode;
  truncate?: boolean;
  className?: string;
  iconClassName?: string;
  children: ReactNode;
}) {
  return (
    <span className={cn("inline-flex min-w-0 max-w-full items-center gap-1.5", className)}>
      {iconNode ??
        (icon ? (
          <MetaIcon name={icon} src={src} className={cn("h-4 w-4 shrink-0 self-center", iconClassName)} />
        ) : null)}
      <span className={cn("min-w-0", truncate && "truncate")}>{children}</span>
    </span>
  );
}

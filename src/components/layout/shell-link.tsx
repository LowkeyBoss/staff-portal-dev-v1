"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useTheme } from "@/providers/theme-provider";

/**
 * Shell navigation link that honours the "Link preview" appearance setting.
 *
 * Browsers draw their own UI (status bar, tab previews) which the app cannot
 * control; this only governs what the *app* renders:
 * - Link preview ON  → real <a href> anchors, so hovering exposes the destination.
 * - Link preview OFF → button + client-side router push, so the app itself
 *   never advertises internal route destinations.
 *
 * Every shell navigation surface (sidebar, mobile nav, top bar, URL strip,
 * menu items) renders through this one component, so the setting is applied
 * centrally instead of per-page patches.
 */
export function ShellLink({
  href,
  children,
  className,
  title,
  role = "link",
  "aria-label": ariaLabel,
  "aria-current": ariaCurrent,
  onClick,
  id,
}: {
  href: string;
  children: ReactNode;
  className?: string;
  title?: string;
  /** ARIA role for both the anchor and button renderings (e.g. "menuitem" inside menus). */
  role?: "link" | "menuitem";
  "aria-label"?: string;
  "aria-current"?: React.AriaAttributes["aria-current"];
  onClick?: (e: React.MouseEvent) => void;
  id?: string;
}) {
  const { appearance } = useTheme();
  const router = useRouter();

  if (appearance.linkPreview) {
    return (
      <Link role={role} href={href} className={className} title={title} aria-label={ariaLabel} aria-current={ariaCurrent} onClick={onClick} id={id}>
        {children}
      </Link>
    );
  }

  return (
    <button
      type="button"
      role={role}
      data-shell-href={href}
      className={className}
      title={title}
      aria-label={ariaLabel}
      aria-current={ariaCurrent}
      id={id}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) router.push(href);
      }}
    >
      {children}
    </button>
  );
}

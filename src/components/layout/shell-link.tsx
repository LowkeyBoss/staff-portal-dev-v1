"use client";

import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Shell navigation always renders a real anchor through Next.js Link.
 * Native destination previews/status-bar UI belong to the browser and are not
 * controlled by the dashboard. Keeping `<a href>` semantics preserves open in
 * new tab, copy link, keyboard navigation, and assistive-technology behavior.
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
  /** ARIA role for links used inside menus. */
  role?: "link" | "menuitem";
  "aria-label"?: string;
  "aria-current"?: React.AriaAttributes["aria-current"];
  onClick?: (e: React.MouseEvent) => void;
  id?: string;
}) {
  return (
    <Link href={href} role={role} className={className} title={title} aria-label={ariaLabel} aria-current={ariaCurrent} onClick={onClick} id={id}>
      {children}
    </Link>
  );
}

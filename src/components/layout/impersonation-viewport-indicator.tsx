"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { IMPERSONATION_INDICATOR_Z_INDEX } from "@/components/ui/overlay-manager";

/**
 * Body-level, viewport-fixed frame for impersonation.
 *
 * It deliberately lives outside the clipped/transformed app frame and all
 * component stacking contexts. It has no layout box, focus target, or pointer
 * hit area; nested scrolling, navigation, the sidebar, and dialogs remain
 * unchanged. The z-index is reserved above every manager-controlled overlay.
 *
 * Normal mode: amber frame, read-only.
 * Master mode: red frame, full access — visually obvious without interfering with layout.
 */
export function ImpersonationViewportIndicator({ active, mode = "read_only" }: { active: boolean; mode?: "read_only" | "master" }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    // The portal target exists only in the browser; avoid server/client markup drift.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
  }, []);

  if (!mounted || !active || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="impersonation-viewport-indicator"
      style={{ zIndex: IMPERSONATION_INDICATOR_Z_INDEX }}
      aria-hidden="true"
      data-impersonation-viewport-indicator="true"
      data-impersonation-mode={mode}
      data-testid="impersonation-viewport-indicator"
    />,
    document.body,
  );
}

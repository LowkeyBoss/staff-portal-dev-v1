"use client";

import { useSyncExternalStore } from "react";
import type { AppearanceSettings } from "@/lib/types";

const QUERY = "(prefers-reduced-motion: reduce)";
const subscribe = (notify: () => void) => {
  const query = window.matchMedia(QUERY);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};
const getSnapshot = () => window.matchMedia(QUERY).matches;
const getServerSnapshot = () => false;

/** A system-level request always wins for *background media*; the per-account
 * toggle and effects level can only reduce motion further. */
export function useBackgroundMotionReduced(appearance: AppearanceSettings): boolean {
  const systemReduced = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return systemReduced || appearance.reduceMotion || appearance.effects !== "enabled";
}

"use client";

import { useEffect, useMemo, useState } from "react";
import type { StaffMember } from "@/lib/types";
import { staffService, subscribeToChanges } from "@/services";

let cache: Promise<StaffMember[]> | null = null;
const invalidate = () => {
  cache = null;
};
if (typeof window !== "undefined") subscribeToChanges(invalidate);

function load(): Promise<StaffMember[]> {
  cache ??= staffService.list().catch((e: unknown) => {
    cache = null;
    throw e;
  });
  return cache;
}

/** Shared, cached staff roster — used to resolve names/avatars for ids throughout the UI. */
export function useStaffDirectory() {
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => subscribeToChanges(() => setTick((t) => t + 1)), []);
  useEffect(() => {
    let alive = true;
    load().then((list) => {
      if (alive) {
        setStaff(list);
        setLoading(false);
      }
    }).catch(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [tick]);

  const byId = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);
  return { staff, byId, loading, get: (id: string | null | undefined) => (id ? byId.get(id) ?? null : null) };
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface AsyncState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
}

/**
 * Module-level cache shared by every `useAsync` call with a `key`.
 *
 * This is what makes dashboard navigation feel like a true SPA: returning to a page paints
 * the previous result immediately and revalidates in the background, so there is no skeleton
 * flash and no refetch storm when moving between routes.
 */
let generation = 0;
const cache = new Map<string, unknown>();
const inflight = new Map<string, Promise<unknown>>();

export function invalidateAsyncCache(prefix?: string): void {
  generation++;
  inflight.clear();
  if (!prefix) {
    cache.clear();
    return;
  }
  [...cache.keys()].filter((k) => k.startsWith(prefix)).forEach((k) => cache.delete(k));
}

export interface UseAsyncOptions {
  enabled?: boolean;
  /** Cache key — enables stale-while-revalidate across navigations. */
  key?: string;
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = [], options: UseAsyncOptions = {}) {
  const { enabled = true, key } = options;
  const cached = key && cache.has(key) ? (cache.get(key) as T) : null;

  const [state, setState] = useState<AsyncState<T>>({ data: cached, loading: enabled && cached === null, error: null });
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const requestId = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    const idRef = requestId;
    const id = ++idRef.current;
    const startedGeneration = generation;
    const warm = key && cache.has(key) ? (cache.get(key) as T) : null;

    // Paint cached data instantly, then revalidate quietly behind it.
    setState((s) => ({ data: warm ?? s.data, loading: warm === null, error: null }));

    const run = () => {
      const existing = key ? inflight.get(key) : undefined;
      const promise = existing ?? fnRef.current();
      if (key && !existing) inflight.set(key, promise as Promise<unknown>);
      return promise as Promise<T>;
    };

    run()
      .then((data) => {
        if (generation !== startedGeneration) return;
        if (key) {
          cache.set(key, data);
          inflight.delete(key);
        }
        if (id === requestId.current) setState({ data, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (generation !== startedGeneration) return;
        if (key) inflight.delete(key);
        if (id === requestId.current) setState((s) => ({ data: s.data, loading: false, error: err instanceof Error ? err.message : "Something went wrong." }));
      });
    return () => { idRef.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick, enabled, key]);

  const reload = useCallback(() => {
    if (key) {
      cache.delete(key);
      inflight.delete(key);
    }
    setTick((t) => t + 1);
  }, [key]);

  const setData = useCallback(
    (updater: T | ((prev: T | null) => T | null)) => {
      setState((s) => {
        const next = typeof updater === "function" ? (updater as (prev: T | null) => T | null)(s.data) : updater;
        if (key && next !== null) cache.set(key, next);
        return { ...s, data: next };
      });
    },
    [key],
  );

  return { ...state, reload, setData };
}

import "server-only";

/**
 * In-memory sliding-window rate limiter for authentication endpoints (Phase 2).
 *
 * Serverless caveat: state lives per function instance, so the effective budget on a
 * horizontally scaled deployment is per-instance. That still blunts credential-stuffing
 * bursts against a given instance and is the documented Phase 2 scope; a shared-store
 * limiter can replace it later without changing call sites.
 */

interface Bucket {
  hits: number[];
}

const buckets = new Map<string, Bucket>();
/** Safety valve so a hostile spread of keys cannot grow memory without bound. */
const MAX_TRACKED_KEYS = 10_000;

export interface RateLimitDecision {
  ok: boolean;
  /** Seconds until the oldest relevant hit leaves the window (0 when allowed). */
  retryAfterSeconds: number;
  remaining: number;
}

function prune(bucket: Bucket, windowStartMs: number): void {
  while (bucket.hits.length && bucket.hits[0]! <= windowStartMs) bucket.hits.shift();
}

/**
 * Records an attempt against `key` and reports whether it fits within
 * `limit` attempts per `windowMs`. Allowed calls consume one slot.
 */
export function consumeRateLimit(key: string, limit: number, windowMs: number, now = Date.now()): RateLimitDecision {
  const windowStart = now - windowMs;
  let bucket = buckets.get(key);

  if (bucket) {
    prune(bucket, windowStart);
  } else {
    if (buckets.size >= MAX_TRACKED_KEYS) {
      // Evict the oldest-inserted key; Map preserves insertion order.
      const oldest = buckets.keys().next().value;
      if (oldest !== undefined) buckets.delete(oldest);
    }
    bucket = { hits: [] };
    buckets.set(key, bucket);
  }

  if (bucket.hits.length >= limit) {
    const oldestInWindow = bucket.hits[0]!;
    return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((oldestInWindow + windowMs - now) / 1000)), remaining: 0 };
  }

  bucket.hits.push(now);
  return { ok: true, retryAfterSeconds: 0, remaining: limit - bucket.hits.length };
}

/** Checks without consuming (used to pre-screen before spending a slot). */
export function peekRateLimit(key: string, limit: number, windowMs: number, now = Date.now()): RateLimitDecision {
  const bucket = buckets.get(key);
  if (!bucket) return { ok: true, retryAfterSeconds: 0, remaining: limit };
  prune(bucket, now - windowMs);
  if (bucket.hits.length >= limit) {
    const oldestInWindow = bucket.hits[0]!;
    return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((oldestInWindow + windowMs - now) / 1000)), remaining: 0 };
  }
  return { ok: true, retryAfterSeconds: 0, remaining: limit - bucket.hits.length };
}

/** Test/maintenance helper — clears all tracked keys. */
export function resetRateLimits(): void {
  buckets.clear();
}

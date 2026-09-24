/**
 * Session-expiration warning state machine (pure, no clock reads).
 *
 * The dashboard shows ONE expiration dialog per session lifetime. Historically the
 * dialog was re-opened by a stale render: the renewal wrote a new expiry while the
 * countdown still held the *old* remaining-seconds value, so the guard saw
 * "remaining <= warning threshold" one more time and re-opened the popup that had
 * just been dismissed.
 *
 * The fix has two independent parts, both expressed here so they can be tested:
 *
 *  1. `shouldWarn` is a pure function of the current clock plus this memory. A
 *     successful renewal records the new expiry in `renewedExpiry`, so no
 *     intermediate value of the countdown can ever satisfy the predicate again.
 *  2. Callers pass a *matched* `(expiresAt, secondsRemaining)` pair — see the
 *     atomic `sessionClock` in the auth provider — so the two values can never
 *     describe different moments in time.
 *
 * Everything is expressed in "seconds remaining" rather than wall-clock time, so
 * the whole guard is a pure function of the session clock and can be evaluated
 * during render without impure reads.
 */

export interface SessionWarningConfig {
  /** Warn once the session has at most this many seconds left. */
  warnAtSeconds: number;
  /** How long a manual dismissal keeps the warning quiet. */
  snoozeSeconds: number;
  /** …unless the session is this close to ending, in which case warn anyway. */
  forceWarnAtSeconds: number;
}

export const DEFAULT_SESSION_WARNING_CONFIG: SessionWarningConfig = {
  warnAtSeconds: 5 * 60,
  snoozeSeconds: 60,
  forceWarnAtSeconds: 45,
};

export interface SessionWarningMemory {
  /** Expiry whose warning the user dismissed. `null` once renewed or signed out. */
  dismissedExpiry: string | null;
  /** Expiry produced by a successful renewal. Never warned about. */
  renewedExpiry: string | null;
  /**
   * After a dismissal the warning stays quiet until the countdown drops below
   * this many seconds (and always returns by `forceWarnAtSeconds`).
   */
  snoozeBelowSeconds: number | null;
}

export function createSessionWarningMemory(): SessionWarningMemory {
  return { dismissedExpiry: null, renewedExpiry: null, snoozeBelowSeconds: null };
}

export interface SessionWarningInput {
  /** Current expiry, ISO string. `null` when no session is active. */
  expiresAt: string | null;
  /** Seconds left, computed from that same expiry. `null` before the first tick. */
  secondsRemaining: number | null;
  memory: SessionWarningMemory;
  config?: SessionWarningConfig;
}

const expiryTime = (value: string | null | undefined): number => {
  if (!value) return Number.NaN;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : Number.NaN;
};

/** True when `expiresAt` is the same lifetime as (or older than) `recorded`. */
function coversLifetime(recorded: string | null | undefined, expiresAt: string): boolean {
  if (!recorded) return false;
  if (recorded === expiresAt) return true;
  const a = expiryTime(recorded);
  const b = expiryTime(expiresAt);
  // Monotonic: a lifetime recorded as renewed also covers any earlier expiry a
  // stale render might still be holding.
  return Number.isFinite(a) && Number.isFinite(b) && b <= a;
}

/**
 * True while the expiration dialog should be on screen.
 *
 * Idempotent: calling it repeatedly for the same lifetime returns the same
 * answer, which is what keeps the UI to a single popup instead of one per tick.
 */
export function shouldWarn(input: SessionWarningInput): boolean {
  const { expiresAt, secondsRemaining, memory } = input;
  const config = input.config ?? DEFAULT_SESSION_WARNING_CONFIG;
  if (!expiresAt || secondsRemaining === null) return false;
  if (secondsRemaining <= 0) return false; // Expiry is a different flow (sign out).
  if (secondsRemaining > config.warnAtSeconds) return false;
  // A renewed session is never warned about again, whatever the countdown says.
  if (coversLifetime(memory.renewedExpiry, expiresAt)) return false;
  if (memory.dismissedExpiry === expiresAt) {
    // Dismissed for this lifetime: stay quiet until the snooze window is spent,
    // and always come back in time for the member to react.
    const threshold = Math.max(config.forceWarnAtSeconds, memory.snoozeBelowSeconds ?? 0);
    return secondsRemaining <= threshold;
  }
  return true;
}

/**
 * A successful renewal: the old lifetime is history, the snooze is cleared and
 * the new expiry is recorded so the countdown climbing back up can never
 * re-open the dialog on its way.
 */
export function markRenewed(memory: SessionWarningMemory, expiresAt: string): SessionWarningMemory {
  return { dismissedExpiry: null, renewedExpiry: expiresAt, snoozeBelowSeconds: null };
}

/**
 * Manual dismissal (X / Escape): stay quiet for the snooze window, measured in
 * remaining seconds so it needs no wall-clock read.
 */
export function markDismissed(
  memory: SessionWarningMemory,
  expiresAt: string,
  secondsRemaining: number,
  config: SessionWarningConfig = DEFAULT_SESSION_WARNING_CONFIG,
): SessionWarningMemory {
  const quiet = Math.max(config.forceWarnAtSeconds, Math.floor(secondsRemaining) - config.snoozeSeconds);
  return { dismissedExpiry: expiresAt, renewedExpiry: memory.renewedExpiry, snoozeBelowSeconds: quiet };
}

/** Forget everything — used after a sign-out so the next session starts clean. */
export function resetSessionWarningMemory(): SessionWarningMemory {
  return createSessionWarningMemory();
}

export type SessionRenewalResult =
  | { ok: true; expiresAt: string }
  | { ok: false; reason: "refused" | "error"; message?: string };

/** `m:ss` countdown label. */
export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

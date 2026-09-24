/**
 * Toast auto-dismiss timing model.
 *
 * The progress indicator rendered at the bottom of every toast must describe the
 * *real* dismissal timer, not a decorative CSS animation. Keeping the maths here
 * (pure, dependency-free) means:
 *
 *  - the visual duration can never drift from the timeout that removes the toast,
 *  - pause on hover freezes the clock and the bar together,
 *  - the behaviour is unit-testable without a DOM.
 */

/** Smallest time a toast is allowed to have left when the pointer leaves it. */
export const MIN_RESUME_MS = 400;

export interface ToastTimer {
  /**
   * Total lifetime the bar is drawn against. Normally the toast's duration; it
   * only grows when a resume has to honour `MIN_RESUME_MS`, so the indicator
   * always shows the remaining share of the time that is actually left.
   */
  durationMs: number;
  /** Epoch ms the current (unpaused) run started. */
  startedAt: number;
  /** Milliseconds already consumed by earlier runs. */
  consumedMs: number;
  /** Epoch ms the timer was paused, or `null` while it is running. */
  pausedAt: number | null;
}

export function createToastTimer(durationMs: number, now: number): ToastTimer {
  return { durationMs: Math.max(0, durationMs), startedAt: now, consumedMs: 0, pausedAt: null };
}

/** Milliseconds already consumed, frozen while the timer is paused. */
export function elapsedMs(timer: ToastTimer, now: number): number {
  const current = timer.pausedAt ?? now;
  return Math.max(0, timer.consumedMs + (current - timer.startedAt));
}

/** Milliseconds left before auto-dismissal (never negative). */
export function remainingMs(timer: ToastTimer, now: number): number {
  return Math.max(0, timer.durationMs - elapsedMs(timer, now));
}

/**
 * Remaining lifetime as a ratio, `1` when the toast appears and `0` the instant it
 * is dismissed. The bar is drawn with `transform: scaleX(ratio)` from the left edge,
 * so the value can be handed straight to the DOM.
 */
export function progressRatio(timer: ToastTimer, now: number): number {
  if (timer.durationMs <= 0) return 0;
  const ratio = 1 - elapsedMs(timer, now) / timer.durationMs;
  if (Number.isNaN(ratio)) return 0;
  return Math.min(1, Math.max(0, ratio));
}

export function isExpired(timer: ToastTimer, now: number): boolean {
  return remainingMs(timer, now) <= 0;
}

/**
 * Pausing banks the time spent running and freezes the clock, so the visual and
 * the timeout stop together. Resuming carries the banked time forward instead of
 * restarting the bar.
 */
export function pauseToastTimer(timer: ToastTimer, now: number): ToastTimer {
  if (timer.pausedAt !== null) return timer;
  const at = Math.max(timer.startedAt, now);
  return { ...timer, consumedMs: timer.consumedMs + (at - timer.startedAt), startedAt: at, pausedAt: at };
}

/**
 * Resume a paused timer. A toast that is nearly out of time is given
 * `MIN_RESUME_MS` so hovering can never make a notification vanish the
 * millisecond the pointer leaves it; when that floor applies, the total grows by
 * the same amount so the bar still describes the time that is really left.
 */
export function resumeToastTimer(timer: ToastTimer, now: number, minResumeMs: number = MIN_RESUME_MS): ToastTimer {
  if (timer.pausedAt === null) return timer;
  const elapsed = elapsedMs(timer, timer.pausedAt);
  const left = Math.max(minResumeMs, remainingMs(timer, timer.pausedAt));
  return { ...timer, durationMs: Math.max(timer.durationMs, elapsed + left), startedAt: now, pausedAt: null };
}

/** Re-target a timer at a new duration (the elapsed share is discarded). */
export function retargetToastTimer(timer: ToastTimer, durationMs: number, now: number): ToastTimer {
  return createToastTimer(durationMs, now);
}

/**
 * The bar is decorative motion, so it is suppressed whenever the user has asked
 * for reduced motion or disabled effects. The timer itself is unaffected: the
 * toast still disappears on schedule.
 */
export function shouldRenderToastProgress(motion: { reduceMotion?: boolean | null; effects?: string | null }): boolean {
  if (motion.reduceMotion === true) return false;
  const effects = motion.effects ?? "enabled";
  return effects === "enabled";
}

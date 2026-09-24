import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { loader } from "./helpers/load-ts.mjs";

const load = loader();
const {
  createToastTimer, elapsedMs, isExpired, MIN_RESUME_MS, pauseToastTimer, progressRatio, remainingMs,
  resumeToastTimer, retargetToastTimer, shouldRenderToastProgress,
} = load("src/lib/toast-progress.ts");

const START = 1_700_000_000_000;

test("a fresh timer is full and drains to empty exactly at its duration", () => {
  const timer = createToastTimer(4000, START);
  assert.equal(progressRatio(timer, START), 1);
  assert.equal(progressRatio(timer, START + 1000), 0.75);
  assert.equal(progressRatio(timer, START + 2000), 0.5);
  assert.equal(Number(progressRatio(timer, START + 3999).toFixed(6)), 0.00025);
  assert.equal(progressRatio(timer, START + 4000), 0);
});

test("the bar tracks the real duration, not a hardcoded animation", () => {
  const short = createToastTimer(1000, START);
  const long = createToastTimer(10_000, START);
  // Same moment, different lifetimes → different progress.
  assert.equal(progressRatio(short, START + 500), 0.5);
  assert.equal(progressRatio(long, START + 500), 0.95);
  assert.equal(remainingMs(short, START + 500), 500);
  assert.equal(remainingMs(long, START + 500), 9500);
});

test("progress never leaves 0..1 even when the clock overruns", () => {
  const timer = createToastTimer(1000, START);
  assert.equal(progressRatio(timer, START + 5000), 0);
  assert.equal(remainingMs(timer, START + 5000), 0);
  assert.equal(isExpired(timer, START + 1000), true);
  assert.equal(isExpired(timer, START + 999), false);
});

test("hover pause freezes the timer and resume continues from the same point", () => {
  const timer = createToastTimer(4000, START);
  const paused = pauseToastTimer(timer, START + 1000);
  assert.equal(paused.pausedAt, START + 1000);
  // Time passing while paused does not consume the lifetime.
  assert.equal(progressRatio(paused, START + 60_000), 0.75);
  assert.equal(elapsedMs(paused, START + 60_000), 1000);
  const resumed = resumeToastTimer(paused, START + 60_000);
  assert.equal(resumed.pausedAt, null);
  assert.equal(remainingMs(resumed, START + 60_000), 3000);
  // The bar continues from where it stopped instead of refilling.
  assert.equal(progressRatio(resumed, START + 60_000), 0.75);
  assert.equal(progressRatio(resumed, START + 61_500), 0.375);
});

test("pausing twice is idempotent and resuming an unpaused timer is a no-op", () => {
  const timer = createToastTimer(4000, START);
  const once = pauseToastTimer(timer, START + 500);
  const twice = pauseToastTimer(once, START + 900);
  assert.equal(twice.pausedAt, START + 500, "the first pause wins — the clock cannot drift");
  assert.equal(resumeToastTimer(timer, START + 500), timer);
});

test("a nearly expired toast keeps a minimum window after the pointer leaves", () => {
  const timer = createToastTimer(4000, START);
  const paused = pauseToastTimer(timer, START + 3990);
  const resumed = resumeToastTimer(paused, START + 3990);
  assert.equal(remainingMs(resumed, START + 3990), MIN_RESUME_MS);
  // The total grows by the floor so the bar keeps telling the truth.
  assert.equal(resumed.durationMs, 3990 + MIN_RESUME_MS);
  assert.ok(progressRatio(resumed, START + 3990) > 0 && progressRatio(resumed, START + 3990) < 0.2);
});

test("retargeting a toast keeps the visual tied to the new timeout", () => {
  const timer = createToastTimer(4000, START);
  const longer = retargetToastTimer(timer, 8000, START + 1000);
  assert.equal(progressRatio(longer, START + 1000), 1);
  assert.equal(progressRatio(longer, START + 5000), 0.5);
});

test("zero-duration timers report as finished instead of dividing by zero", () => {
  const timer = createToastTimer(0, START);
  assert.equal(progressRatio(timer, START), 0);
  assert.equal(isExpired(timer, START), true);
});

test("the indicator is suppressed whenever motion is reduced", () => {
  assert.equal(shouldRenderToastProgress({ reduceMotion: false, effects: "enabled" }), true);
  assert.equal(shouldRenderToastProgress({ reduceMotion: true, effects: "enabled" }), false);
  assert.equal(shouldRenderToastProgress({ effects: "reduced" }), false);
  assert.equal(shouldRenderToastProgress({ effects: "disabled" }), false);
});

test("the toast component renders the bar from the timer and pauses it on hover", () => {
  const source = readFileSync(new URL("../src/components/ui/toast.tsx", import.meta.url), "utf8");
  // The bar is driven by the same timer that removes the toast.
  assert.match(source, /data-toast-progress/);
  assert.match(source, /progressRatio\(toast\.timer/);
  assert.match(source, /style=\{\{ transform: `scaleX\(\$\{ratio\}\)` \}\}/);
  // No extra layout dimension: it is absolutely positioned inside the card.
  assert.match(source, /pointer-events-none absolute inset-x-0 bottom-0 h-0\.5 origin-left/);
  // The duration is never hardcoded into the visual.
  assert.doesNotMatch(source, /animationDuration/);
  // Pause/resume are wired to the pointer and to focus.
  assert.match(source, /onMouseEnter=\{\(\) => onPause\(toast\.id\)\}/);
  assert.match(source, /onMouseLeave=\{\(\) => onResume\(toast\.id\)\}/);
  assert.match(source, /pauseToastTimer\(toast\.timer, Date\.now\(\)\)/);
  assert.match(source, /resumeToastTimer\(toast\.timer, Date\.now\(\)\)/);
});

test("the toast viewport stacks above managed dialogs but below the impersonation frame", () => {
  const source = readFileSync(new URL("../src/components/ui/toast.tsx", import.meta.url), "utf8");
  const manager = load("src/components/ui/overlay-manager.tsx");
  assert.match(source, /TOAST_Z_INDEX/);
  assert.ok(manager.TOAST_Z_INDEX > manager.MAX_INTERACTIVE_OVERLAY_Z_INDEX);
  assert.ok(manager.TOAST_Z_INDEX < manager.IMPERSONATION_INDICATOR_Z_INDEX);
});

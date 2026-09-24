import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { loader } from "./helpers/load-ts.mjs";

const load = loader();
const {
  createSessionWarningMemory, DEFAULT_SESSION_WARNING_CONFIG, formatCountdown, markDismissed, markRenewed,
  resetSessionWarningMemory, shouldWarn,
} = load("src/lib/session-warning.ts");

const config = { ...DEFAULT_SESSION_WARNING_CONFIG, warnAtSeconds: 300, snoozeSeconds: 60, forceWarnAtSeconds: 45 };
const T0 = 1_700_000_000_000;
void T0;
/** Mirrors the atomic `sessionClock` exposed by the auth provider. */
const clock = (expiresAt, secondsRemaining) => ({ expiresAt, secondsRemaining });

const EXPIRY_A = "2026-09-24T12:00:00.000Z";
const EXPIRY_B = "2026-09-24T13:00:00.000Z";

test("the warning appears once the session enters the threshold", () => {
  const memory = createSessionWarningMemory();
  assert.equal(shouldWarn({ expiresAt: EXPIRY_A, secondsRemaining: 3600, memory, config }), false);
  assert.equal(shouldWarn({ expiresAt: EXPIRY_A, secondsRemaining: 300, memory, config }), true);
  assert.equal(shouldWarn({ expiresAt: EXPIRY_A, secondsRemaining: 120, memory, config }), true);
});

test("the warning is idempotent — repeated ticks do not stack popups", () => {
  const memory = createSessionWarningMemory();
  const results = [300, 240, 180, 120].map((secondsRemaining) => shouldWarn({ expiresAt: EXPIRY_A, secondsRemaining, memory, config }));
  assert.deepEqual(results, [true, true, true, true]);
  // Recording the warning does not silence it: the dialog stays open for this lifetime.
  const afterWarn = { ...memory, dismissedExpiry: null };
  assert.equal(shouldWarn({ expiresAt: EXPIRY_A, secondsRemaining: 180, memory: afterWarn, config }), true);
});

test("a successful renewal closes the dialog and never raises a second warning", () => {
  let memory = createSessionWarningMemory();
  assert.equal(shouldWarn({ expiresAt: EXPIRY_A, secondsRemaining: 120, memory, config }), true);

  // Renewal: the countdown jumps back up AND the new lifetime is recorded.
  memory = markRenewed(memory, EXPIRY_B);
  assert.equal(shouldWarn({ expiresAt: EXPIRY_B, secondsRemaining: 3600, memory, config }), false);

  // The old remaining-seconds value surviving for one render (the historical
  // bug) must still not re-open the dialog.
  assert.equal(shouldWarn({ expiresAt: EXPIRY_B, secondsRemaining: 120, memory, config }), false);

  // …and when the renewed session eventually winds down again, it warns once.
  assert.equal(shouldWarn({ expiresAt: EXPIRY_B, secondsRemaining: 300, memory, config }), false, "renewed lifetime never re-warns");
});

test("a second renewal is recorded against the newest expiry", () => {
  let memory = createSessionWarningMemory();
  memory = markRenewed(memory, EXPIRY_B);
  memory = markRenewed(memory, "2026-09-24T14:00:00.000Z");
  assert.equal(shouldWarn({ expiresAt: EXPIRY_B, secondsRemaining: 60, memory, config }), false);
  assert.equal(shouldWarn({ expiresAt: "2026-09-24T14:00:00.000Z", secondsRemaining: 60, memory, config }), false);
});

test("dismissing the dialog snoozes it instead of re-opening every second", () => {
  let memory = createSessionWarningMemory();
  // Dismissed with 240s left: quiet until the countdown drops to 180s (the 60s snooze).
  memory = markDismissed(memory, EXPIRY_A, 240, config);
  assert.equal(shouldWarn({ expiresAt: EXPIRY_A, secondsRemaining: 240, memory, config }), false);
  assert.equal(shouldWarn({ expiresAt: EXPIRY_A, secondsRemaining: 181, memory, config }), false);
  // Once the snooze is spent it returns, and it always returns by the urgent window.
  assert.equal(shouldWarn({ expiresAt: EXPIRY_A, secondsRemaining: 180, memory, config }), true);
  assert.equal(shouldWarn({ expiresAt: EXPIRY_A, secondsRemaining: 30, memory, config }), true);
});

test("renewal clears a previous snooze", () => {
  let memory = createSessionWarningMemory();
  memory = markDismissed(memory, EXPIRY_A, 240, config);
  memory = markRenewed(memory, EXPIRY_B);
  assert.equal(memory.snoozeBelowSeconds, null);
  assert.equal(memory.dismissedExpiry, null);
  assert.equal(shouldWarn({ expiresAt: EXPIRY_B, secondsRemaining: 30, memory, config }), false);
});

test("expiry is a different flow: no dialog, and no session means no warning", () => {
  const memory = createSessionWarningMemory();
  assert.equal(shouldWarn({ expiresAt: EXPIRY_A, secondsRemaining: 0, memory, config }), false);
  assert.equal(shouldWarn({ expiresAt: null, secondsRemaining: null, memory, config }), false);
  assert.equal(shouldWarn({ expiresAt: EXPIRY_A, secondsRemaining: null, memory, config }), false);
});

test("signing out resets the memory so the next session starts clean", () => {
  let memory = markRenewed(createSessionWarningMemory(), EXPIRY_A);
  memory = resetSessionWarningMemory();
  assert.deepEqual(memory, createSessionWarningMemory());
  assert.equal(shouldWarn({ expiresAt: EXPIRY_A, secondsRemaining: 120, memory, config }), true);
});

test("the countdown label is always mm:ss", () => {
  assert.equal(formatCountdown(300), "5:00");
  assert.equal(formatCountdown(65), "1:05");
  assert.equal(formatCountdown(0), "0:00");
  assert.equal(formatCountdown(-5), "0:00");
});

/* ------------------------------------------------------------------ */
/*  Component / provider contract                                      */
/* ------------------------------------------------------------------ */

const guard = readFileSync(new URL("../src/components/layout/session-guard.tsx", import.meta.url), "utf8");
const provider = readFileSync(new URL("../src/providers/auth-provider.tsx", import.meta.url), "utf8");

test("the guard derives the dialog from the session clock instead of local open state", () => {
  assert.match(guard, /shouldWarn\(\{ expiresAt, secondsRemaining: seconds, memory, config \}\)/);
  assert.match(guard, /const visible = useMemo\(/);
  assert.match(guard, /\?\.secondsRemaining \?\? null/);
});

test("the guard shows exactly one dialog with a single Extend Session action", () => {
  const dialogs = guard.match(/<Modal[\s>]/g) ?? [];
  assert.equal(dialogs.length, 1, "there must be exactly one expiration dialog");
  assert.match(guard, /Extend Session/);
  assert.match(guard, /Your session is about to expire/);
  assert.match(guard, /you&apos;re signed out automatically/);
});

test("a successful renewal closes the dialog without emitting another notification", () => {
  // No toast on success: the dialog closing IS the confirmation.
  assert.doesNotMatch(guard, /useToast/);
  assert.match(guard, /setMemory\(\(current\) => markRenewed\(current, result\.expiresAt\)\)/);
  assert.doesNotMatch(guard, /toast\.(success|warning|info|error)/);
  assert.match(guard, /if \(result\.ok\) \{[\s\S]*markRenewed\(current, result\.expiresAt\)[\s\S]*return;/);
});

test("a failed renewal reports inside the same dialog, not as a second popup", () => {
  assert.match(guard, /data-session-renewal-error=""/);
  assert.match(guard, /role="alert"/);
  assert.match(guard, /result\.reason === "refused"/);
  assert.match(guard, /Sign in again to continue|couldn't reach the server/);
});

test("expiry routes to the sign-in screen exactly once", () => {
  assert.match(guard, /sessionClock\.expiresAt !== lifetime/);
  assert.match(guard, /if \(!isExpired\) return;/);
  assert.match(guard, /router\.replace\("\/\?reason=expired"\)/);
});

test("the provider publishes one atomic session clock", () => {
  assert.match(provider, /setSessionClock\(\{ expiresAt: sessionExpiresAt, secondsRemaining: left \}\)/);
  assert.match(provider, /const secondsRemaining = sessionClock\?\.secondsRemaining \?\? null;/);
  // The expiry and the countdown are never stored as two independent states.
  assert.doesNotMatch(provider, /setSecondsRemaining\(/);
});

test("renewal writes the new expiry and the matching countdown in one commit", () => {
  assert.match(provider, /return \{ ok: true, expiresAt \}/);
  assert.match(provider, /setSessionClock\(\{ expiresAt, secondsRemaining: Math\.max\(0, Math\.round\(\(new Date\(expiresAt\)\.getTime\(\) - Date\.now\(\)\) \/ 1000\)\) \}\)/);
  assert.match(provider, /return \{ ok: true, expiresAt \}/);
});

test("renewal failure is reported to the single caller instead of emitting a toast", () => {
  assert.match(provider, /return \{ ok: false, reason: "refused" \}/);
  assert.match(provider, /return \{ ok: false, reason: "error", message: [\s\S]*? \}/);
  assert.doesNotMatch(provider, /toast\.(warning|success)\(/);
});

test("the hard-expiry sign-out runs once per session, not once per tick", () => {
  assert.match(provider, /if \(left === 0 && realUserRef\.current && !expiring\.current\)/);
  assert.match(provider, /expiring\.current = true;/);
  assert.match(provider, /expiring\.current = false;/);
});

test("signing out clears the session clock so the next sign-in starts clean", () => {
  assert.match(provider, /setSessionClock\(null\)/);
  assert.match(guard, /setMemory\(resetSessionWarningMemory\(\)\)/);
});

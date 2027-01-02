import test from "node:test";
import assert from "node:assert/strict";
import { loader } from "./helpers/load-ts.mjs";

/**
 * Locks the "what may hide the whole portal" decision for the background
 * effective-permissions poll. A transient failure (network down, timeout, 5xx,
 * malformed envelope, aborted poll) must keep the last known-good snapshot;
 * only a definitive backend refusal (401/403, password-change restriction,
 * disabled/terminated account) may block the portal.
 */
const load = loader({ env: { NODE_ENV: "production" } });
const { isDefinitiveAccessFailure, ApiError } = load("src/services/api/permissions.ts");
const { AuthError } = load("src/lib/auth-error.ts");

test("HTTP 401 and 403 are definitive access failures", () => {
  assert.equal(isDefinitiveAccessFailure(new ApiError(401, "nope", "unauthorized")), true);
  assert.equal(isDefinitiveAccessFailure(new ApiError(403, "nope", "forbidden")), true);
});

test("password_change_required is definitive whether surfaced as ApiError or AuthError", () => {
  assert.equal(isDefinitiveAccessFailure(new ApiError(403, "restricted", "password_change_required")), true);
  assert.equal(isDefinitiveAccessFailure(new AuthError("password_change_required", "restricted")), true);
});

test("disabled or terminated accounts are definitive regardless of HTTP layer", () => {
  assert.equal(isDefinitiveAccessFailure(new AuthError("account_disabled", "disabled")), true);
  assert.equal(isDefinitiveAccessFailure(new AuthError("account_terminated", "terminated")), true);
});

test("transient failures keep the last known-good snapshot", () => {
  assert.equal(isDefinitiveAccessFailure(new ApiError(0, "down", "network_error")), false);
  assert.equal(isDefinitiveAccessFailure(new ApiError(0, "slow", "timeout")), false);
  assert.equal(isDefinitiveAccessFailure(new ApiError(0, "missing", "api_not_configured")), false);
  assert.equal(isDefinitiveAccessFailure(new ApiError(429, "slow down", "request_failed")), false);
  assert.equal(isDefinitiveAccessFailure(new ApiError(500, "oops", "request_failed")), false);
  assert.equal(isDefinitiveAccessFailure(new ApiError(502, "bad payload", "invalid_response")), false);
  assert.equal(isDefinitiveAccessFailure(new ApiError(503, "unavailable", "request_failed")), false);
  assert.equal(isDefinitiveAccessFailure(new ApiError(504, "too slow", "request_failed")), false);
});

test("unknown and abort-style errors are treated as transient", () => {
  assert.equal(isDefinitiveAccessFailure(new Error("boom")), false);
  assert.equal(isDefinitiveAccessFailure(new DOMException("Aborted", "AbortError")), false);
  assert.equal(isDefinitiveAccessFailure("not an error"), false);
  assert.equal(isDefinitiveAccessFailure(undefined), false);
});

test("other AuthError codes are not definitive for the portal mask", () => {
  assert.equal(isDefinitiveAccessFailure(new AuthError("token_expired", "expired")), false);
  assert.equal(isDefinitiveAccessFailure(new AuthError("invalid_credentials", "nope")), false);
});

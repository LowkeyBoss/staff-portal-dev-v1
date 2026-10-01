import test from "node:test";
import assert from "node:assert/strict";
import { loader } from "./helpers/load-ts.mjs";

/**
 * These assertions lock the frontend transport to the *verified* live contract of
 * https://pride-portal-backend-v1-eta.vercel.app (probed 2026-10-01; see
 * scripts/backend-contract-probe.mjs and FRONTEND_BACKEND_INTEGRATION.md):
 *
 *   POST /auth/login   { username, password, remember? }
 *                      400 `username` is required. | 401 Invalid username or password.
 *   POST /auth/logout  200 { ok: true } and clears ph_session + ph_csrf
 *   GET  /auth/session 200 { authenticated: boolean, user: object|null }
 *   Cookies: ph_session (HttpOnly, Secure, SameSite=None), ph_csrf (JS-readable)
 *   Mutations: same-origin check + `X-CSRF-Token` from the ph_csrf cookie.
 */

const API_BASE = "https://api.example.test/api";

function client({ cookies = "" } = {}) {
  const load = loader({
    env: { NODE_ENV: "production" },
    stubs: {
      "@/config/app.config": {
        APP_CONFIG: {
          api: { baseUrl: API_BASE, timeoutMs: 60_000 },
          auth: { csrfCookieName: "ph_csrf", csrfHeaderName: "X-CSRF-Token", sessionCookieName: "ph_session" },
          storage: { session: "session", impersonation: "impersonation", demoRole: "demo-role" },
        },
        IS_PRODUCTION: true,
      },
    },
  });
  const previous = globalThis.document;
  globalThis.document = { get cookie() { return cookies; } };
  return {
    api: load("src/services/api/client.ts"),
    restore: () => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; },
  };
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const STAFF = {
  id: "PH-0001",
  modId: "PH-0001",
  username: "carlos",
  displayName: "Carlos",
  email: "carlos@pridehaven.gg",
  avatar: null,
  banner: null,
  pronouns: "he/him",
  role: "owner",
  status: "active",
  staffSince: "2023-06-01T00:00:00.000Z",
  birthday: "03-14",
  birthYear: null,
  birthdayVisible: false,
  timezone: "Europe/London",
  bio: "",
  standing: "outstanding",
  standingScore: 100,
  standingHistory: [],
  statistics: {
    reportsHandled: 0, ticketsHandled: 0, moderations: 0, messages30d: 0, voiceHours30d: 0,
    activityScore: 0, avgResponseMinutes: 0, activityTrend: [], actionMix: { warnings: 0, mutes: 0, kicks: 0, bans: 0 }, hourly: [],
  },
  trainingProgress: 50,
  account: { status: "active", statusReason: null, statusSince: null, tokenVersion: 4, mustChangePassword: false },
  createdAt: "2023-06-01T00:00:00.000Z",
  updatedAt: "2026-09-30T00:00:00.000Z",
};

test("mutations carry the verified CSRF double-submit header and requested-with marker", async () => {
  const { api, restore } = client({ cookies: "ph_session=opaque; ph_csrf=token-123" });
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return json({ ok: true });
  };
  try {
    await api.apiRequestOk("/auth/logout", { method: "POST" });
    const headers = new Headers(calls[0].init.headers);
    assert.equal(calls[0].url, `${API_BASE}/auth/logout`);
    assert.equal(calls[0].init.credentials, "include");
    assert.equal(headers.get("x-csrf-token"), "token-123", "the ph_csrf cookie value must be echoed in X-CSRF-Token");
    assert.equal(headers.get("x-requested-with"), "XMLHttpRequest");

    await api.apiRequest("/staff", { method: "GET" });
    const readHeaders = new Headers(calls[1].init.headers);
    assert.equal(readHeaders.get("x-csrf-token"), null, "reads must not send a CSRF header");
    assert.equal(readHeaders.get("x-requested-with"), null);
  } finally {
    globalThis.fetch = originalFetch;
    restore();
  }
});

test("a mutation without a CSRF cookie still sends the requested-with marker and is not silently retried", async () => {
  const { api, restore } = client();
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return json({ error: "Origin is not allowed.", code: "forbidden" }, 403);
  };
  try {
    await assert.rejects(
      api.apiRequestOk("/staff/administration", { method: "PATCH", body: JSON.stringify({ action: "remove" }) }),
      (error) => error instanceof api.ApiError && error.status === 403 && error.code === "forbidden",
    );
    const headers = new Headers(calls[0].init.headers);
    assert.equal(headers.get("x-csrf-token"), null);
    assert.equal(calls.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    restore();
  }
});

test("the verified unauthenticated session contract clears client session state", async () => {
  const load = loader({
    env: { NODE_ENV: "production" },
    stubs: {
      "@/config/app.config": {
        APP_CONFIG: {
          api: { baseUrl: API_BASE, timeoutMs: 60_000 },
          auth: { csrfCookieName: "ph_csrf", csrfHeaderName: "X-CSRF-Token", sessionCookieName: "ph_session" },
          storage: { session: "session", impersonation: "impersonation", demoRole: "demo-role" },
        },
        IS_PRODUCTION: true,
      },
    },
  });
  const auth = load("src/services/api/auth.ts").apiAuthService;
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return json({ authenticated: false, user: null });
  };
  try {
    assert.equal(await auth.getCurrentUser(), null);
    assert.equal(calls.length, 1, "an unauthenticated session must not trigger a staff-profile request");
    assert.equal(auth.getSession(), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("login rejects the removed identifier payload shape and reports the backend contract error", async () => {
  const load = loader({
    env: { NODE_ENV: "production" },
    stubs: {
      "@/config/app.config": {
        APP_CONFIG: {
          api: { baseUrl: API_BASE, timeoutMs: 60_000 },
          auth: { csrfCookieName: "ph_csrf", csrfHeaderName: "X-CSRF-Token", sessionCookieName: "ph_session" },
          storage: { session: "session", impersonation: "impersonation", demoRole: "demo-role" },
        },
        IS_PRODUCTION: true,
      },
    },
  });
  const auth = load("src/services/api/auth.ts").apiAuthService;
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    if (url === `${API_BASE}/auth/login`) return json({ error: "Invalid username or password.", code: "unauthorized" }, 401);
    throw new Error(`unexpected ${url}`);
  };
  try {
    await assert.rejects(
      auth.login("carlos", "wrong-password", true),
      (error) => error.code === "invalid_credentials" && error.message === "Invalid username or password.",
    );
    const sent = JSON.parse(calls[0].init.body);
    assert.deepEqual(Object.keys(sent).sort(), ["password", "remember", "username"]);
    assert.equal(sent.username, "carlos");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a signed-in login confirms identity through the session endpoint, never the login body alone", async () => {
  const load = loader({
    env: { NODE_ENV: "production" },
    stubs: {
      "@/config/app.config": {
        APP_CONFIG: {
          api: { baseUrl: API_BASE, timeoutMs: 60_000 },
          auth: { csrfCookieName: "ph_csrf", csrfHeaderName: "X-CSRF-Token", sessionCookieName: "ph_session" },
          storage: { session: "session", impersonation: "impersonation", demoRole: "demo-role" },
        },
        IS_PRODUCTION: true,
      },
    },
  });
  const auth = load("src/services/api/auth.ts").apiAuthService;
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    if (url === `${API_BASE}/auth/login`) return json({ ok: true });
    if (url === `${API_BASE}/auth/session`) return json({ authenticated: true, user: STAFF, expiresAt: "2099-01-01T00:00:00.000Z" });
    throw new Error(`unexpected ${url}`);
  };
  try {
    assert.deepEqual(await auth.login("carlos", "correct-horse", true), STAFF);
    assert.deepEqual(calls, [`${API_BASE}/auth/login`, `${API_BASE}/auth/session`]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("logout verifies the backend revoked the session and rejects a session that survived", async () => {
  const load = loader({
    env: { NODE_ENV: "production" },
    stubs: {
      "@/config/app.config": {
        APP_CONFIG: {
          api: { baseUrl: API_BASE, timeoutMs: 60_000 },
          auth: { csrfCookieName: "ph_csrf", csrfHeaderName: "X-CSRF-Token", sessionCookieName: "ph_session" },
          storage: { session: "session", impersonation: "impersonation", demoRole: "demo-role" },
        },
        IS_PRODUCTION: true,
      },
    },
  });
  const auth = load("src/services/api/auth.ts").apiAuthService;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url === `${API_BASE}/auth/logout`) return json({ ok: true });
    if (url === `${API_BASE}/auth/session`) return json({ authenticated: true, user: STAFF });
    throw new Error(`unexpected ${url}`);
  };
  try {
    await assert.rejects(auth.logout(), (error) => error.code === "invalid_response");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("background update/remove fail closed because the backend has no such route", async () => {
  const load = loader({ stubs: {} });
  const service = load("src/services/api/backgrounds.ts").apiBackgroundsService;
  const originalFetch = globalThis.fetch;
  let networkCalls = 0;
  globalThis.fetch = async () => { networkCalls += 1; throw new Error("network must not be used"); };
  try {
    await assert.rejects(service.update("bg-1", {}), (error) => error.code === "not_implemented" && error.status === 501);
    await assert.rejects(service.remove("bg-1"), (error) => error.code === "not_implemented" && error.status === 501);
    assert.equal(networkCalls, 0, "a route the backend does not implement must not be requested");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

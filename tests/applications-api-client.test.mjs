import test from "node:test";
import assert from "node:assert/strict";
import { loader } from "./helpers/load-ts.mjs";

const API_BASE = "https://api.example.test/api";
const loadApi = () => {
  const load = loader({
    env: { NODE_ENV: "production" },
    stubs: {
      "@/config/app.config": {
        APP_CONFIG: {
          api: { baseUrl: API_BASE, timeoutMs: 60_000 },
          auth: {
            csrfCookieName: "ph_csrf",
            csrfHeaderName: "X-CSRF-Token",
            sessionCookieName: "ph_session",
          },
        },
        IS_PRODUCTION: true,
      },
    },
  });
  return {
    ...load("src/services/api/applications.ts"),
    ...load("src/services/api/client.ts"),
  };
};

test("profile API stays pending until the configured external API responds; there is no synthetic timeout", async () => {
  const originalFetch = globalThis.fetch;
  let resolveFetch;
  let requestUrl;
  let requestOptions;
  globalThis.fetch = (url, options) => {
    requestUrl = url;
    requestOptions = options;
    return new Promise((resolve) => { resolveFetch = resolve; });
  };
  try {
    const { requestApplicationsApi } = loadApi();
    let settled = false;
    const request = requestApplicationsApi("/staff/PH-0009/applications").then((value) => {
      settled = true;
      return value;
    });
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(settled, false, "an unresolved transport remains pending instead of being mislabeled empty/error after an arbitrary deadline");
    assert.equal(requestUrl, `${API_BASE}/staff/PH-0009/applications`);
    assert.equal(requestOptions.credentials, "include", "the backend-owned HttpOnly session cookie is sent with credentialed requests");
    assert.equal(requestOptions.cache, "no-store");
    assert.equal(requestOptions.headers.get("accept"), "application/json");

    resolveFetch(new Response(JSON.stringify({ applications: [] }), { status: 200, headers: { "Content-Type": "application/json" } }));
    assert.deepEqual(await request, { applications: [] });
    assert.equal(settled, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("API transport and HTTP failures remain retryable typed errors, never empty history", async () => {
  const originalFetch = globalThis.fetch;
  try {
    const { requestApplicationsApi, ApiError } = loadApi();
    globalThis.fetch = async () => { throw new TypeError("connection refused"); };
    await assert.rejects(requestApplicationsApi("/staff/PH-0009/applications"), (error) => error instanceof ApiError && error.code === "network_error" && error.status === 0);

    globalThis.fetch = async () => new Response(JSON.stringify({ code: "privacy_restricted", error: "History is private." }), { status: 403, headers: { "Content-Type": "application/json" } });
    await assert.rejects(requestApplicationsApi("/staff/PH-0009/applications"), (error) => error instanceof ApiError && error.code === "privacy_restricted" && error.status === 403);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

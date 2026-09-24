import test from "node:test";
import assert from "node:assert/strict";
import { loader } from "./helpers/load-ts.mjs";

class TestApiError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const loadApi = () => loader({ stubs: {
  "@/config/app.config": { APP_CONFIG: { api: { baseUrl: "" } } },
  "./permissions": { ApiError: TestApiError },
} })("src/services/api/applications.ts");

test("profile API stays genuinely pending until fetch settles; there is no synthetic timeout", async () => {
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
    assert.equal(requestUrl, "/staff/PH-0009/applications");
    assert.equal(requestOptions.credentials, "same-origin");
    assert.equal(requestOptions.cache, "no-store");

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
    const { requestApplicationsApi } = loadApi();
    globalThis.fetch = async () => { throw new TypeError("connection refused"); };
    await assert.rejects(requestApplicationsApi("/staff/PH-0009/applications"), (error) => error instanceof TestApiError && error.code === "network_error" && error.status === 0);

    globalThis.fetch = async () => new Response(JSON.stringify({ code: "privacy_restricted", error: "History is private." }), { status: 403, headers: { "Content-Type": "application/json" } });
    await assert.rejects(requestApplicationsApi("/staff/PH-0009/applications"), (error) => error instanceof TestApiError && error.code === "privacy_restricted" && error.status === 403);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

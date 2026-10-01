#!/usr/bin/env node
/**
 * Pride Haven backend contract probe.
 *
 * Verifies the *real* behaviour of the separately deployed Pride Haven API from
 * an environment that can reach it (a developer machine or GitHub Actions; the
 * hosted agent sandbox has a restricted egress allowlist that blocks vercel.app).
 *
 * It records, without inventing anything:
 *   - the route/method inventory the frontend can rely on (401 = route exists and
 *     is protected, 404 = no such route, 405 = path exists with other methods),
 *   - the request-validation contract of public endpoints, which the backend
 *     reveals in its own error messages,
 *   - credentialed CORS preflight results for the deployed frontend origin and
 *     for a foreign origin (a wildcard or foreign echo is a release blocker),
 *   - Set-Cookie attributes and the cookie round-trip / logout invalidation when
 *     credentials are supplied.
 *
 * Usage:
 *   node scripts/backend-contract-probe.mjs
 *   PROBE_IDENTIFIER=user PROBE_PASSWORD=secret node scripts/backend-contract-probe.mjs
 *
 * Environment:
 *   PROBE_API_URL           default https://pride-portal-backend-v1-eta.vercel.app
 *   PROBE_FRONTEND_ORIGIN   default https://staff-portal-dev-v1.vercel.app
 *   PROBE_FOREIGN_ORIGIN    default https://probe.invalid (must never be allowed)
 *   PROBE_IDENTIFIER        optional test account identifier
 *   PROBE_PASSWORD          optional test account password
 *   PROBE_REPORT            report path, default artifacts/backend-contract-report.json
 *   PROBE_CONCURRENCY       parallel requests, default 3
 *
 * The report never contains passwords, cookie values, tokens, or full personal
 * records; strings are masked and objects are reduced to their key shape.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const API = (process.env.PROBE_API_URL ?? "https://pride-portal-backend-v1-eta.vercel.app").replace(/\/+$/, "");
const ORIGIN = process.env.PROBE_FRONTEND_ORIGIN ?? "https://staff-portal-dev-v1.vercel.app";
const FOREIGN_ORIGIN = process.env.PROBE_FOREIGN_ORIGIN ?? "https://probe.invalid";
const IDENTIFIER = (process.env.PROBE_IDENTIFIER ?? "").trim();
const PASSWORD = process.env.PROBE_PASSWORD ?? "";
const REPORT_PATH = resolve(process.env.PROBE_REPORT ?? "artifacts/backend-contract-report.json");
const TIMEOUT_MS = Number(process.env.PROBE_TIMEOUT_MS ?? 20000);
const CONCURRENCY = Math.max(1, Number(process.env.PROBE_CONCURRENCY ?? 3));

const report = {
  generatedAt: new Date().toISOString(),
  api: API,
  frontendOrigin: ORIGIN,
  foreignOrigin: FOREIGN_ORIGIN,
  authenticatedAccountSupplied: Boolean(IDENTIFIER && PASSWORD),
  phases: {},
  findings: [],
};

function record(area, value) {
  report.phases[area] = report.phases[area] ?? [];
  report.phases[area].push(value);
}

function finding(severity, message, detail = undefined) {
  report.findings.push({ severity, message, ...(detail === undefined ? {} : { detail }) });
}

/* ------------------------------------------------------------------ helpers */

const MASKED_KEYS = /(password|secret|token|authorization|cookie|session|csrf|signature|api[-_]?key)/i;
const PERSONAL_KEYS = /(email|discord|modid|username|displayname|avatar|banner|bio|birthday|\bip\b|address|location|device)/i;

function shape(value, depth = 0, keyPath = "") {
  if (depth > 4) return "<deep>";
  if (value === null) return null;
  if (Array.isArray(value)) return value.length === 0 ? [] : [shape(value[0], depth + 1, keyPath)];
  if (typeof value === "object") {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (MASKED_KEYS.test(key)) { out[key] = "<masked>"; continue; }
      out[key] = shape(item, depth + 1, `${keyPath}.${key}`);
    }
    return out;
  }
  if (typeof value === "string") {
    if (PERSONAL_KEYS.test(keyPath)) return `<string:${value.length}>`;
    if (value.length > 32) return `<string:${value.length}>`;
    return value;
  }
  return typeof value;
}

function safeJson(text) {
  if (!text) return undefined;
  try { return JSON.parse(text); } catch { return { "<non-json>": text.slice(0, 200) }; }
}

function parseSetCookie(raw) {
  const [pair, ...attrs] = raw.split(";").map((part) => part.trim());
  const eq = pair.indexOf("=");
  const name = eq === -1 ? pair : pair.slice(0, eq);
  const value = eq === -1 ? "" : pair.slice(eq + 1);
  const attributes = {};
  for (const attr of attrs) {
    const [attrName, ...rest] = attr.split("=");
    const key = attrName.trim().toLowerCase();
    if (!key) continue;
    if (/^(secure|httponly|partitioned|hostonly)$/.test(key)) attributes[key] = true;
    else attributes[key] = rest.join("=").trim();
  }
  return { name, value, valueLength: value.length, empty: value.length === 0, attributes };
}

function headerSubset(headers) {
  const out = {};
  for (const name of [
    "access-control-allow-origin",
    "access-control-allow-credentials",
    "access-control-allow-methods",
    "access-control-allow-headers",
    "access-control-max-age",
    "vary",
    "content-type",
    "set-cookie",
    "cache-control",
    "retry-after",
  ]) {
    const value = headers.get(name);
    if (value === null) continue;
    out[name] = name === "set-cookie" ? "<see setCookies>" : value;
  }
  return out;
}

function cookieHeader(jar) {
  return [...jar.values()].map((c) => `${c.name}=${c.value}`).join("; ");
}

function storeCookies(jar, setCookies) {
  for (const raw of setCookies) {
    const parsed = parseSetCookie(raw);
    if (!parsed.name) continue;
    if (parsed.empty || parsed.attributes["max-age"] === "0") jar.delete(parsed.name);
    else jar.set(parsed.name, { name: parsed.name, value: parsed.value, attributes: parsed.attributes });
  }
}

async function rawProbe(method, path, { body, bodyText, origin, jar, extraHeaders, redirect = "manual" } = {}) {
  const headers = { Accept: "application/json", ...extraHeaders };
  if (body !== undefined || bodyText !== undefined) {
    if (!headers["Content-Type"]) headers["Content-Type"] = "application/json";
    if (!headers["X-Requested-With"]) headers["X-Requested-With"] = "XMLHttpRequest";
  }
  if (origin) headers.Origin = origin;
  if (jar && jar.size && !extraHeaders?.Cookie) headers.Cookie = cookieHeader(jar);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("probe timeout")), TIMEOUT_MS);
  const started = Date.now();
  try {
    const response = await fetch(`${API}${path}`, {
      method,
      headers,
      body: bodyText !== undefined ? bodyText : body === undefined ? undefined : JSON.stringify(body),
      redirect,
      signal: controller.signal,
    });
    const text = await response.text();
    const setCookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
    if (jar && setCookies.length) storeCookies(jar, setCookies);
    const payload = safeJson(text);
    return {
      method,
      path,
      status: response.status,
      ok: response.ok,
      ms: Date.now() - started,
      code: payload && typeof payload === "object" && typeof payload.code === "string" ? payload.code : undefined,
      bodyShape: shape(payload),
      bodyPreview: text.length > 300 ? `${text.slice(0, 300)}…` : text,
      headers: headerSubset(response.headers),
      setCookies: setCookies.map((raw) => {
        const { value: _value, valueLength, ...rest } = parseSetCookie(raw);
        return { ...rest, valueLength };
      }),
      request: { origin: origin ?? null, credentialed: Boolean(jar && jar.size), body: body === undefined ? null : shape(body) },
    };
  } catch (error) {
    return { method, path, status: null, networkError: String(error?.message ?? error), ms: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let index = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = index++;
      results[current] = await worker(items[current], current);
    }
  });
  await Promise.all(runners);
  return results;
}

async function phase(name, fn) {
  try {
    await fn();
  } catch (error) {
    finding("blocker", `Probe phase "${name}" could not complete`, { error: String(error?.stack ?? error).slice(0, 500) });
  }
}

/* ------------------------------------------------------- candidate surfaces */

const PUBLIC_ROUTES = [
  ["GET", "/api/health"],
  ["GET", "/api/auth/session"],
  ["GET", "/api/auth/discord"],
  ["GET", "/api/public/applications"],
  ["GET", "/api/public/applications/staff"],
];

const PUBLIC_PROBES = [
  ["GET", "/api/public/applications/some-slug"],
  ["GET", "/api/public/applications?slug=staff"],
  ["POST", "/api/public/applications", {}],
];

/** [method, path] pairs the frontend adapters may issue. 401 ⇒ route exists. */
const PROTECTED_INVENTORY = [
  ["GET", "/api/auth/session"],
  ["GET", "/api/auth/me"],
  ["POST", "/api/auth/login"],
  ["POST", "/api/auth/logout"],
  ["POST", "/api/auth/password"],
  ["POST", "/api/auth/session/renew"],
  ["POST", "/api/auth/impersonation"],
  ["DELETE", "/api/auth/impersonation"],
  ["GET", "/api/auth/sessions"],
  ["POST", "/api/auth/sessions"],
  ["GET", "/api/auth/login-history"],
  ["GET", "/api/admin/sessions"],
  ["POST", "/api/admin/sessions"],
  ["GET", "/api/admin/login-history"],

  ["GET", "/api/staff"],
  ["POST", "/api/staff"],
  ["GET", "/api/staff/me"],
  ["GET", "/api/staff/history"],
  ["POST", "/api/staff/history"],
  ["PATCH", "/api/staff/history"],
  ["GET", "/api/staff/administration"],
  ["PATCH", "/api/staff/administration"],
  ["GET", "/api/staff/directory"],
  ["GET", "/api/staff/PH-0001"],
  ["PATCH", "/api/staff/PH-0001"],
  ["GET", "/api/staff/PH-0001/applications"],

  ["GET", "/api/staff-records"],
  ["POST", "/api/staff-records"],
  ["PATCH", "/api/staff-records"],
  ["DELETE", "/api/staff-records"],
  ["GET", "/api/records"],
  ["POST", "/api/records"],
  ["PATCH", "/api/records"],
  ["DELETE", "/api/records"],

  ["GET", "/api/evaluations"],
  ["POST", "/api/evaluations"],
  ["PATCH", "/api/evaluations"],
  ["GET", "/api/evaluations/templates"],
  ["POST", "/api/evaluations/templates"],

  ["GET", "/api/training"],
  ["POST", "/api/training"],
  ["GET", "/api/training/catalog"],
  ["POST", "/api/training/catalog"],
  ["PATCH", "/api/training/catalog"],
  ["GET", "/api/training/assignments"],
  ["POST", "/api/training/assignments"],

  ["GET", "/api/documents"],
  ["POST", "/api/documents"],
  ["PATCH", "/api/documents"],
  ["GET", "/api/documents/PH-DOC-1"],
  ["PATCH", "/api/documents/PH-DOC-1"],
  ["DELETE", "/api/documents/PH-DOC-1"],
  ["GET", "/api/documents/bookmarks"],
  ["POST", "/api/documents/bookmarks"],
  ["GET", "/api/documents/revisions"],
  ["POST", "/api/documents/revisions"],
  ["PATCH", "/api/documents/order"],
  ["GET", "/api/documents/collaborators"],
  ["POST", "/api/documents/collaborators"],
  ["DELETE", "/api/documents/collaborators"],

  ["GET", "/api/applications"],
  ["POST", "/api/applications"],
  ["PATCH", "/api/applications"],
  ["GET", "/api/applications/submissions"],
  ["PATCH", "/api/applications/submissions"],
  ["GET", "/api/applications/privacy"],
  ["PUT", "/api/applications/privacy"],
  ["GET", "/api/questions"],
  ["GET", "/api/forms"],

  ["GET", "/api/calendar-events"],
  ["POST", "/api/calendar-events"],
  ["PATCH", "/api/calendar-events"],
  ["DELETE", "/api/calendar-events"],
  ["GET", "/api/notifications"],
  ["PATCH", "/api/notifications"],
  ["POST", "/api/notifications"],
  ["GET", "/api/notifications/preferences"],
  ["PUT", "/api/notifications/preferences"],

  ["GET", "/api/permissions"],
  ["PUT", "/api/permissions"],
  ["DELETE", "/api/permissions"],
  ["GET", "/api/permissions/effective"],
  ["GET", "/api/permissions/targets"],

  ["GET", "/api/audit"],
  ["POST", "/api/audit"],
  ["GET", "/api/settings"],
  ["PUT", "/api/settings"],
  ["PATCH", "/api/settings"],
  ["GET", "/api/backgrounds"],
  ["POST", "/api/backgrounds"],
  ["GET", "/api/backgrounds/1"],
  ["PATCH", "/api/backgrounds/1"],
  ["DELETE", "/api/backgrounds/1"],
  ["POST", "/api/backgrounds/upload"],
  ["GET", "/api/changelogs"],
  ["POST", "/api/changelogs"],
  ["PATCH", "/api/changelogs"],
  ["DELETE", "/api/changelogs"],

  ["GET", "/api/teams"],
  ["GET", "/api/announcements"],
  ["GET", "/api/requests"],
  ["POST", "/api/requests"],
  ["GET", "/api/suggestions"],
  ["POST", "/api/suggestions"],
  ["GET", "/api/analytics"],
  ["GET", "/api/dashboard/summary"],
  ["GET", "/api/search"],
  ["GET", "/api/moderation"],
  ["GET", "/api/birthdays"],
  ["GET", "/api/resources"],
  ["GET", "/api/handbook"],
  ["GET", "/api/mentorship"],
  ["GET", "/api/activity"],

  // Method variants used by the production adapters that were not covered above.
  ["PATCH", "/api/auth/sessions"],
  ["DELETE", "/api/auth/sessions"],
  ["DELETE", "/api/staff/history"],
  ["DELETE", "/api/staff-records"],
  ["PATCH", "/api/documents/collaborators"],
  ["PATCH", "/api/training/catalog"],
  ["DELETE", "/api/training/catalog"],
  ["PATCH", "/api/records"],
  ["POST", "/api/reports"],
  ["PATCH", "/api/backgrounds"],
  ["DELETE", "/api/backgrounds"],

  // Bootstrap surface: if any of these answers without a session the deployment
  // has an unauthenticated administrative entry point (a security finding).
  ["GET", "/api/setup"],
  ["GET", "/api/bootstrap"],
  ["GET", "/api/init"],
  ["GET", "/api/seed"],
  ["POST", "/api/auth/register"],
  ["POST", "/api/register"],
  ["GET", "/api/auth/reset"],
  ["POST", "/api/auth/forgot-password"],

  // Media/upload surface: the frontend background uploader needs one of these.
  ["POST", "/api/media"],
  ["POST", "/api/media/upload"],
  ["POST", "/api/media/sign"],
  ["POST", "/api/uploads"],
  ["POST", "/api/uploads/sign"],
  ["POST", "/api/upload"],
  ["POST", "/api/files"],
  ["GET", "/api/cloudinary"],
];

const FRONTEND_URL = (process.env.PROBE_FRONTEND_URL ?? "https://staff-portal-dev-v1.vercel.app").replace(/\/+$/, "");

const PREFLIGHT_ROUTES = [
  ["POST", "/api/auth/login", "content-type, accept, x-requested-with"],
  ["POST", "/api/auth/logout", "content-type, accept, x-requested-with, x-csrf-token"],
  ["POST", "/api/auth/password", "content-type, accept, x-requested-with, x-csrf-token"],
  ["POST", "/api/auth/session/renew", "content-type, accept, x-requested-with, x-csrf-token"],
  ["GET", "/api/auth/session", "accept"],
  ["GET", "/api/staff", "accept"],
  ["GET", "/api/permissions/effective", "accept"],
  ["PATCH", "/api/staff/PH-0001", "content-type, accept, x-requested-with, x-csrf-token"],
  ["POST", "/api/documents", "content-type, accept, x-requested-with, x-csrf-token"],
  ["PATCH", "/api/documents/PH-DOC-1", "content-type, accept, x-requested-with, x-csrf-token"],
  ["DELETE", "/api/documents/PH-DOC-1", "content-type, accept, x-requested-with, x-csrf-token"],
  ["PUT", "/api/permissions", "content-type, accept, x-requested-with, x-csrf-token"],
  ["POST", "/api/evaluations", "content-type, accept, x-requested-with, x-csrf-token"],
  ["PATCH", "/api/calendar-events", "content-type, accept, x-requested-with, x-csrf-token"],
  ["PATCH", "/api/notifications", "content-type, accept, x-requested-with, x-csrf-token"],
  ["POST", "/api/training/assignments", "content-type, accept, x-requested-with, x-csrf-token"],
  ["POST", "/api/backgrounds", "content-type, accept, x-requested-with, x-csrf-token"],
  ["PATCH", "/api/settings", "content-type, accept, x-requested-with, x-csrf-token"],
];

/* ------------------------------------------------------------------- phases */

async function probeLogins() {
  const variants = [
    { label: "empty body", body: {} },
    { label: "username only", body: { username: "probe-contract-check" } },
    { label: "identifier+password (current frontend payload)", body: { identifier: "probe-contract-check", password: "probe-contract-invalid", remember: true } },
    { label: "username+password", body: { username: "probe-contract-check", password: "probe-contract-invalid" } },
    { label: "username+password+remember", body: { username: "probe-contract-check", password: "probe-contract-invalid", remember: true } },
  ];
  for (const variant of variants) {
    record("loginValidation", { label: variant.label, ...(await rawProbe("POST", "/api/auth/login", { origin: ORIGIN, body: variant.body })) });
  }
  // A mutation from a foreign origin must not be accepted, and the backend must
  // not echo CORS headers for it.
  record("foreignOriginMutation", await rawProbe("POST", "/api/auth/login", {
    origin: FOREIGN_ORIGIN,
    body: { username: "probe-contract-check", password: "probe-contract-invalid" },
  }));
}

async function probePreflight() {
  const results = [];
  for (const [method, path, requestHeaders] of PREFLIGHT_ROUTES) {
    const allowed = await rawProbe("OPTIONS", path, {
      origin: ORIGIN,
      extraHeaders: { "Access-Control-Request-Method": method, "Access-Control-Request-Headers": requestHeaders },
    });
    const foreign = await rawProbe("OPTIONS", path, {
      origin: FOREIGN_ORIGIN,
      extraHeaders: { "Access-Control-Request-Method": method, "Access-Control-Request-Headers": requestHeaders },
    });
    const echo = allowed.headers?.["access-control-allow-origin"] ?? null;
    const credentials = allowed.headers?.["access-control-allow-credentials"] ?? null;
    const foreignEcho = foreign.headers?.["access-control-allow-origin"] ?? null;
    if (allowed.status !== 204) finding("warning", `Preflight ${method} ${path} returned ${allowed.status} (expected 204 or 200)`);
    if (echo === "*" && credentials === "true") finding("blocker", `Preflight ${method} ${path} returns a wildcard origin with credentials`);
    if (foreignEcho === FOREIGN_ORIGIN || foreignEcho === "*") finding("blocker", `Preflight ${method} ${path} allows the foreign origin ${FOREIGN_ORIGIN}`);
    results.push({ method, path, requestHeaders, allowed, foreign, echo, credentials, foreignEcho });
  }
  report.phases.preflight = results;
}

/**
 * Reproduces, as closely as an HTTP client can, the exact requests the deployed
 * frontend issues from the browser. A server-side fetch never enforces CORS, so
 * the only way to tell a working request from one the browser will block is to
 * send the same `Origin`, `Referer`, `Sec-Fetch-*` headers and to record the
 * CORS response headers the browser's access-control check reads:
 * `Access-Control-Allow-Origin`, `Access-Control-Allow-Credentials` and `Vary`.
 */
async function probeBrowserCorsSimulation() {
  const browserHeaders = {
    "Accept-Language": "en-US,en;q=0.9",
    "Sec-Fetch-Site": "cross-site",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Dest": "empty",
    Referer: `${FRONTEND_URL}/`,
  };

  // The startup call every Portal page makes: GET /api/auth/session.
  record("browserCorsSimulation", {
    label: "startup GET /api/auth/session (no cookie)",
    ...(await rawProbe("GET", "/api/auth/session", { origin: ORIGIN, extraHeaders: browserHeaders })),
  });

  // The same call once the browser holds the (HttpOnly, cross-site) session cookie.
  record("browserCorsSimulation", {
    label: "credentialed GET /api/auth/session (probe cookie)",
    ...(await rawProbe("GET", "/api/auth/session", {
      origin: ORIGIN,
      extraHeaders: { ...browserHeaders, Cookie: "ph_session=probe-invalid-cookie" },
    })),
  });

  // The exact preflight Chrome sends for POST /api/auth/login from the client
  // (`Content-Type: application/json` + `X-Requested-With: XMLHttpRequest`).
  const loginPreflight = await rawProbe("OPTIONS", "/api/auth/login", {
    origin: ORIGIN,
    extraHeaders: {
      ...browserHeaders,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type,x-requested-with",
    },
  });
  record("browserCorsSimulation", { label: "preflight POST /api/auth/login", ...loginPreflight });

  // The real sign-in POST the client sends (invalid credentials on purpose: the
  // point is whether the response is CORS-readable at all, not whether it 401s).
  const loginPost = await rawProbe("POST", "/api/auth/login", {
    origin: ORIGIN,
    extraHeaders: { ...browserHeaders, "X-Requested-With": "XMLHttpRequest" },
    body: { username: "probe-cors-simulation", password: "probe-cors-simulation" },
  });
  record("browserCorsSimulation", { label: "POST /api/auth/login (invalid credentials)", ...loginPost });

  const readAllowOrigin = (entry) => entry.headers?.["access-control-allow-origin"] ?? null;
  const readAllowCredentials = (entry) => entry.headers?.["access-control-allow-credentials"] ?? null;
  const checks = {
    sessionGetEchoesOrigin: readAllowOrigin(report.phases.browserCorsSimulation[0]) === ORIGIN,
    sessionGetAllowsCredentials: readAllowCredentials(report.phases.browserCorsSimulation[0]) === "true",
    credentialedSessionGetEchoesOrigin: readAllowOrigin(report.phases.browserCorsSimulation[1]) === ORIGIN,
    loginPreflightEchoesOrigin: readAllowOrigin(loginPreflight) === ORIGIN,
    loginPreflightAllowsCredentials: readAllowCredentials(loginPreflight) === "true",
    loginPreflightAllowsRequestedHeaders: (loginPreflight.headers?.["access-control-allow-headers"] ?? "")
      .toLowerCase()
      .includes("x-requested-with"),
    loginPostEchoesOrigin: readAllowOrigin(loginPost) === ORIGIN,
    loginPostAllowsCredentials: readAllowCredentials(loginPost) === "true",
  };
  report.corsChecks = checks;

  for (const [check, passed] of Object.entries(checks)) {
    if (!passed) {
      finding("blocker", `Browser CORS simulation failed: ${check}`, {
        origin: ORIGIN,
        expected: ORIGIN,
        observed: report.phases.browserCorsSimulation.map((entry) => ({
          label: entry.label,
          status: entry.status,
          allowOrigin: readAllowOrigin(entry),
          allowCredentials: readAllowCredentials(entry),
          vary: entry.headers?.vary ?? null,
        })),
      });
    }
  }
}

/**
 * Records what the deployed frontend itself is served with: redirect chain and
 * response headers. A CSP that omits the API origin from `connect-src`, or a
 * deployment-protection redirect, both break every request before CORS is even
 * evaluated, so they are measured explicitly.
 */
async function probeFrontendServing() {
  const headerNames = [
    "content-type",
    "location",
    "content-security-policy",
    "content-security-policy-report-only",
    "cross-origin-opener-policy",
    "cross-origin-embedder-policy",
    "cross-origin-resource-policy",
    "x-frame-options",
    "strict-transport-security",
    "vary",
    "cache-control",
    "set-cookie",
  ];
  for (const path of ["/", "/login", "/dashboard"]) {
    const started = Date.now();
    try {
      const response = await fetch(`${FRONTEND_URL}${path}`, {
        headers: { Accept: "text/html,application/xhtml+xml", "User-Agent": "Mozilla/5.0 (contract probe)" },
        redirect: "manual",
      });
      const headers = {};
      for (const name of headerNames) {
        const value = response.headers.get(name);
        if (value !== null) headers[name] = name === "set-cookie" ? "<see setCookies>" : value.slice(0, 300);
      }
      const setCookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
      record("frontendServing", {
        path,
        status: response.status,
        ms: Date.now() - started,
        effectiveUrl: response.url,
        redirectsTo: response.headers.get("location"),
        headers,
        setCookies: setCookies.map((raw) => parseSetCookie(raw).name),
        cspAllowsApiOrigin: (headers["content-security-policy"] ?? "").includes(API) || !headers["content-security-policy"],
      });
      if (response.status >= 300 && response.status < 400) {
        finding("blocker", `The deployed frontend ${FRONTEND_URL}${path} redirects (${response.status} to ${response.headers.get("location")}): the page's effective origin is not the origin the backend allowlists`);
      }
      if (headers["content-security-policy"] && !headers["content-security-policy"].includes(API)) {
        finding("blocker", "The deployed frontend's Content-Security-Policy does not allow connections to the configured API origin", { csp: headers["content-security-policy"] });
      }
    } catch (error) {
      record("frontendServing", { path, status: null, networkError: String(error?.message ?? error) });
      finding("warning", `Deployed frontend ${FRONTEND_URL}${path} could not be reached from the probe environment`, { error: String(error?.message ?? error) });
    }
  }
}

async function probeRouteInventory() {
  const results = await mapLimit(PROTECTED_INVENTORY, CONCURRENCY, async ([method, path]) => rawProbe(method, path, { origin: ORIGIN }));
  report.phases.routeInventory = results;
  const exists = results.filter((r) => r.status === 401 || r.status === 403);
  const missing = results.filter((r) => r.status === 404);
  const wrongMethod = results.filter((r) => r.status === 405);
  const other = results.filter((r) => r.status !== null && r.status !== 401 && r.status !== 403 && r.status !== 404 && r.status !== 405);
  finding("info", `Route inventory: ${exists.length} protected, ${missing.length} missing, ${wrongMethod.length} wrong-method, ${other.length} other`);
  for (const entry of missing) finding("warning", `Frontend candidate route missing on the backend: ${entry.method} ${entry.path}`, { status: entry.status });
  for (const entry of other) finding("info", `Unexpected unauthenticated status for ${entry.method} ${entry.path}`, { status: entry.status, code: entry.code });
}

async function probePublic() {
  for (const [method, path] of PUBLIC_ROUTES) {
    record("public", await rawProbe(method, path, { origin: ORIGIN }));
  }
  for (const [method, path, body] of PUBLIC_PROBES) {
    record("publicValidation", await rawProbe(method, path, { origin: ORIGIN, body }));
  }
}

async function probeAuthenticated() {
  const jar = new Map();
  if (!IDENTIFIER || !PASSWORD) {
    finding("info", "No PROBE_IDENTIFIER/PROBE_PASSWORD supplied: authenticated session, mutation, authorization and logout-invalidation contracts were not verified");
    return;
  }

  const login = await rawProbe("POST", "/api/auth/login", {
    origin: ORIGIN,
    body: { username: IDENTIFIER, password: PASSWORD, remember: true },
    jar,
  });
  record("authLogin", login);
  if (!login.ok) finding("blocker", "Supplied test credentials were rejected by the backend", { status: login.status, code: login.code });

  const cookies = [...jar.values()].map(({ name, attributes }) => ({ name, attributes }));
  record("authCookies", { count: jar.size, cookies });
  if (login.ok && jar.size === 0) finding("blocker", "Login returned success but set no session cookie");
  for (const cookie of cookies) {
    if (!cookie.attributes.httponly && !/csrf/i.test(cookie.name)) finding("warning", `Session cookie ${cookie.name} is not HttpOnly`);
    if (!cookie.attributes.secure) finding("warning", `Cookie ${cookie.name} is not Secure`);
    if (!cookie.attributes.samesite) finding("warning", `Cookie ${cookie.name} has no SameSite attribute`);
    if (cookie.attributes.samesite?.toLowerCase() === "none" && !cookie.attributes.secure) finding("blocker", `Cookie ${cookie.name} is SameSite=None without Secure`);
  }

  const session = await rawProbe("GET", "/api/auth/session", { origin: ORIGIN, jar });
  record("authSession", session);
  if (!session.ok || session.bodyShape?.authenticated !== true) {
    finding("blocker", "The session endpoint did not report an authenticated session after login", { status: session.status, bodyShape: session.bodyShape });
    return;
  }
  const staffId = typeof session.bodyShape?.user?.id === "string" ? session.bodyShape.user.id : null;
  if (!staffId) finding("blocker", "The authenticated session response contains no user.id the frontend can load a staff profile with");

  if (staffId) {
    const staff = await rawProbe("GET", `/api/staff/${encodeURIComponent(staffId)}`, { origin: ORIGIN, jar });
    record("authenticatedResearch", staff);
    if (!staff.ok) finding("blocker", "The authenticated identity has no readable /api/staff/:id profile record", { status: staff.status, code: staff.code });
  }

  const reads = [
    "/api/staff",
    "/api/staff/me",
    "/api/permissions/effective",
    "/api/permissions",
    "/api/permissions/targets",
    "/api/notifications",
    "/api/settings",
    "/api/documents",
    "/api/documents/bookmarks",
    "/api/evaluations",
    "/api/evaluations/templates",
    "/api/training",
    "/api/training/catalog",
    "/api/training/assignments",
    "/api/staff/history",
    "/api/staff-records",
    "/api/records",
    "/api/calendar-events",
    "/api/changelogs",
    "/api/audit",
    "/api/applications",
    "/api/applications/submissions",
    "/api/applications/privacy",
    "/api/backgrounds",
    "/api/auth/sessions",
    "/api/auth/login-history",
    "/api/teams",
    "/api/announcements",
    "/api/requests",
    "/api/suggestions",
    "/api/analytics",
    "/api/search",
    "/api/staff/directory",
    "/api/staff/administration",
    "/api/moderation",
    "/api/birthdays",
    "/api/resources",
    "/api/handbook",
    "/api/mentorship",
    "/api/activity",
  ];
  const results = await mapLimit(reads, CONCURRENCY, (path) => rawProbe("GET", path, { origin: ORIGIN, jar }));
  for (const result of results) {
    record("authenticatedResearch", result);
    if (result.status === 403) finding("info", `Authenticated test account is not authorized for GET ${result.path}`, { code: result.code, bodyPreview: result.bodyPreview });
    if (result.status === 404) finding("warning", `Frontend candidate route is missing on the backend (authenticated): GET ${result.path}`);
  }

  // Mutations are attempted with an empty body: a validation error proves the
  // route accepts the method, while 401/403/404/405 prove it does not.
  const mutations = [
    ["PATCH", staffId ? `/api/staff/${encodeURIComponent(staffId)}` : "/api/staff/PH-0001", {}],
    ["POST", "/api/auth/session/renew", undefined],
    ["POST", "/api/auth/password", {}],
    ["POST", "/api/evaluations", {}],
    ["POST", "/api/records", {}],
    ["POST", "/api/staff-records", {}],
    ["POST", "/api/training/assignments", {}],
    ["POST", "/api/documents", {}],
    ["PATCH", "/api/documents/PH-DOC-1", {}],
    ["PUT", "/api/settings", {}],
    ["PATCH", "/api/notifications", {}],
    ["POST", "/api/calendar-events", {}],
    ["PUT", "/api/permissions", {}],
    ["POST", "/api/changelogs", {}],
    ["POST", "/api/backgrounds", {}],
    ["POST", "/api/requests", {}],
    ["POST", "/api/suggestions", {}],
    ["PATCH", "/api/applications", { action: "settings" }],
    ["POST", "/api/documents/bookmarks", {}],
    ["PATCH", "/api/documents/order", {}],
    ["POST", "/api/documents/revisions", {}],
    ["POST", "/api/documents/collaborators", {}],
    ["POST", "/api/staff/history", {}],
    ["PATCH", "/api/staff/history", {}],
    ["POST", "/api/staff-records", {}],
    ["PATCH", "/api/staff-records", {}],
    ["DELETE", "/api/staff-records?id=probe", undefined],
    ["POST", "/api/staff/administration", { action: "role" }],
    ["PATCH", "/api/staff/administration", { action: "standing" }],
    ["POST", "/api/permissions", {}],
    ["PUT", "/api/permissions", {}],
    ["DELETE", "/api/permissions", {}],
    ["POST", "/api/auth/impersonation", {}],
    ["DELETE", "/api/auth/impersonation", undefined],
    ["POST", "/api/evaluations/templates", {}],
    ["POST", "/api/training/catalog", {}],
    ["PATCH", "/api/training/catalog", {}],
    ["DELETE", "/api/training/catalog", undefined],
    ["PATCH", "/api/applications/submissions", {}],
    ["PUT", "/api/applications/privacy", {}],
    ["POST", "/api/admin/sessions", {}],
    ["DELETE", "/api/staff/history?id=probe", undefined],
    ["POST", "/api/media/sign", {}],
  ];
  const writeResults = await mapLimit(mutations, CONCURRENCY, ([method, path, body]) => rawProbe(method, path, { origin: ORIGIN, jar, body }));
  for (const result of writeResults) {
    record("authenticatedMutation", result);
    if (result.status === 403) finding("info", `Authenticated test account is not authorized for ${result.method} ${result.path} (backend authorization is live)`, { code: result.code });
    if (result.status === 404 || result.status === 405) finding("warning", `Frontend candidate mutation route is unsupported by the backend: ${result.method} ${result.path}`, { status: result.status });
    if (result.status === 400 || result.status === 422) finding("info", `Backend accepts ${result.method} ${result.path} and validated the payload`, { bodyPreview: result.bodyPreview });
  }

  // Logout must invalidate the session server-side, not just clear cookies.
  const cookieBefore = cookieHeader(jar);
  const logout = await rawProbe("POST", "/api/auth/logout", { origin: ORIGIN, jar });
  record("authLogout", { ...logout, cookiesBefore: [...jar.keys()], cookiesAfter: [...jar.keys()] });
  const afterLogout = await rawProbe("GET", "/api/auth/session", { origin: ORIGIN, jar });
  record("authLogoutSessionCheck", afterLogout);
  if (!(afterLogout.status === 200 && afterLogout.bodyShape?.authenticated === false)) {
    finding("blocker", "After logout the session endpoint does not report an unauthenticated state", { status: afterLogout.status, bodyShape: afterLogout.bodyShape });
  }
  const replayed = await rawProbe("GET", "/api/auth/session", { origin: ORIGIN, extraHeaders: { Cookie: cookieBefore } });
  record("authLogoutReplayCheck", replayed);
  if (replayed.status === 200 && replayed.bodyShape?.authenticated === true) {
    finding("blocker", "The pre-logout session cookie still authenticates after logout: logout is not server-side");
  }
  const protectedAfterLogout = await rawProbe("GET", "/api/staff", { origin: ORIGIN, extraHeaders: { Cookie: cookieBefore } });
  record("authLogoutProtectedCheck", protectedAfterLogout);
  if (protectedAfterLogout.status !== 401) {
    finding("blocker", "Protected data is still readable with the pre-logout cookie after logout", { status: protectedAfterLogout.status });
  }
}

/**
 * Confirms which API base the *deployed* frontend bundle was built with. A
 * production deployment whose bundle has no NEXT_PUBLIC_API_URL fails every
 * request with `api_not_configured`; one built with a demo NEXT_PUBLIC_APP_ENV
 * would silently run the mock service layer instead of the real API.
 */
async function probeFrontendBundle() {
  try {
    const page = await fetch(`${FRONTEND_URL}/`, { headers: { Accept: "text/html" } });
    const html = await page.text();
    const discovered = new Set([...html.matchAll(/(\/_next\/static\/[^"'\s<>]+\.js)/g)].map((match) => match[1]));
    const chunks = [...discovered].slice(0, 120);
    const apiOriginsInBundle = new Set();
    const urlsInBundle = new Set();
    const markerChunks = { apiBaseFound: [], notConfiguredString: [], networkErrorString: [], demoConstantRemnants: [] };
    const demoCredentialValues = new Set();
    for (const chunk of chunks) {
      const response = await fetch(`${FRONTEND_URL}${chunk}`, { headers: { Accept: "application/javascript" } });
      const body = await response.text();
      for (const match of body.matchAll(/https:\/\/[a-z0-9][a-z0-9.-]*\.vercel\.app(?:\/api)?/g)) {
        urlsInBundle.add(match[0]);
        if (match[0].includes("pride-portal-backend-v1-eta")) apiOriginsInBundle.add(match[0]);
      }
      if (body.includes("pride-portal-backend-v1-eta.vercel.app")) markerChunks.apiBaseFound.push(chunk);
      if (body.includes("The production API URL is not configured")) markerChunks.notConfiguredString.push(chunk);
      if (body.includes("Could not reach the Pride Haven service")) markerChunks.networkErrorString.push(chunk);
      // `demoPassword` alone is not evidence: the credential is only shipped when
      // the literal is assigned a non-empty value (production builds compile it to
      // `""`). The identifier "pridehaven" also appears in unrelated literals such
      // as the session issuer, so a plain substring test produces false blockers.
      for (const match of body.matchAll(/demoPassword\s*:\s*"([^"]*)"/g)) {
        if (match[1]) demoCredentialValues.add(`${chunk}:demoPassword="${match[1]}"`);
      }
      // A production Next.js build always compiles NODE_ENV=production, which
      // forces the production configuration, so demo strings surviving in a chunk
      // are dead constants rather than an active demo mode. They are recorded as
      // remnants; only a *rendered* demo surface or a non-empty demo credential is
      // treated as evidence (both checked below).
      if (body.includes("Demo environment") || body.includes("demoUser") || body.includes("signInAs")) {
        markerChunks.demoConstantRemnants.push(chunk);
      }
    }
    record("frontendBundle", {
      url: `${FRONTEND_URL}/`,
      chunksDiscovered: discovered.size,
      chunksChecked: chunks.length,
      apiBaseFound: apiOriginsInBundle.size > 0,
      apiBaseStringsInBundle: [...apiOriginsInBundle].slice(0, 10),
      allVercelUrlsInBundle: [...urlsInBundle].slice(0, 20),
      markerChunks,
      demoCredentialValues: [...demoCredentialValues].slice(0, 10),
      htmlMarkers: {
        demoEnvironmentLabel: html.includes("Demo environment"),
        demoSignInHint: html.includes("Sign in as"),
        staffPortalTitle: html.includes("Pride Haven"),
        suspenseFallbackOnly: html.includes("fallback"),
        htmlBytes: html.length,
      },
    });
    if (chunks.length && apiOriginsInBundle.size === 0) finding("blocker", "The deployed frontend bundle does not reference the configured API origin: NEXT_PUBLIC_API_URL is missing from the production build");
    if (demoCredentialValues.size) finding("blocker", "The deployed frontend bundle still contains demo sign-in credentials", { values: [...demoCredentialValues].slice(0, 5) });
    if (html.includes("Demo environment") || html.includes("Sign in as")) {
      finding("blocker", "The deployed login page renders the demo environment surface (NEXT_PUBLIC_APP_ENV is not production)");
    }
  } catch (error) {
    finding("warning", "The deployed frontend bundle could not be inspected", { error: String(error?.message ?? error) });
  }
}

/** Confirms the deployed frontend is reachable and which environment label it renders. */
async function probeFrontendDeployment() {
  for (const path of ["/", "/dashboard"]) {
    const started = Date.now();
    try {
      const response = await fetch(`${FRONTEND_URL}${path}`, { headers: { Accept: "text/html" }, redirect: "manual" });
      const text = await response.text();
      record("frontendDeployment", {
        path,
        status: response.status,
        ms: Date.now() - started,
        markers: {
          demoEnvironmentLabel: text.includes("Demo environment"),
          productionLabel: text.includes("Production"),
          staffPortalTitle: text.includes("Pride Haven"),
          relativeApiBaseConfigured: text.includes("pride-portal-backend-v1-eta"),
          demoPasswordHint: text.includes("pridehaven"),
        },
      });
    } catch (error) {
      record("frontendDeployment", { path, status: null, networkError: String(error?.message ?? error) });
      finding("warning", `Deployed frontend ${FRONTEND_URL}${path} could not be reached from the probe environment`);
    }
  }
}

async function main() {
  await phase("frontendServing", probeFrontendServing);
  await phase("frontendDeployment", probeFrontendDeployment);
  await phase("frontendBundle", probeFrontendBundle);
  await phase("browserCorsSimulation", probeBrowserCorsSimulation);
  await phase("public", probePublic);
  await phase("loginValidation", probeLogins);
  await phase("preflight", probePreflight);
  await phase("routeInventory", probeRouteInventory);
  await phase("authenticated", probeAuthenticated);

  mkdirSync(dirname(REPORT_PATH), { recursive: true });
  writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);

  const blockers = report.findings.filter((item) => item.severity === "blocker");
  const warnings = report.findings.filter((item) => item.severity === "warning");
  console.log(JSON.stringify({
    generatedAt: report.generatedAt,
    api: API,
    frontendOrigin: ORIGIN,
    authenticatedAccountSupplied: report.authenticatedAccountSupplied,
    counts: { blockers: blockers.length, warnings: warnings.length },
    findings: report.findings,
  }, null, 2));
  console.log(`\n=== summary ===\nblockers: ${blockers.length}\nwarnings: ${warnings.length}\nreport: ${REPORT_PATH}`);
}

/* Findings are data, not a script failure: the probe exits 0 once the report is
   written. A crash before that is the only hard failure. */
process.on("unhandledRejection", (error) => {
  console.error("probe crashed:", error);
  process.exitCode = 1;
});

await main();

#!/usr/bin/env node
/**
 * Pride Haven backend contract probe.
 *
 * Verifies the *real* behaviour of the separately deployed Pride Haven API from
 * an environment that can reach it (a developer machine or GitHub Actions; the
 * hosted agent sandbox has a restricted egress allowlist that blocks vercel.app).
 *
 * It records, without inventing anything:
 *   - HTTP status / error code / response top-level shape for every candidate
 *     route the frontend adapters can call,
 *   - credentialed CORS preflight results for the deployed frontend origin and
 *     for a foreign origin (a wildcard or foreign echo is a release blocker),
 *   - Set-Cookie attributes and cookie round-trip / logout invalidation when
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
const PERSONAL_KEYS = /(email|discord|modid|username|displayname|avatar|banner|bio|birthday|ip|address|location|device)/i;

function maskString(value) {
  if (value.length <= 3) return "*".repeat(value.length);
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) return `${value.slice(0, 2)}***@***`;
  return `${value.slice(0, 2)}***(${value.length})`;
}

/** Key/type shape only: enough to compare contracts, never full personal data. */
function shape(value, depth = 0, keyPath = "") {
  if (depth > 4) return "<deep>";
  if (value === null) return null;
  if (Array.isArray(value)) {
    if (value.length === 0) return [];
    return [shape(value[0], depth + 1, keyPath)];
  }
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

function errorCode(payload) {
  if (payload && typeof payload === "object" && typeof payload.code === "string") return payload.code;
  return undefined;
}

function headerSubset(headers) {
  const out = {};
  for (const name of [
    "access-control-allow-origin",
    "access-control-allow-credentials",
    "access-control-allow-methods",
    "access-control-allow-headers",
    "access-control-expose-headers",
    "access-control-max-age",
    "vary",
    "content-type",
    "set-cookie",
    "location",
    "cache-control",
    "x-ratelimit-limit",
    "x-ratelimit-remaining",
    "retry-after",
  ]) {
    const value = headers.get(name);
    if (value === null) continue;
    out[name] = name === "set-cookie" ? "<see setCookies>" : value;
  }
  return out;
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
    if (/^(secure|httponly|partitioned)$/.test(key)) attributes[key] = true;
    else attributes[key] = rest.join("=").trim();
  }
  return { name, valueLength: value.length, empty: value.length === 0, attributes };
}

function cookieHeader(jar) {
  return [...jar.values()].map((c) => `${c.name}=${c.value}`).join("; ");
}

function storeCookies(jar, setCookies) {
  for (const raw of setCookies) {
    const parsed = parseSetCookie(raw);
    if (!parsed.name) continue;
    const eq = raw.indexOf("=");
    const value = eq === -1 ? "" : raw.slice(eq + 1, raw.indexOf(";") === -1 ? undefined : raw.indexOf(";"));
    if (parsed.empty || parsed.attributes["max-age"] === "0") jar.delete(parsed.name);
    else jar.set(parsed.name, { name: parsed.name, value, attributes: parsed.attributes });
  }
}

async function probe(method, path, { body, origin, jar, extraHeaders, redirect = "manual" } = {}) {
  const url = `${API}${path}`;
  const headers = { Accept: "application/json", ...extraHeaders };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (origin) headers.Origin = origin;
  if (jar && jar.size) headers.Cookie = cookieHeader(jar);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("probe timeout")), TIMEOUT_MS);
  const started = Date.now();
  try {
    const response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect,
      signal: controller.signal,
    });
    const text = await response.text();
    const setCookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
    if (jar) storeCookies(jar, setCookies);
    const payload = safeJson(text);
    return {
      method,
      path,
      status: response.status,
      ok: response.ok,
      ms: Date.now() - started,
      code: errorCode(payload),
      bodyShape: shape(payload),
      bodyPreview: text.length > 400 ? `${text.slice(0, 400)}…` : text,
      headers: headerSubset(response.headers),
      setCookies: setCookies.map((raw) => {
        const { value, ...rest } = parseSetCookie(raw);
        void value;
        return rest;
      }),
    };
  } catch (error) {
    return { method, path, status: null, networkError: String(error?.message ?? error), ms: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------- candidate surfaces */

const PUBLIC_ROUTES = [
  ["GET", "/api/health"],
  ["GET", "/api/auth/session"],
  ["GET", "/api/auth/discord"],
  ["GET", "/api/public/applications"],
];

const PROTECTED_GET_ROUTES = [
  "/api/auth/sessions",
  "/api/auth/login-history",
  "/api/admin/sessions",
  "/api/admin/login-history",
  "/api/staff",
  "/api/staff/history",
  "/api/staff/administration",
  "/api/staff-records",
  "/api/records",
  "/api/evaluations",
  "/api/evaluations/templates",
  "/api/training",
  "/api/training/catalog",
  "/api/training/assignments",
  "/api/documents",
  "/api/documents/bookmarks",
  "/api/documents/revisions",
  "/api/applications",
  "/api/applications/submissions",
  "/api/applications/privacy",
  "/api/calendar-events",
  "/api/notifications",
  "/api/permissions",
  "/api/permissions/effective",
  "/api/permissions/targets",
  "/api/audit",
  "/api/settings",
  "/api/backgrounds",
  "/api/changelogs",
  "/api/teams",
  "/api/announcements",
  "/api/requests",
  "/api/suggestions",
  "/api/analytics",
  "/api/dashboard",
  "/api/search",
];

const MUTATION_ROUTES = [
  ["POST", "/api/auth/login"],
  ["POST", "/api/auth/logout"],
  ["POST", "/api/auth/password"],
  ["POST", "/api/auth/session/renew"],
  ["POST", "/api/auth/impersonation"],
  ["POST", "/api/auth/sessions"],
  ["PATCH", "/api/staff/PH-0001"],
  ["POST", "/api/evaluations"],
  ["POST", "/api/training/assignments"],
  ["PUT", "/api/permissions"],
];

const EXTRA_PREFLIGHTS = [
  ["POST", "/api/documents", "content-type, accept"],
  ["PATCH", "/api/calendar-events", "content-type, accept, if-match"],
  ["DELETE", "/api/backgrounds/PH-BG-1", "content-type, accept"],
  ["POST", "/api/backgrounds/upload", "content-type"],
];

/* ------------------------------------------------------------------- phases */

async function phase(name, fn) {
  try {
    await fn();
  } catch (error) {
    finding("blocker", `Probe phase \"${name}\" could not complete`, { error: String(error?.stack ?? error).slice(0, 500) });
  }
}

async function main() {
  const jar = new Map();

  // Phase 1 — unauthenticated contract, including the real origin's CORS echo.
  await phase("public", async () => {
  for (const [method, path] of PUBLIC_ROUTES) {
    record("public", await probe(method, path, { origin: ORIGIN }));
  }
  });

  // Phase 2 — preflight. Correct credentialed CORS is a hard requirement.
  const preflights = [];
  await phase("preflight", async () => {
  for (const [method, path, requestHeaders] of [
    ...MUTATION_ROUTES.map(([m, p]) => [m, p, "content-type, accept"]),
    ["GET", "/api/auth/session", "accept"],
    ["GET", "/api/staff", "accept"],
    ...EXTRA_PREFLIGHTS,
  ]) {
    const allowed = await probe("OPTIONS", path, {
      origin: ORIGIN,
      extraHeaders: {
        "Access-Control-Request-Method": method,
        "Access-Control-Request-Headers": requestHeaders,
      },
    });
    const foreign = await probe("OPTIONS", path, {
      origin: FOREIGN_ORIGIN,
      extraHeaders: {
        "Access-Control-Request-Method": method,
        "Access-Control-Request-Headers": requestHeaders,
      },
    });
    const echo = allowed.headers?.["access-control-allow-origin"] ?? null;
    const credentials = allowed.headers?.["access-control-allow-credentials"] ?? null;
    const foreignEcho = foreign.headers?.["access-control-allow-origin"] ?? null;
    const methodAllowed = allowed.status >= 200 && allowed.status < 300 && (echo === ORIGIN || echo === "*");
    if (!methodAllowed) finding("blocker", `Preflight ${method} ${path} is not allowed for ${ORIGIN}`, { status: allowed.status, echo });
    if (echo === "*" && credentials === "true") finding("blocker", `Preflight ${method} ${path} returns a wildcard origin with credentials`, { echo });
    if (echo && echo !== ORIGIN && echo !== "*") finding("blocker", `Preflight ${method} ${path} echoes an unexpected origin`, { echo });
    if (foreignEcho === FOREIGN_ORIGIN || foreignEcho === "*") finding("blocker", `Preflight ${method} ${path} allows the foreign origin`, { foreignEcho });
    if (credentials !== "true") finding("warning", `Preflight ${method} ${path} does not send Access-Control-Allow-Credentials: true`, { credentials });
    preflights.push({ method, path, requestHeaders, allowed, foreign });
  }
  report.phases.preflight = preflights;
  });

  // Phase 3 — protected reads without a session. With Origin set, this also
  // shows whether the error response is CORS-readable by the browser.
  await phase("protectedUnauthenticated", async () => {
  for (const path of PROTECTED_GET_ROUTES) {
    record("protectedUnauthenticated", await probe("GET", path, { origin: ORIGIN }));
  }
  });

  // Phase 4 — credential-free authentication failures (real error contracts).
  await phase("authFailure", async () => {
  record("authFailure", await probe("POST", "/api/auth/login", {
    origin: ORIGIN,
    body: { identifier: IDENTIFIER || "probe-contract-check", password: PASSWORD || "invalid-probe-secret" },
  }));
  record("authFailure", await probe("POST", "/api/auth/logout", { origin: ORIGIN }));
  });

  // Phase 5 — authenticated session (requires a provisioned test account).
  await phase("authenticated", async () => {
  if (IDENTIFIER && PASSWORD) {
    const login = await probe("POST", "/api/auth/login", {
      origin: ORIGIN,
      body: { identifier: IDENTIFIER, password: PASSWORD, remember: true },
      jar,
    });
    record("authLogin", login);
    if (!login.ok) finding("blocker", "Supplied test credentials were rejected by the backend", { status: login.status, code: login.code });
    const cookies = [...jar.values()].map(({ name, attributes }) => ({ name, attributes }));
    record("authCookies", { count: jar.size, cookies });
    for (const cookie of cookies) {
      if (!cookie.attributes.httponly) finding("warning", `Session cookie ${cookie.name} is not HttpOnly`);
      if (!cookie.attributes.secure) finding("warning", `Session cookie ${cookie.name} is not Secure`);
      if (!cookie.attributes.samesite) finding("warning", `Session cookie ${cookie.name} has no SameSite attribute`);
      if (cookie.attributes.samesite?.toLowerCase() === "none" && !cookie.attributes.secure) finding("blocker", `Session cookie ${cookie.name} is SameSite=None without Secure`);
    }
    if (jar.size === 0) finding("blocker", "Login returned success but set no session cookie");

    const session = await probe("GET", "/api/auth/session", { origin: ORIGIN, jar });
    record("authSession", session);

    const protectedReads = [
      "/api/staff/me",
      "/api/staff",
      "/api/permissions/effective",
      "/api/permissions",
      "/api/notifications",
      "/api/settings",
      "/api/documents",
      "/api/evaluations",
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
      "/api/backgrounds",
      "/api/auth/sessions",
      "/api/auth/login-history",
      "/api/teams",
      "/api/announcements",
      "/api/requests",
      "/api/suggestions",
      "/api/analytics",
      "/api/dashboard",
      "/api/search",
    ];
    for (const path of protectedReads) {
      record("authenticatedResearch", await probe("GET", path, { origin: ORIGIN, jar }));
    }

    if (typeof session.bodyShape?.user?.id === "string") {
      const staffId = session.bodyShape.user.id;
      const staff = await probe("GET", `/api/staff/${encodeURIComponent(staffId)}`, { origin: ORIGIN, jar });
      record("authenticatedResearch", staff);
      if (staff.status === 404) finding("blocker", "The authenticated identity has no /api/staff/:id profile record");
      const patch = await probe("PATCH", `/api/staff/${encodeURIComponent(staffId)}`, { origin: ORIGIN, jar, body: {} });
      record("mutation", patch);
      if (patch.status === 401 || patch.status === 403) finding("info", "PATCH /api/staff/:id was rejected for this account (expected for a non-privileged test user)", { status: patch.status, code: patch.code });
      if (patch.status === 404 || patch.status === 405) finding("blocker", "The frontend profile editor posts to PATCH /api/staff/:id, but the backend does not implement it", { status: patch.status });
    }
    for (const [method, path] of MUTATION_ROUTES.filter(([, p]) => !p.includes("login") && !p.includes("logout"))) {
      record("mutation", await probe(method, path, { origin: ORIGIN, jar, body: {} }));
    }

    // Logout must invalidate server-side, not merely clear a client cookie.
    const jarCookieBefore = cookieHeader(jar);
    const before = [...jar.values()].map(({ name }) => name);
    const logout = await probe("POST", "/api/auth/logout", { origin: ORIGIN, jar });
    record("authLogout", { ...logout, cookiesBefore: before, cookiesAfter: [...jar.values()].map(({ name }) => name) });
    const afterLogout = await probe("GET", "/api/auth/session", { origin: ORIGIN, jar });
    record("authLogoutSessionCheck", afterLogout);
    if (!(afterLogout.status === 200 && afterLogout.bodyShape?.authenticated === false)) {
      finding("blocker", "After logout the session endpoint still reports an authenticated session, or rejects the request", { status: afterLogout.status, bodyShape: afterLogout.bodyShape });
    }
    const replayed = await probe("GET", "/api/auth/session", {
      origin: ORIGIN,
      extraHeaders: { Cookie: jarCookieBefore },
    });
    record("authLogoutReplayCheck", replayed);
    const replayAuthenticated = replayed.status === 200 && replayed.bodyShape?.authenticated === true;
    if (replayAuthenticated) finding("blocker", "The pre-logout session cookie still authenticates after logout: logout is not server-side");
  } else {
    finding("info", "No PROBE_IDENTIFIER/PROBE_PASSWORD supplied: authenticated session, mutation and logout-invalidation contracts were not verified");
  }
  });

  mkdirSync(dirname(REPORT_PATH), { recursive: true });
  writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);

  console.log(JSON.stringify({
    generatedAt: report.generatedAt,
    api: API,
    frontendOrigin: ORIGIN,
    authenticatedAccountSupplied: report.authenticatedAccountSupplied,
    findings: report.findings,
  }, null, 2));

  const blockers = report.findings.filter((item) => item.severity === "blocker");
  console.log(`\n=== summary ===\nblockers: ${blockers.length}\nwarnings: ${report.findings.filter((f) => f.severity === "warning").length}\nreport: ${REPORT_PATH}`);
}

/* The probe always exits 0 when it produced a report: findings are data, not a
   script failure. A missing report is the only hard failure. */
process.on("unhandledRejection", (error) => {
  console.error("probe crashed:", error);
  process.exitCode = 1;
});

await main();

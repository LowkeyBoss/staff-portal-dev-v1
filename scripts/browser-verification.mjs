#!/usr/bin/env node
/**
 * Pride Haven browser verification.
 *
 * Drives the *deployed* frontend in a real Chromium instance and verifies, from
 * the browser's own security context, the things an HTTP-only probe cannot:
 *
 *   1. the deployed bundle actually talks to the configured backend origin,
 *   2. credentialed CORS works for real (preflight + cookie-bearing requests),
 *   3. sign-in through the real form establishes a backend-owned HttpOnly cookie,
 *   4. the CSRF double-submit header is required for mutations,
 *   5. authorization decisions come from the backend (403/401, not UI hiding),
 *   6. sign-out revokes the session server-side (a replayed cookie is dead),
 *   7. the dashboard renders for an authenticated account without client errors.
 *
 * Playwright is intentionally not a project dependency:
 *   npm i --no-save playwright && npx playwright install --with-deps chromium
 *   PW_IDENTIFIER=user PW_PASSWORD=secret node scripts/browser-verification.mjs
 *
 * Environment:
 *   PW_FRONTEND_URL   default https://staff-portal-dev-v1.vercel.app
 *   PW_API_URL        default https://pride-portal-backend-v1-eta.vercel.app
 *   PW_IDENTIFIER     optional test account (authenticated phases are skipped without it)
 *   PW_PASSWORD       optional test account password
 *   PW_REPORT         default artifacts/browser-verification-report.json
 *   PW_SCREENSHOTS    default artifacts/screenshots
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const FRONTEND = (process.env.PW_FRONTEND_URL ?? "https://staff-portal-dev-v1.vercel.app").replace(/\/+$/, "");
const API = (process.env.PW_API_URL ?? "https://pride-portal-backend-v1-eta.vercel.app").replace(/\/+$/, "");
const IDENTIFIER = (process.env.PW_IDENTIFIER ?? "").trim();
const PASSWORD = process.env.PW_PASSWORD ?? "";
const REPORT_PATH = resolve(process.env.PW_REPORT ?? "artifacts/browser-verification-report.json");
const SCREENSHOT_DIR = resolve(process.env.PW_SCREENSHOTS ?? "artifacts/screenshots");
const HEADLESS = process.env.PW_HEADLESS !== "false";

const report = {
  generatedAt: new Date().toISOString(),
  frontend: FRONTEND,
  api: API,
  authenticatedAccountSupplied: Boolean(IDENTIFIER && PASSWORD),
  steps: {},
  apiTraffic: [],
  consoleErrors: [],
  findings: [],
};

const finding = (severity, message, detail) => report.findings.push({ severity, message, ...(detail === undefined ? {} : { detail }) });
const step = (name, value) => { report.steps[name] = value; };

let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  console.error("Playwright is required: npm i --no-save playwright && npx playwright install --with-deps chromium");
  process.exit(2);
}

const sanitize = (value, depth = 0) => {
  if (depth > 4) return "<deep>";
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.slice(0, 3).map((item) => sanitize(item, depth + 1));
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (/(password|token|secret|session|cookie|csrf)/i.test(key)) { out[key] = "<masked>"; continue; }
    out[key] = sanitize(item, depth + 1);
  }
  return out;
};

const browser = await chromium.launch({ headless: HEADLESS });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();

page.on("console", (message) => {
  if (message.type() === "error") report.consoleErrors.push(message.text().slice(0, 300));
});
page.on("pageerror", (error) => report.consoleErrors.push(`pageerror: ${String(error.message).slice(0, 300)}`));
page.on("response", async (response) => {
  const url = response.url();
  if (!url.startsWith(API)) return;
  const entry = {
    method: response.request().method(),
    path: url.slice(API.length),
    status: response.status(),
    type: response.request().resourceType(),
  };
  report.apiTraffic.push(entry);
});

mkdirSync(SCREENSHOT_DIR, { recursive: true });

/** Performs a credentialed request from inside the page (the browser owns cookies + CORS). */
async function inPageRequest(path, init = undefined) {
  return page.evaluate(async ({ api, path, init }) => {
    const response = await fetch(`${api}/api${path}`, {
      credentials: "include",
      headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}) },
      ...init,
    });
    const text = await response.text();
    return { status: response.status, body: text.slice(0, 400) };
  }, { api: API, path, init });
}

const apiCookies = async () => (await context.cookies(API)).map((cookie) => ({
  name: cookie.name,
  httpOnly: cookie.httpOnly,
  secure: cookie.secure,
  sameSite: cookie.sameSite,
  path: cookie.path,
  domain: cookie.domain,
  expires: cookie.expires,
}));

const csrfValue = async () => (await context.cookies(API)).find((cookie) => cookie.name === "ph_csrf")?.value ?? null;

async function screenshot(name) {
  const file = `${SCREENSHOT_DIR}/${name}.png`;
  try { await page.screenshot({ path: file, fullPage: false }); return file; } catch { return null; }
}

async function run() {
  // ---------------------------------------------------------------- login page
  await page.goto(`${FRONTEND}/`, { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.waitForTimeout(6000);
  step("loginPage", {
    url: page.url(),
    title: await page.title(),
    hasUsernameField: await page.locator("#identifier").count() > 0,
    hasPasswordField: await page.locator("#password").count() > 0,
    visibleText: (await page.locator("body").innerText()).slice(0, 600),
    screenshot: await screenshot("01-login"),
    apiTraffic: report.apiTraffic.slice(),
  });
  if (!report.apiTraffic.some((entry) => entry.path.startsWith("/api/auth/session"))) {
    finding("blocker", "The deployed frontend never called GET /api/auth/session on startup: it is not wired to the backend (NEXT_PUBLIC_API_URL missing or a non-production build)");
  }
  if (/not configured/i.test(report.steps.loginPage.visibleText)) {
    finding("blocker", "The deployed frontend reports that the production API URL is not configured");
  }

  // ------------------------------------------------- unauthenticated contract
  step("unauthenticatedSession", await inPageRequest("/auth/session"));

  if (!IDENTIFIER || !PASSWORD) {
    finding("info", "No PW_IDENTIFIER/PW_PASSWORD supplied: sign-in, cookie, CSRF, authorization, mutation and sign-out phases were skipped");
    return;
  }

  // ------------------------------------------------------------------- sign in
  if (report.steps.loginPage.hasUsernameField) {
    await page.fill("#identifier", IDENTIFIER);
    await page.fill("#password", PASSWORD);
    await page.click("button[type=submit]");
    try {
      await page.waitForURL(/\/dashboard/, { timeout: 30_000 });
    } catch {
      /* fall through: the assertions below report the real state */
    }
    await page.waitForTimeout(4000);
  }
  step("afterSignIn", {
    url: page.url(),
    visibleText: (await page.locator("body").innerText()).slice(0, 800),
    screenshot: await screenshot("02-dashboard"),
    apiTraffic: report.apiTraffic.slice(),
  });
  if (!/\/dashboard/.test(page.url())) finding("blocker", "Signing in with the supplied account did not reach the dashboard", { url: page.url() });

  // -------------------------------------------------------------------- cookies
  let cookies = await apiCookies();
  step("cookiesAfterSignIn", cookies);
  const sessionCookie = cookies.find((cookie) => cookie.name === "ph_session");
  const csrfCookie = cookies.find((cookie) => cookie.name === "ph_csrf");
  if (!sessionCookie) finding("blocker", "Sign-in did not store the ph_session cookie in a real browser");
  else {
    if (!sessionCookie.httpOnly) finding("blocker", "ph_session is readable by JavaScript (not HttpOnly)");
    if (!sessionCookie.secure) finding("blocker", "ph_session is not Secure");
    if (sessionCookie.sameSite !== "None") finding("warning", `ph_session SameSite is ${sessionCookie.sameSite}, expected None for a cross-site frontend/API deployment`);
  }
  if (!csrfCookie) finding("blocker", "Sign-in did not store the ph_csrf double-submit cookie");
  else if (csrfCookie.httpOnly) finding("warning", "ph_csrf is HttpOnly: the double-submit header cannot be produced in the browser");

  step("authenticatedSession", await inPageRequest("/auth/session"));

  // ------------------------------------------------------------------------ CSRF
  const renewWithoutCsrf = await inPageRequest("/auth/session/renew", { method: "POST" });
  const token = await csrfValue();
  const renewWithCsrf = await inPageRequest("/auth/session/renew", {
    method: "POST",
    headers: token ? { "X-CSRF-Token": token, "X-Requested-With": "XMLHttpRequest" } : { "X-Requested-With": "XMLHttpRequest" },
  });
  step("csrf", { renewWithoutCsrf, renewWithCsrf, tokenAvailable: Boolean(token) });
  if (renewWithoutCsrf.status >= 200 && renewWithoutCsrf.status < 300) {
    finding("warning", "A cookie-authenticated mutation succeeded without the CSRF header; the backend does not require double-submit protection");
  }
  if (token && !(renewWithCsrf.status >= 200 && renewWithCsrf.status < 300)) {
    finding("blocker", "A mutation with the ph_csrf double-submit header was rejected", { status: renewWithCsrf.status, body: renewWithCsrf.body });
  }

  // ------------------------------------------------------------- authorization
  const authorization = {};
  for (const [label, path, expected] of [
    ["admin sessions", "/admin/sessions", [200, 403]],
    ["staff directory", "/staff", [200, 403]],
    ["audit log", "/audit", [200, 403]],
    ["permission targets", "/permissions/targets", [200, 403]],
  ]) {
    const response = await inPageRequest(path);
    authorization[label] = response;
    if (response.status === 401) finding("blocker", `An authenticated browser session was rejected with 401 for ${path}`);
    if (response.status === 500 || response.status >= 502) finding("warning", `The backend returned ${response.status} for ${path}`);
    if (!expected.includes(response.status) && response.status < 500) {
      finding("info", `GET ${path} returned ${response.status} for this account`, { body: response.body });
    }
  }
  step("authorization", authorization);

  // ------------------------------------------------------------ dashboard data
  step("dashboard", {
    url: page.url(),
    visibleText: (await page.locator("body").innerText()).slice(0, 1000),
    screenshot: await screenshot("03-dashboard-loaded"),
    apiTraffic: report.apiTraffic.slice(),
  });
  const failedReads = report.apiTraffic.filter((entry) => entry.status >= 400 && entry.path !== "/api/auth/session");
  if (failedReads.length) {
    finding("warning", "Some dashboard reads failed after sign-in", { failed: failedReads.slice(0, 12) });
  }
  const unreadableProfile = report.apiTraffic.find((entry) => entry.path.startsWith("/api/staff/") && entry.status >= 400);
  if (unreadableProfile) {
    finding("blocker", "The authenticated profile could not be loaded from the backend, so the portal cannot initialise", { entry: unreadableProfile });
  }

  // -------------------------------------------------------------------- sign out
  const cookieBeforeSignOut = (await context.cookies(API)).filter((cookie) => cookie.name === "ph_session");
  let signedOutViaUi = false;
  try {
    const accountMenu = page.locator('button[aria-haspopup="menu"]').last();
    if (await accountMenu.count()) {
      await accountMenu.click();
      await page.waitForTimeout(600);
      const signOutItem = page.locator('button, a, [role="menuitem"]').filter({ hasText: /sign out/i }).first();
      if (await signOutItem.count()) {
        await signOutItem.click();
        await page.waitForTimeout(4000);
        signedOutViaUi = true;
      }
    }
  } catch {
    /* the fetch fallback below still verifies server-side revocation */
  }
  if (!signedOutViaUi) {
    const tokenForLogout = await csrfValue();
    await inPageRequest("/auth/logout", {
      method: "POST",
      headers: tokenForLogout ? { "X-CSRF-Token": tokenForLogout, "X-Requested-With": "XMLHttpRequest" } : { "X-Requested-With": "XMLHttpRequest" },
    });
    await page.waitForTimeout(1500);
  }
  step("signOut", {
    viaUi: signedOutViaUi,
    url: page.url(),
    visibleText: (await page.locator("body").innerText()).slice(0, 400),
    screenshot: await screenshot("04-after-sign-out"),
    cookiesAfter: await apiCookies(),
  });
  const sessionAfterSignOut = await inPageRequest("/auth/session");
  step("sessionAfterSignOut", sessionAfterSignOut);
  if (!/authenticated\\W+false/.test(sessionAfterSignOut.body.replace(/\\s+/g, " "))) {
    finding("blocker", "The session endpoint still reports an authenticated session after signing out", { body: sessionAfterSignOut.body });
  }
  const protectedAfterSignOut = await inPageRequest("/staff");
  step("protectedAfterSignOut", protectedAfterSignOut);
  if (protectedAfterSignOut.status !== 401) {
    finding("blocker", "Protected data is still readable after sign-out", { status: protectedAfterSignOut.status });
  }
  if (cookieBeforeSignOut.length) {
    await context.addCookies(cookieBeforeSignOut.map((cookie) => ({ ...cookie, expires: undefined })));
    const replayed = await inPageRequest("/auth/session");
    step("replayedCookieSession", replayed);
    if (/authenticated\\W+true/.test(replayed.body.replace(/\\s+/g, " "))) {
      finding("blocker", "The pre-sign-out session cookie still authenticates: sign-out is not server-side");
    }
    await context.clearCookies();
  }
}

try {
  await run();
} catch (error) {
  finding("blocker", "The browser verification run crashed", { error: String(error?.stack ?? error).slice(0, 800) });
} finally {
  await browser.close();
  mkdirSync(dirname(REPORT_PATH), { recursive: true });
  writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  const blockers = report.findings.filter((item) => item.severity === "blocker");
  console.log(JSON.stringify({
    generatedAt: report.generatedAt,
    frontend: FRONTEND,
    api: API,
    authenticatedAccountSupplied: report.authenticatedAccountSupplied,
    counts: {
      blockers: blockers.length,
      warnings: report.findings.filter((item) => item.severity === "warning").length,
      apiRequests: report.apiTraffic.length,
      consoleErrors: report.consoleErrors.length,
    },
    findings: report.findings,
    apiTraffic: report.apiTraffic.slice(0, 40),
  }, null, 2));
  console.log(`report: ${REPORT_PATH}`);
}

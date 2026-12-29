/**
 * Phase 2 authentication/security unit tests.
 *
 * Runs with Node's built-in test runner and the existing TypeScript dependency only.
 * Server modules are transpiled and executed in isolated contexts with unit doubles —
 * no live database, network, or real secrets are used (a deliberately throwaway
 * AUTH_SECRET is supplied where signing is exercised).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const nodeRequire = createRequire(import.meta.url);
const TEST_SECRET = "unit-test-secret-not-used-in-any-real-environment-000000";

function transpile(relativePath) {
  return ts.transpileModule(readFileSync(new URL(relativePath, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}

/** Minimal NextResponse double capturing which branch the middleware took. */
const NEXT_SERVER_STUB = {
  NextResponse: {
    next: (init) => ({ kind: "next", init }),
    redirect: (to) => ({ kind: "redirect", url: String(to) }),
  },
};

/**
 * Builds an isolated module loader for a given environment. `stubs` maps module
 * specifiers to pre-built exports (unit doubles); everything else resolves within the
 * project or to Node builtins.
 */
function makeLoader(env = {}, stubs = {}) {
  const cache = new Map();
  const effectiveStubs = {
    // Default unit doubles for DB-touching modules; override per test as needed.
    "drizzle-orm": { eq: (a, b) => [a, b], and: (...x) => x },
    "@/db": { getDb: () => { throw new Error("DB access is not available in this test"); } },
    "@/db/schema": { staffAccounts: {}, authSessions: {}, auditLogs: {}, permissionOverrides: {} },
    ...stubs,
  };

  const aliases = {
    "./server-policy": () => run("../src/lib/server-policy.ts"),
    "@/config/app.config": () => run("../src/config/app.config.ts"),
    "@/config/ranks": () => run("../src/config/ranks.ts"),
    "@/server/token": () => run("../src/server/token.ts"),
    "./token": () => run("../src/server/token.ts"),
    "./ip-privacy": () => run("../src/server/ip-privacy.ts"),
    "@/server/oauth-state": () => run("../src/server/oauth-state.ts"),
    "./oauth-state": () => run("../src/server/oauth-state.ts"),
    "@/lib/types": () => ({}),
    "./types": () => ({}),
  };

  function resolve(spec) {
    if (spec in effectiveStubs) return effectiveStubs[spec];
    if (spec === "server-only") return {};
    if (spec === "next/server") return NEXT_SERVER_STUB;
    if (spec in aliases) return aliases[spec]();
    if (spec.startsWith("node:")) return nodeRequire(spec);
    throw new Error(`Unexpected dependency in test: ${spec}`);
  }

  function run(relativePath) {
    if (cache.has(relativePath)) return cache.get(relativePath);
    const exports = {};
    cache.set(relativePath, exports);
    const context = {
      exports,
      process: { env },
      require: resolve,
      Buffer, Date, JSON, Math, Number, String, Object, Array, Set, Map, RegExp, URL, URLSearchParams, Error, Promise, Headers,
      console,
    };
    vm.runInNewContext(transpile(relativePath), context, { filename: relativePath });
    return exports;
  }

  return { run };
}

const prodEnv = { NEXT_PUBLIC_APP_ENV: "production", AUTH_SECRET: TEST_SECRET };

/* ================================================================== */
/*  Configuration: cookie-name consistency + robust policy parsing   */
/* ================================================================== */

test("cookie name defaults to ph_token for local handlers; dashboard auth is validated by the external API", () => {
  const { run } = makeLoader({ ...prodEnv });
  const config = run("../src/config/app.config.ts");
  assert.equal(config.APP_CONFIG.auth.cookieName, "ph_token");

  const middleware = run("../src/middleware.ts");
  const res = middleware.middleware(makeRequest("/dashboard", ""));
  assert.equal(res.kind, "next", "portal middleware cannot inspect a session cookie owned by the separate API origin");

  const shell = readFileSync(new URL("../src/components/layout/app-shell.tsx", import.meta.url), "utf8");
  const provider = readFileSync(new URL("../src/providers/auth-provider.tsx", import.meta.url), "utf8");
  assert.match(shell, /status !== "authenticated"/);
  assert.match(shell, /Session could not be verified/);
  assert.match(provider, /authService\.getCurrentUser\(\)/);
});

test("PH_TOKEN_COOKIE override is retained for local handlers and is not a production dashboard gate", () => {
  const { run } = makeLoader({ ...prodEnv, PH_TOKEN_COOKIE: "ph_custom" });
  const config = run("../src/config/app.config.ts");
  assert.equal(config.APP_CONFIG.auth.cookieName, "ph_custom");

  const middleware = run("../src/middleware.ts");
  const stale = middleware.middleware(makeRequest("/dashboard", "", { ph_token: "abc" }));
  assert.equal(stale.kind, "next");
  const configured = middleware.middleware(makeRequest("/dashboard", "?tab=1", { ph_custom: "abc" }));
  assert.equal(configured.kind, "next");
  assert.equal(configured.init, undefined, "external session cookies are sent directly to the configured API, not forwarded through middleware");
  const source = readFileSync(new URL("../src/middleware.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /request\.cookies|cookies\.get/);
});

test("an empty PH_TOKEN_COOKIE falls back to the default instead of an unnamed cookie", () => {
  const { run } = makeLoader({ ...prodEnv, PH_TOKEN_COOKIE: "   " });
  const config = run("../src/config/app.config.ts");
  assert.equal(config.APP_CONFIG.auth.cookieName, "ph_token");
});

test("production configuration disables demo credentials and the seeded demo identity", () => {
  const { run } = makeLoader({ ...prodEnv });
  const config = run("../src/config/app.config.ts");
  assert.equal(config.APP_CONFIG.features.demoLogin, false);
  assert.equal(config.APP_CONFIG.features.demoRoleSwitcher, false);
  assert.equal(config.APP_CONFIG.auth.demoPassword, "");
  assert.equal(config.APP_CONFIG.demoUser.id, "");
  assert.equal(config.APP_CONFIG.demoUser.username, "");
  assert.equal(config.APP_CONFIG.demoUser.displayName, "");
  assert.equal(config.APP_CONFIG.demoUser.role, "moderator");
});

test("middleware is a no-op outside production (mock layer controls access)", () => {
  const { run } = makeLoader({ NEXT_PUBLIC_APP_ENV: "demo" });
  const middleware = run("../src/middleware.ts");
  const res = middleware.middleware(makeRequest("/dashboard", ""));
  assert.equal(res.kind, "next");
});

test("policy numbers ignore empty/invalid/zero env values (token-expired-at-birth fix)", () => {
  const { run } = makeLoader({ ...prodEnv, NEXT_PUBLIC_TOKEN_TTL_MINUTES: "", NEXT_PUBLIC_SESSION_TTL_HOURS: "0", NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES: "-5" });
  const config = run("../src/config/app.config.ts");
  assert.equal(config.APP_CONFIG.auth.accessTokenTtlMinutes, 60);
  assert.equal(config.APP_CONFIG.auth.sessionTtlHours, 12);
  assert.equal(config.APP_CONFIG.auth.idleTimeoutMinutes, 45);
  assert.equal(config.parsePolicyNumber("abc", 7), 7);
  assert.equal(config.parsePolicyNumber(undefined, 7), 7);
  assert.equal(config.parsePolicyNumber("90", 7), 90);
});

/* ================================================================== */
/*  Signed access tokens                                              */
/* ================================================================== */

function claimsInput(overrides = {}) {
  return {
    sub: "PH-0001", modId: "PH-0001", name: "Carlos", discordId: "", discordUsername: "carlos",
    avatar: null, banner: null, rank: "owner", birthday: "03-14", sid: "sess-1", tv: 1,
    ...overrides,
  };
}

test("tokens round-trip; tampered, malformed and foreign-issuer tokens are rejected", () => {
  const { run } = makeLoader({ ...prodEnv });
  const token = run("../src/server/token.ts");

  const signed = token.signToken(claimsInput());
  const ok = token.verifyToken(signed);
  assert.equal(ok.ok, true);
  assert.equal(ok.claims.sub, "PH-0001");

  const [body, sig] = signed.split(".");
  const tampered = `${body.slice(0, -2)}xx.${sig}`;
  assert.equal(token.verifyToken(tampered).ok, false);

  const swappedSig = `${body}.${sig.slice(0, -2)}xx`;
  assert.equal(token.verifyToken(swappedSig).ok, false);

  assert.equal(token.verifyToken(null).ok, false);
  assert.equal(token.verifyToken("no-dot-here").ok, false);
  assert.equal(token.verifyToken("a.b.c").ok, false);

  // Token minted under a different secret must fail signature verification.
  const other = makeLoader({ ...prodEnv, AUTH_SECRET: "another-secret-that-is-also-long-enough-000" }).run("../src/server/token.ts");
  const foreign = other.signToken(claimsInput());
  assert.equal(token.verifyToken(foreign).ok, false);
});

test("expired tokens report token_expired but keep their claims for renewal", () => {
  const { run } = makeLoader({ ...prodEnv });
  const token = run("../src/server/token.ts");
  const signed = token.signToken(claimsInput(), -1); // expired a minute ago
  const check = token.verifyToken(signed);
  assert.equal(check.ok, false);
  assert.equal(check.code, "token_expired");
  assert.ok(check.claims, "claims survive expiry so the renewal path can re-check the session");
});

/* ================================================================== */
/*  Session resolution, idle timeout, and renewal (DB unit doubles)   */
/* ================================================================== */

function accountRow(overrides = {}) {
  return {
    id: "PH-0001", modId: "PH-0001", username: "carlos", email: "carlos@pridehaven.gg",
    discordId: "d1", discordUsername: "carlos", displayName: "Carlos", avatarUrl: null, bannerUrl: null,
    rank: "owner", birthday: "03-14", status: "active", statusReason: null, statusSince: null,
    passwordHash: null, tokenVersion: 1, mustChangePassword: false,
    createdAt: new Date(), updatedAt: new Date(),
    ...overrides,
  };
}

function sessionRow(overrides = {}) {
  return {
    id: "sess-1", userId: "PH-0001", tokenVersion: 1, device: "Chrome", location: "Unknown", ip: null,
    issuedAt: new Date(Date.now() - 60_000),
    lastActiveAt: new Date(Date.now() - 30_000),
    expiresAt: new Date(Date.now() + 6 * 3_600_000),
    revokedAt: null,
    ...overrides,
  };
}

/** Scriptable Drizzle stand-in: `results` is consumed by successive select().limit() calls. */
function makeFakeDb(results) {
  const queue = [...results];
  const chain = {
    select() { return chain; },
    from() { return chain; },
    where() { return chain; },
    orderBy() { return chain; },
    async limit() { return queue.shift() ?? []; },
    update() { return { set: () => ({ where: async () => [] }) }; },
    insert() { return { values: async () => [] }; },
    delete() { return { where: async () => [] }; },
  };
  return chain;
}

function loadServerAuth({ account, session, env = prodEnv }) {
  const results = [];
  if (account !== undefined) results.push([account].filter(Boolean));
  if (session !== undefined) results.push([session].filter(Boolean));
  // One shared fake DB so successive queries consume the scripted result queue in order.
  const db = makeFakeDb(results);
  const loader = makeLoader(env, { "@/db": { getDb: () => db } });
  return loader.run("../src/server/auth.ts");
}

test("resolveSession accepts a healthy session and rejects revoked/version/status failures", async () => {
  const { signToken } = makeLoader({ ...prodEnv }).run("../src/server/token.ts");

  {
    const auth = loadServerAuth({ account: accountRow(), session: sessionRow() });
    const ok = await auth.resolveSession(signToken(claimsInput()));
    assert.equal(ok.ok, true);
    assert.equal(ok.account.id, "PH-0001");
  }
  {
    const auth = loadServerAuth({ account: accountRow(), session: sessionRow({ revokedAt: new Date() }) });
    const res = await auth.resolveSession(signToken(claimsInput()));
    assert.equal(res.ok, false);
    assert.equal(res.code, "token_version");
  }
  {
    const auth = loadServerAuth({ account: accountRow({ tokenVersion: 2 }), session: sessionRow({ tokenVersion: 2 }) });
    const res = await auth.resolveSession(signToken(claimsInput())); // token carries tv=1
    assert.equal(res.ok, false);
    assert.equal(res.code, "token_version");
  }
  {
    const auth = loadServerAuth({ account: accountRow({ status: "disabled", statusReason: "review" }), session: sessionRow() });
    const res = await auth.resolveSession(signToken(claimsInput()));
    assert.equal(res.ok, false);
    assert.equal(res.code, "account_disabled");
  }
  {
    const auth = loadServerAuth({ account: accountRow({ status: "terminated" }), session: sessionRow() });
    const res = await auth.resolveSession(signToken(claimsInput()));
    assert.equal(res.ok, false);
    assert.equal(res.code, "account_terminated");
  }
  {
    const auth = loadServerAuth({ account: accountRow(), session: sessionRow({ expiresAt: new Date(Date.now() - 1000) }) });
    const res = await auth.resolveSession(signToken(claimsInput()));
    assert.equal(res.ok, false);
    assert.equal(res.code, "token_expired");
  }
});

test("the server-side idle timeout is enforced (Phase 2)", async () => {
  const { signToken } = makeLoader({ ...prodEnv }).run("../src/server/token.ts");
  const stale = sessionRow({ lastActiveAt: new Date(Date.now() - 46 * 60_000) }); // default idle limit: 45m
  const auth = loadServerAuth({ account: accountRow(), session: stale });
  const res = await auth.resolveSession(signToken(claimsInput()));
  assert.equal(res.ok, false);
  assert.equal(res.code, "token_expired");
});

test("resolveOrRenewSession reissues a token for an expired-but-valid session only", async () => {
  const tokenMod = makeLoader({ ...prodEnv }).run("../src/server/token.ts");
  const expired = tokenMod.signToken(claimsInput(), -1);

  // Healthy underlying session → transparent renewal.
  {
    const auth = loadServerAuth({ account: accountRow(), session: sessionRow() });
    const res = await auth.resolveOrRenewSession(expired);
    assert.equal(res.ok, true, "an active session survives a lapsed access token");
    assert.ok(res.renewed, "a fresh token is issued");
    const recheck = tokenMod.verifyToken(res.renewed.token);
    assert.equal(recheck.ok, true);
    assert.ok(recheck.claims.exp * 1000 > Date.now() + 59 * 60_000, "renewed token gets the full TTL");
  }
  // Idle session → no renewal.
  {
    const auth = loadServerAuth({ account: accountRow(), session: sessionRow({ lastActiveAt: new Date(Date.now() - 46 * 60_000) }) });
    const res = await auth.resolveOrRenewSession(expired);
    assert.equal(res.ok, false);
    assert.equal(res.code, "token_expired");
  }
  // Revoked session → no renewal.
  {
    const auth = loadServerAuth({ account: accountRow(), session: sessionRow({ revokedAt: new Date() }) });
    const res = await auth.resolveOrRenewSession(expired);
    assert.equal(res.ok, false);
    assert.equal(res.code, "token_version");
  }
  // Session past its absolute lifetime → no renewal.
  {
    const auth = loadServerAuth({ account: accountRow(), session: sessionRow({ expiresAt: new Date(Date.now() - 1000) }) });
    const res = await auth.resolveOrRenewSession(expired);
    assert.equal(res.ok, false);
    assert.equal(res.code, "token_expired");
  }
});

test("token cookie behavior: clearing, remember-me persistence, and the configured name", () => {
  const { run } = makeLoader({ ...prodEnv });
  const auth = run("../src/server/auth.ts");

  const cleared = auth.tokenCookie(null);
  assert.ok(cleared.startsWith("ph_token=;"));
  assert.ok(cleared.includes("Max-Age=0"));

  const session = auth.tokenCookie("tok");
  assert.ok(!session.includes("Max-Age"), "without remember-me the cookie is a browser-session cookie");
  assert.ok(session.includes("HttpOnly") && session.includes("SameSite=Lax") && session.includes("Secure"));

  const remembered = auth.tokenCookie("tok", { remember: true });
  assert.ok(remembered.includes(`Max-Age=${12 * 3600}`), "remember-me persists for the session TTL");
});

test("impersonation marker is signed and bound to the acting administrator", () => {
  const { run } = makeLoader({ ...prodEnv });
  const auth = run("../src/server/auth.ts");

  const cookie = auth.impersonationCookie("PH-0005", "PH-0002");
  const header = `other=1; ${cookie.split(";")[0]}`;
  assert.equal(auth.readImpersonationTarget(header, "PH-0002"), "PH-0005");
  assert.equal(auth.readImpersonationTarget(header, "PH-0003"), null, "marker is useless for a different actor");

  // Flip a character of the HMAC signature — must be rejected.
  const markerValue = cookie.split(";")[0].split("=")[1];
  const sigIdx = markerValue.lastIndexOf(".") + 3;
  const flipped = markerValue.slice(0, sigIdx) + (markerValue[sigIdx] === "A" ? "B" : "A") + markerValue.slice(sigIdx + 1);
  assert.equal(auth.readImpersonationTarget(`ph_impersonating=${flipped}`, "PH-0002"), null, "tampered markers are rejected");
});

/* ================================================================== */
/*  OAuth state hardening + open-redirect protection                  */
/* ================================================================== */

function loadOAuth(env = prodEnv) {
  return makeLoader(env).run("../src/server/oauth-state.ts");
}

test("OAuth state round-trips and carries the validated return path", () => {
  const oauth = loadOAuth();
  const { state } = oauth.createOAuthState("/dashboard/management?staff=PH-0003");
  const res = oauth.verifyOAuthState(state, state);
  assert.equal(res.ok, true);
  assert.equal(res.next, "/dashboard/management?staff=PH-0003");
});

test("OAuth state rejects missing, invalid, expired and mismatched states", () => {
  const oauth = loadOAuth();
  const { state } = oauth.createOAuthState("/dashboard");

  assert.equal(oauth.verifyOAuthState(null, state).code, "state_missing");
  assert.equal(oauth.verifyOAuthState("", state).code, "state_missing");
  assert.equal(oauth.verifyOAuthState(state, null).code, "state_cookie_missing");
  assert.equal(oauth.verifyOAuthState("garbage", "garbage").code, "state_invalid");

  const tampered = `${state.slice(0, -3)}zzz`;
  assert.equal(oauth.verifyOAuthState(tampered, tampered).code, "state_invalid");

  const expired = oauth.createOAuthState("/dashboard", -10);
  assert.equal(oauth.verifyOAuthState(expired.state, expired.state).code, "state_expired");

  const other = oauth.createOAuthState("/dashboard");
  assert.equal(oauth.verifyOAuthState(state, other.state).code, "state_mismatch");
});

test("return paths are same-origin only (open-redirect protection)", () => {
  const oauth = loadOAuth();
  const cases = {
    "/dashboard": "/dashboard",
    "/dashboard/tools?a=1&b=2": "/dashboard/tools?a=1&b=2",
    "//evil.com": "/dashboard",
    "///evil.com": "/dashboard",
    "https://evil.com": "/dashboard",
    "http://evil.com": "/dashboard",
    "/\\evil.com": "/dashboard",
    "\\/evil.com": "/dashboard",
    "/a\u0000b": "/dashboard",
    "": "/dashboard",
    "javascript:alert(1)": "/dashboard",
  };
  for (const [input, expected] of Object.entries(cases)) {
    assert.equal(oauth.safeReturnPath(input || null), expected, `safeReturnPath(${JSON.stringify(input)})`);
  }
  // An unsafe `next` embedded at flow start never survives into the signed state.
  const { state } = oauth.createOAuthState("//evil.com");
  const res = oauth.verifyOAuthState(state, state);
  assert.equal(res.ok, true);
  assert.equal(res.next, "/dashboard");
});

/* ================================================================== */
/*  Rate limiting                                                     */
/* ================================================================== */

test("the sliding-window limiter blocks after the budget and resets after the window", () => {
  const { run } = makeLoader({ ...prodEnv });
  const rl = run("../src/server/rate-limit.ts");

  const now = Date.now();
  for (let i = 0; i < 5; i += 1) {
    assert.equal(rl.consumeRateLimit("login:test", 5, 10_000, now).ok, true);
  }
  const blocked = rl.consumeRateLimit("login:test", 5, 10_000, now + 1);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.retryAfterSeconds >= 1);

  // peek must not consume a slot…
  const peek = rl.peekRateLimit("peek-key", 1, 10_000, now);
  assert.equal(peek.ok, true);
  assert.equal(rl.peekRateLimit("peek-key", 1, 10_000, now).ok, true);

  // …and the window slides.
  assert.equal(rl.consumeRateLimit("login:test", 5, 10_000, now + 11_000).ok, true);
  rl.resetRateLimits();
  assert.equal(rl.consumeRateLimit("login:test", 5, 10_000, now).ok, true);
});

/* ================================================================== */
/*  First-login password requirement + read-only impersonation guards */
/* ================================================================== */

test("first-login password requirement and impersonation guards reject server-side", () => {
  const auth = loadServerAuth({});

  const blocked = auth.requirePasswordChanged({ mustChangePassword: true });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, "password_change_required");
  assert.equal(auth.requirePasswordChanged({ mustChangePassword: false }).ok, true);

  assert.equal(auth.requireNotImpersonating(null).ok, true);
  const readOnly = auth.requireNotImpersonating("PH-0005");
  assert.equal(readOnly.ok, false);
  assert.equal(readOnly.code, "impersonation_read_only");
});

test("every mutating auth route enforces impersonation/password guards in source", () => {
  const routes = {
    "../src/app/api/auth/sessions/route.ts": ["authorize", "mutation: true"],
    "../src/app/api/auth/impersonation/route.ts": ["authorize", "view:impersonation", "roleRank", "mutation: true"],
    "../src/app/api/auth/password/route.ts": ["authorize", "mutation: true", "allowPasswordChange: true"],
  };
  const guard = readFileSync(new URL("../src/server/authorization.ts", import.meta.url), "utf8");
  assert.ok((guard.includes("readImpersonationTarget") || guard.includes("readImpersonationContext")) && guard.includes("requirePasswordChanged"));
  for (const [file, markers] of Object.entries(routes)) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    for (const marker of markers) {
      assert.ok(source.includes(marker), `${file} must enforce ${marker} server-side`);
    }
  }
});

/* ================================================================== */
/*  Administrative rank ceiling                                       */
/* ================================================================== */

test("account administration respects the rank ceiling server-side uses", () => {
  const { run } = makeLoader({});
  const permissions = run("../src/lib/permissions.ts");

  assert.equal(permissions.canManageRole("owner", "owner"), true);
  assert.equal(permissions.canManageRole("owner", "junior_mod"), true);
  assert.equal(permissions.canManageRole("admin", "senior_mod"), true);
  assert.equal(permissions.canManageRole("admin", "admin"), false, "admins cannot administer admins");
  assert.equal(permissions.canManageRole("admin", "owner"), false, "admins cannot administer owners");
  assert.equal(permissions.canManageRole("senior_mod", "moderator"), false, "only admin/owner administer accounts");

  assert.equal(permissions.ROLE_PERMISSIONS.admin.has("view:impersonation"), true);
  assert.equal(permissions.ROLE_PERMISSIONS.owner.has("view:impersonation"), true);
  assert.equal(permissions.ROLE_PERMISSIONS.senior_mod.has("view:impersonation"), false);
});

/* ------------------------------------------------------------------ */
/*  helpers                                                           */
/* ------------------------------------------------------------------ */

function makeRequest(pathname, search, cookies = {}) {
  function build() {
    const self = {
      pathname,
      search,
      toString() { return `https://portal.test${self.pathname}${self.search}`; },
      clone() { return build(); },
    };
    return self;
  }
  return {
    nextUrl: build(),
    cookies: { get: (name) => (name in cookies ? { value: cookies[name] } : undefined) },
  };
}



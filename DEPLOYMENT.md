# Deployment and build setup — Phases 1–3 (historical)

> **Current integration status (2026-10-01):** This document records earlier local-PostgreSQL deployment work and is not the current production deployment guide. Production now targets the separately deployed API using `NEXT_PUBLIC_API_URL`; the frontend's legacy `/api/*` handlers are disabled in production. Do not use the older environment table below to configure the current integration. Read [FRONTEND_BACKEND_INTEGRATION.md](./FRONTEND_BACKEND_INTEGRATION.md) for current configuration and blockers. The authenticated API contract, browser CORS/cookie flow, and live authorization remain unverified, so the portal is **not production-ready**.

The remainder of this document is retained as a historical record of earlier
build and deployment phases. Phase 1 established deterministic builds; Phase 2
added local authentication/security foundations; Phase 3 refined the dashboard
shell, applied UI fixes, and updated the sample staff roster. It does not describe
the current external-backend integration.

## Supported toolchain

- **Node.js 22.x**: declared in `package.json` and `.nvmrc`; select 22.x in Vercel.
- **npm**, with the committed `package-lock.json` (lockfile version 3).
- Validation used Node 22.22.3 and npm 10.9.8. Use npm 10.x with Node 22 for parity.
- Next.js **16.3.5**, React/React DOM **19.2.6**, TypeScript **5.9.3**.
- No package-manager migration, static export, custom client router, or SPA rewrite.

Use `npm ci` for clean installations. Do not replace it with an unreviewed
`npm update` or `npm audit fix --force`. The lockfile includes integrity hashes and
platform-specific optional dependencies for normal supported npm installations;
do not omit optional dependencies needed by Next/SWC/sharp.

## Local setup

```bash
nvm use
npm ci
cp .env.example .env.local
npm run dev -- --hostname 0.0.0.0
```

The template selects **demo** explicitly. It contains no usable credentials.
Populate only the values needed for the intended environment. `.env` and
`.env.local` are ignored by Git. Never commit populated files or copy production
secrets into a shared preview.

`NEXT_PUBLIC_APP_ENV=production` selects real authentication. Next's ordinary
`NODE_ENV=production` does **not** select it; `demo` and `beta` both use demo auth.
Changing a `NEXT_PUBLIC_*` value requires a rebuild. Do not build in demo mode and
expect runtime environment changes to convert those client assets to production.

## Environment reference

| Variable | When read / required | Configuration |
|---|---|---|
| `NEXT_PUBLIC_APP_ENV` | Public, build-time; set explicitly | `production` for real password/Discord auth; `demo` or `beta` intentionally select sample auth. Defaults to demo if omitted. |
| `DATABASE_URL` | Server-only, runtime when PostgreSQL is used; also manual Drizzle/seed tooling | URL for the intended external PostgreSQL environment. Not needed during compilation/route collection. Use the provider's TLS and pooled-connection guidance; no localhost URL on Vercel. |
| `AUTH_SECRET` | Server-only, runtime token signing/verification in production | Privately generated high-entropy value, at least 32 characters. Keep stable within an environment; rotation invalidates tokens. Not needed merely to compile. |
| `DISCORD_CLIENT_ID` | Server runtime; required for Discord sign-in | Configure the appropriate Discord application per environment. |
| `DISCORD_CLIENT_SECRET` | Server runtime; required for Discord callback exchange | Secret stored only in server environment configuration. |
| `NEXT_PUBLIC_API_BASE_URL` | Public, build-time; optional | Default `/api`. Same-origin endpoints are the supported deployment arrangement. Do not point a user's browser at a sandbox/developer localhost. |
| `PUBLIC_APPLICATION_ORIGINS` | Server-only, runtime; optional | Comma-separated exact HTTPS origins allowed to call the public applications API from the separate Pride Haven website (for example `https://www.example.org`; no paths, wildcards or trailing slash). Same-origin portal requests need no entry. |
| `NEXT_PUBLIC_TOKEN_TTL_MINUTES` | Public, build-time policy setting; optional | Default `60`; existing application behavior is unchanged. |
| `NEXT_PUBLIC_SESSION_TTL_HOURS` | Public, build-time policy setting; optional | Default `12`; existing absolute-session behavior is unchanged. |
| `NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES` | Public, build-time policy setting; optional | Default `45`. **Enforced server-side since Phase 2**: a session unused for longer than this window must re-authenticate, even inside its absolute lifetime. Empty/invalid values fall back to the default. |
| `PH_TOKEN_COOKIE` | Non-public cookie configuration; optional | Default `ph_token`. Since Phase 2 the middleware and the server auth code read the same resolved name (`APP_CONFIG.auth.cookieName`), so the Phase 1 mismatch is resolved. Renaming it signs everyone out; keep the default. |
| `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` | Public, build-time; optional upload adapter setting | Set with the upload preset if using the existing Cloudinary path. |
| `NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET` | Public, build-time; optional upload adapter setting | Use a tightly restricted unsigned preset; never expose a Cloudinary API secret. Without these settings the existing data-URL fallback remains, which is not durable production media persistence. |
| `SEED_PASSWORD` | Manual **disposable demo** provisioning only | Not a build/runtime requirement. The existing seed script is not safe production provisioning and must not run automatically or against production. |

`NODE_ENV` and Vercel's `VERCEL_*` system values are managed by the framework and
platform. There is no new required origin, migration, cron, or upload-secret
variable in Phase 1. Do not add a `NEXT_PUBLIC_` prefix to database or auth secrets.

### Discord callback origin

Register the exact HTTPS callback:

```text
https://<intended-domain>/api/auth/discord/callback
```

The current implementation derives the origin from the incoming request. Each
origin used to initiate OAuth must match an allowed callback in Discord; an
arbitrary Vercel preview URL is not automatically allowed. Decide on a stable
staging origin/application or explicitly configured allowed preview origins.
Do not reuse production credentials/data casually in previews. Phase 1 does not
change the OAuth flow or its known state-validation issue.

## Database initialization and migration tooling

`src/db/index.ts` is server-only and exports `getDb()`. Importing a route no longer
reads/requires `DATABASE_URL` or constructs a pool. The first actual database
operation validates the URL's presence and creates a cached Drizzle/pg pool;
connections open when the driver executes a query. Development hot reload retains
the existing global pool reuse, and production uses the module's cached adapter.

There is **no fallback to mock data when the DB fails**. Missing configuration
throws at database access, and query failures propagate through existing handler
behavior. For example, `/api/health` returns HTTP 500 with `{ "ok": false }` when
its database check fails. A successful build is not evidence of connectivity,
schema availability, or working authentication.

`drizzle.config.ts` replaces the hardcoded localhost JSON configuration. It reads:

1. An already supplied `DATABASE_URL` from the process environment, otherwise
2. `.env.local`, then `.env`, without overriding an existing value.

It intentionally fails if no URL is configured. It does not automatically select
a production environment file. Review the selected target before **any** manual
DB tooling operation; use provider-required direct/migration connections when
applicable. Future migration generation/review/application belongs to a separate
approved phase. The schema, seed script, and business data are unchanged.

**Never attach seeding, `drizzle-kit push`, or migration application to `build`,
`postinstall`, or a routine Vercel deployment.** Phase 1 performs none of them.

## Fonts: no build-time Google dependency

Inter and Sora are bundled in `src/assets/fonts/` and loaded by `next/font/local`.
The layout preserves Inter's normal 100–900 variable range, Sora's normal
500/600/700 faces, `display: swap`, and the `--font-inter` / `--font-sora` variables.
All existing CSS and dashboard components remain unchanged.

Full upstream character coverage is retained, not only the Latin preload subset.
The font directory contains both complete SIL OFL 1.1 licenses, source revisions,
asset checksums, and maintenance-only reproduction instructions. No external font
request or conversion tool is part of `npm ci` or `npm run build`.

## Vercel project settings

The committed `vercel.json` is the actual repository deployment configuration:

- Framework: **Next.js**.
- Install command: **`npm ci`**.
- Build command: **`npm run build`**.
- Output directory: Next default; do not override it with `dist`, `out`, or a
  static SPA directory.
- Root directory: the repository root for this checkout.
- Node version: **22.x**, also specified by `package.json`.
- Keep the existing App Router, API endpoints, and Node.js API runtime defaults.
- No catch-all rewrite and no replacement of the persistent portal layout.
- Set Production/Preview/Development environment scopes intentionally. Production
  real-auth builds require `NEXT_PUBLIC_APP_ENV=production`; configure server
  secrets for runtime in that same intended scope.

Choose an appropriate function/database region and provider-supported PostgreSQL
pooling/TLS configuration before live use. Do not assume a per-instance Node pool
limits the total number of connections across scaled serverless instances.

`src/middleware.ts` is deliberately unchanged. Next 16 reports its deprecation
in favor of `proxy.ts`, but the production build passes. That convention warning
is a follow-up, not justification for an unapproved middleware/runtime change.

### Actual-project packaging verification

Vercel CLI **59.23.2** matches the original deployment investigation. In an already
authenticated Vercel environment, link to the **existing** `staff-portal-dev-v1`
project in the correct team (do not create a replacement), then run:

```bash
npx vercel@59.23.2 pull --environment=production
npx vercel@59.23.2 build --prod
```

These are configuration retrieval and local build commands, not a production
deploy command. `pull` can write sensitive environment files under `.vercel`;
that directory is ignored and must not be committed or shared. Verify the actual
project selection/settings before running the commands. Do not fabricate
`.vercel/project.json` or use dummy secrets to label packaging as verified.

The current session cannot complete this check: no linked project settings or
Vercel authentication are available. `vercel build --prod` reports
`No Project Settings found locally`. This is a validation/access limitation, not
a demonstrated remaining Next compiler error.

## Validation commands

Starting from a fresh checkout with Node 22/npm 10 and no generated output:

```bash
npm ci
npm run typecheck
npm run test:build
NEXT_PUBLIC_APP_ENV=production npm run build
npm audit
npm audit --omit=dev
npm run lint
```

`typecheck` runs `next typegen` first so Next's route types and `next-env.d.ts`
exist even before a build. `test:build` uses Node's built-in test runner and the
existing TypeScript dependency; it adds no test-framework dependency. Tests cover
lazy DB imports, fail-closed access, cached initialization, Drizzle configuration,
and bundled font/license validity. Unit doubles never connect to a DB and are
not used by the real production build.

For a compilation-only verification, database/OAuth secrets may be **unset**.
The actual bundled font assets and project configuration must be used. Do not
configure `NEXT_FONT_GOOGLE_MOCKED_RESPONSES` or substitute fonts/database values
to make the build pass. Real runtime DB/auth validation is a separate gate.

### Phase 1 verification (September 19, 2026)

- A fresh source copy with no dependencies, generated output, populated `.env`,
  or Vercel linkage passed `npm ci`, typecheck, all **11** initialization/asset
  tests, and the real production build. The lockfile stayed unchanged.
- Production and demo-mode builds both use the committed fonts with database/auth
  secrets unset; neither uses a font fixture or placeholder database URL.
- Chromium loaded the bundled fonts without Google font requests. Sample text
  rendered pixel-identically to the matching Google-distributed font versions at
  Inter weights 100/400/500/600/700/900 and Sora weights 500/600/700. This is a
  targeted typography check, not a claim that every screen has a visual baseline.
- Runtime checks confirmed `/login` loads, missing-DB health/login operations fail
  closed, an unauthenticated session returns 401, and a protected deep link
  redirects to login. No DB connection or real account sign-in was attempted.
- Demo-only browser checks passed login, directory/teams/requests/settings client
  navigation with the same shell elements, back/forward, canonical directory
  detail refresh, and mobile drawer navigation, with no uncaught browser errors.
- The actual-project Vercel CLI packaging attempt is **blocked before build** by
  unavailable linked settings/authentication; no synthetic project settings were
  substituted and no deployment was performed.

### Known validation debt

- The initial source on the old lint toolchain had **55 errors / 16 warnings**.
  The original source and Phase 1 source both report **55 errors / 17 warnings**
  under `eslint-config-next` 16.3.5, with identical per-file findings. The extra
  warning is the new `@next/next/no-location-assign-relative-destination` check on
  the existing OAuth navigation in `src/services/api/auth.ts:122`; that behavior
  is intentionally unchanged. Track existing-source debt separately; Phase 1
  does not disable lint, suppress source rules, or rewrite the dashboard.
  Only generated `.vercel` output was added to ESLint's existing generated-file
  ignores. Next 16's `next build` does not itself invoke ESLint.
- The reviewed updates are Next/eslint-config-next **16.2.6 → 16.3.5** and direct
  PostCSS **8.5.8 → 8.5.23**. Next resolves sharp **0.34.5 → 0.35.4** through its
  updated optional dependency. React, Tailwind, TypeScript, pg, and Drizzle package
  declarations are unchanged.
- The post-change full audit reports **4 moderate development-tool package
  entries**, no high/critical entries; `npm audit --omit=dev` reports **0**.
  The remaining chain is `drizzle-kit → @esbuild-kit/esm-loader →
  @esbuild-kit/core-utils → esbuild@0.18.20`, associated with
  [GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99).
  It concerns the affected esbuild development server; the Drizzle CLI is not an
  application runtime endpoint. Do not expose such tooling as a public service.
  npm suggests a breaking Drizzle downgrade to 0.18.1; it was intentionally not
  applied. `npm audit` therefore still exits nonzero. Recheck advisories at release.
- npm's ESLint and esbuild-kit deprecation notices remain. They are not install or
  production compilation failures in validation.

## Phase 2 — authentication and security foundations

Phase 2 fixed two production bugs discovered after the Phase 1 deployment and laid
down the server-authoritative authentication base. Nothing in this phase converts the
app to a client-only SPA: the App Router, the persistent `(portal)` layout, protected
routes, public routes, deep links, and browser history behavior are unchanged.

### Production bug fixes

**1. Initial authentication flicker ("Validating your token").** The persisted portal
layout used to render a client-side loading state while `AuthProvider` re-validated the
session over the network after hydration — even for perfectly valid sessions. The
`(portal)` layout now resolves the session **server-side at request time**
(signature, expiry, token version, session row, idle window, account status):

- invalid session → server redirect to `/login?next=<path+search>` (the middleware
  forwards the original path and query via `x-ph-path`, so deep links survive);
- valid session → the client auth state is bootstrapped synchronously from the
  verified snapshot, so the first paint is the real dashboard shell — no flash.

Public routes (`/`, `/login`) no longer initialize protected-session state. In
production `/login` checks the cookie server-side and redirects already-signed-in
visitors before rendering; otherwise it renders the form with no session fetch.
Demo/beta keeps its existing client-side mock validation and loading states.
No protected content is exposed before authentication: the server verifies first.

**2. Successful-login redirect loop.** Multiple real session defects combined to send
users back to `/login` after a successful sign-in; all are fixed:

- **Cookie name inconsistency** — middleware read `PH_TOKEN_COOKIE` while auth code
  used a hardcoded `ph_token`. Both now read the single resolved name from
  `APP_CONFIG.auth.cookieName`.
- **Tokens expired at birth** — `Number(envVar ?? default)` treated an empty Vercel
  value as `0`, issuing already-expired tokens. Policy numbers now fall back to
  defaults for empty/invalid/non-positive values (`parsePolicyNumber`).
- **No real renewal** — production `extendSession` fell back to the mock service and
  only touched localStorage. Renewal is now server-side (below).
- **Client-held session state** — the client no longer caches tokens/session blobs in
  localStorage; the HttpOnly cookie is the only credential and all state comes from
  API responses. Stale Phase 1 storage entries are cleaned up on load.

### Session lifecycle (production)

- **Access token**: signed HMAC-SHA256, TTL `NEXT_PUBLIC_TOKEN_TTL_MINUTES` (60m).
- **Session row** (`auth_sessions`): absolute lifetime `NEXT_PUBLIC_SESSION_TTL_HOURS`
  (12h); revocation via `revoked_at`; token-version binding.
- **Idle timeout**: enforced server-side — `NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES` (45m)
  without activity requires re-authentication.
- **Renewal**: `GET /api/auth/session` and the protected layout transparently reissue
  the token when it lapsed but the session row is still valid (not revoked, inside
  absolute + idle lifetime, account active, token version current). Explicit renewal:
  `POST /api/auth/session/renew` ("Stay signed in"). Renewal can never extend a
  session past its absolute expiry or revive a revoked one.
- **Remember me**: checked → persistent cookie bounded by the session lifetime;
  unchecked → browser-session cookie. The server session row is authoritative either
  way.
- **Concurrent sessions**: sign-in no longer wipes existing sessions; each session is
  individually revocable from Settings (`/api/auth/sessions`).
- **Logout** revokes the session row and clears auth + impersonation cookies.

### Discord OAuth hardening

`state` is an HMAC-signed, expiring payload stored in an HttpOnly cookie at flow
start. The callback rejects, before any Discord exchange: missing state, missing
cookie, unverifiable/invalid state, expired state, and mismatched state. The
post-login destination is carried inside the signed state and validated again with
`safeReturnPath` (single leading slash, no `//`, no backslash, no control chars, no
authority smuggling) — the flow cannot be used as an open redirect. One-time state
cookies are cleared on every terminal path.

### Account/session security enforcement (server-side)

- Account status (active/disabled/terminated) blocks sign-in **and** session
  resolution; reasons are surfaced on the blocked screen.
- `mustChangePassword` (first-login) blocks the dashboard behind a password-change
  gate, and the server independently rejects every authenticated mutation except the
  password change itself until the flag clears.
- Session revocation, token-version rotation, and account status changes are
  admin/owner-only with a **rank ceiling**: the actor's rank is read from the
  DB-backed session, the target is loaded from the database, and admins cannot act at
  or above their own rank (`canManageRole`). Client-provided roles/permissions/target
  ids are never trusted.
- **Rate limiting** on `POST /api/auth/login` (5 attempts per identifier per 10
  minutes; 30 per IP per 10 minutes) and `POST /api/auth/password`. Caveat: the
  limiter is in-memory **per serverless instance** — it blunts bursts against a given
  instance but is not a shared-store limiter. A future phase can swap the store.

### Read-only impersonation

Impersonation is now server-side: `POST /api/auth/impersonation` validates the
actor's rank-based `view:impersonation` permission (role defaults only — client
overrides are ignored), requires the target to exist, be active, and be strictly
below the actor's rank (no escalation), then sets a signed HttpOnly marker cookie
bound to the actor. Every authenticated mutation endpoint (password change, session
revocation, account administration, impersonation start) rejects requests made while
impersonating — UI hiding is not the control. Ending impersonation
(`DELETE /api/auth/impersonation`) and all impersonation activity is written to the
real audit log.

### Database & configuration

- **No schema changes and no migrations** were required: Phase 1's tables already
  support sessions, revocation, token versions, account status, and audit.
- No new environment variables were added. `PH_TOKEN_COOKIE` is now consistent (see
  above); keep its default.
- Production authentication never falls back to the mock layer. Missing
  `DATABASE_URL`/`AUTH_SECRET` still fails closed at first use.
- Nothing seeds, migrates, or mutates the production database during builds or
  deploys; `scripts/seed.mjs` remains manual, disposable-demo tooling.

### Phase 2 verification

- `npm ci`, typecheck, lint (baseline 55 errors / 17 warnings — unchanged pre-existing
  debt), production + demo builds, and the test suites all pass.
- `tests/auth-security.test.mjs` (17 tests) covers: cookie-name consistency between
  middleware and server auth, policy-number fallbacks, token sign/verify/tamper/expiry,
  session resolution (revocation, token version, account status, absolute expiry),
  idle-timeout enforcement, renewal of expired-but-valid sessions only, remember-me
  cookie semantics, impersonation marker signing/binding, OAuth state
  missing/invalid/expired/mismatch rejection, open-redirect path validation,
  rate-limit windows, and the administrative rank ceiling. Unit doubles never connect
  to a database.
- HTTP-level runtime probes against `next start` confirmed: unauthenticated `/` →
  `/dashboard` → `/login?next=…` redirects with query-preserving deep links; invalid
  cookies are rejected by the layout (no protected HTML served); unauthenticated
  session API returns 401; login fails closed without a DB; login rate limiting
  returns 429 after the budget; unconfigured Discord returns 503; forged/missing/
  mismatched OAuth state redirects back to `/login` with an error.
- Full database-backed flows (real sign-in, renewal, revocation, administration)
  require the Vercel preview with the configured PostgreSQL — this sandbox has no
  database, matching the Phase 1 validation limitation.

## Phase 3 — persistent-shell refinements, approved UI fixes, sample roster

Phase 3 kept Next.js App Router and the persistent `(portal)` layout exactly as
Phase 2 left them (no client-only SPA conversion, no catch-all routing, and the
server-authoritative auth flow is untouched) while making the shell behave like a
polished app frame.

### Shell architecture

- The portal now runs in a fixed-height app frame: the window never scrolls on
  dashboard routes. Only `<main id="main">` scrolls, so the top bar always spans
  the full viewport width (the page scrollbar can no longer notch its top-right
  corner) and the shell stays stable between navigations. Scrolling falls back to
  the window on public pages; `src/lib/scroll.ts` resolves the active scroller
  for shared controls (`RouteTransition`, back-to-top, background parallax, modal
  scroll locking).
- Added `src/app/(portal)/loading.tsx`: segment-level skeleton rendered inside
  the persistent layout while the next page streams in.
- Scrollbar preference ("Hidden / Default / Accent") now also styles the root
  page scrollbar: the selectors include the `html` element and the portal scroll
  container, not only nested areas. "Hidden" hides the track/thumb only —
  scrolling itself is never disabled.
- The impersonation banner still pins below the header (sticky within the main
  scroller).

### Approved UI fixes

- Login backdrop: the slow Ken-Burns drift on the custom background image was
  removed. Image modes (default/custom/rotating), scrim, blur, aurora overlay and
  responsive behavior are unchanged; the image is now fully static.
- Em dashes were swept from static dashboard copy (headings, descriptions,
  helper text, empty states, modal titles, toasts, aria-labels) except
  placeholder glyphs (`?? "—"`), code comments, and sample content bodies.
- A shared `IconText` primitive keeps a leading icon beside its label as one
  wrapping unit (icons can no longer stack above their text) and is used at the
  known trouble spots (dashboard "Your Standing", upcoming list, profile →
  Training, training module crumbs, suggestion status menu).
- Teams page: the team picture now always paints above the banner (positioned
  overlap row), ring border and hover behavior unchanged; the same defensive fix
  was applied to the staff profile header.
- Settings → Appearance → Time format: the 12-hour/24-hour options show the
  viewer's actual local time, ticking every minute (browser locale/timezone);
  the saved preference logic is unchanged.
- Resources page: the duplicate category chip row beside the search input was
  removed; category cards remain the single category filter, and the duplicate
  search/category state is gone.
- Staff Management: the rank filter is now a select matching the Presence/Sort
  selects, and the previously dead Sort select is wired to a real sort.

### Sample staff roster

The sample roster is now the real Pride Haven staff team, by username only —
Carlos (Owner); Amai, Hydra, Sab (Admin); Mora, Aidyn, Bip, Miko (Senior Mod);
Yuko, Rye, Milk (Moderator); Bob, Egg (Junior Mod) — replacing the fictional
sample people across `src/data/*`, the mock store, evaluations/training/feed/
community seeds, and `scripts/seed.mjs`. Personal details that are not known
(bios, pronouns, birthdays, timezones, socials, relationships) are left empty
rather than invented; profile/notification/audit/calendar content that
referenced removed sample members was re-pointed at surviving members or
removed. PH-0014 (`lena`, disabled) and PH-0020 (`riley`, terminated) remain as
auth-flow fixtures for the blocked-access screens, and PH-0019 (Egg) keeps the
first-login temporary-password gate. `seedVersion` was bumped 6 → 7 so cached
demo data is reseeded.

### Phase 3 verification

- `npm ci`, `npm run typecheck`, full node test suite (30 tests, including the
  Phase 2 auth-security tests), `npm run build` all pass.
- `npm run lint` reports 55 errors / 17 warnings — identical to the Phase 1/2
  baseline; no new findings were introduced.
- `npm audit` still reports the same 4 moderate dev-only entries
  (drizzle-kit → esbuild-kit → esbuild chain, Node ≥18 dev servers only);
  `npm audit --omit=dev` reports 0.
- Runtime smoke test against `next start`: `/` redirects to `/dashboard`;
  `/login`, `/dashboard`, deep links (with query strings), dynamic routes render
  200; unknown routes 404.
- No new dependencies; no environment-variable, schema, or middleware changes.

## Original failed deployment: still unverified

- Deployment: `dpl_9t97jKq5WJqBKeQwbJTg1eDCLn1b`.
- Original commit: `7b54535874d251a0f8a99bddc3e1d0dade5e57b8`.
- GitHub records a Vercel failure, but the complete remote log is inaccessible in
  this session; CLI inspection requires Vercel authentication.

From an already authenticated environment, inspect it with:

```bash
npx vercel@59.23.2 inspect dpl_9t97jKq5WJqBKeQwbJTg1eDCLn1b --logs
```

A passing new local production build fixes the reproduced local blockers. It does
**not** prove the original remote failure's cause or a successful real deployment.
No production deployment was performed as part of Phase 1.

## Deferred release gates — not implemented here

Real deployment still needs the correct environment scopes, a reachable intended
DB with approved schema setup, and matching Discord callbacks. No database was
created, connected, migrated, seeded, or modified during this phase.

Phase 2 delivered: real session renewal and consistent login metadata; strict OAuth
state and return-path handling; administrative target rank checks;
forced-password-change enforcement; server-enforced read-only impersonation;
production account/session administration APIs; idle/remember/rate-limiting policies.
The following remain for Phase 3 and later: account/permission backend integration
(staff directory, permission overrides), production business-data persistence and
uploads; and the previously documented history/sorting/date/evaluation/team/
notification/application workflow gaps. Production mode still uses mock business
services in many places.

Do not interpret a deterministic build as approval to expose real staff data.

## Phase 4A — approved security foundation

See [docs/PHASE-4A.md](docs/PHASE-4A.md) for the authoritative permission policy,
API contracts, live-update timing, production safety/availability changes, validation
and remaining Phase 4 slices. This section supersedes the earlier statements that
production uses mock business services or rank-only administrative authorization.

- Global permission overrides and audit reads now use PostgreSQL. Existing sensitive
  account/session operations use the centralized, current-data server guard.
- Active sessions revalidate permissions every 15 seconds in the foreground and on
  focus/reconnect. Checks do not renew tokens or keep idle sessions alive.
- Owner-only IP access by default; other ranks require an explicit grant. Unauthorized
  audit data is redacted before serialization, not merely hidden in the UI.
- Unmigrated business services are explicitly unavailable in production, rather than
  silently reading/writing browser-local sample records. Demo workflows remain.
- No production migration, seed, schema change, dependency or required environment
  change. Optional `TEST_DATABASE_URL` is exclusively for disposable DB tests.
- This is **Phase 4A only**, not full Phase 4, a general production-readiness claim,
  homepage routing implementation, or authorization to begin Phase 5.

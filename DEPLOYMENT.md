# Deployment and build setup — Phase 1

This document covers deterministic builds and Vercel configuration. It does **not**
claim that the staff portal is ready for real staff data: authentication/security
hardening and production business-data persistence remain later phases.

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
| `NEXT_PUBLIC_TOKEN_TTL_MINUTES` | Public, build-time policy setting; optional | Default `60`; existing application behavior is unchanged. |
| `NEXT_PUBLIC_SESSION_TTL_HOURS` | Public, build-time policy setting; optional | Default `12`; existing absolute-session behavior is unchanged. |
| `NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES` | Public, build-time configuration; optional | Default `45`. **Not currently enforced as a server idle timeout.** Setting it does not implement that policy. |
| `PH_TOKEN_COOKIE` | Non-public middleware configuration; optional | Keep `ph_token`. Middleware reads this variable, but the auth implementation still uses a fixed name. Customization is not supported until a later auth fix. |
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

The following remain for Phase 2 and later: real session renewal and consistent
login metadata; strict OAuth state and return-path handling; administrative target
rank checks; forced-password-change enforcement; server-enforced read-only
impersonation; account/permission backend integration; session/remember/idle and
rate-limiting policies; production business-data persistence and uploads; and the
previously documented history/sorting/date/evaluation/team/notification/application
workflow gaps. Production mode still uses mock business services in many places.

Do not interpret a deterministic build as approval to expose real staff data.

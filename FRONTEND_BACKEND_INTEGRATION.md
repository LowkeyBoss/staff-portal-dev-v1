# Frontend ↔ Pride Haven API integration

## Status

**Partially verified. Not production-ready.**

This pass replaced the previous "unverified candidate" assumptions with measurements against the
live backend (`https://pride-portal-backend-v1-eta.vercel.app`) and the live frontend
(`https://staff-portal-dev-v1.vercel.app`). The real login contract, session contract, logout
invalidation, cookie attributes, credentialed CORS and the full route/method inventory are now
established and the frontend has been corrected to match them.

Blocker #1 from the previous pass is **closed** for the production alias, and a different,
precisely-located blocker replaces it:

| # | Blocker | Evidence | Owner |
| - | - | - | - |
| 1 | ~~The deployed frontend build is not wired to the backend.~~ **Resolved** — after the Vercel environment variables were added, the latest `staff-portal-dev-v1.vercel.app` build embeds the exact API origin and a real Chromium run completes `GET /api/auth/session` with `200` and correct credentialed CORS. See "Live connection diagnosis" below. | `frontendBundle.apiBaseStringsInBundle`, browser run 36854567688 | closed |
| 2 | **Only the production alias is allowlisted by the backend.** The same build served from any other Vercel host (`staff-portal-dev-v1-git-main-carlos-projects31.vercel.app`, deployment URLs, previews) is refused by the backend's origin policy: reads answer `200` with **no** `Access-Control-Allow-Origin`, preflights and mutations answer `403 {"error":"Origin is not allowed.","code":"forbidden"}`. The browser blocks every request and the login page renders "Could not reach the Pride Haven service. Check your connection and try again." | probe run 36854370018 (origin = branch alias) and 36854567536 (origin = production alias); Chromium console in browser run 36854370036 | Vercel host in use, or backend origin configuration |
| 3 | **No provisioned test account was available**, so the authenticated half of the contract (session identity DTO, authorization decisions for a real staff account, mutation request/response contracts, server-side revocation on logout, dashboard initialisation) is implemented to the documented backend behaviour but has **not been executed against the live backend**. The harness for it is written and runs without code changes as soon as credentials exist. | `PROBE_IDENTIFIER`/`PROBE_PASSWORD` were never supplied | Backend operator (or repository secrets) |

Nothing below claims success for anything that was not executed. Where a value could not be
measured it is marked **unverified** rather than inferred.

## How the verification is produced

Two harnesses live in this repository. Neither is part of the application bundle, and neither
requires the credentials to be stored in it.

```bash
# 1. Contract + CORS + route inventory + deployed-bundle inspection
node scripts/backend-contract-probe.mjs            # no credentials needed
PROBE_IDENTIFIER=... PROBE_PASSWORD=... node scripts/backend-contract-probe.mjs   # + authenticated phases

# 2. Real-browser verification (Chromium via Playwright, installed ad hoc)
npm i --no-save playwright && npx playwright install --with-deps chromium
PW_IDENTIFIER=... PW_PASSWORD=... node scripts/browser-verification.mjs
```

GitHub Actions runs both (`.github/workflows/backend-contract-probe.yml`,
`.github/workflows/browser-verification.yml`) and publishes JSON + Markdown reports to the
`probe-report` branch. Supplying `PROBE_IDENTIFIER` / `PROBE_PASSWORD` as repository secrets turns
the authenticated phases on automatically; no code change is required and no credential ever reaches
this document, the logs, or the report bodies.

The agent sandbox used for the implementation cannot complete TLS to `*.vercel.app` (restricted
egress allowlist), which is why the verification runs on GitHub-hosted runners. Reports are read
back from the `probe-report` branch.

## Verified live contract (2026-10-01)

### Authentication

| Request | Verified behaviour |
| --- | --- |
| `POST /api/auth/login` `{ "username": string, "password": string, "remember"?: boolean }` | The only accepted field name is `username`. `{}` → `400 {"error":"`username` is required.","code":"bad_request"}`; `{username}` alone → `400 … "`password` is required."`; `{identifier,password,remember}` (the previous frontend payload) → `400 "`username` is required."`; well-formed but wrong credentials → `401 {"error":"Invalid username or password.","code":"unauthorized"}` and **no cookie is set**. |
| `GET /api/auth/session` | Always `200`: `{"authenticated":false,"user":null}` without a session. The authenticated branch (`authenticated:true` + a user object) is **unverified** (needs account #2). |
| `POST /api/auth/logout` | `200 {"ok":true}` and clears both cookies. **Server-side revocation is not yet proven** — proving it requires an authenticated login first (the harness replays the pre-logout cookie and fails the run if it still authenticates). |
| `POST /api/auth/password`, `POST /api/auth/session/renew`, `POST|DELETE /api/auth/impersonation`, `GET|POST|PATCH|DELETE /api/auth/sessions`, `GET /api/auth/login-history` | All exist and are protected (401 unauthenticated). Success DTOs **unverified**. |
| `GET /api/auth/discord` | `501 {"error":"Discord OAuth is not configured.","code":"not_implemented"}` — OAuth is a backend configuration gap, not a frontend one. |

### Cookies, CORS and CSRF (measured on the live origin pair)

- `Set-Cookie` on login/logout: `ph_session` — `HttpOnly; Secure; SameSite=None; Path=/`;
  `ph_csrf` — `Secure; SameSite=None; Path=/` and intentionally **not** HttpOnly.
- Logout sends both cookies back with `Max-Age=0` (verified without a session).
- `Access-Control-Allow-Origin` echoes the exact frontend origin, `Access-Control-Allow-Credentials: true`,
  `Vary: Origin` (+ `Vary: Cookie` on `/api/auth/session`), `Access-Control-Allow-Methods: GET,POST,PATCH,PUT,DELETE,OPTIONS`,
  `Access-Control-Allow-Headers: Content-Type, X-CSRF-Token, X-Requested-With, Authorization`, `Max-Age: 600`.
  No wildcard origin. A foreign origin (`https://probe.invalid`) is refused with `403 {"error":"Origin is not allowed.","code":"forbidden"}` —
  a same-origin/CSRF policy on top of CORS.
- Because the allowlisted headers include `X-CSRF-Token`, the backend expects the **double-submit**
  value of the `ph_csrf` cookie on cookie-authenticated writes. The client now sends
  `X-Requested-With: XMLHttpRequest` and `X-CSRF-Token` on every `POST/PUT/PATCH/DELETE`
  (`src/services/api/client.ts`). Whether the backend *rejects* a mutation that omits the header is
  **unverified** — it needs an authenticated account; the browser harness records both outcomes.
- Origin allowlisting is backend-configured. Rotating the frontend origin (custom domain) must be
  done in the backend's origin configuration; the frontend carries no origin allowlist of its own.

### Route inventory (unauthenticated 401 = exists and is protected)

93 `method + path` pairs answered `401 unauthorized`, 2 answered `200` (public), 1 `400`
(login validation), 10 `405` (path exists, different method), 34 `404` (no such route).
Highlights that changed frontend behaviour or expectations:

| Observation | Consequence |
| --- | --- |
| `PATCH|DELETE /api/backgrounds/:id` → `404`; `PATCH|DELETE /api/backgrounds` → `405` | Background update/delete have **no backend route**. The adapters now fail closed with `501 not_implemented` instead of issuing a request that can only 404. Needs a backend route if the feature is required. |
| `POST /api/backgrounds/upload` → `404`; `POST /api/media/sign` → `401` (exists) | Media signing lives at `/media/sign`. The uploader was repointed there; its success DTO is **unverified**. |
| `GET|PATCH|DELETE /api/documents/:id` → `404`; documents are addressed through `/api/documents` with query/body selectors | The document adapters already use the collection form; individual-path helpers are not used in production. |
| `GET /api/auth/me`, `/api/resources`, `/api/handbook`, `/api/mentorship`, `/api/moderation`, `/api/birthdays`, `/api/activity`, `/api/questions`, `/api/forms`, `/api/notifications/preferences`, `/api/reports` → `404` | The frontend must not depend on these; the ones without a verified alternative remain explicitly unavailable. |
| `POST /api/staff/administration` → `401` but `GET` → `405` | Administration is a PATCH/POST surface; reads must use `/staff` and `/staff/:id`. |
| `GET /api/staff/PH-0001` and `/api/staff/:id` → `401` | A real per-staff profile route exists, which the session bootstrap can use to load rank/role. |
| `/api/setup`, `/api/bootstrap`, `/api/init`, `/api/seed`, `/api/auth/register`, `/api/register`, `/api/auth/reset`, `/api/auth/forgot-password` → `404` | The deployment exposes **no unauthenticated administrative or account-provisioning surface**. There is therefore no supported way to unblock blocker #3 (the missing test account) without either existing credentials or operator access to the backend's own seeding path. |
| `GET /api/public/applications` → `200 {"items":[]}`; `/api/public/applications?slug=…` → `404 {"error":"Application not found.","code":"not_found"}` | The public applications response still does not match the frontend's `ApplicationPublicState` DTO, and there is no published-aggregate route. The adapter continues to reject it as `invalid_response` and shows no application state. |

## Live connection diagnosis (2026-10-01, after the Vercel variables were configured)

Run against the live pair with the enhanced harnesses (`frontendServing`, `browserCorsSimulation`
phases in the contract probe; `apiFailures`, `apiRequestHeaders`, CORS response headers and a
direct in-page fetch in the browser harness).

### The deployed bundle does contain the configured origin

`staff-portal-dev-v1.vercel.app` (12 chunks) contains exactly one API origin string,
`https://pride-portal-backend-v1-eta.vercel.app`, in `/_next/static/immutable/chunks/2vu9lgzyap6zt.js`.
That chunk is the transport module (`api_not_configured` and `network_error` messages live in it too).
No non-empty `demoPassword` literal is present: the production build compiles it to `""`, so the
previous pass's "demo credentials in the bundle" blocker was a substring false positive
(`demoPassword` key + the `pridehaven-staff-portal` issuer) and is corrected in the probe.

### From the production alias everything passes

| Measurement | Result |
| --- | --- |
| `GET /api/auth/session` (browser, credentialed) | `200 {"authenticated":false,"user":null}`, `Access-Control-Allow-Origin: https://staff-portal-dev-v1.vercel.app`, `Access-Control-Allow-Credentials: true` |
| `POST /api/auth/login` (browser, invalid credentials) | `401 {"error":"Invalid username or password.","code":"unauthorized"}`, CORS-readable |
| CORS simulation (8 checks: session GET, credentialed GET, login preflight, login POST) | all pass |
| Console / network failures in Chromium 140 | none (`consoleMessages` empty, `apiFailures` empty) |
| Frontend headers | no CSP, no redirect, no deployment-protection challenge |

### From any other Vercel host the backend refuses the origin

The identical build served from `staff-portal-dev-v1-git-main-carlos-projects31.vercel.app`
(same chunk hash `2vu9lgzyap6zt.js`, so the same deployment) reproduces the reported failure exactly:

- `GET /api/auth/session` → `200` **without** `Access-Control-Allow-Origin` (the request is answered but
  the browser refuses to expose it — it is invisible to curl-style checks),
- `OPTIONS /api/auth/login` → `403` with no CORS headers,
- `POST /api/auth/login` → `403 {"error":"Origin is not allowed.","code":"forbidden"}`,
- Chromium: `net::ERR_FAILED` and
  `Access to fetch at 'https://pride-portal-backend-v1-eta.vercel.app/api/auth/session' from origin
  'https://staff-portal-dev-v1-git-main-carlos-projects31.vercel.app' has been blocked by CORS policy:
  No 'Access-Control-Allow-Origin' header is present on the requested resource.`
- The rendered login page shows the transport message and a "Retry session check" control.

So the failure is **origin allowlisting at the backend**, not the network, not TLS, not cookies, not the
frontend build. Origin allowlisting is a backend security control and is intentionally not bypassed from
the frontend.

### Latent frontend defect found while measuring (does not cause the transport error)

`readCsrfToken()` (`src/services/api/client.ts`) reads `document.cookie` for `ph_csrf`. That cookie is
issued by `pride-portal-backend-v1-eta.vercel.app`; cookies are host-scoped (`vercel.app` is a public
suffix), so this origin can never read it and `X-CSRF-Token` is never attached. Whether the backend
*requires* the double-submit header on cookie-authenticated writes is still unverified (needs an
account). If it does, the correct fix is backend-side (expose the token to the frontend origin, e.g. a
readable `GET /auth/csrf` or a frontend-domain cookie), not a frontend workaround.

## Adapter audit

Every production adapter that is selected when `IS_PRODUCTION` is true. "Verified" = executed
against the live backend in this pass.

| Feature | Frontend adapter | Backend endpoint(s) | Production status |
| --- | --- | --- | --- |
| Authentication | `services/api/auth.ts` | `POST /auth/login` | **Verified contract** (method, payload, 400/401 errors, no cookie on failure). Happy path unverified (needs account). |
| Session bootstrap | `services/api/auth.ts`, `providers/auth-provider.tsx` | `GET /auth/session`, `GET /staff/:id` | Unauthenticated form verified; authenticated form unverified. Fails closed on malformed/absent identity — no fixture substitution. |
| Logout | `services/api/auth.ts` | `POST /auth/logout` | Call + cookie clearing verified; **server-side revocation unverified** (replay check wired into the harness). |
| Session renewal / expiry | `services/api/auth.ts`, `providers/auth-provider.tsx` | `POST /auth/session/renew` | Route exists; DTO unverified. No client-invented expiry is used: the countdown only runs when the backend publishes one. |
| Session administration | `services/api/sessions.ts` | `/auth/sessions`, `/admin/sessions` | Routes exist (401/405 as expected); DTOs unverified. |
| Login history | `services/api/sessions.ts` | `/auth/login-history`, `/admin/login-history` | Routes exist; DTOs unverified. |
| Staff directory / profiles | `services/api/staff.ts` | `GET /staff`, `GET /staff/:id` | Routes exist; DTO unverified (`invalid_response` fails closed). |
| Staff administration | `services/api/staff.ts` | `PATCH|POST /staff/administration`, `POST /staff` | Routes exist; DTOs unverified. |
| Permissions / overrides | `services/api/permissions.ts` | `/permissions`, `/permissions/effective`, `/permissions/targets` (+`If-Match`) | Routes exist; DTOs unverified. Authorization is server-side only. |
| Evaluations | `services/api/staff.ts` | `/evaluations`, `/evaluations/templates` | `/evaluations` GET+POST exist; `PATCH /evaluations` is `405`. Template POST is `405`. |
| Training | `services/api/training.ts` | `/training`, `/training/catalog`, `/training/assignments` | All exist (GET/POST/PATCH/DELETE per inventory); DTOs unverified. |
| Records / warnings | `services/api/staff.ts`, `staff-governance.ts` | `/records`, `/staff-records`, `/staff/history` | Exist except `DELETE /records` (`405`); DTOs unverified. |
| Documents / handbook / resources | `services/api/documents.ts` | `/documents` (+`bookmarks`, `revisions`, `order`, `collaborators`) | Collection routes exist; per-document paths do not. `/documents/collaborators` GET is `405`. |
| Applications | `services/api/applications.ts` | `/applications`, `/applications/submissions`, `/applications/privacy`, `/public/applications` | Protected routes exist; the public route's DTO still mismatches the frontend contract. |
| Calendar | `services/api/calendar.ts` | `/calendar-events` | All methods exist; DTO unverified. |
| Notifications | `services/api/notifications.ts` | `GET|PATCH /notifications` | Exists; `POST /notifications` is `405`. Mutations require an explicit `{ok:true}` acknowledgement. |
| Settings | `services/api/settings.ts` | `GET|PUT /settings` | Exists; `PATCH /settings` is `405`. |
| Audit | `services/api/audit.ts` | `GET /audit` | Exists; `POST /audit` is `405` (audit is server-written — correct). |
| Backgrounds | `services/api/backgrounds.ts` | `GET|POST /backgrounds` | List/create exist. **Update/delete have no route → `501 not_implemented` (fail closed).** |
| Media upload | `services/api/backgrounds.ts` | `POST /media/sign` | Route exists; signing DTO unverified. `/backgrounds/upload` (previous path) is `404`. |
| Changelog | `services/api/staff.ts` | `/changelogs` | All methods exist; DTO unverified. |
| Profile connections | `services/api/settings.ts` | none | Explicitly `501` — no backend contract exists. |
| Dashboard summary, announcements, requests, suggestions, teams, analytics, moderation, search, generic uploads | `services/unavailable.ts` | `/announcements`, `/requests`, `/suggestions`, `/teams`, `/analytics`, `/search` exist (401); `/moderation` is `404` | Left **unavailable on purpose**: a route existing is not a verified DTO, and the UI must not show an empty collection as fact. |
| Discord OAuth | `services/api/auth.ts` | `GET /auth/discord` | Backend `501 not_implemented`; the UI stays disabled. |

## What changed in this pass

- `POST /auth/login` now sends `{ username, password, remember }` (verified contract) instead of the
  previously assumed `identifier` payload, which the backend rejects with `400`.
- The transport sends `X-Requested-With: XMLHttpRequest` and the `ph_csrf` double-submit value in
  `X-CSRF-Token` on every state-changing request (`src/services/api/client.ts`,
  `src/config/app.config.ts` gains `sessionCookieName`, `csrfCookieName`, `csrfHeaderName`).
- Background update/delete fail closed with `501`; media signing targets `/media/sign`.
- New tests (`tests/backend-contract-alignment.test.mjs`) lock the payload shape, the CSRF behaviour,
  the "login is confirmed by the session endpoint, never by the login body" rule, the logout replay
  check and the fail-closed background mutations.
- Two verification harnesses plus their CI workflows, publishing reports to `probe-report`.
- No demo credential, seeded identity, or browser-storage session was (re)introduced. Local API
  handlers remain blocked in production by middleware (`503 external_api_only`).

## Verification log (2026-10-01)

| Check | Result |
| --- | --- |
| `npm run typecheck` | passed |
| `npm run lint` | passed |
| `npm test` | 271 tests, 269 passed, 2 skipped (PostgreSQL-backed, need `DATABASE_URL`), 0 failed |
| `NEXT_PUBLIC_APP_ENV=production NEXT_PUBLIC_API_URL=… npx next build` | passed; the built client bundle embeds the API origin and contains no demo credential markers |
| `scripts/backend-contract-probe.mjs` (CI) | 140 route/method probes, 18 CORS preflights (allowlisted origin accepted, foreign origin refused), cookie attributes recorded, deployed-bundle inspection |
| `scripts/browser-verification.mjs` (CI, Chromium) | Confirmed blocker #1: the deployed login page renders "The production API URL is not configured"; no `/api/auth/session` request is made by the bundle; the bundle still contains demo credentials. No console errors. |
| Contract probe, run 36853997806 (published after the Vercel variables) | Deployed bundle now embeds `https://pride-portal-backend-v1-eta.vercel.app`; all 8 browser-CORS checks pass; frontend sends no CSP and no redirect |
| Contract probe, run 36854370018 (same build, branch-alias origin) | Every CORS check fails; preflights `403`; `POST /api/auth/login` → `403 {"error":"Origin is not allowed.","code":"forbidden"}` |
| Browser run 36854370036 (branch alias) | `net::ERR_FAILED`, CORS policy console error naming both origins, login page renders the transport message — the reported failure reproduced |
| Browser run 36854567688 (production alias, after restore) | `GET /api/auth/session` `200` with the origin echoed, `POST /api/auth/login` `401`, no failed requests, no CORS console output |
| Authenticated contract, authorization, mutations, logout revocation, dashboard initialisation | **Not executed** — no provisioned test account (blocker #3) |

## Remaining work to reach production

1. **Use the allowlisted origin, or extend the backend allowlist** (blocker #2). The production alias
   `https://staff-portal-dev-v1.vercel.app` is wired and verified. Any other host that serves this
   frontend must be added to the backend's origin configuration first; until then the browser will
   block every call and the login page will show the transport error. Do not work around it in the
   frontend.
2. **Provision a test account** (blocker #3) and add `PROBE_IDENTIFIER`/`PROBE_PASSWORD` as
   repository secrets. Both workflows then verify, without further code changes:
   authenticated `/auth/session` shape, real cookie round-trip, CSRF enforcement severity,
   authorization outcomes per account, mutation DTOs, logout revocation and dashboard initialisation.
3. **Backend routes** for background update/delete (or a product decision to drop the feature), and
   reconcile `/api/public/applications` with the portal's `ApplicationPublicState`.
4. **Discord OAuth credentials** on the backend, then flip `NEXT_PUBLIC_DISCORD_OAUTH_ENABLED` UI flag after the full redirect/cookie flow is verified.
5. Re-run every row of the verification log on the final commit, including the authenticated
   browser phases, before this can be called production-ready.

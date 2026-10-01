# Frontend ↔ Pride Haven API integration

## Status — not production-ready

This repository now has a production-mode frontend transport targeting the separately deployed Pride Haven API. **The external API's authenticated contracts have not been verified.** Only unauthenticated GET probes were possible; no credentialed browser session, successful sign-in, authenticated read, mutation, or browser CORS/cookie test has been completed. Do not treat a successful frontend build as proof of integration or deploy this as a usable staff portal until the checklist below is satisfied.

There is legacy Next API/server code under `src/app/api` and `src/server`. Production middleware intentionally returns `503 external_api_only` for same-origin `/api/*` requests so the portal cannot silently fall back to its local auth/database implementation. Those local handlers are useful only as repository context; they are **not evidence that the separately deployed API has identical routes, payloads, response DTOs, or authorization behavior**. A probe of the external API has already shown at least one contract difference: its unauthenticated `/api/public/applications` response is `{"items":[]}`, not the local handler's `ApplicationPublicState` response. Older phase notes such as `DEPLOYMENT.md`, `PRODUCTION_READINESS_REPORT.md`, and files under `docs/` describe earlier same-origin/PostgreSQL implementations; do not use them as evidence of the external backend contract. This file is the current integration/status source of truth.

## Frontend configuration

Set these values at build time in the frontend deployment:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_APP_ENV` | `demo`/`beta` for local fixtures; set `production` for explicit production mode. `NODE_ENV=production` always forces production mode. |
| `NEXT_PUBLIC_API_URL` | Configurable external API origin or API base. The frontend appends `/api` unless the path already ends in `/api`. Production requires HTTPS; an empty/invalid value fails closed. |
| `NEXT_PUBLIC_API_TIMEOUT_MS` | Bounded browser request timeout; defaults to 15 seconds. |
| `NEXT_PUBLIC_DISCORD_OAUTH_ENABLED` | UI opt-in only. Keep `false` until backend OAuth configuration and the complete redirect/cookie flow are verified. |
| `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` | Public cloud-name hint for upload UI only. Upload signatures and Cloudinary secrets must stay on the backend. |

`NEXT_PUBLIC_*` values are public and bundled into browser code. Never put passwords, session tokens, API keys/secrets, database URLs, or OAuth client secrets in them. `.env.example` is the frontend template; backend-only secrets and cookie/CORS configuration belong in the backend deployment.

## Browser transport and session expectations

`src/services/api/client.ts` is the shared browser transport. It uses the configured API base, `credentials: "include"`, `cache: "no-store"`, JSON request/response handling, a timeout, normalized API errors, and a `ph:session-expired` event on protected-request 401s. The frontend does not read or persist a bearer token; it expects the backend to own the credential, preferably in a `Secure; HttpOnly` cookie. Session metadata is kept in memory only and is used for display/countdown when the backend returns a valid expiry.

For a cross-origin frontend/API deployment, configure the backend to:

- Allow the exact frontend origin(s), including any preview origin that is intentionally supported. Do not use `Access-Control-Allow-Origin: *` with credentials.
- Return `Access-Control-Allow-Credentials: true`, `Vary: Origin`, and successful `OPTIONS` preflights for the required methods and headers (`Accept`, `Content-Type`, and `If-Match`; add any backend-required CSRF header to both client and allowlist).
- Set an appropriate `Secure; HttpOnly` session cookie. `SameSite=None; Secure` is required for truly cross-site cookie requests; same-site subdomains may use a stricter policy. Browser third-party-cookie restrictions can still block cross-site sessions, so a same-site deployment is preferable.
- Enforce CSRF/origin protection for cookie-authenticated mutations. CORS is not a CSRF defense.
- Return stable JSON error bodies with HTTP status and machine-readable `code`; do not return internal stack traces or database details.

These requirements have **not** been tested against the live backend. A browser-based preflight and `Set-Cookie`/subsequent-request check is a release blocker.

## External API observations

These are observations from unauthenticated GET probes only. They do not establish authenticated payloads, write methods, cookie behavior, authorization policy for a real user, or successful persistence.

| External request | Observed response |
| --- | --- |
| `GET /api/health` | Reports service `pride-portal-backend`, database connected, and media configured. This establishes availability only. |
| `GET /api/auth/session` | `{"authenticated":false,"user":null}` when no session is present. No authenticated-session response was observed. |
| `GET /api/public/applications` | `{"items":[]}`. This does not match the frontend's current `ApplicationPublicState` DTO and must not be treated as a closed form or an empty published-form result. |
| `GET /api/staff` | `401 {"error":"Authentication required.","code":"unauthorized"}`. |
| Protected GET paths returning the same unauthenticated 401 | `/api/announcements`, `/api/notifications`, `/api/calendar-events`, `/api/evaluations`, `/api/evaluations/templates`, `/api/training`, `/api/training/catalog`, `/api/documents`, `/api/requests`, `/api/suggestions`, `/api/applications`, `/api/applications/submissions`, `/api/records`, `/api/staff/history`, `/api/staff/me`, `/api/backgrounds`, `/api/settings`, `/api/audit`, `/api/teams`, `/api/permissions`, `/api/permissions/effective`, `/api/permissions/targets`, `/api/search`, `/api/changelogs`, `/api/dashboard/summary`, `/api/analytics`, `/api/staff/directory`, `/api/evaluations?staffId=demo`, and `/api/training/assignments`. |
| `GET /api/auth/discord` | `{"error":"Discord OAuth is not configured.","code":"not_implemented"}`. Keep the Discord button disabled. |
| GET paths returning 404 | `/api/openapi.json`, `/openapi.json`, `/api/dashboard`, `/api/calendar`, `/api/activity`, `/api/resources`, `/api/profile`, `/api/auth/me`, `/api/auth/refresh`, `/api/sessions`, `/api/activity-feed`, `/api/notifications/unread-count`, `/api/birthdays/upcoming`, `/api/analytics/overview`, `/api/roles`, and `/api/moderation`. |
| `GET /api/auth/login`, `/api/auth/logout`, `/api/auth/password` | The page probe returned blank content; it did not expose status/method behavior. Do not infer a successful POST contract from this. |

The CLI environment could not complete TLS requests to the backend, and the page probe cannot submit authenticated POST requests. No credentials were supplied or tested.

## Current adapter coverage and limits

The production service registry selects external API adapters only when `IS_PRODUCTION` is true. Mock services remain for the explicit non-production demo. Several workflows intentionally throw `not_implemented` instead of returning sample rows or claiming persistence. The following adapters are **candidate integrations**, not verified external contracts:

| Workflow | Current frontend path(s) | What is verified externally |
| --- | --- | --- |
| Session bootstrap | `GET /auth/session` | Only the unauthenticated body above. The authenticated identity, expiry, cookie renewal, and disabled/terminated-account contracts are unknown. |
| Password sign-in / sign-out / password change | `POST /auth/login`, `POST /auth/logout`, `POST /auth/password` | No successful method/payload/response was verified. The frontend currently submits `{identifier, password, remember}` and expects the next session check to identify the signed-in user. |
| Session renewal / impersonation / session administration | `/auth/session/renew`, `/auth/impersonation`, `/auth/sessions`, `/admin/sessions` | Not authenticated or verified. The renewal path exists only in the local repository's legacy handlers; external compatibility is unknown. |
| Effective permissions | `GET /permissions/effective`, plus `/permissions` and `/permissions/targets` | The GET paths are protected (unauthenticated 401); the successful DTO/revision and mutation contracts are unknown. |
| Staff, evaluations, records, history, training, documents, calendar, notifications, settings, audit, applications, backgrounds, changelog | Paths matching the protected GET observations above | Path protection is observed for those GETs only. Authenticated DTOs and all write methods/payloads are unverified. |
| Profile connections | No verified API adapter | Explicitly unavailable; the frontend must not interpret a failed request as “no connections.” |
| Dashboard summary, announcements, requests, suggestions, teams, analytics, moderation, global search, generic uploads | No production adapter in the registry | These UI workflows fail explicitly rather than use mock/sample results. Some similarly named GET paths returned 401, but no response DTO has been verified. |
| Discord OAuth | `/auth/discord` | Backend reported `not_implemented`; frontend opt-in is disabled by default. |

### Candidate route inventory (frontend only — not backend evidence)

The following paths and methods are extracted from the current production adapters. They are an audit of what the frontend would attempt, **not confirmation that the backend implements any route or accepts any payload**. Apart from the unauthenticated GET results above, external methods and successful contracts remain unverified.

| Adapter / workflow | Candidate read requests | Candidate mutation requests |
| --- | --- | --- |
| Auth and staff identity | `GET /auth/session`, `GET /staff/:id`, `GET /auth/sessions`, `GET /auth/login-history` | `POST /auth/login`, `POST /auth/logout`, `POST /auth/password`, `POST /auth/session/renew`, `POST|DELETE /auth/impersonation`, `POST|PATCH /auth/sessions`, `PATCH /staff/:id` |
| Administrative sessions and login history | `GET /admin/sessions`, `GET /admin/login-history` (query pagination/filter parameters) | `POST /admin/sessions` |
| Staff, evaluations, member records, changelog | `GET /staff`, `GET /staff/:id`, `GET /staff/history`, `GET /evaluations`, `GET /records`, `GET /changelogs` | `POST /staff`, `PATCH /staff/administration`, `POST /evaluations`, `POST|PATCH /records`, `POST|PATCH|DELETE /changelogs` |
| Staff-record/history managers | `GET /staff-records`, `GET /staff/history` | `POST|PATCH|DELETE /staff-records`, `POST|PATCH|DELETE /staff/history` |
| Training | `GET /training`, `GET /training/catalog`, `GET /training/assignments` | `POST /training`, `POST|PATCH|DELETE /training/catalog`, `POST /training/assignments` |
| Handbook, resources, bookmarks, document management | `GET /documents`, `GET /documents/bookmarks`, `GET /documents/revisions` | `POST|PATCH /documents`, `PATCH /documents/order`, `POST /documents/revisions`, `POST|PATCH|DELETE /documents/collaborators`, `POST /documents/bookmarks` |
| Applications | `GET /applications`, `GET /applications/submissions`, `GET /applications/privacy`, `GET /public/applications`, `GET /staff/:id/applications` | `POST|PATCH /applications`, `PATCH /applications/submissions`, `POST /public/applications`, `PUT /applications/privacy` |
| Calendar and notifications | `GET /calendar-events`, `GET /notifications` | `POST|PATCH|DELETE /calendar-events`, `PATCH /notifications` |
| Permissions and audit | `GET /permissions`, `GET /permissions/effective`, `GET /permissions/targets`, `GET /audit` | `PUT|DELETE /permissions` |
| Settings and backgrounds | `GET /settings`, `GET /backgrounds` | `PUT /settings`, `POST /backgrounds`, `PATCH|DELETE /backgrounds/:id`, `POST /backgrounds/upload` |
| Explicitly unavailable production workflows | No candidate adapter selected for dashboard summary, announcements, requests, suggestions, teams, analytics, moderation, search, generic uploads, and profile connections. | Writes remain unavailable rather than using demo/local services. |

Before declaring any selected candidate adapter production-supported, compare its **method, path, query parameters, request body, success response, error response, cookie behavior, and permission checks** with the external backend. Until then these adapters remain unverified, and the portal must not be represented as production-ready. The frontend's TypeScript interfaces and local API handlers are not substitutes for that verification.

## Error, empty, and mutation rules

- A protected 401 raises a session-expiry event; 403 is surfaced as a permission error; transport, timeout, invalid-response, and missing-configuration errors remain distinct.
- The production registry does not select demo auth, role switching, or sample service implementations. Client-side permission checks only hide UI; backend authorization must remain authoritative for every read and write.
- A failed/unknown read must not be converted into a successful empty collection or zero-filled analytics. A write must not be reported as successful unless the backend response confirms the operation and any returned entity can be reloaded/validated.
- A 2xx status alone does not prove that the expected data shape or persistence behavior is correct. The external authenticated response must be checked before the UI treats it as real data.
- Candidate adapters now reject malformed collection/entity envelopes instead of returning `undefined`; no-entity mutations require the frontend's explicit `{ "ok": true }` acknowledgement check. These are fail-closed frontend expectations only and must be reconciled with the authoritative backend contract; they are not evidence of that contract.
- Notification reads retain previously loaded data on failure and display a retryable error rather than showing “all caught up.” Read markers update only after the write resolves and a follow-up list refresh; refresh failures keep stale data and display an error. Notification preference changes now load from the settings service, wait for write confirmation, and surface failures rather than persisting only to browser local storage.
- Still-image uploads no longer fall back to storing a data URL in settings when media storage is unavailable. Uploads fail explicitly; direct URL entry remains available. This removes an unverified persistence fallback.

## Release checklist

1. Obtain an authoritative external API contract (OpenAPI or equivalent) for every route in the service registry, including all verbs, DTOs, error codes, and authorization requirements.
2. Run authenticated browser tests using provisioned accounts across representative roles, including valid/invalid credentials, disabled/terminated accounts, expired/revoked sessions, permission-denied requests, and impersonation if supported.
3. Verify login sets the intended HttpOnly cookie, subsequent credentialed requests send it, logout revokes it, session renewal uses a documented route, and account/session expiries are backend-provided.
4. Verify credentialed CORS preflight and cookie behavior from the actual deployed frontend origin and a supported preview origin. Confirm CSRF protection for mutations.
5. Reconcile the `/public/applications` `{"items":[]}` response with the frontend `ApplicationPublicState` interface before showing an application state or accepting a submission.
6. Implement and test missing production service adapters, or visibly mark those routes unavailable. Do not map an endpoint based only on a similarly named route or unauthenticated 401.
7. Run typecheck, lint, unit/integration tests, production build, and deployed browser smoke tests. Record exact results here. A build alone does not clear the authenticated-contract blockers.

## Verification log (2026-10-01)

- `npm run typecheck`: passed after adapter envelope validation and no-body login-response handling.
- `npm run lint`: passed.
- `npm test`: passed (264 tests, 262 passed, 0 failures, 2 skipped). The skipped PostgreSQL-backed tests require a configured database.
- `NEXT_PUBLIC_APP_ENV=production NEXT_PUBLIC_API_URL=https://pride-portal-backend-v1-eta.vercel.app npm run build`: rerun after this pass and passed. Next.js still warns that the repository's `middleware.ts` convention is deprecated in favor of `proxy.ts`.
- Adapter/UI hardening this pass: malformed candidate list/entity envelopes now fail as `invalid_response`; settings GETs reject incomplete values; writes without returned entities require explicit `{ "ok": true }`; notification load/write failures no longer become empty/unread-success states; notification preferences load/save through the service instead of local storage; the unverified still-image data-URL persistence fallback was removed; and 2xx login with an empty response body is accepted only if the follow-up session endpoint authenticates the user.
- The earlier local runtime smoke (from before this hardening pass) recorded `/` and `/dashboard` as 200 and same-origin `/api/auth/session` as 503 `external_api_only`. It was not repeated in this pass.
- Hardening commit `fa97131` and follow-up verification-note commit `96b9a71` were pushed to existing PR #15. The initial post-hardening check returned “no checks reported”; a later check for head `96b9a71` showed Vercel Preview Comments passing, Vercel pending, and PR mergeability `UNKNOWN`. These are preview/deployment checks, not authenticated backend end-to-end evidence.
- **Not tested / still release-blocking:** no authenticated live backend session, credentialed browser request, successful live login or mutation, backend CORS preflight, cookie set/send/clear flow, or role-based live authorization test has been completed. The portal cannot be called production-ready until the external API contract and those checks are supplied and verified.

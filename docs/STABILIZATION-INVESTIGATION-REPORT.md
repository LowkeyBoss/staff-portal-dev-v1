# Pride Haven Staff Portal — Stabilization Investigation Report

**Date:** 2027-01-02 · **Author:** stabilization investigation (read-only) · **Status:** awaiting user review — no changes made, nothing committed, nothing deployed.

**Companion evidence**

- Frontend repo: `/home/user/staff-portal-dev-v1` (branch `arena/7c103c8c-staff-portal-dev-v1` @ `e51d16c`, branched from `17b80b96`; **`origin/main` is now `6109f2b594a552484193475de9a8411e02f7d422`** — merge commit of PR #19, see §A).
- Backend repo (fresh shallow clone, read-only): `/home/user/pride-portal-backend-v1` — `main` @ `f694e9f7e6b5877dc6b5633f5fd77a3b894116ac` (“Merge pull request #11 from LowkeyBoss/arena/c59ab07c-pride-portal-backend-v1”).
- Vercel (read-only inspection): projects `staff-portal-dev-v1` (frontend) and `pride-portal-backend-v1` (backend), team “Carlos’ projects”. Environment **variable names** enumerated; only `NEXT_PUBLIC_API_URL` (a public URL, not a secret) was decrypted to confirm what the production build embeds. Secret values were **not** read or decrypted.
- Sandbox network cannot reach `*.vercel.app` (outbound egress is limited to GitHub/npm/PyPI hosts; `curl` to `https://pride-portal-backend-v1-eta.vercel.app/api/auth/session` fails with `SSL_ERROR_SYSCALL`, exit 35 — both GET and OPTIONS). Live behavioural verification from the browser (or CI-hosted runners) is the only way to confirm runtime contracts end-to-end; every “unverified at runtime” note below reflects that.

**Ground rules observed for this phase:** no Production config changed, no Production writes, no backend repo modifications, no deploys, no merges, no database access, Owner account untouched, no data deleted or inserted. The only writes are this report and the frontend branch’s previous PR work (already merged).

---

## A. CURRENT SYSTEM STATE

### A.1 Repository and deployment state

| Item | Frontend | Backend |
|---|---|---|
| Repo | `LowkeyBoss/staff-portal-dev-v1` | `LowkeyBoss/pride-portal-backend-v1` |
| Branch / commit | working branch `arena/7c103c8c-staff-portal-dev-v1` @ `e51d16c` (local only; PR #19 merged). **`origin/main` = `6109f2b594a552484193475de9a8411e02f7d422`** (2027-01-02T08:21:24Z, merge of PR #19) | `main` @ `f694e9f7e6b5877dc6b5633f5fd77a3b894116ac` (PR #11 merge) |
| Production deployment | `staff-portal-dev-v1.vercel.app`; latest prod deploy `dpl_2pkAkFir…` = `6109f2b`, state READY, target production, GitHub SHA matches `origin/main` | `pride-portal-backend-v1-eta.vercel.app`; production deployment `dpl_DrQmYnXyJJvmMAuJuDaBhAgpJwLB` (recently redeployed, per project metadata), state READY |
| Production env (names only) | `NEXT_PUBLIC_API_URL` = `https://pride-portal-backend-v1-eta.vercel.app` (verified via decrypt — public value). `NEXT_PUBLIC_APP_ENV`, `DATABASE_URL`, `AUTH_SECRET`, `NEXT_PUBLIC_TOKEN_TTL_MINUTES`, `NEXT_PUBLIC_SESSION_TTL_HOURS`, `NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES`, `PH_TOKEN_COOKIE`, `DISCORD_*`, `SEED_PASSWORD` all present but empty (legacy/unused). No `NEXT_PUBLIC_*` numeric override in effect | `MONGODB_URI`, `AUTH_SECRET`, `MONGODB_DB`, `CORS_ORIGINS`, `COOKIE_SAMESITE`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `BOOTSTRAP_ENABLED`, `BOOTSTRAP_ALLOW_PRODUCTION` (values not decrypted) |
| Framework | Next.js 16.3.5, React 19.2.6, Tailwind v4, TypeScript; **fully client-side rendering** — every data page is `"use client"`; no server components fetch; no BFF proxy | Next.js 16 route handlers (`src/app/api/**/route.ts`), Node runtime, `force-dynamic`; 63 route files / 129 handlers |

### A.2 Frontend architecture

```
Browser (staff-portal-dev-v1.vercel.app)
  page / component (client)
    └─ useAsync (module-level Map cache, SWR)  src/hooks/use-async.ts
    └─ context providers (AuthProvider, NotificationsProvider, ThemeProvider)
         └─ services registry (src/services/index.ts)
              ├─ IS_PRODUCTION → src/services/api/*.ts  (real HTTPS adapters)
              └─ IS_PRODUCTION → unavailableService(name)  (501, throws locally, NO request sent)
                   └─ apiRequest()  src/services/api/client.ts  (one transport: credentials:"include", no-store, X-Requested-With + X-CSRF-Token on mutations, 15 s timeout)
                         └─ Pride Haven API (separate origin)
```

- **`src/middleware.ts`**: in production, every `/api/*` path returns `503 { code: "external_api_only" }` — the ~35 legacy Next.js route handlers with Drizzle/Postgres are **dead code in production**, never the backend.
- **Auth implementation (FE)**: HttpOnly cookie session owned by the backend. `api/auth.ts` implements login (`POST /auth/login`), session probe (`GET /auth/session`), password change (`POST /auth/password`), logout (`POST /auth/logout`), renew (`POST /auth/session/renew`), impersonation start/stop, session admin (`/auth/sessions`, `/admin/sessions`). The CSRF double-submit header is read from `document.cookie` on the **frontend origin** — but the `ph_csrf` cookie is set by the **backend origin**, so `readCsrfToken()` returns `null` cross-site and `X-CSRF-Token` is silently **never sent**. The backend explicitly tolerates this (see A.3), so this is a latent inconsistency, not an active failure today.
- **`AuthProvider`** (`src/providers/auth-provider.tsx`): validates the session on mount, then polls/revalidates **every 15 s** plus on window `focus`, `online`, and `visibilitychange`. `GET /permissions/effective` is a hard gate: failure/malformed → “Access could not be verified”, whole portal hidden. Children are remounted whenever `permissionSnapshotFingerprint(snapshot)` changes.
- **`useAsync`** (`src/hooks/use-async.ts`): module-global `cache`/`inflight` Maps keyed by caller string, `generation` counter for coarse invalidation (`invalidateAsyncCache(prefix?)`), SWR semantics (paint cached instantly, revalidate quietly; `loading` only when nothing is painted), in-flight dedup. Deps effectively `[...deps, tick, enabled, key]`.
- **Layout/flicker surface**: `AppShell` → `RouteTransition` (110 ms fade on every `pathname` change), `AuthProvider` → `PasswordChangeGate` when `mustChangePassword`, `html[data-permission-check="true"] body * { visibility: hidden !important; }` while a permission check is in flight (`src/app/globals.css` lines 500–502).
- **Feature flags**: `IS_PRODUCTION` forced by `NODE_ENV=production` regardless of env vars. `NEXT_PUBLIC_APP_ENV` is inert legacy.
- **Visual identity**: Tailwind v4 design tokens (`--sidebar-w`, surface/brand/accent scales), floating glass shell, `PublicLoginBackground`, Poppins/display type — all preserved in any fix; no redesign is proposed.

### A.3 Backend architecture

```
/api/* route handler (src/app/api/**/route.ts)
  └─ route() wrapper (src/lib/route.ts) — CORS headers on every response incl. 404/405/500
       └─ lib/http.ts — ApiError{code,status}, json(), readJson(), str()/enumValue()
            └─ lib/auth.ts — getActor/requireActor(session cookie → token), requirePermission,
                 computeEffectivePermissions(rank, overrides), loadOverrides(If-Match revision),
                 staffSessions idle-touch (lastSeenAt) with warn-on-failure
                 └─ src/db/* — typed collections, insertDoc/findMany/updateById/withTransaction
```

- **No mocks, no fixtures, no demo routes** in the API surface (per `BACKEND_PRODUCTION_READINESS.md` §2.4/§9). Empty collections answer honestly: `{ items: [], nextCursor: null }` (or route-specific empty envelopes).
- **Authorization is server-side**: `requirePermission` — `owner` bypasses everything (unless impersonating); all other ranks strictly checked against `PERMISSION_CATALOG` (FRONTEND_PERMISSION_KEYS) with rank templates (JUNIOR ⊂ MODERATOR ⊂ SENIOR ⊂ ADMIN, owner gets `FRONTEND_PERMISSION_KEYS` verbatim) and DB-backed overrides (`permissionOverrides`, `rank`/`user` scope, If-Match revision `permissionRevisions._id:"current"`).
- **CSRF**: cookie-authenticated mutations require either (a) matching `X-CSRF-Token` double-submit, or (b) **allow-listed `Origin` + `X-Requested-With: XMLHttpRequest`** (preflighted, non-simple) — explicitly documented for this frontend, which cannot read the host-only `ph_csrf` cookie cross-origin. Mismatch → 403. Login/logout skip token but still enforce Origin allow-list (logout **tolerates** `401`, `account_disabled`, `account_terminated`, `token_version` — always clears cookies).
- **CORS**: exact-origin allow-list via `CORS_ORIGINS`; `*`/`null` rejected; credentialed `Allow-Credentials: true`; missing Origin passes (curl/server); disallowed/missing Origin → no CORS headers at all (fail closed). Live behaviour measured 2026-10-01 (integration doc §2.1/§6): preflight + session probe answered correctly for `staff-portal-dev-v1.vercel.app`.
- **Session model**: HttpOnly session cookie; absolute + idle expiry; `GET /auth/session` is always 200 `{authenticated:false}` when absent; when present returns user DTO, `permissions[]`, `tokenVersion`, `sessionExpiresAt` (min of idle/absolute), `session: {absoluteExpiresAt, idleExpiresAt, warningMs}`, `csrfToken`, `mustChangePassword`.
- **Password policy (`newPasswordInput`, `src/lib/auth.ts:64`)**: value must be a string, non-empty, **≤ 200 chars raw**; `trim().length ≥ 10`; must contain ≥ 1 ASCII letter `[A-Za-z]` and ≥ 1 ASCII digit `[0-9]`; returned **untrimmed** (whitespace preserved). `passwordInput` caps at 200 regardless of padding. **Emoji are not rejected**; nothing beyond ASCII letter/digit is required. `BACKEND_PRODUCTION_READINESS.md §4` claims “≥ 12, length-only” — **stale documentation; code is ≥ 10 + letter/digit mix.** `FRONTEND_BACKEND_INTEGRATION.md` documents `≥ 10 + mix` correctly.
- **mustChangePassword**: while true, `requireActor` throws `403 password_change_required` on **every portal route** except `/auth/session` (GET, always 200), `/auth/session/renew`, `/auth/password`, `/auth/logout` (all accept `allowPasswordChangePending: true`). `/auth/session` returns `user: null`-ish reduced identity with `mustChangePassword: true`.
- **CI status (docs)**: backend CI — 208 tests, 16 files, all passed; lint+typecheck+build clean; Chrome E2E 34 passed; production-readiness docs are current as of branch merge.

### A.4 Production deployments and access (read-only verification)

- FE prod deploy READY @ `6109f2b` (matches `origin/main`); build completed in ~2 min 24 s (Turbopack).
- BE prod deployment exists and project metadata updated today (2027-01-02); backend `READY`.
- FE→BE env wiring is **present** (`NEXT_PUBLIC_API_URL` → `pride-portal-backend-v1-eta.vercel.app`): the “API not configured” failure mode documented in the 2026-10-01 integration audit is **resolved in the current production build**.
- I cannot, from this sandbox, demonstrate a live authenticated round-trip (egress blocked; no credentials). All runtime conclusions are from static review + the backend’s own CI evidence + the user’s report that Owner “logs in” but “dashboard errors / flickering” occurs in the browser. **The user’s browser is the only vantage point that sees the real end-to-end behaviour together.**

### A.5 Branch hygiene note

Local branch `arena/7c103c8c-staff-portal-dev-v1` @ `e51d16c` **predates** the PR #19 merge. Any new stabilization work must start from `origin/main` (`6109f2b`), not this stale branch. Nothing about the merged work is re-done.

---

## B. ISSUE INVENTORY — every identified problem

Legend for **Classification**: **FE** = frontend-only fix · **BE** = backend change required (authorization) · **CFG** = configuration/deployment · **DEC** = decision requiring user authorization · **MIX** = both repos, split listed.

| # | Area / symptom | Root cause (verified) | Classification | Recommended direction |
|---|---|---|---|---|
| B1 | Dashboard home: stats, activity, announcements, upcoming all error (`501` / `ErrorState`) | `src/services/index.ts:65` — `dashboardService` is `unavailableService("dashboardService")` in production: throws `ApiError(501, “…not implemented”)` **without sending any request**. Backend `GET /api/dashboard/summary` **exists** (`view:dashboard`, six independent `panel()`s — staff / evaluations / training / calendar / announcements / activity — a failing panel degrades one section, not the page) | **FE** (wiring) + contract mapping; **BE OK as-is** | Write a `dashboard` adapter that calls `/dashboard/summary` and **maps the panel envelope to the flat `DashboardSummary` the UI consumes** (§C1); render honest zeros/empty states (§F) |
| B2 | Announcements page errors; dashboard “Latest Announcements” empty | `index.ts:62` 501-proxy. Backend `GET/POST /api/announcements` + `/:id` + `/read` **exist** (`view:announcements`, `create:announcements`); empty collection returns `{items: [], unreadCount: 0, nextCursor: null}` | **FE** + DTO mapping | Adapter with field mapping (§C2); per-announcement `readAt` (per actor) replaces FE `readBy[]` |
| B3 | Analytics page errors | `index.ts:74` 501-proxy. Backend `GET /api/analytics` **exists** (`view:analytics`; `view:analytics_sensitive` adds login/audit/records aggregates) | **FE** + **DEC** (shape) | BE /analytics returns `{generatedAt, staff, documents, training, evaluations, applications, suggestions, sensitive}` — it does **not** and cannot fabricate FE `PortalMetrics` (mock-only sections: moderation reports/tickets/actions, engagement messages/voice hours, portal page views, device mix, sessions/security roll-up, tenure, score distribution). Rewrite the page to render the **real** aggregates; drop/mock-ify nothing (§C3, DEC-2) |
| B4 | Teams page + Tools→Teams + Mentorship teams/schedules/commendations error | `index.ts:81` 501-proxy (`teamService.*`); FE also expects `focus`, `avatar`, `banner`, `bannerPosition`, `mentorIds[]`, inline `bulletins[]` | **FE** + **BE reality gap** + **DEC** | Backend has lean `teams` docs `{slug,name,description,color,leadId,archivedAt}` + `teamMembers`, `teamBulletins`, `teamMentors`(leadId), `/commendations`, `/evaluation-schedules` — no focus/avatar/banner/mentorIds-array/inline-bulletins. Mapping is real work (§C4). Fields with no BE home must be dropped or persisted via `/backgrounds`; that is a product decision (DEC-3) |
| B5 | Moderation guide page errors | `index.ts:59` 501-proxy; **backend intentionally has no `/api/moderation*`** (404 by design — see integration doc §4 “route inventory” and readiness §4). FE ships static content: `src/data/knowledge.ts` → `MODERATION_PROCEDURES`, `PUNISHMENT_GUIDELINES` | **FE** (static content; gate with `view:moderation_procedures` / `view:punishment_guidelines`) | Render the bundled guide; no backend needed. Not “unavailable” — mis-wired; no data invention |
| B6 | Requests page errors | `index.ts:66` 501-proxy; backend `/api/requests` **exists** (`GET/POST/PATCH`; `view:requests`/`view:requests_all`/`create:requests`/`manage:requests`); FE status enum (`pending|under_review|approved|denied|cancelled` + other values) ≠ BE (`open|in_review|approved|denied|cancelled`) | **FE** + mapping | Adapter with enum mapping; manager-only resolution note; own-request cancel-only (server-enforced too) (§C5) |
| B7 | Suggestions page errors | `index.ts:67` 501-proxy; backend `/api/suggestions` (+`/vote`) **exists** (`view:suggestions`/`create:suggestions`/`vote:suggestions`/`manage:suggestions`); FE `votes: string[]` ≠ BE `votes: number, votedByMe: boolean` | **FE** + mapping | Adapter; vote toggle via POST vote; status transitions gated on `manage:suggestions` (§C6) |
| B8 | Global search returns nothing useful in production | `global-search.tsx:56` — production path filters local nav items only; `searchService` 501 (`index.ts:60`); backend `GET /api/search` **exists** (`view:search`, `q≥2` ≤120, rate-limited 60/min) | **FE** | Wire production search to `/search`, fall back to quick-links on error/401 (fail open to navigation, not data) (§C7) |
| B9 | Activity feed (`/dashboard/activity`) errors | `src/services/api/staff.ts` → `apiStaffService.getActivity()` throws `ApiError(501, …not implemented…)` inline; backend `GET /api/staff/activity` **exists** (`view:staff_activity`, `view:staff_activity_all` for others, `activity.delete` owner-only) returns `{items, nextCursor}` with `kind`, `message`, `staffId`, `createdAt` | **FE** | Adapter mapping items→`ActivityItem[]`; derive `href` from `kind`; cursor pagination optional v1 (§C8) |
| B10 | Team analytics (TeamAnalytics) — “not verified” | `apiStaffService.getTeamAnalytics()` throws 501 inline; **no** backend aggregate endpoint for TeamAnalytics (BE `/analytics` is portal-wide; calendar/birthdays computed client-side) | **BE** (if wanted) or **FE** compose from `/staff`+`/evaluations` — **DEC** | Ship honest “not available” or compute a minimal real view from existing endpoints; full BE endpoint = authorization (§C9, DEC-4) |
| B11 | Profile connections/links section errors; “Add connection” dead | `src/services/api/settings.ts` profile-links methods **hard-throw 501 inline**; backend `GET/POST/PATCH/DELETE /api/profile-links` **exists** (`view:profile_links`+`view:staff_contact` for others; `manage:profile_links` to mutate; URL host allow-list; per-item `visibility`) | **FE** | Adapter wiring with strict load() contract-validation pattern already used in settings; mask nothing (§C10) |
| B12 | Staff directory/management — mostly works; occasional “502 The service returned an unexpected response” | `apiStaffService.*` validates `{staff: [...]}` envelope — **backend matches** (`visibleStaff` → `{staff}`). Remaining risk: field-level DTO drift (avatar/banner/standingHistory/moderation flags) and **write-path** envelope mismatches (BE returns raw docs from `POST /staff` as `{staff: <id>, modId, tempPassword}` — FE adapter handles this one correctly; other writes unverified live) | **FE** (mostly verified statically); **unverified live** | Keep fail-closed behaviour; add contract tests with recorded live payloads (user-run CI) before declaring done (§G) |
| B13 | Notifications panel/bell — appears to work but can toast “settings could not be loaded” style errors; “Mark all read” requires manage | `apiNotificationService` ↔ `/api/notifications` — contracts **match** (`{notifications:[…]}`, PATCH `{action:"read"\|"read-all"}` → `{ok:true}`). `markRead`/`markAllRead` require `manage:notifications` — **every rank incl. JUNIOR holds it** (backend permission table) so no 403 in practice. BE only emits 7 event kinds and `href` is always `null` | **FE** (cosmetic) + **BE design note** | Works; honest-empty state fine; don’t weaken `manage:notifications`. If product wants self-service read without manage scope — authorization decision (DEC-5) |
| B14 | Changelog “Add entry” fails with 502 | `apiChangelogService.create/update` expect `{entry: {...}}`; backend `POST /api/changelogs` returns the **raw doc** (201), not `{entry}` — FE throws `invalid_response` (502) despite a successful write | **FE** | Accept raw doc or `{entry}` (union); `list()` already matches (`{entries}`) (§C11) |
| B15 | Mentorship page: team sections error; rest works partly | Mixed: `apiMentorshipService` (records/training/catalogue) wired → backend OK; `teamService.list/listSchedules/publishSchedule/rescheduleSchedule/commend` → 501 (see B4); FE expects schedule fields `{mentorId, date, status}` vs BE `/evaluation-schedules`/`/commendations` DTOs | **FE** + **DEC-3** (fields) | Same as B4; phase teams wiring; until then section-level `ErrorState` (already present) is honest |
| B16 | Global flicker / “reload” cascade on every dashboard navigation and every focus event | See **Section D** — `html[data-permission-check=true] body * {visibility:hidden!important}` + whole-tree remount keyed on `permissionSnapshotFingerprint` + 15 s polling + focus/online/visibilitychange revalidation + `useLayoutEffect` `body.inert` + `RouteTransition` 110 ms fade + `invalidateAsyncCache()` on any snapshot change | **FE** (primarily) | Section D corrections; preserves server-side authorization and revision semantics |
| B17 | Password change screen — validation inconsistent with backend; no show/hide toggles; “Set your own password” copy requires letter+number; sign-out weak | FE trims for equality checks; both enforce letter+digit mix; FE text claims “excluding any padding” (truncated/unfinished copy); backend `newPasswordInput` — `trim().length ≥ 10`, `≤200` raw, `[A-Za-z]+` **and** `[0-9]+` required, whitespace preserved on return, **no symbol or emoji rejection** | **FE** + **BE** (policy change) — **DEC-1** | §E; BE must drop the letter/digit mix to meet “no required character-type mix” (backend file: `src/lib/auth.ts` `newPasswordInput`) — backend change requires user authorization; FE mirrors exactly |
| B18 | Sign out on mandatory password-change screen fails or appears to do nothing | `PasswordChangeGate.signOut` → `auth-provider.logout()` → `authService.logout()` → `POST /auth/logout` → resolves; then **verify** `GET /auth/session` must return `authenticated:false`, else `ApiError(502, "The backend confirmed sign-out but still reports an active or unverified session.", "invalid_response")` is thrown → gate catches → “Unable to confirm sign-out. Please try again.”, gate stays mounted, user appears stuck. Other failure modes: any network/5xx/CSRF edge on logout → same generic error; shared `busy` blocks the save button; on success the gate never explicitly navigates (relies on AppShell remount effect → `router.replace("/")` — works but indirect) | **FE** (harden) | §E.5: dedicated sign-out state, duplicate-request guard, explicit redirect, distinct actionable errors, keep post-logout verification (never fabricate success), no partial auth state |
| B19 | “Dashboard flickers” — sections white-out then repaint during normal use | Composite of B16: mask cadence (15 s + every focus) × remount-on-fingerprint-change × SWR invalidation. Every revalidation sets `permissionChecking=true` → mask hides **everything** until the snapshot settles; then `<div key={fingerprint}>` remounts if changed → React unmounts the whole portal subtree → every `useAsync` re-runs (cache was also invalidated) → skeletons → paint. On a 15 s cycle the portal is never stable | **FE** | Section D, phase 1 |
| B20 | Tools page “sweep missed actions”/“archive teams” silently no-op or error | Same 501 class (`teamService.sweepMissed`, `setArchived`, `remove`, `create`, `update`, `setMembers`, `setMentors`, `postBulletin`, `removeBulletin`, `list(true)`) | **FE** | Same as B4 |
| B21 | `page.tsx` dashboard delta hint hard-codes `{ value: 2, label: " today" }` on Staff Online | Static fictional delta rendered next to real data | **FE** (honesty) | Remove the fabricated delta (zeros/honest UI) |
| B22 | FE branch stale (`e51d16c` vs `origin/main 6109f2b`) | This session’s branch is the PR #19 branch; user merged via GitHub | process | New work branches from `origin/main`; local branch left untouched |
| B23 | Calendar widget, documents, training, evaluations, applications, handbook, resources, staff records/history — assumed OK | `apiCalendarService`, `apiTrainingService`, `apiEvaluationService`, `apiApplicationsService`, `apiDocumentsAdminService` (+ `apiResourceService`/`apiHandbookService`) are wired; BE routes exist with matching envelopes (`{events}`/`{event}`, `{entries}`, `{evaluations: …}` — **field-level DTO review still required**; live round-trip unverified) | **FE** (verify) | Contract-test sweep (§G); fail-closed 502 surfaces honestly if drifted |
| B24 | Backend `BACKEND_PRODUCTION_READINESS.md` password-policy text stale (“≥12 length-only”) | Doc vs code drift | docs only | Noted; not in scope to edit BE docs without authorization |
| B25 | Junior Moderator / permission alignment for new wiring | Backend JUNIOR excludes `manage:requests`, `view:requests_all`, `manage:suggestions`, `create:announcements`, `view:analytics`, `manage:teams`… (verified in `src/lib/permissions.ts`). Any FE feature wiring must respect server authorization (hide/disable what the rank can’t do) | **FE** + **BE authoritative** | Capability-gated UI via effective permissions; never rely on FE role checks alone (§G permissions tests) |

**Empty vs unavailable (restated for the record):** B1/B2/B6/B7/B9 empty states will render honest “nothing yet” UI once wired — BE returns empty collections with `nextCursor: null`; the FE must not invent rows, and this report proposes none.

---

## C. SERVICE INTEGRATION MATRIX

Per service: **FE implementation | Backend implementation | API verified | Current problem | Recommended fix**. “Verified” = static code review of both sides + backend CI evidence; no live authenticated round-trip was possible (sandbox egress; no credentials).

| # | Service | Frontend implementation | Backend implementation | API verified | Current problem | Recommended fix (FE-only unless noted) |
|---|---|---|---|---|---|---|
| C1 | Dashboard summary | `services/index.ts:65` 501-proxy; `useAsync` key `dashboard:{userId}`; needs flat `DashboardSummary` | `GET /api/dashboard/summary` (`view:dashboard`); panels staff/evaluations/training/calendar/announcements/activity; per-panel fault isolation | Static ✓, envelope known (`{generatedAt, panels:{…}}`); live ✗ | 501 → error state; FE expected flat shape | New adapter `services/api/dashboard.ts`: fetch panels → map → `DashboardSummary`; zero-fill absent panels with honest zeros; on 401/403 propagate; `nextCursor` unused; **no BE change** |
| C2 | Announcements | `index.ts:62` 501; FE type `{priority, content, readBy[], authorId}` | `GET/POST /api/announcements` (`view:announcements` / `create:announcements`), `GET/PATCH /api/announcements/:id`, `POST /api/announcements/:id/read` (idempotent; **no bulk “read-all” endpoint exists**); empty → `{items:[],unreadCount:0,nextCursor:null}` | Static ✓ (routes + DTOs read); live ✗ | 501 + FE DTO ↔ BE DTO mismatch (`body`↔`content`, `audience`, `pinned`, per-actor `readAt` vs `readBy[]`) | Mapping adapter; read-state from per-actor `readAt`; “Mark all read” implemented as sequential per-ID calls (no BE bulk endpoint) or hidden — **not** a fake bulk endpoint |
| C3 | Analytics | `index.ts:74` 501; FE `PortalMetrics` = mock fixture (moderation/engagement/portal sections have no BE source) | `GET /api/analytics` (`view:analytics`; `+ view:analytics_sensitive`: `loginEvents`/`auditLogs`/`staffRecords` aggregates) | Static ✓; live ✗ | 501 + unbridgeable fixture shape | Rewrite analytics page sections to real data: Team (staff agg + byRank), Documents, Training, Evaluations, Applications, Suggestions; `sensitive` panel for Admin+; delete/label “not collected” fixture-only sections. **DEC-2** on how much UI to remove |
| C4 | Teams / bulletins / commendations / evaluation schedules | `teamService.*` 501 (11 methods); Mentorship + Tools/Teams pages dead | `GET/POST/PATCH/DELETE /api/teams` (+`/api/teams/:id`), `…/members`, `…/bulletins`, archive support; `/api/commendations` (+`/:id`); `/api/evaluation-schedules`; perms `view:teams`,`manage:teams`,`create:teams`,`view:commendations`,`create:commendations`,`view:evaluation_schedules`,`manage:evaluation_schedules` | Static ✓; live ✗ | 501; FE expects `focus/avatar/banner/bannerPosition/mentorIds[]/inline bulletins[]` — BE stores `{slug,name,description,color,leadId,archivedAt}` + separate member/bulletin collections | Adapter: list/create/update core fields; members via `/teams/:id/members`; bulletins via `/teams/:id/bulletins`; archive/remove per BE routes; commend via `/commendations` (`message`); schedules via `/evaluation-schedules`. **Drop `focus`/`avatar`/`banner` persistence** (or DEC-3 for BE schema extension) — no fake writes |
| C5 | Requests | `index.ts:66` 501; FE `StaffRequest` enum mismatch | `GET/POST/PATCH /api/requests` (`view:requests`,`view:requests_all`,`create:requests`,`manage:requests`) | Static ✓; live ✗ | 501 + status enum + `description`↔`body`, `resolutionNote` own-request 403, `cancel` own-only | Mapping adapter; optimistic UI disabled; show resolution note read-only to requester; manager controls gated on `can("manage:requests")` && not own (server double-checks) |
| C6 | Suggestions | `index.ts:67` 501; FE `votes: string[]` | `GET/POST/PATCH /api/suggestions`, `POST /api/suggestions/vote` (`view:suggestions`,`create:suggestions`,`vote:suggestions`,`manage:suggestions`); list returns `votes:number, votedByMe:boolean` | Static ✓; live ✗ | 501 + votes DTO | Mapping adapter; toggle vote; status select gated on `manage:suggestions` (SENIOR+); honest unknown-status fallback |
| C7 | Search | `index.ts:60` 501; prod UI filters nav labels only | `GET /api/search` (`view:search`; `q` 2–120 chars; 60 req/min per user; types documents/staff/changelog/calendar, sub-filtered by permissions) | Static ✓; live ✗ | Prod search is a nav filter, not data search | Implement `apiSearchService.search()` → results grouped by `type`; on error fall back to quick-links; never block UI on search failure |
| C8 | Staff activity feed | `apiStaffService.getActivity()` 501 inline | `GET /api/staff/activity` (`view:staff_activity`; `view:staff_activity_all` for others; `staff_remove` owner-only) `{items,nextCursor}` | Static ✓; live ✗ | 501 → activity page error | Adapter: map `{kind,message,staffId,createdAt}` → `ActivityItem`; `href` by kind (request→/dashboard/requests, evaluation→/dashboard/evaluations/:id, training→/dashboard/training/:id, record→/dashboard/tools/staff-records, else none); no TeamAnalytics (see C9) |
| C9 | Team analytics | `apiStaffService.getTeamAnalytics()` 501 inline | **No dedicated aggregate endpoint**; BE `/analytics` is portal-wide; activity is per-user/all-scoped | n/a | 501 | **FE:** compute minimal honest view from `/staff` + `/evaluations` + `/staff/activity`, or render “Team analytics is not available in this build”. **BE (DEC-4):** new `/api/teams/analytics` if wanted — requires authorization; do not invent metrics client-side beyond real endpoints |
| C10 | Profile links | `api/settings.ts` — `listLinks/create/update/remove` hard-501 | `GET/POST/PATCH/DELETE /api/profile-links` (`view:profile_links` + `view:staff_contact` for non-self; `manage:profile_links` mutate; URL host allow-list; `visibility` public/staff) | Static ✓; live ✗ | 501 → profile “Connections” section dead | Wire adapter using existing strict `requireApi*` validators; render `[]` empty state; hide add/edit on 403 |
| C11 | Changelog | `apiChangelogService` wired; `list()` OK (`{entries}` ✓); **`create/update` expect `{entry}` envelope** | `GET/POST /api/changelogs` (entries via `changelogDto`) — **POST returns raw doc (201)** | Static ✓; live ✗ | Write path 502 (`invalid_response`) after successful BE write | Union parse (`{entry}` or raw doc) in adapter; keep list path unchanged |
| C12 | Calendar | `apiCalendarService` wired; expects `{events}`/`{event}` | `GET/POST/PATCH/DELETE /api/calendar-events` (+`/archive`) | Static ✓ (exact match incl. dto) | Works statically; unverified live; DELETE → `{ok:true}` handled | Contract test; keep |
| C13 | Notifications | `apiNotificationService` wired (`{notifications}`, `{action:"read"|"read-all"}`) | `GET/PATCH /api/notifications` (`view:notifications` / `manage:notifications`) | Static ✓ | Works; BE emits 7 kinds; `href:null`; empty inbox honest | Keep; optional: fix settings toast wording only; no authz change (DEC-5) |
| C14 | Staff directory / administration | `apiStaffService` wired, `{staff}` envelope ✓ | `GET/POST/PATCH/DELETE /api/staff*` (`view:staff`+`view:staff_directory`; `/administration` actions role/standing/leave/remove) | Static ✓; live ✗ | Residual DTO-drift 502 risk; write contracts unverified live | Keep fail-closed; contract tests (§G); never patch FE to “accept anything” |
| C15 | Training / evaluations / applications / handbook / resources / documents admin / records / sessions / audit / login-history / permissions | Wired (`apiTraining*`, `apiEvaluation*`, `apiApplications*`, `apiHandbook*`, `apiResource*`, `apiDocumentsAdmin*`, `apiRecords*`, `apiSession*`, `apiLoginHistory*`, `apiAudit*`, `apiPermissions*`) | Matching routes exist (training catalog/assignments/progress, evaluations, applications (+submissions/privacy), documents, records/staff-records/history, sessions/admin, login-history, audit, permissions (+`If-Match` revision)) | Static ✓; live ✗ | Unverified field-level DTOs; staff-linked application submissions legitimately empty (BE gap, not fixable FE-side) | Contract-test sweep; publish DTO report; no code changes beyond confirmed drift |
| C16 | Profile media / backgrounds | `apiBackgroundsService`, `apiBackgroundUploadService` wired; `update/delete` → 501 | `GET/POST /api/backgrounds`, `POST /api/media/sign` (Cloudinary-configured → `media: configured`) | Static ✓; live ✗ | Update/delete have **no BE routes by design** | Keep 501; honest “managed by administrators” copy; no stubbing |
| C17 | Generic uploads (`uploadService`) | `index.ts:80` 501 (by design) | none (only `/media/sign`) | n/a | 501 | Keep; UI already gates |
| C18 | Profile appearance / settings (`load()`) | `apiSettingsService.load()` — strict 6-boolean notifications + theme/accent parse; fails closed to 502 | `GET/PUT /api/settings` | Static ✓ | Fragile-but-honest; any BE drift → 502 toast “settings could not be loaded” (AppShell toast) | Keep; add contract tests; no loosening of validation |
| C19 | Auth (login/session/logout/renew/password/impersonation/sessions admin) | Wired end-to-end (`api/auth.ts`, `apiSessionService`) | Matching routes; see A.3 CSRF/cookie semantics | Static ✓; live login ✓ (user); live logout/renew ✗ (reported broken — see E) | Sign-out on gate broken/unverified (B18); password policy mismatch (B17); CSRF header permanently absent cross-site (latent — backend tolerates) | §E fixes; FE-only except DEC-1 policy |
| C20 | `GET /api/auth/session` CSRF restore | FE ignores `csrfToken` in session payload | BE now returns `csrfToken` so the bootstrap can restore `ph_csrf` | n/a | FE never restores → mutations always rely on (b)-style origin allowance | Optional: store restored token in memory/module (never web storage) to also satisfy (a); **not required** for function |

**Matrix roll-up:** 8 FE-fixable services (C1–C8, C10–C11), 1 FE-rewrite of unbridgeable fixture shape (C3), 1 missing-BE-aggregate decision (C9), everything else wired-but-unverified (C12–C20). **No backend implementation is strictly required to clear the dashboard error states**, provided the FE renders real BE DTOs and hides mock-only sections. Backend changes are needed **only** for DEC-1 (password policy), C9 (optional team analytics aggregate) and any DEC-3 (team fields).

---

## D. FLICKERING DIAGNOSIS — exact causes and corrections

### D.1 Confirmed mechanics (code-level, not speculation)

**D1 — The white-out mask (primary cause).** `src/app/globals.css:500-502`
```css
html[data-permission-check="true"] body,
html[data-permission-check="true"] body * { visibility: hidden !important; }
```
`AuthProvider` sets `document.documentElement.dataset.permissionCheck = String(masked)` in a `useLayoutEffect` keyed on `[status, permissionChecking]` (`auth-provider.tsx` ~lines 316-330). `permissionChecking` is set **`true` at the start of every `revalidatePermissions()`** — i.e., on mount, on the **15 s interval**, on every window `focus`, on `online`, and on `visibilitychange` back to visible. The entire body (everything except the impersonation viewport indicator) becomes invisible until the permission snapshot settles (network round-trip + possible `getCurrentUser` + possible `staffService.getById`). Inevitable paint white-out on every focus event and every 15 s — the classic “flicker then repaint.”

**D2 — Whole-tree remount on any fingerprint change.** `<div style={{display:"contents"}} key={IS_PRODUCTION ? permissionSnapshotFingerprint(permissionSnapshot) : "demo"}>{children}</div>` (bottom of `AuthProvider`). The fingerprint serialises permissions, revision (`permissionRevisions.current` — **a global counter that advances whenever ANYONE’s permission override changes anywhere in the system**), identity and catalog. Any advancement ⇒ React unmounts the entire portal subtree ⇒ all `useAsync` caches are useless (and `invalidateAsyncCache()` is called anyway) ⇒ full skeleton refetch of every section ⇒ visible flash and re-fetch storm. This is intended to apply permission changes atomically — correctness goal is right — but the current implementation applies it to **idempotent background polls**, where nothing changed.

**D3 — Silent vs signalling polls are conflated.** `revalidatePermissions()` unconditionally calls `setPermissionChecking(true)` then `setPermissionChecking(false)` in `finally`. Even when the fingerprint is unchanged (the common case — compare-then-maybe-apply is already implemented via `changed`), the mask still flashes. The `visibilitychange` handler also forces `setPermissionChecking(true)` when the tab is hidden (masking an invisible tab — harmless but indicative of the same conflation).

**D4 — Focus/visibility revalidation amplifies D1+D2.** Every OS-level focus event triggers a full `/permissions/effective` round-trip plus up to two extra requests (`getCurrentUser`, `getById`) when fingerprint changes. On laptops that focus/blur constantly (dock, Alt-Tab), this is a continuous flicker source.

**D5 — SWR invalidation cascade.** `invalidateAsyncCache()` with no prefix is called inside `revalidatePermissions()` **only when changed** — correct. But the same function also fires on `clearAccess()` (logout/login/identity-change) → every cached query refetches on next mount — correct and necessary. The pathology is D1/D2 causing *apparent* need for mass refetch (remount) even without invalidation.

**D6 — Route transition fade.** `AppShell` `RouteTransition`: 110 ms fade-out/fade-in on **every** pathname change (`duration-200` opacity/translate transition on a wrapper). Combined with D1, navigation reads as “whole page blinks.” (Reduced-motion users bypass it via `appearance.reduceMotion`.) This one is a deliberate design choice; keep but make the hand-off instant during permission remounts (D2) so two effects don’t stack.

**D7 — `useStaffDirectory` cache + production no-op.** `use-staff.ts` module-level `Promise<StaffMember[]>` cache with `subscribeToChanges` invalidation — but in production `subscribeToChanges` is a **no-op** (`index.ts:89`), so the directory cache never invalidates after mount-time load. Consequence: stale roster (names/avatars) after staff changes until full reload — the inverse of flicker but part of the same “state feels unreliable” cluster. After snapshot changes the component re-reads `useStaffDirectory` state but the shared promise is stale — inconsistent UI across sections.

**D8 — Countdown and other intervals.** 1 s countdown (`setInterval(tick, 1000)`, fine), clock (fine), 60 s nothing else. `notifications-provider` has a 400 ms debounce for reloads but production `subscribeToChanges` no-op means it fires only on explicit `reload()` — good. **No polling storm from notifications in production.**

**D9 — `body.inert` + focus restitution.** The same `useLayoutEffect` sets `document.body.inert = masked`. During every poll the user cannot interact; when the mask clears, focus is restored to the pre-mask element (code re-focuses `focused` if still connected). Correct intent; wrong cadence (D1 applies to polls, not just real changes).

**D10 — Effects keyed on `permissionRevision`.** `can` is memoized on `permissionRevision` which includes the fingerprint string — stable when snapshot stable. Fine. The problem is only D1/D2/D4.

### D.2 Recommended corrections (phase 1, FE-only, preserve authorization semantics)

1. **Mask only real changes.** In `revalidatePermissions`, compute `changed` **before** touching `permissionChecking`; set `permissionChecking(true)` **only** when the new snapshot differs from `snapshotRef.current` (or impersonation became invalid). Silent polls then produce **zero** visual change. Keep the mask + remount exclusively for actual capability revisions (still atomic, still fail-closed).
2. **Key the remount wrapper on identity + revision only**, not catalog/permissions array identity: `key={`${user?.id}:${permissionSnapshot?.revision}:${invalidImpersonation?1:0}`}` — coarsest correct granularity; avoids remount when only non-capability fields (e.g., expiry) moved.
3. **Back off the cadence to intent-driven revalidation**: keep 60 s interval (not removed — the task forbids “just disable polling”), **plus** immediate silent revalidate on `focus`/`visibilitychange: visible` **debounced ≥2 s** (coalesce Alt-Tab bursts), **plus** the existing one-shot on mount. Never mask in these paths; log/record `revision`, and mask only on a genuine revision change (per #1).
4. **Stop setting `body.inert`/mask on `visibilitychange:hidden`**; hiding an already-hidden tab is not work.
5. **`useStaffDirectory`**: subscribe to `invalidateAsyncCache` generation isn’t exposed; simplest correct fix — key the shared promise by permission revision isn’t possible here (hook is cache-only); instead re-validate the roster on the same silent revalidation path via the provider (or accept document-in-code stale note + refresh button). Deliberately **not** adding polling.
6. **`RouteTransition`**: skip the fade-out when the pathname change coincides with a permission remount (exposed via a tiny context flag from AuthProvider) — or simply reduce fade to 90 ms `opacity` only (no transform). Keep motion otherwise.
7. **`page.tsx`**: remove the hard-coded `delta={{ value: 2, label: " today" }}`.
8. **Acceptance criteria for D**: dashboard idle for 5 minutes ⇒ **zero** network beyond the (silent) revalidation, **zero** paints (verified by `performance` frame markers or React DevTools “profiler” marks); focus-blur loop ⇒ at most one silent revalidation per 2 s; permission revision bump in another session ⇒ exactly one masked revalidate + one remount; no skeleton flash on unchanged revision. **Never weaken** `requirePermission`, the snapshot gate, or the revision-compare logic.

### D.3 What must NOT change in D

- Server-side authorization remains source of truth; FE never renders protected data before the snapshot verifies.
- `ph:session-expired` event handling stays.
- Remount-on-real-revision-change semantics stay (it is the correct atomicity boundary); only its triggers become precise.

---

## E. PASSWORD AND LOGOUT DIAGNOSIS

### E.1 Current validation — frontend (`password-gate.tsx`)

- `next.trim().length < 10 || next.length > 200` → “Use 10–200 characters, excluding any padding.”
- `!/[0-9]/.test(next) || !/[A-Za-z]/.test(next)` → “Use a mix of letters and numbers.”
- `next.trim() === current.trim()` → “Choose a password different from your temporary one.”
- `next !== confirm` → “Passwords don't match.”
- Trimming used **only for length/compare** — the raw value is sent (good), but the error copy is truncated/odd (“excluding any padding”) and the form promises a letters+numbers mix that the user’s requirement forbids.
- **No show/hide toggles** anywhere; `type="password"` always.

### E.2 Current validation — backend (`src/lib/auth.ts`)

```ts
passwordInput:   typeof === "string" && length ≥ 1 && length ≤ 200 (raw)
newPasswordInput: value.trim().length ≥ 10  &&  /[A-Za-z]/.test(value)  &&  /[0-9]/.test(value)
                 → returned UNtrimmed (whitespace preserved)
compare:         current-vs-new compared after trim() (route code)
```
- No symbol class required; **no emoji rejection**; whitespace preserved; over-200 rejected raw.
- Docs drift: `BACKEND_PRODUCTION_READINESS.md §4` says “≥ 12, length-only” — code is ≥ 10 + letter/digit mix.

### E.3 Inconsistencies (FE vs BE vs requested)

| Aspect | Requested (user) | Backend (code) | Frontend (gate) | Action |
|---|---|---|---|---|
| Length | reasonable, not excessively restrictive; contractify | `trim().length ≥ 10`, raw ≤ 200 | `trim().length ≥ 10`, raw ≤ 200 ✓ same | Keep 10/200 in both |
| Char classes | none required; letters/digits/symbols/punctuation any combination | requires ≥1 `[A-Za-z]` + ≥1 `[0-9]` | same | **BE must drop the mix requirement (DEC-1)**; FE mirrors |
| Symbols | allowed, don’t over-restrict | allowed (no class required) ✓ | allowed ✓ | Keep; copy updated |
| Whitespace | preserve (backend security contract) | preserved ✓ | raw sent ✓ | Keep; FE never trims payload |
| Emoji / unsupported Unicode | **reject** | **accepted** today (no charset rule) | accepted | **BE adds charset validation (DEC-1)** + FE matching pre-check with clear error |
| Padding | trimmed for length check only | same ✓ | same ✓ | Keep |
| Type coercion | n/a | non-empty string ≤ 200 ✓ | non-empty ✓ | Keep |

**DEC-1 (authorization required):** relax `newPasswordInput` to `trim().length ≥ 10 && raw length ≤ 200 && printable/allowed charset (letters, digits, ordinary keyboard punctuation + space, no emoji/control/unassigned)` — removing the letter/digit requirement and adding an emoji reject. Any change here is a backend behavior change to authentication policy: it needs your sign-off, landing behind the normal PR flow, and a backend redeploy (not this session).

**FE-only alternative if DEC-1 is declined:** keep the letter+digit rule and mirror it exactly (status quo of validation, minus copy/toggle/sign-out fixes). The UX would not meet the stated requirement, but nothing breaks.

### E.4 Password gate — other defects

- Copy truncated (“…mix of letters and numbers.” / “excluding any padding”) — rewrite.
- `saved` state reuses the single `busy` for both save and sign-out (duplicate-click window shared).
- No show/hide toggles on any of the three fields.
- `next` field allows pasting? yes ✓ (good); autocomplete attrs correct ✓.
- Visual: screen is decent but sparse; error banner could use `aria-live`; toggle buttons missing icons/labels.

### E.5 Proposed implementation (E-fix, phase 1)

**FE (gate rewrite, preserving identity):**
1. Three independent `type={show?"text":"password"}` fields each with an accessible `Eye/EyeOff` toggle button (`aria-pressed`, `aria-label="Show password"`), `tabIndex={-1}`? — no, toggles must be tabbable; `type="button"`; clicking never submits, never clears, keeps caret/focus.
2. Validation mirrors backend exactly (single source: shared `password-policy` helper, unit-tested against BE semantics): non-empty raw ≤ 200; `trim().length ≥ 10`; allowed-charset rule **only if DEC-1 lands**; no mix requirement if DEC-1 lands (else mirrored letter+digit); new≠current after trim; confirm match.
3. Copy: accurate, friendly, no truncation; live region for errors (`role="alert"` + `aria-live="polite"`).
4. Busy/dedup: independent `saving` and `signingOut` states; disable all buttons while either is in flight; exactly one in-flight request (request-sequence guard like providers).
5. Sign-out path: call `logout()` → on success **`router.replace("/")`** explicitly; on failure show actionable error distinguishing (a) couldn’t reach service, (b) session couldn’t be confirmed closed — with “Retry sign-out” and “Continue anyway (this device only)”… — **no**: “Continue anyway” would fabricate local state on top of a possibly-live server session; **rejected**. Failure leaves the gate mounted (honest), with specific message + retry.
6. No partially-authenticated state: on success, gate unmounts via `pendingId: null` and the portal is already unreachable (server clears cookies; local profile null). Nothing renders “half-authenticated”.
7. Independent show/hide for current/new/confirm; announce state to screen readers.

**BE (only with DEC-1):** `newPasswordInput` → length + charset rule (letters incl. Unicode Latin, digits, ASCII printable punctuation/symbols, space; reject C0/C1 controls, format chars, emoji (So/Cs), unassigned/private-use). Keep 200 raw cap, `trim()` length floor, whitespace preservation, `current === next` after trim rejection, tokenVersion bump + other-session revocation (unchanged).

### E.6 Logout diagnosis — current flow and every failure mode

```
Gate “Sign out” → props.logout() → auth-provider.logout()
  1. deactivateAppearance()
  2. authService.logout():  apiRequestOk("/auth/logout", {method:"POST"})
       → backend: assertMutationAllowed(req, null) [Origin check; CSRF token **or** X-Requested-With + allow-listed Origin]
       → getActor (tolerates account_disabled/terminated/token_version) → update staffSessions.revokedAt → audit → 200 {ok:true} + clearCookies()
     Then VERIFY: apiCall("/auth/session") must be 200 {authenticated:false,user:null}; anything else (401/403/5xx/malformed) → throw ApiError(502 invalid_response)
  3. ++identitySequence; acceptIdentity(null) → pendingId=null, status="unauthenticated", cache cleared
  4. localStorage.removeItem(impersonation)
Gate catch → “Unable to confirm sign-out. Please try again.” (generic, no distinction, no navigation)
```

**Failure modes observed/likely:**
- **F1 (most probable live cause):** step-2 verify throws 502/403/5xx → `logout()` never reaches `acceptIdentity(null)` → the gate **stays mounted** while the server session is (correctly) revoked — exactly “sign out is broken”. Even a transient verify failure produces this.
- **F2:** logout itself 5xx (DB blip on `staffSessions.updateById`) → same generic message; fine to retry.
- **F3:** CSRF/Origin: allow-checked — passes today for the allow-listed production origin; if the FE origin ever changes without BE `CORS_ORIGINS` update, **every mutation 403s** — F1’s silent cousin. (Config dependency, not bug.)
- **F4:** success path works, but the gate never navigates; redirect depends on `AppShell` remount + effect → brittle ordering, occasional visible lingering gate paint (perceived as “nothing happened”).
- **F5:** `busy` shared with save → during/after sign-out the save button flickers disabled; duplicate clicks possible.
- **F6 (token-edge):** `notifySessionExpired` ignores `/auth/session*` 401s — correct; but logout’s verify call on 401 re-throws (`status !== 401` guard throws for 403/5xx) — intentional; F1 remains.
- **F7:** `router.replace("/")` absent in gate (compare `SessionGuard`, which navigates explicitly).

**Proposed corrections (E-fix §E.5.4–6):** dedicated `signingOut` state + request-sequence guard; single consolidated `logoutFlow()` that (1) calls backend logout (tolerates 401/403-already-gone), (2) **always** clears local auth state and navigates on confirmed-or-already-gone outcomes, (3) on ambiguous outcomes shows “We couldn’t confirm sign-out — check your connection and retry”, never claims success; no duplicate requests; gate unmounts only when server agrees.

---

## F. IMPLEMENTATION PLAN

**Non-negotiable constraints honoured:** no Production deploys, no BE changes until authorized, no DB writes, no Owner/account changes, no weakening of authn/authz, no new collections, no invented data, visual identity preserved, no redesign.

### F.0 Branch preparation
- New working branch from `origin/main` (`6109f2b`), e.g. `arena/<session>-stabilization`. Local stale branch untouched. This report lives on that branch at `docs/STABILIZATION-INVESTIGATION-REPORT.md`.

### F.1 Phase 1 — frontend-only (no Production impact, local/CI verification only)

| # | File(s) likely to change | Change |
|---|---|---|
| F1 | `src/providers/auth-provider.tsx` | Silent revalidation (mask/`body.inert`/remount **only** on real snapshot change); debounce focus/visibility (≥2 s); 60 s interval retained; drop hidden-tab forced mask; remount key = identity+revision+invalidImpersonation only |
| F2 | `src/app/globals.css`, `src/components/layout/app-shell.tsx` | Mask stays for real changes; `RouteTransition` fade shortened/skipped during permission remount (flag via context); keep design tokens |
| F3 | `src/components/layout/password-gate.tsx` | Full rewrite per §E.5: show/hide toggles, exact mirrored validation (letter+digit until DEC-1 lands), copy, dedup states, explicit `router.replace("/")` on success, distinct failure errors, `aria-live` |
| F4 | `src/hooks/use-async.ts` | No API change; ensure `setData`/invalidation semantics stay; add dev-only render counters in tests (not prod logs) |
| F5 | `src/services/api/dashboard.ts` (new), `src/services/index.ts` | `apiDashboardService` mapping `panels`→flat summary; honest zeros; register replacing 501 proxy |
| F6 | `src/services/api/announcements.ts` (new) + `index.ts` | Mapping adapter (list/create/markRead/markAllRead via `:id/read*`), per-actor `readAt`, unread badge |
| F7 | `src/services/api/requests.ts` (new) + `index.ts` | Enum mapping both directions; manager note gating; cancel own; list/mine/all |
| F8 | `src/services/api/suggestions.ts` (new) + `index.ts` | votes count↔FE array shim (keep FE type: compute `votes[]` of voter ids? — **no**: change FE type to `votes:number, votedByMe:boolean`; update components) |
| F9 | `src/services/api/staff.ts` | `getActivity()` adapter (mapping + cursor); `getTeamAnalytics()` stays 501 until DEC-4 |
| F10 | `src/services/api/settings.ts` | profile-links methods → real `/profile-links` adapter with existing strict validators |
| F11 | `src/services/api/changelogs`/`staff.ts` | Union parse `{entry}` / raw doc for create/update |
| F12 | `src/components/layout/global-search.tsx` | Production search → `/api/search` (grouped results, quick-links fallback, no blocking) |
| F13 | `src/app/(portal)/dashboard/moderation/page.tsx` (+ `src/data/knowledge.ts` reuse) | Static guide render; gate via `view:moderation_procedures`/`view:punishment_guidelines` |
| F14 | `src/app/(portal)/analytics/page.tsx` | Rewrite sections to BE `/analytics` fields; fixture-only sections removed or honest “not collected”; export CSV/JSON rewritten to same |
| F15 | `src/app/(portal)/dashboard/page.tsx` | Remove hard-coded delta; keep SWR keys; no other UI change |
| F16 | `src/components/layout/notification-panel.tsx` + provider | No functional change; copy/`aria-live` touch-ups only if tests demand |
| F17 | `src/services/api/*` (contract tests) | `tests/contract/*.test.mjs`: recorded BE payloads → adapter output; failure classes (empty/401/403/404/502/network/malformed) — see §G |
| F18 | `src/hooks/use-staff.ts` | Optional: accept a `refreshKey` argument from provider silent revalidation (or leave; documented stale roster) |

### F.2 Phase 2 — backend (ONLY after explicit authorization — nothing here happens now)
- **DEC-1**: `newPasswordInput` policy relax + emoji/charset rejection (`src/lib/auth.ts`); backend tests extended; redeploy via normal release flow; FE switches validation to match.
- **DEC-4** (optional): `/api/teams/analytics` aggregate, if the product wants live team analytics beyond compose-from-existing.
- **DEC-3** (optional): persist FE-only team fields (`focus`, `avatar`, `banner`, `bannerPosition`) — schema extension of `teams` collection; destructive-migration-free (all additive, nullable).
- **Docs sync**: fix stale `BACKEND_PRODUCTION_READINESS.md` password text (docs-only).

### F.3 Phase 3 — configuration / deployment
- No env changes required for correctness of Phases 1–2. If DEC-1 lands: normal BE redeploy; FE needs no env change.
- If FE origin ever changes: BE `CORS_ORIGINS` must include it **and be redeployed** (env changes only reach new deployments) — operational checklist, not this session’s action.

### F.4 Phase 4 — verification & release
- Full local suite (lint, typecheck, unit + contract tests, production build), then PR; **no merge without your approval**; deploy follows merge via existing Vercel integration.

### F.5 Dependencies & risks
- **502 invalid_response whack-a-mole**: adapters fail closed; mitigation = §G contract tests with recorded payloads + BE integration tests already passing.
- **Revision-remount re-trigger**: if any background process bumps `permissionRevisions` frequently (any admin editing overrides anywhere) all clients remount — mitigate by D2’s coarser key + comment; consider (authorization) a BE “revision = hash of own-effective set” later.
- **Emoji policy (DEC-1)**: users with emoji passwords created before the change keep working (existing hashes unaffected) — policy applies at next write only.
- **Swap of `Suggestion.votes` type**: component updates included in F8; tests cover.
- **Analytics section removal**: visual change users will notice — flagged, not hidden.
- **Safari third-party cookie blocking**: unchanged by this work; known platform risk (readiness §5); not solvable in FE alone.

### F.6 Recommended order
1. F1+F2 (flicker) — biggest perceived win, zero risk to data.
2. F3 (password gate) — login-blocking in some states; small scope.
3. F5–F11, F14 (dashboard services) — error-state elimination.
4. F12, F13 (search, moderation guide).
5. F17 contract tests throughout; F15 honesty fixes; F16 touch-ups.
6. DEC-1 backend PR only after you authorize; then FE validation flip.
7. Release via PR; observe live build; verify in your browser (only you can see end-to-end).

---

## G. TESTING PLAN

### G.1 Existing coverage (baseline)
- Frontend: 275 tests pass, 2 skipped (as of first-login PR); lint/typecheck/build clean.
- Backend: 208 tests pass (CI, per readiness §2.4) incl. per-rank matrix, persistence, CORS, redirects, E2E Chrome 34 passed. **These tests are the authorization oracle — they must stay green and must not be weakened.**

### G.2 New tests required

**Authentication (vitest + Testing Library)**
1. Login page renders; submit calls adapter once; error mapping (400/401/403/network/timeout) renders mapped copy.
2. Mandatory-change gate: pre-success renders three fields; each show/hide toggle flips `type` independently; toggles don’t submit (form submit spy); password values preserved on toggle.
3. Validation matrix: 9-char reject; 10-char accept; >200 reject (raw); leading/trailing spaces accepted and **not** trimmed in payload (adapter spy); emoji reject (post-DEC-1); letter+digit mix rejected post-DEC-1 (or accepted pre-DEC-1 — whichever policy is merged, test it explicitly); confirm-mismatch; new==current (after trim) reject.
4. Successful change: `POST /auth/password` called once; refresh re-probe; gate unmounts; dashboard renders; session cookie unchanged semantics (mocked adapter).
5. Logout from gate: success → `POST /auth/logout` once → `GET /auth/session` verify → `router.replace("/")` called → gate gone; failure (network) → error shown, gate mounted, `replace` not called; double-click guard (single call); 401-from-logout tolerated → treated as signed-out.
6. Session verification after password change: `GET /auth/session` returns authenticated with `mustChangePassword:false` → gate clears.
7. `ph:session-expired` event → state cleared, redirect /, message shown.

**Backend integration (contract tests, recorded payloads) — per C-matrix row**
Each adapter × {success, empty (`items:[]`), 401, 403, 404, 502-malformed (wrong envelope), network error, timeout}. Assert: no fixture substitution; errors mapped to codes; empty collections render empty states; **request bodies/headers exactly as backend documents** (`X-Requested-With`, no `X-CSRF-Token` unless present).

**Dashboard stability**
- `useAsync`: no infinite effect loop (render-count assertion); SWR paints cached without `loading`; inflight dedup (single underlying promise); `invalidateAsyncCache` clears; unmount during flight = no setState warning.
- AuthProvider revalidation: mount → 1 silent check; focus after 100 ms → still 1 (debounce); unchanged snapshot → mask never set (assert `dataset.permissionCheck` stays absent/false); changed snapshot (mock revision bump) → exactly one masked revalidate + one remount.
- RouteTransition: pathname change renders previous children during fade; reduced-motion path swaps instantly.

**Permissions**
- Owner: `can` true for all catalog keys; impersonation read-only strips mutating perms; master impersonation audited call present.
- Junior Moderator: `manage:requests` false, `manage:suggestions` false, `create:announcements` false, `view:analytics` false, `manage:notifications` true; UI hides/disables those affordances (mount assertions) — **and every corresponding backend route 403s for JUNIOR** (assert against backend integration truth table, not FE guesses).
- Backend authorization authoritative: FE-hidden buttons still 403 server-side (documented); FE tests never mock permission evaluation to “allow”.

**Build/validation gates**
`npm run lint` · `npm run typecheck` · full vitest suite · `npm run build` (Turbopack) · `git diff --check`. Skipped tests: keep 2 existing skips unless root-caused; report any new skip with reason (none planned). Live verification is not automatable from this sandbox (egress blocked, no credentials): **explicitly flagged as requiring a user-run check or CI live-verify harness with secrets `LIVE_VERIFY_USERNAME/PASSWORD`.**

### G.3 Validation strategy
Contract tests pin adapter↔backend DTOs; unit tests pin FE logic; BE CI pins server authorization; the only unverifiable-here layer is the live browser round-trip — scheduled as the user’s acceptance pass after PR merge.

---

## 5-POINT SUMMARY (final)

**(1) What is broken today**
- Production dashboard: 8 erroring services (dashboard summary, announcements, analytics, teams/mentorship/tools-teams, moderation guide, requests, suggestions, staff activity + profile connections + changelog write path) — all are deliberate 501 proxies/stubs, **not** backend downtime; backend `f694e9f` implements all of these.
- The mandatory password-change screen: validation stricter than/alongside the backend in user-visible ways (mix requirement), no show/hide toggles, truncated/awkward copy, broken/fragile sign-out (generic error, no navigation, shared busy state, verify-then-throw leaves gate mounted).
- Dashboard flicker: the entire page is `visibility:hidden` + `body.inert` on **every** permission revalidation (15 s interval, every focus/visibility event), and the whole portal remounts when the global permission revision advances — a visible white-out/refetch cascade by design accident.
- Staff roster staleness (module cache, no prod invalidation); team analytics & PortalMetrics sections depend on fixtures with no backend source; changelog create returns 502-after-success; analytics page renders a fictional “Staff Online +2 today”.

**(2) What can be fixed immediately (FE-only, no authorization)**
- Everything in Phase 1 (F1–F16): flicker corrections, password-gate rewrite (validation mirroring the *current* backend policy until DEC-1), all 501-proxy service wirings with honest empty states, moderation guide from static content, analytics page rewrite to real BE aggregates, search wiring, changelog/activity/profile-links adapters, dishonest-delta removal, contract tests. No Production deploy required until merged (and merges wait for your approval).

**(3) What requires backend implementation (authorization)**
- DEC-1: relax `newPasswordInput` (drop letter/digit mix, add emoji/charset rejection) — a `src/lib/auth.ts` change + backend redeploy + FE validation flip.
- Optional only: C9 `/api/teams/analytics` aggregate; DEC-3 team-field persistence (`focus/avatar/banner`); BE docs fix (password policy text). Notification self-read scope (DEC-5) if desired.
- Notably, **no** backend work is required merely to clear the dashboard error states.

**(4) What requires your authorization / decisions**
- DEC-1 (confirm below), DEC-2 (analytics UI: remove vs relabel fixture-only sections), DEC-3 (team fields persistence), DEC-4 (team analytics aggregate), DEC-5 (notification read-scope — no change recommended), any BE deploy/redeploy timing, and any merge/PR of this stabilization work to production. Also: acknowledge that live end-to-end verification must happen in your browser or CI with credentials.

**(5) Recommended implementation order**
Flicker (F1–F2) → password gate (F3) → dashboard services (F5–F11) → search/guide/analytics (F12–F15) → contract + stability + permission tests (F17, §G) → DEC-1 backend PR (only on your go-ahead) → PR → merge (your approval) → your live acceptance pass.

---

### Authorization requests embedded above
1. **DEC-1** — Password policy relax + emoji rejection (backend change) — approve / defer.
2. **DEC-2** — Analytics: remove fixture-only UI sections, keep only real aggregates — approve / prefer relabel.
3. **DEC-3** — Team `focus/avatar/banner/bannerPosition`: drop (frontend-only) vs persist (backend schema extension).
4. **DEC-4** — New `/api/teams/analytics` aggregate — yes / no.
5. **DEC-5** — Notification mark-read scope — no change (recommended).

*Nothing in this document has been deployed, merged, or pushed. The frontend and backend repositories are byte-for-byte untouched except this report file.*

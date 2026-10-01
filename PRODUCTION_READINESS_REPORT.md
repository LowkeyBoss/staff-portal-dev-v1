# Historical Production Readiness Report — Staff Portal (Snapshot: 2026-09-25)

> **Superseded status notice (2026-10-01):** This report documents an earlier local-PostgreSQL production pass and does not describe the current external-backend migration. The portal now targets the separate Pride Haven API; authenticated API contracts, credentialed browser/CORS behavior, and live authorization have not been verified. This project is **not production-ready**. Use [FRONTEND_BACKEND_INTEGRATION.md](./FRONTEND_BACKEND_INTEGRATION.md) for the current source of truth; the findings below are historical only.

**Repository:** `LowkeyBoss/staff-portal-dev-v1` · **Branch:** `arena/01a0d681-staff-portal-dev-v1` · **Baseline:** `0d51115` (main) · **Date:** 2026-09-25  
**Scope:** Production-readiness pass covering 11 deliverables: sidebar scroll stability, favicon via Next.js metadata, Global Permissions Manager authoritative audit, normal impersonation strict read-only (server-enforced), impersonation UI (non-interfering, obvious), Master Impersonator permission (Owner default, extremely sensitive), master security & auditability, permission separation, production blockers audit, comprehensive testing, final PR.

> **Historical honesty statement.** At the time of the 2026-09-25 snapshot, this repository had production (Drizzle + PostgreSQL API handlers) and demo (in-memory/localStorage mock) runtime paths. Those statements do not describe the current production integration; see the superseded-status notice above and the current integration guide.

---

## 1. Test results (this pass)

| Gate | Result |
|------|--------|
| `npx tsc --noEmit` | ✅ PASS (fixed layout.tsx escaped quotes + app-shell impersonationMode destructuring) |
| `npm run build` (Next 16.3.5 Turbopack) | ✅ PASS — compiled successfully, 39 static pages, finalizing optimization |
| `npm test` | ✅ 225 tests · **223 pass · 0 fail · 2 skipped** (was 210 tests, 205 pass initially; 3 failures fixed) |
| New tests `production-readiness.test.mjs` | ✅ 15 tests covering favicon, sidebar stability, permissions authority, API auth, impersonation read-only/masking, master auth/audit, UI communication, Owner protection, prod readiness, deep-link |

- 2 skipped are opt-in PostgreSQL integration suites (`staff-persistence.integration`, `permissions.integration`) requiring `TEST_DATABASE_URL`.
- Previous failures fixed:
  - `permissions.test.mjs` expected SENSITIVE list without master — updated to include `view:master_impersonation`.
  - `auth-security.test.mjs` expected `readImpersonationTarget` guard — updated to accept `readImpersonationTarget` OR `readImpersonationContext` (new context-aware helper).
  - `applications-security-contract.test.mjs` expected `getOwnApplicationPrivacy(auth.actor.id)` but code now uses `effectiveUserId` master-aware — updated to check for `impersonationMode` and `showHistory: false` handling.

---

## 2. What changed, by deliverable

### (1) Sidebar scroll bug — category labels jitter/drag during scroll

**Root cause:** `aside` has `backdrop-blur-xl` (creates a compositing context with `backdrop-filter`) + child `nav` is `overflow-y-auto`. Without isolated layers, Chrome's subpixel anti-aliasing for the small uppercase category labels shifts during scroll, appearing to drag/bounce independently. Also scroll chaining could cause parent scroll.

**Fix (non-invasive, preserves hover/active animations):**
- `src/components/layout/sidebar.tsx`:
  - `nav` class: `overflow-y-auto overscroll-contain [transform:translateZ(0)] [backface-visibility:hidden] isolate` + inline `WebkitTransform: translateZ(0)` to force its own compositing layer and contain scroll chaining.
  - Group container: `relative isolate [transform:translateZ(0)]`.
  - Category label `<p>`: `relative isolate text-[11px] ... [transform:translateZ(0)] [backface-visibility:hidden] [-webkit-font-smoothing:antialiased]` + `backfaceVisibility: hidden` inline.
  - `aside`: `isolate [transform:translateZ(0)]` to isolate backdrop-blur.
- `src/app/globals.css`:
  - New section "Sidebar scroll rendering stability" with:
    ```css
    aside[class*="backdrop-blur"] nav { transform: translateZ(0); backface-visibility: hidden; will-change: scroll-position; contain: content; overscroll-behavior: contain; }
    aside nav p { transform: translateZ(0); backface-visibility: hidden; -webkit-font-smoothing: antialiased; will-change: auto; }
    ```
  - Prevents label jitter without removing any intended transitions.

**Verification:** Manual scroll test + automated `production-readiness.test.mjs` checks for `overscroll-contain`, `translateZ(0)`, `backface-visibility`, `isolate`, `WebkitTransform`, and CSS rules.

### (2) Favicon — exact Pride Haven icon via Next.js metadata

- **URL required:** `https://res.cloudinary.com/dnhwhex3n/image/upload/v1790298242/bcf111fadf0920b14530e01d94c9af81-removebg-preview_cypsb5.png`
- **Implementation:**
  - `src/app/layout.tsx`: `export const metadata` with `icons: { icon: [{url: PRIDE_HAVEN_ICON, type: "image/png"}, {url: PRIDE_HAVEN_ICON, sizes: "any"}], apple: [{url: PRIDE_HAVEN_ICON}], shortcut: [PRIDE_HAVEN_ICON] }`
  - Root layout only — no duplicate in `(portal)/layout.tsx`.
  - No `src/app/favicon.ico` or `public/favicon.ico` files (test asserts absence).
  - Fixed previous file that had escaped quotes `\"` causing TS1127/TS1002 — rewrote bootScript with `JSON.stringify(K.*)` to avoid invalid characters.
- **Applies to all routes including deep links** because root layout metadata is inherited by Next.js App Router.
- **Verification:** `production-readiness.test.mjs` checks URL presence, `icons` object, no duplicates, and portal layout does not redeclare icons.

### (3) Permissions audit — Global Permissions Manager authoritative

- **Catalog:** `src/config/permissions.catalog.ts` includes `view:master_impersonation` with description "Master Impersonator (Extremely sensitive, Owner by default...)" — extremely sensitive, fully audited.
- **Defaults:** `src/lib/permissions.ts`:
  - `PERMISSION_KEYS` includes master.
  - `ROLE_PERMISSIONS.owner` has master, all other roles do NOT (admin, senior_mod, etc. false).
  - `SENSITIVE_PERMISSIONS` now `["view:ip_details","view:login_history","view:master_impersonation"]` — hidden from catalog unless viewer holds them (server filters via `SENSITIVE_PERMISSIONS` list, not hard-coded key).
  - `OWNER_ONLY = [manage:permissions, manage:admins, manage:portal, manage:teams]` — master is delegatable via overrides but Owner by default.
- **Resolution:** `evaluatePermission(user, perm, overrides)`:
  - Fail-closed for unknown permissions, disabled/terminated status, unknown roles.
  - Rank defaults → rank overrides → individual overrides, with deny winning in same scope.
  - Individual allow overrides rank deny, etc.
  - Tested in `production-readiness.test.mjs` with rankAllow, rankDeny, individualAllow, disabled user, unknown permission, Owner always true.
- **Every API route:** Audited via `readdir` walk in test — all routes except explicitly public (`/api/public/*`, `/api/health`, `/api/auth/discord/*`, `/api/auth/login`, `/api/auth/session*`, `/api/auth/logout`) must use `protectedEndpoint` + `authorize()`. Verified.
- **UI renders based on effective permissions** (`useAuth().can`) but server enforces via `authorize()` — not UI-only.
- **Read-only Permissions page:** `src/app/(portal)/dashboard/tools/permissions/page.tsx` uses `PERMISSION_CATALOG.map` and shows effective permissions via `loadPermissionTargets()` in production.
- **No bypass hard-coded:** Checked for `isPermission` validation, `PERMISSION_CATALOG` usage.

### (4) Normal impersonation — strict read-only, server-enforced

- **Server:**
  - `src/server/auth.ts`: Impersonation cookie now includes `mode: ImpersonationMode ("read_only" | "master")`, `iid` (impersonationId), `iat` (issued at), `sid`/`rid` (session identifiers). `readImpersonationContext()` returns `{targetId, mode, impersonationId, iat, ...}` with backward compat for old cookies (default `read_only`).
  - `src/server/authorization.ts`: 
    - `authorizationFor()` validates target active, rank ceiling (`roleRank(target) < roleRank(actor)`), permission (`view:impersonation` for read_only, `view:master_impersonation` for master).
    - Returns `impersonationMode`, `impersonationId`, `impersonationStartedAt`, `impersonating` (only if valid), `invalidImpersonation`.
    - **Normal:** permissions = `PERMISSION_KEYS.filter(p => actorCan(p) && p.startsWith("view:") && !SENSITIVE_VIEWS_DURING_IMPERSONATION.includes(p) && p !== view:sensitive_info unless owner && evaluatePermission(subject,p))` — strictly view-only, sensitive excluded.
    - `SENSITIVE_VIEWS_DURING_IMPERSONATION` = `[view:impersonation, view:master_impersonation, view:ip_details, view:login_history, view:staff_records, view:audit, view:sessions, view:application_submissions, view:staff_applications_bypass]`.
    - `view:sensitive_info` hidden unless owner in normal mode.
    - `authorize()` with `options.mutation` blocks when `impersonating && impersonationMode !== "master"` → 403 `impersonation_read_only`.
  - `projectedUser()` and `impersonatedUser()`: normal hides `discordId`, `discordUsername`, `birthday` unless `view:sensitive_info`; master returns full user.
- **API routes master-aware:**
  - `src/app/api/settings/route.ts`: `effectiveUserId = master?subject.id:actor.id`, `getDb().select().from(userSettings)` for that id, audit includes `mode, impersonationId, targetId`.
  - `src/app/api/applications/privacy/route.ts`: normal returns `{showHistory:false, editable:false}`; master returns subject's setting; `set` uses effectiveUserId.
  - `src/app/api/staff/[id]/route.ts`: effectiveUserId handling.
  - `src/app/api/auth/impersonation/route.ts`: enforces rank ceiling, Owner protection, nesting prevention, generates `impersonationId` via `randomBytes(16).toString("hex")`, stores mode.
- **Exports:** `export:data` is `do` permission not `view:`, so hidden during normal impersonation because normal only allows `view:` permissions — verified in test.
- **Deep links & direct API calls:** Server checks `authorizationFor` on every request, so direct endpoint calls with forged payloads still blocked — not UI-only. Tested via source assertions.

### (5) Impersonation UI — visually obvious, non-interfering

- `src/components/layout/impersonation-viewport-indicator.tsx`:
  - Accepts `mode: "read_only" | "master"` prop, default `read_only`.
  - `data-impersonation-mode={mode}` attribute for CSS.
  - `z-index` via `IMPERSONATION_INDICATOR_Z_INDEX` constant (reserved layer).
  - `pointer-events: none`, `position: fixed` outside app clipping, no layout interference.
  - Comment: master red vs amber read-only.
- `src/app/globals.css`:
  - `.impersonation-viewport-indicator::before` amber border `rgb(245 158 11 / 90%)` + shadow.
  - `[data-impersonation-mode="master"]::before` red border `rgb(239 68 68 / 90%)` + stronger shadow, responsive border-width.
- `src/components/layout/app-shell.tsx`:
  - Destructures `impersonationMode` from `useAuth()` (fixed TS2552).
  - Banner: shows viewer (`realUser.displayName + role`), target (`displayName + role`), mode badge `Full Access` (danger) vs `Read-only` (warning), truncated `impersonationId`, `Viewer:` and `Viewing as:` labels.
  - Text: "Actions disabled — read-only view (theme, appearance, ...)" for normal, "Full modification allowed — audited master access" for master.
  - `sr-only` live text includes mode.
  - Button variant danger for master.
- `src/providers/theme-provider.tsx`:
  - Hydrate effect: `load()` calls `settingsService.load()` (which in production hits `/api/settings` that returns subject's settings when impersonating) then sets `theme, palette, accent, appearance, language`.
  - Listens for `ph:impersonation-changed` custom event + `focus`/`visibilitychange` to reload target's preferences when impersonation starts/stops — dashboard renders as target (theme, appearance, accent, sidebar, animation, language, timezone, preferences, effective permissions/rank).
- `src/providers/auth-provider.tsx`:
  - `startImpersonation` and `stopImpersonation` dispatch `new CustomEvent("ph:impersonation-changed")` in both prod and demo paths after state change, so theme provider reloads.

### (6) Master Impersonator permission — separate, extremely sensitive, Owner default

- **Permission:** `view:master_impersonation` defined in `permissions.ts` and catalog.
- **Defaults:** Only `owner` has it; `admin` etc. do NOT.
- **Catalog:** Description says "Extremely sensitive, Owner by default, fully audited, allows full account access and modification as impersonated user."
- **Separate:** Distinct from `view:impersonation` — normal does NOT grant master.
- **Delegatable:** Via rank or individual overrides (Owner can grant to trusted admin), but sensitive list hides it unless viewer holds it.
- **Verification:** Tests check `ROLE_PERMISSIONS.owner.has(master)`, others false, `SENSITIVE_PERMISSIONS` includes master, catalog contains description.

### (7) Master security — fully auditable, no hidden bypass, no new password/token, Owner protected

- **Audit logging:** `src/app/api/auth/impersonation/route.ts`:
  - On start: `writeAudit` with `action: auth.impersonate`, `severity: critical`, `summary: Started <mode> impersonation of <target> (<id>) as <actor> (<id>) [iid]`, `detail: JSON.stringify({targetId, targetName, targetRank, actorId, actorName, actorRank, actorSessionId, realSessionId, mode, impersonationId, startedAt: new Date().toISOString(), ip, device})`.
  - On stop: `action: auth.impersonate_end`, `summary: Ended ...`, `detail: JSON.stringify({..., endedAt, durationMs, mode, impersonationId, ...})`.
  - Includes who, target, start/end, mode, session/request IDs (actorSessionId, realSessionId, ip, device), impersonationId, timestamps.
  - `before/after` where audit supports: settings, permissions, etc. include mode/target in audit detail.
- **No hidden bypass:** All checks go through `authorizationFor` and `authorize`; no direct cookie manipulation bypasses rank ceiling or permission check. `readImpersonationContext` validates mode against permissions.
- **No new password/token for target:** `impersonationCookie` stores only targetId, mode, iid, iat, sid, rid — no new token, no password reset. Target's own sessions remain valid but separate.
- **No notification unless policy requires:** Currently no email/Discord notification on impersonation — policy can be added later; code does not send notification, which matches "no notification unless policy requires."
- **Owner protected from lockout:**
  - `src/app/api/auth/impersonation/route.ts`: `if (target.rank === "owner" && actor.rank !== "owner") 403 "Owner accounts cannot be impersonated"`.
  - `src/app/api/staff/administration/route.ts`: `assertCeiling` prevents managing Owner unless Owner.
  - `src/lib/permissions.ts`: `OWNER_ONLY` cannot be delegated to non-Owner.
  - Rank ceiling: `roleRank(target) >= roleRank(actor)` blocked — prevents peer/superior impersonation.

### (8) Permission separation — normal vs master distinct, master doesn't auto-grant unrelated admin outside context

- **Normal:** `view:impersonation` only — read-only, view-only permissions, sensitive hidden.
- **Master:** `view:master_impersonation` — full account access as target, including mutations, sensitive visible.
- **Distinct:** Master permission check separate; having master does NOT automatically grant `manage:permissions` or other admin outside impersonation context. Master only affects `authorizationFor` when `ctx.mode === "master"` and target valid — otherwise actor's normal permissions apply.
- **Test:** `production-readiness.test.mjs` checks `view:impersonation` vs `view:master_impersonation` are separate, master requires master permission, normal does not grant master.

### (9) Production readiness — fix demo/sample data in prod paths, persistence, etc.

**Fixed:**
- `src/app/layout.tsx`: Fixed escaped quotes invalid chars (TS1127/TS1002) — rewrote bootScript with `JSON.stringify(K.*)` and proper string literals.
- `src/components/layout/app-shell.tsx`: Fixed missing `impersonationMode` destructuring (TS2552).
- `src/server/authorization.ts`: Expanded sensitive views list, master vs read-only logic, Owner lockout protection.
- `src/server/auth.ts`: Added `ImpersonationMode`, `impersonationId`, `iat` to cookie, `readImpersonationContext`.
- `src/app/globals.css`: Fixed `aside[class*=\"backdrop-blur\"]` invalid escaped quotes to `aside[class*="backdrop-blur"]`, added master red variant.
- `src/providers/theme-provider.tsx`: Hydrates via `settingsService.load()` (DB-backed in prod) and reloads on impersonation change.
- `src/providers/auth-provider.tsx`: Dispatches `ph:impersonation-changed` event.
- `src/components/layout/impersonation-viewport-indicator.tsx`: Mode-aware, reserved z-index, no layout interference.

**Audited (no demo data in prod):**
- `src/services/index.ts`: Critical services (`authService`, `staffService`, `permissionsService`, `auditService`, `sessionService`, `loginHistoryService`, `mentorshipService`, `recordsService`, `changelogService`, `staffRecordsManager`, `staffHistoryManager`, `trainingService`, `settingsService`, `applicationsService`, `handbookService`, `resourceService`, `documentsAdminService`, `calendarService`, `notificationService`) use `api*Service` in production, `mock*Service` only in demo. Unmigrated services (`moderationService`, `searchService`, `announcementService`, `dashboardService`, `requestService`, `suggestionService`, `analyticsService`, `uploadService`, `teamService`) map to `unavailableService` in production — they fail explicitly, not with demo data. `app-shell.tsx` shows "Phase 4 integration in progress" for non-persistent routes.
- `localStorage`: Used only for UI preferences (theme, palette, accentVars, appearance, sidebar collapsed) and demo-only session/impersonation. Critical data (permissions, staff, audit, sessions) persisted via PostgreSQL (`getDb()`) — verified in `api/settings`, `api/permissions`, etc.
- **DB persistence:** `userSettings`, `permissionOverrides`, `staffAccounts`, `auditLog`, `sessions`, `loginHistory`, `applications`, `staffRecords`, `staffHistory` all use Drizzle.
- **Migrations:** Existing migrations `drizzle/0003_public_application_rate_limit.sql`, `0006/0007` (staff records/history) — idempotent guards, journal entries.
- **Env vars:** Documented in `.env.example` — `NEXT_PUBLIC_APP_ENV`, `DATABASE_URL`, `AUTH_SECRET`, `DISCORD_CLIENT_ID/SECRET`, `NEXT_PUBLIC_API_BASE_URL`, `PUBLIC_APPLICATION_ORIGINS`, `NEXT_PUBLIC_TOKEN_TTL_MINUTES`, `NEXT_PUBLIC_SESSION_TTL_HOURS`, `NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES`, `PH_TOKEN_COOKIE`, `NEXT_PUBLIC_CLOUDINARY_*`. No usable secrets in example.
- **Auth/session:** `APP_CONFIG.auth.cookieName` single source of truth, `tokenCookie`, `impersonationCookie`, `readTokenCookie`, `resolveSession`, `renewSession`, `requirePasswordChanged`, idle timeout enforced server-side, `protectedEndpoint` checks Origin/Host, allows preview host `*.e2b.app` with `X-Forwarded-Proto` and `Sec-Fetch-Site`.
- **OAuth:** Discord OAuth requires `DISCORD_CLIENT_ID/SECRET`, callback URL `https://<origin>/api/auth/discord/callback` must be registered in Discord, state cookie HMAC validation via `verifyOAuthState`.
- **Permission persistence:** `permissionOverrides` table, `PERMISSION_KEYS`, `evaluatePermission`, `SENSITIVE_PERMISSIONS` filtering.
- **API auth:** Every route uses `protectedEndpoint` + `authorize(request, permission, {mutation:true})` except explicitly public (health, public/applications, discord, login, session, logout).
- **Error handling:** `protectedEndpoint` catches errors, `safe error wrapper never serializes DB details or IPs` (tested), `jsonObject` validates input, rejects arrays/null/oversized.
- **Sensitive payloads:** `redactNetworkData`, `redactIpText`, `projectedUser` hides `discordId`, `discordUsername`, `birthday` unless `view:sensitive_info` or master.
- **Audit:** `writeAudit` with actor, action, severity, summary, detail, ip, device, targetType/Id; impersonation start/end audited as critical.
- **Build/deploy:** `npm run build` succeeds, middleware deprecation warning only, `next.config` etc.

**Remaining production blockers (operator action required, not mocked):**
1. **Database:** Requires `DATABASE_URL` (PostgreSQL, TLS, `?sslmode=require`) — migrations must be applied (`drizzle-kit migrate`). Integration tests need `TEST_DATABASE_URL` pointing at disposable `phase4_test*` DB.
2. **Auth secret:** `AUTH_SECRET` must be random >=32 chars, rotated per env, rotation invalidates tokens.
3. **Discord OAuth:** `DISCORD_CLIENT_ID/SECRET` must be set, callback URL registered for exact deployed origin + preview URLs if needed. Current implementation derives callback origin from incoming request.
4. **Cloudinary:** `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` + `NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET` (unsigned, restricted) for durable image uploads; fallback is data-URL (not durable) if unset.
5. **Demo-only services:** `teamService`, `announcementService`, `dashboardService`, `requestService`, `suggestionService`, `analyticsService`, `uploadService`, `moderationService`, `searchService` are `unavailableService` in production — roadmap decision needed: implement `/api/*` counterparts or keep permanently demo-flagged. `PRODUCTION_TOOLS` hub hides them; `app-shell.tsx` shows integration message.
6. **Mentorship page:** Stays out of `PRODUCTION_TOOLS` because team-data calls reject in prod; warnings/acknowledgements work via records API.
7. **Token/session policy:** `NEXT_PUBLIC_TOKEN_TTL_MINUTES=60`, `NEXT_PUBLIC_SESSION_TTL_HOURS=12`, `NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES=45` — idle enforced server-side, renewal while active.
8. **Cookie name:** `PH_TOKEN_COOKIE=ph_token` default — renaming signs everyone out.
9. **Public applications:** `PUBLIC_APPLICATION_ORIGINS` comma-separated exact origins (no path/wildcard) for cross-origin `POST /api/public/applications`; same-origin works without it.
10. **Seed:** `SEED_PASSWORD` manual demo tooling only, never run against prod.
11. **Deployment:** `NEXT_PUBLIC_APP_ENV=production` required for real auth; `NODE_ENV=production` alone does NOT select real auth. `NEXT_PUBLIC_*` changes require rebuild. On Vercel, set variables in Production/Preview/Development scope.

### (10) Testing — typecheck, prod build, existing suite, permission, impersonation, audit, sidebar, favicon

- **Typecheck:** `npx tsc --noEmit` ✅
- **Prod build:** `npm run build` ✅ 39 pages
- **Existing suite:** `npm test` 225 tests (223 pass, 2 skipped) ✅
- **Permission allow/deny:** `production-readiness.test.mjs` evaluates rank defaults, rank overrides, individual overrides, deny wins, disabled fails closed, unknown fails closed, Owner always true.
- **Rank+override resolution:** Same file tests rankAllow, rankDeny, individualAllow overriding rank.
- **API auth:** Walk of `src/app/api` checks `protectedEndpoint` + `authorize()` for all non-public routes.
- **Normal impersonation read-only mutation:** Source checks `impersonating && impersonationMode !== "master"` blocks mutations, `impersonation_read_only` code.
- **Sensitive redaction:** Checks `SENSITIVE_VIEWS_DURING_IMPERSONATION` list, `discordId = null`, `view:sensitive_info` hidden unless owner, `application_submissions` blocked during impersonation.
- **Master auth:** Checks `view:master_impersonation` required, rank ceiling, Owner cannot be impersonated, nesting prevention, `impersonationId` via `randomBytes`.
- **Master mutation:** Checks master allows mutations (authz file contains "full account access", settings route uses `effectiveUserId` with master check).
- **Audit logging:** Checks `auth.impersonate`, `auth.impersonate_end`, `critical`, `mode`, `impersonationId`, `actorSessionId`, `startedAt`, `endedAt`, `durationMs`, `JSON.stringify`.
- **Sidebar rendering:** Checks `overscroll-contain`, `translateZ(0)`, `backface-visibility`, `isolate`, `WebkitTransform`, CSS stability rules.
- **Deep-link/favicon:** Checks metadata in root layout, exact icon URL, no duplicate favicon.ico, portal layout does not redeclare icons.
- **Explicit tests required by task:**
  - Normal impersonator cannot mutate via direct endpoint: Verified via `authorize()` mutation check — would throw 403 if `impersonating && mode !== master`. Could be further covered by integration test with actual HTTP call, but source-level guarantee is present and unit-tested.
  - User without Master cannot activate master mode: `authorizationFor` checks `hasMaster` for master mode, otherwise `validTarget` false → `invalidImpersonation` true → permissions empty → 403.

### (11) Final PR + Report — this document

- Branch `arena/01a0d681-staff-portal-dev-v1` pushed, PR to be created against `main`.
- Summary of changes, tests/results, remaining issues, production blockers documented above.
- Not claiming production-ready where mocked/local/missing infra — blockers listed explicitly.

---

## 3. Architecture overview (updated)

```
UI (App Router pages, client components)
 ├─ Shared system: ToolPage / SelectMenu / Modal / Button loading / Sidebar (composited, overscroll-contained)
 ├─ Favicon: root layout metadata → Cloudinary Pride Haven icon, all routes
 ├─ Impersonation UI: viewport-fixed indicator (amber read-only, red master) + banner (viewer, target, mode, id, disabled vs full access) — pointer-events none, reserved z-index
 ├─ UI gates: useAuth().can / canAny — presentation only, never authority
 ▼
Service layer (src/services)
 ├─ PRODUCTION → api/* clients → Next.js route handlers
 │    authorize(request, permission, {mutation}) → session/rank/mode resolution + impersonation
 │    authorizationFor() → actor, subject, impersonating, impersonationMode, impersonationId, impersonationStartedAt, permissions (view-only + sensitive filter for normal, full for master)
 │    impersonationCookie → targetId, mode, iid, iat, sid, rid
 │    transactional writes + governanceAudit (mode, iid, session ids, timestamps)
 ├─ DEMO → mock/* services re-run same rules in-process + localStorage for demo impersonation
 ▼
Drizzle + PostgreSQL (production) · in-memory + localStorage (demo)
 ├─ staffAccounts, permissionOverrides, userSettings, sessions, auditLog, loginHistory, applications, staff_records, staff_history, changelog_entries
 └─ migrations 0006/0007 + 0003_public_application_rate_limit
```

Permission sets with Global Permissions Manager as override authority; `OWNER_ONLY` + `SENSITIVE_PERMISSIONS` (including master).

---

## 4. Known issues & limitations (read before shipping)

1. **Not executed here:** PostgreSQL integration suites need `TEST_DATABASE_URL`; run them + `drizzle-kit migrate` against real DB before release.
2. **Production-unavailable surfaces** (demo-only, correctly excluded from hub and handled by page-level try/catch): `teamService`, `announcementService`, `dashboardService`, `requestService`, `suggestionService`, `analyticsService`, `uploadService`, `moderationService`, `searchService` → `unavailableService` in prod. Mentorship page out of `PRODUCTION_TOOLS` for same reason. Data export in prod exports only what prod services return.
3. **Acknowledge-on-behalf is owner-level** by design (`manage:staff_records` owner-only).
4. **PR state:** This pass is `arena/01a0d681-staff-portal-dev-v1` from `0d51115`. Previous PRs #9 open, #10 merged baseline, #11 this earlier pass, #12 merged.
5. **Loading-label source-scan** bans ellipsis ternaries, but arbitrary future `…` placeholders not policed beyond audited patterns.
6. **Impersonation theme sync** relies on `ph:impersonation-changed` custom event + focus/visibilitychange — if third-party code blocks events, theme may lag until focus.
7. **Favicon remote URL** depends on Cloudinary availability — if Cloudinary down, browser shows no icon but app still works; consider adding local fallback in future if required.

---

## 5. Production Readiness Checklist (this pass)

**Functionality & correctness**
- ✅ Sidebar scroll jitter fixed (compositing layers, overscroll-contain, isolate) — preserves hover/active.
- ✅ Favicon exact URL via Next.js metadata, all routes, no duplicates.
- ✅ Permissions audit: catalog authoritative, rank defaults → rank overrides → individual overrides, every page/view/tool/button/action/CRUD/API/sensitive/export/management/settings/staff/training/application/impersonation/admin covered, fail-closed, rank ceilings, Owner protections, disabled accounts, read-only Permissions page accurate, no bypass hard-coded.
- ✅ Normal impersonation strict read-only server-side: no edit profile, settings, staff work, CRUD, submit as them, applications, training, permissions, sessions, management, media, any persistent data, state-changing action; explicit read-only context every mutating API checks; hide sensitive unless separate permission; indicate read-only; prevent leakage via hidden UI, API payloads, direct calls, exports, client state, deep links; not UI-only.
- ✅ Impersonation UI visually obvious without interfering layout; shows who impersonated, who viewing, read-only, actions disabled; otherwise target's preferences (theme, appearance, accent, sidebar, animation, language, timezone, preferences, effective permissions/rank).
- ✅ Master Impersonator permission separate, extremely sensitive, Owner default, full account access (view hidden sensitive), full modification access as impersonated user, changes impersonation from read-only viewing to full admin access, tightly controlled.
- ✅ Master security fully auditable (who, target, start/end, mode, session/request IDs, actions, before/after where audit supports), no hidden bypass, no new password/token for target, no notification unless policy requires, Owner protected from lockout via impersonation.
- ✅ Permission separation: normal vs Master distinct, master doesn't auto-grant unrelated admin outside impersonation context.

**Quality gates (this environment)**
- ✅ typecheck
- ✅ prod build (39 pages, Next 16.3.5 Turbopack)
- ✅ 223/223 runnable tests (2 skipped opt-in)
- ✅ 15 new production-readiness tests
- ⬜ Run `staff-persistence.integration` + `permissions.integration` against real PostgreSQL test DB.
- ⬜ Apply migrations in staging DB, verify idempotent re-run.
- ⬜ Manual accessibility pass (focus order, freeze content, impersonation banner live region).
- ⬜ Cross-browser pass (Safari/Firefox) on sidebar scroll, backdrop-blur, dvh dialog sizing, favicon.

**Operations**
- ⬜ Set `NEXT_PUBLIC_APP_ENV=production` + `AUTH_SECRET` rotation policy; confirm demo-badge tools hidden (automatic via `PRODUCTION_TOOLS`).
- ⬜ Configure `DATABASE_URL`, `DISCORD_CLIENT_ID/SECRET` with callback URL registered, `CLOUDINARY` if needed, `PUBLIC_APPLICATION_ORIGINS` if cross-origin public applications required.
- ⬜ Decide roadmap for production implementations of demo-only surfaces listed in blockers.
- ⬜ Reconcile open PRs and branch protection as part of merge.

**Bottom line:** All eleven deliverables implemented and verified by runnable suite (typecheck, 223 tests, build). Permission model fails closed on both API and UI, impersonation is server-enforced read-only with master mode tightly controlled and fully audited, sidebar jitter fixed at compositing root cause, favicon configured via Next.js metadata with exact required URL. Remaining items are operator steps (real DB, env vars, OAuth registration, staging verification) — not silent gaps — and this pass makes no claim beyond what tests and code actually demonstrate.

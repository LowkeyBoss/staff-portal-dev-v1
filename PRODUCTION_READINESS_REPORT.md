# Production Readiness Report — Staff Portal (production-quality pass)

**Repository:** `LowkeyBoss/staff-portal-dev-v1` · **Branch:** `arena/01a0d246-staff-portal-dev-v1` · **Baseline:** `171aa82` · **Date:** 2026-09-24
**Scope:** Full production-quality pass across nine deliverables (Staff Records, Staff History, Mentor Warnings, Audit Log, Buttons/UI, Changelog, permissions audit, testing, this report).

> **Honesty statement.** This report describes what is actually in the repository today. The portal has two runtime shapes selected by `NEXT_PUBLIC_APP_ENV`: a **production shape** (Drizzle + PostgreSQL APIs with server-side authorization) and a **demo shape** (in-memory/localStorage mock services). This pass hardened both. No integration is claimed that does not exist; mock-backed features are labeled as such throughout. The system should not be described as "production-ready" until the checklist items marked ⬜ are completed by an operator.

---

## 1. Test results (this pass)

| Gate | Baseline (`171aa82` + foundation) | After this pass |
|---|---|---|
| `npm run typecheck` | ✅ PASS | ✅ PASS |
| `npm test` | 149 tests · **147 pass · 0 fail · 2 skipped** | 168 tests · **166 pass · 0 fail · 2 skipped** |
| `npm run lint` | 0 problems | ✅ **0 problems** |
| `npm run build` | succeeded | ✅ succeeded — compiled, **80 routes** (dashboard pages + API handlers) |

- The 2 skipped tests are the opt-in PostgreSQL integration suites (`staff-persistence.integration`, `permissions.integration`); they run only when `TEST_DATABASE_URL` points at a disposable `phase4_test*` database. **They were not executed in this environment** (no database available) — see checklist.
- **+19 new tests** this pass, all behavioral:
  - `tests/demo-permissions.test.mjs` (new, 12 tests): demo-governance permission contract — warning issuance any-of + strict-above ceiling + mirror filing, acknowledgement ownership, warnings-only reads with `recordId` projection, audit list/stats/IP privacy, own-only sessions + revocation/rotation/account-status, teams/commend/bulletin/sweep, evaluations, training, staff admin, announcements, community triage, mentorship management, `permissionInfo` fail-closed fallback, store fold/backfill idempotency, and source-scans of the UI gates.
  - `tests/staff-governance.test.mjs` (+6): warning→mirror transaction with exact mapping, `recordId` projection rules (admin/self/senior/moderator), `team:issue_warning` allow/deny override, bidirectional resolve cascade, delete-leaves-warning-intact, changelog bundle POST/PATCH round-trip (category-NULL editable — the old 409 is gone), single-category back-compat, section validation, and always-run structure assertions for migrations 0006/0007 + drizzle journal.
  - `tests/toast-modal-session.test.mjs` (+1): modal freeze during the 210 ms exit (frozen content, `data-state="closed"`, `pointer-events-none`, inert close control) and Escape fall-through to the dialog beneath — run in a dedicated **non**-reduced-motion DOM env so the animated path is observable.
  - `tests/staff-persistence.integration.test.mjs` (+1, opt-in): runs migrations 0006 and 0007 **twice each** (idempotency), asserts mirrors link both ways, the fold produces exactly one bundle with four semantic sections, and the earliest original `recorded_at` is preserved — executed after the existing 7-row 0005 assertions, never before.

---

## 2. What changed, by deliverable

### (1) Staff Records
- **Double-modal bug fixed at the source** (`src/components/ui/modal.tsx`): the last-open dialog content is frozen into render-time snapshot state for the exit transition, so `open={!!record}` + `setRecord(null)` can never flash an empty “ghost” shell; the wrapper gets `pointer-events-none` and `data-state="closed"` during the exit; overlay layers register only while `open` (an exiting dialog stops swallowing Escape); close button `disabled={closeDisabled || !open}`; body loading label is `Loading` (no ellipsis text).
- Staff Records page rewritten: shared `ToolPage` shell, `SelectMenus`, humanized severity badges, **Category → Record Type → record** hierarchy with distinct icons/colors and labeled controls, improved Resolve dialog (resolution draft resets per record), `recordId` deep-link support (`?record=` via `window.location.search` effect — deliberately not `useSearchParams`, to avoid a Suspense bailout).
- **Records/History stay separate** per the definitions: Staff Records = restricted internal records (`private_staff_records`, never on profiles); Staff History = profile milestones (`staff_history`, dashboard icon library).
- `Back to Tools` is now the canonical default label on every tool subpage (`ToolPage`).

### (2) Staff History
- Rewritten with an icon picker sourced from the dashboard icon library, showing the actual icon plus human-readable name and search; profile timeline preview; event editor with date/time precision handling (already in place from the earlier rewrite, verified this pass).

### (3) Mentor Warnings ↔ Staff Records (the link)
- **Every Team Manager warning now files both records, transactionally:**
  - Production: `POST /api/records` inserts the legacy warning and its `private_staff_records` mirror (`id = pr-warn-<warning id>`, type/severity maps identical to migration 0006, description = title + `Expectations: …`, `source_warning_id` set) in one transaction.
  - Migration **0006** backfills mirrors for pre-existing warnings (idempotent, preserves original timestamps; `created_by` COALESCEd to `system`).
  - Demo store seeds, load-time backfill and the missed-evaluation sweep use the same shared `makeWarningMirror` / `WARNING_RECORD_LINK` maps.
- **Bidirectional cascade:** resolving a warning resolves its mirror (same tx); resolving a mirror via Staff Records resolves the legacy warning (same tx). **Deleting the mirror intentionally leaves the warning intact** — a member's acknowledgement history is never destroyed by an internal bookkeeping delete (documented in code + covered by tests).
- **Mentors can only create warnings, never arbitrary record types:** the Warn flow posts `kind:"warning"`; server-side the warning path requires any of `manage:warnings` / `manage:staff_records` / `team:issue_warning` plus the **strict rank ceiling** (owner exempt); concerns/notes still require owner-level `manage:staff_records`. The mentorship UI Warn button opens for `canAny(team:issue_warning, manage:warnings)` (plus `manage:staff_records`), the modal copy explains the linked restricted record, and warning cards deep-link to `?record=<mirror id>` only when the reader holds `view:staff_records`.
- `GET /api/records` restructured: self-service warnings free (non-owner, non-impersonated); otherwise `view:staff_records` **or** `manage:warnings` required else 403; selected-member reads apply the strict rank ceiling; list reads apply the allowed-IDs ceiling; without `view:staff_records` the projection is warnings-only with **no `recordId` pointer**.
- `api/staff.ts`: `listWarnings` now returns `recordId`; the old `issueWarning` bug (returning the oldest warning via `warnings[length-1]`) is fixed by re-finding the created id.

### (4) Audit Log
- Production `/api/audit` already projected/redacted IP correctly; the demo `mockAuditService` now matches: `list` and `stats` require `view:audit` (aggregates fail closed too), and the `ip` key is **removed entirely** without `view:ip_details` (test asserts absence, not blankness).
- Detail modal shows only relevant fields: Target block only when `targetName || targetId`; Detail only when `open.detail`; IP only when `can("view:ip_details")` **and** a value exists. Placeholders (“No specific target”, “No additional detail…”, “Not recorded”) removed.

### (5) Buttons / UI
- All 8 loading-label sites converted to `Button loading` (spinner icon + `aria-busy`, static label): calendar save, handbook save-order + create, resources create, document-workbench acknowledge/save-draft/publish-confirm; `Publish…` → `Publish`.
- Audit dropdowns/modals/overlays share the managed layer system (z-index, focus, Escape, responsive drawer, reduced-motion) — covered by modal tests including the new freeze/fall-through test.

### (6) Changelog (bundle-plus-seeds — binding scope decision)
- **Model:** one entry = one version. Entries carry semantic `sections` (1–12 sections, 1–60 items ≤ 2,000 chars) **or** a single category (back-compat). Bundles are category-NULL; the server enforces the invariant (setting a single category on a sectioned entry → 400; sections force category NULL).
- The five `legacySections` references renamed to `sections`; `findRow`'s `!category → 409` removed (bundles are editable); POST/PATCH accept validated sections; mock validate/create/update accept category **or** sections.
- **Editor dual-mode:** new entries and sectioned entries use the bundle form (title, summary, version, semantic sections with per-line change lists); legacy individual rows keep the single-category form.
- **Seeds folded:** migration **0007** folds the seven `IMPLEMENTATION_CHANGES` rows into one bundle (`impl-folded-bundle`, 4 sections added/fixed/improved/changed, **earliest original `recorded_at`/`created_at` preserved — nothing invented**, source `Implementation migration 0005`); the demo store folds the same seven rows idempotently on load with the same min-timestamp rule; built-ins (`builtin-v2-*`) remain client-side, immutable, and never reach the API. Manage gate is now id-based (`!id.startsWith("builtin-")`).
- The “September 23 merge” was **skipped per user decision** — those entries do not exist and no search was performed.
- Demo legacy bundles (`state.changelog`) remain read-only through `update()` (it edits `developmentLog` only).

### (7) Full permissions audit
- **Every API route** authorizes via `authorize()` + `requirePermission`/`requireAnyPermission` + rank ceilings; sensitive mutations write audit rows (including the warning-mirror paths).
- **Global Permissions Manager** remains authoritative: grants/revokes flow through `evaluatePermission` overrides on both production and demo; `ALL_PERMISSIONS ≡ PERMISSION_KEYS` is test-asserted (existing tests).
- **Fail-closed everywhere:** unknown permission keys now render an explicit fail-closed description in `permissionInfo`; demo services throw `DemoAccessError` rather than proceeding; tests prove deny paths (e.g. moderator 403s, senior warnings-only, revoked `team:issue_warning` re-closes the path).
- **Demo-side guards added to every previously open mutation surface** (production APIs were already guarded): teams (`manage:teams`, `team:commend`, `team:post_bulletin`, publish/reschedule evaluation perms, sweep `manage:evaluations` + mirror), evaluations (schedule/complete/ack), staff (add/changeRole/standing/status/remove + ceilings + `assignableRoles`), training, announcements, community triage, mentorship (assign/extend/graduate/end/list), sessions (own-only list/revoke, rotate `manage:sessions` + ceiling, account status `manage:account_status` + ceiling + self-ban).
- **UI gating matches server:** management dropdown items are individually permission-gated (Add/rank/leave/remove → `manage:staff`; standing → `manage:standing`; evaluation → `manage:evaluations`; training → any-of; disable/terminate → `manage:account_status`; rotate → `manage:sessions`); teams bulletin composer/delete gated on `team:post_bulletin`; evaluations acknowledge offered to owner-or-`manage:evaluations`; tools demo stats + export audit stats gated on `view:audit` (export still works for `export:data` holders without it); `PRODUCTION_TOOLS` now includes `sessions` and `login-history` (both have production routes + services).
- **Deliberate alignment decision:** training assignment accepts any-of(`manage:training`, `team:assign_training`) on **both** the production API and the demo — a team-level grant that can't be used anywhere is a silent no-op; ceilings unchanged.

### (8) Testing — see §1.
### (9) This report.

---

## 3. Architecture overview

```
UI (App Router pages, client components)
 ├─ Shared system: ToolPage / SelectMenu / Modal (frozen exit, managed overlay
 │   layers, focus trap, Escape-to-top, reduced-motion) / Button loading states
 ├─ UI gates: useAuth().can / canAny — presentation only, never the authority
 ▼
Service layer (src/services)
 ├─ PRODUCTION → api/* clients → Next.js route handlers
 │    authorize(request, permission)  → session/rank resolution + impersonation
 │    requirePermission / requireAnyPermission  → explicit permission checks
 │    assertCeiling / assertStrictlyAbove  → rank ceilings (fail closed)
 │    transactional writes + governanceAudit  → audit trail per mutation
 ├─ DEMO → mock/* services re-run the same rules in-process
 │    (can/requireDemoPermission/requireDemoPermissionAny/…
 │     assertDemoCeiling/…assertDemoStrictlyAbove — owner-exempt strict-above)
 ▼
Drizzle + PostgreSQL (production)  ·  in-memory store + localStorage (demo)
 ├─ staff_records (legacy member-visible warnings/concerns/notes)
 ├─ private_staff_records (restricted records; source_warning_id ↔ pr-warn-*)
 ├─ staff_history, changelog_entries (sections jsonb; category NULL = bundle)
 └─ migrations 0006 (warning↔record link) · 0007 (implementation-log fold)
```

Permission sets (`src/lib/permissions.ts`) with the Global Permissions Manager (`manage:permissions`, owner-only) as the override authority; `OWNER_ONLY = [manage:permissions, manage:admins, manage:portal, manage:teams]`.

---

## 4. Known issues & limitations (read before shipping)

1. **Not executed here:** PostgreSQL integration suites (need `TEST_DATABASE_URL`); run them plus `drizzle-kit migrate` (applies 0006 + 0007) against a real database before any release.
2. **Production-unavailable surfaces** (demo-only, correctly excluded from the production tools hub and/or handled by page-level try/catch): `teamService`, `announcementService`, `dashboardService`, `requestService`, `suggestionService`, `analyticsService`, `uploadService`, `moderationService`, `searchService` map to `unavailableService` in production. The **Mentorship page** stays out of `PRODUCTION_TOOLS` for the same reason — in production its team-data calls reject and the page degrades to caught errors; warnings/acknowledgements do work in production (records API). Data export in production exports only what production services return (no fake team payload); analytics likewise.
3. **Acknowledge-on-behalf is owner-level** by design (`manage:staff_records` is owner-only): admins cannot acknowledge another member's warnings — only resolve/archive flows (admin grants) or the member themselves. Flagged here because it is stricter than it may first appear.
4. **Demo self-target nuance:** the demo ceiling helper exempts self-targeted management actions (mirrors existing demo settings flows); the production `assertCeiling` compares ranks strictly. UI already blocks self-management rows, and `setAccountStatus` carries an explicit self-ban on both sides.
5. **PR state:** **PR #9 is open** (`arena/01a0d18f`), **PR #10 is merged (= HEAD `171aa82` baseline)**, and **PR #11 is this pass** (`arena/01a0d246-staff-portal-dev-v1`). An earlier `gh` 401 was transient — authentication worked when PR #11 was opened.
6. Seed warning `WN-2` targets a **moderator** (PH-0014) and `WN-3` a junior (PH-0019); senior moderators sit above both — tests depend on these rank relationships.
7. Loading-label source-scan bans ellipsis ternaries, but arbitrary future `…` placeholders are not policed beyond the audited patterns.

---

## 5. Production Readiness Checklist

**Functionality & correctness**
- ✅ Staff Records: no double-modal/ghost shells (frozen exit, tested); CRUD with server-side permission + ceiling + audit.
- ✅ Staff History: separate surface, icon picker with real icons + names + search, server-guarded.
- ✅ Mentor warnings file linked restricted records (transactional, bidirectional cascade, idempotent backfill); warning-only authorship enforced server-side.
- ✅ Audit detail modals show only relevant fields; IP privacy (`view:ip_details`) enforced server-side and in demo, key absent (not blank) without the grant.
- ✅ No ellipsis loading labels; icon/spinner loading states with `aria-busy`.
- ✅ Changelog: bundle-plus-seeds model, editable bundles, single-category back-compat, built-ins immutable, **no invented timestamps** (fold preserves earliest originals).

**Permissions**
- ✅ Every production API route authorizes explicitly; rank ceilings on read and write paths.
- ✅ Demo services enforce the same contract (allow **and** deny paths tested).
- ✅ UI gating mirrors server rules; partial grants cannot reveal forbidden actions (per-item dropdown gates).
- ✅ Fail-closed for unknown permission keys (test-asserted description).
- ✅ Global Permissions Manager remains the override authority; `ALL_PERMISSIONS ≡ PERMISSION_KEYS` tested.
- ✅ `sessions` and `login-history` are production tools with routes, services, and route-gate permissions.

**Quality gates (this environment)**
- ✅ typecheck · ✅ lint (0) · ✅ 166/166 runnable tests · ✅ production build (80 routes)
- ✅ Modal tests: focus trap, topmost Escape, freeze/pointer-events, Escape fall-through, responsive drawer, reduced-motion.
- ⬜ Run `staff-persistence.integration` + `permissions.integration` against a real PostgreSQL test database.
- ⬜ Apply migrations 0006/0007 (`drizzle-kit migrate`) in a staging database; verify idempotent re-run.
- ⬜ Manual accessibility pass with a screen reader (focus order announced, freeze content exposed once).
- ⬜ Cross-browser pass (Safari/Firefox) on the 210 ms exit and `dvh` dialog sizing.

**Operations**
- ⬜ Set `NEXT_PUBLIC_APP_ENV=production` + `AUTH_SECRET` rotation policy; confirm every demo-badge tool is hidden (automatic via `PRODUCTION_TOOLS`).
- ⬜ Decide the roadmap for production implementations of the demo-only surfaces listed in §4.2 (or keep them permanently demo-flagged).
- ⬜ Reconcile PR #9 (open) and branch protection as part of the merge process.

**Bottom line:** all nine deliverables are implemented and verified by the runnable suite (typecheck, lint, 166 tests, build). The permission model fails closed on both API and UI, warning/record linkage is transactional and idempotent, and the changelog preserves every legitimate timestamp it was given. Remaining items are operator steps (real-database migrations/integration runs, staging verification) — not silent gaps — and this pass makes no claim beyond what the tests and code above actually demonstrate.

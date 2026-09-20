# Pride Haven Staff Dashboard V2 — Phase 4A

## Scope and baseline (2026-09-20)

The user explicitly selected **“Phase 4A: security foundation”** after the initial
repository audit. This is not the complete original Phase 4 request and not Phase 5.
Homepage routing, business-workflow persistence, the requested visual changes,
account preference persistence, effects, internationalization and changelogs remain
future **Phase 4** slices requiring approval. The current public login route is
unchanged; this PR does not claim `/` login behavior is implemented.

The session branch is `arena/01a0bf4b-staff-portal-dev-v1`, based on `bbb9e2d`.
A fresh `git fetch origin main` confirmed that commit was current `main`, including
Phase 3. All work remains on the assigned branch.

### What the audit found

| Area | Baseline | Phase 4A |
|---|---|---|
| Accounts, password/Discord auth, sessions | PostgreSQL + Drizzle | Preserved; current-account authorization strengthened |
| Permission overrides | Table exists, but production UI uses browser mock service | Real Owner-only API and existing manager UI |
| Audit | Server writes exist; production UI reads mock entries | Authorized DB-backed read projection and export source |
| Profiles/directory/history | Browser mock store, auth merges sample profile | No production sample merge; domain workflow unavailable pending 4B |
| Evaluations, standing, schedules | Mock store, incomplete linkage | Not migrated; no new scoring rules |
| Training, mentorship, warnings, teams | Mock store/static curriculum | Not migrated; no Academy requirements changed |
| Announcements, handbook/resources, calendar, requests, analytics, notifications | Mock/static services | Unavailable in production pending their API slices |
| Account settings/uploads | Mock settings/upload adapter | Not migrated; existing device appearance cache remains explicitly device-only |
| Migration history | No committed migrations; four existing tables | No schema changes or production migration required |

**Important production behavior change:** unmigrated services now fail explicitly,
not silently with demo records. Most domain pages display an integration notice.
Settings, security, authorized audit reads, tools navigation and the permissions
manager remain accessible. Search provides authorized page links only, not content
results. Demo/beta retains the sample workflows. This is a fail-closed foundation,
not approval to deploy the portal for complete staff operations.

No production database was accessed, seeded, reset or migrated. Local test fixtures
were isolated in disposable PostgreSQL databases and were not based on real people.
No runtime dependency, required environment variable, or schema change was added.

## Authoritative permission policy

### Defined keys and precedence

`src/lib/permissions.ts` contains registered keys, rank defaults and the pure
`evaluatePermission(identity, key, databaseOverrides)` evaluator.
`src/config/permissions.catalog.ts` provides their labels; a test checks exact
catalog/key parity and uniqueness.

1. Authentication, revocation, token version, absolute lifetime, idle lifetime,
   and account status are enforced by the existing server session resolver.
   Unrecognized non-active statuses now fail closed as well.
2. Unknown roles and unknown/removed permission keys deny access.
3. An **active Owner** has every registered permission. Overrides cannot remove
   Owner authority or grant Owner-only authority to another rank.
4. For other ranks: **rank defaults → matching rank overrides → matching individual
   overrides**. An individual grant can override a rank denial, and an individual
   denial can override a rank grant. There is no implicit hierarchical inheritance
   beyond the explicitly composed rank defaults.
5. If legacy duplicate rows exist within one scope/target/key, **deny wins**,
   independent of row ordering. Unknown override effects do not grant access.
   Unknown/removed keys in the table have no effect. Owner can remove stale rows.
6. Resource restrictions apply **in addition** to permission grants. An explicit
   grant does not bypass administrative rank ceilings, ownership, target activity,
   first-password-change requirements, or read-only impersonation.

Owner-only (non-delegable) keys preserve the baseline Owner control boundary:
`manage:permissions`, `manage:admins`, `manage:portal`, `manage:teams`, and
`manage:applications`. The manager displays these but disables editing them and
rejects forged edits on the server. Owner targets cannot be overridden.

New keys:

- `view:ip_details`: Owner default only; explicit rank/user grants for other ranks.
- `manage:sessions`: Admin/Owner default; controls token rotation of other accounts,
  still subject to `canManageRole`.
- `manage:account_status`: Admin/Owner default; controls status administration,
  still subject to `canManageRole` and the self-disable prohibition.

### Server guard and resource rules

`src/server/authorization.ts` loads accounts and override rows from PostgreSQL for
each authorized request. It never trusts browser rank, effective-permission arrays,
actor IDs, token-carried rank claims, localStorage, or the client override singleton.

- `authorize(request, key, { mutation: true })`: session + status + current policy +
  mutation guards. Do not omit `mutation: true` for writes, even if the permission
  key starts with `view:`.
- `assertPermission(auth, key)`: additional current-policy checks for compound actions.
- `protectedEndpoint(handler)`: private/no-store responses, same-origin mutation
  protection, and generic server errors without database details or IP logging.
  The browser-facing Host/proxy scheme is used rather than Next's internal listener
  URL, so the Vercel/Arena preview proxy is supported.
- `jsonObject(request)`: JSON object/type/size validation, with endpoint-specific
  enum, string, target and effect validation after parsing.

Example for future slices:

```ts
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "manage:training", { mutation: true });
  const body = await jsonObject(request);
  // Validate body. Load resource/target from DB. Apply team/ownership/rank rules.
  // Transactionally write the domain change and audit record using auth.actor.id.
  // Return an explicit, permission-redacted projection, never a raw DB row.
  return NextResponse.json({ ok: true });
});
```

Adding a future feature requires a registered/cataloged key, safe defaults,
server-guarded endpoints, resource checks, effective-permission UI controls, tests,
and explicit migrations if its model requires them. No generic client-supplied
“command” or arbitrary audit-write endpoint is exposed.

Existing security capabilities are intentional exceptions to revocable page
permissions: session identity/renewal, signing out, changing **one's own** password
(including the forced first change), and ending impersonation. These are not
administrative delegation paths. Self session listing/revocation requires
`view:settings`; target ownership is independently enforced. Session listings are
unavailable during impersonation, rather than leaking the actor's private sessions.

### Read-only impersonation

Every authorization resolution rechecks the actor's current impersonation permission,
the target's active status and the strict lower-rank ceiling. Effective permissions
are the **intersection of actor and target read permissions**. All mutation keys,
starting another impersonation and IP access are excluded. Mutations are blocked by
the signed marker itself, including when the target becomes invalid. Private target
identity fields are projected only with sensitive-information permission.

If impersonation ceases to be valid, the UI hides protected content and offers a
server-checked exit; it does not silently fall back to showing Owner data. Ending
impersonation remains possible after permission revocation.

## Persistent Global Permissions Manager

| Endpoint | Authorization / purpose |
|---|---|
| `GET /api/permissions` | Owner-only complete override list + policy revision |
| `PUT /api/permissions` | Owner-only validated tuple replacement; `If-Match` required |
| `DELETE /api/permissions` | Owner-only tuple removal; explicit confirmed reset supported |
| `GET /api/permissions/targets` | Owner-only minimal DB account selector (not a full directory) |
| `GET /api/permissions/effective` | Current authenticated user's effective permissions, filtered catalog and identity; passive |
| `GET /api/audit?limit=800` | `view:audit`, bounded explicit projection; IP independently authorized |

Permission writes acquire one PostgreSQL **transaction-scoped advisory lock**
`(74104, 1)` and recheck authoritative authorization before writing. `If-Match`
compares the current policy revision; stale concurrent edits return 409, not a lost
update. All matching legacy tuples are replaced/removed only as part of the explicit
Owner action. Permission changes and their audit record commit in the **same
transaction**; audit insertion failure rolls back the permission edit.

There is no automatic duplicate cleanup, seed, table creation or migration at
startup/build/deploy. Existing non-permission audit writers retain Phase 2's
best-effort audit behavior; transactional audit coverage for future domain writes
must be included in those slices.

## Active-session updates

- Foreground polling: **every 15 seconds**, plus initial load, focus, returning from
  a hidden tab and reconnect.
- Normal foreground propagation: **up to 15 seconds plus request latency**. This is
  not instantaneous push delivery. Background tabs are not promised a wall-clock
  deadline; returning to them triggers validation before showing protected content.
- All sensitive API requests read current policy themselves; they do not wait for
  the next UI poll. Authorization is evaluated per request, not retroactively for an
  operation already in flight when a later revocation commits.
- Polls do **not** update `lastActiveAt`, renew cookies, rotate tokens, revoke
  sessions or write audit events. Background polling therefore cannot defeat idle
  timeout. Token expiry/status/revocation may still legitimately require sign-in.
- A hash of effective identity/status/permissions is separate from authentication
  token versions. A policy hash separately protects concurrent manager edits.
  An Owner editing someone else's policy does not needlessly reset their own form.
- During validation, all existing surfaces (including body-portaled modals) are
  visually masked and inert. Network errors/timeouts hide protected content rather
  than showing a stale grant; retry/reconnect restores access without signing out.
- Changed effective revisions clear asynchronous caches and remount the protected
  subtree, discarding restricted dialogs/results. Cache generations reject responses
  started before invalidation. This can reset open forms, scroll position and
  filters **when effective access changes**; unchanged polls preserve mounted state
  and restore keyboard focus to still-connected controls.
- Polling can briefly mask the screen every cycle, especially on slow connections.
  This is a deliberate conservative security tradeoff in 4A, not an animation feature.

The global permissions manager is the only production permission-editing service.
The legacy browser override singleton remains demo/UI-only and is never consulted
by server authorization.

## IP privacy and audit limitations

Owner has IP access by default. Other accounts require `view:ip_details` explicitly.
Unauthorized audit SQL projections do not select the IP column. Free-text legacy
fields are additionally scrubbed for IPv4/IPv6 literals before serialization;
arbitrary metadata is not returned. Own-session free-text projections and blocked-account reasons receive the
same redaction. Modal and CSV columns reflect the effective permission. CSV formula
prefixes are neutralized on export.

The server-delivered read-only permission catalog excludes the IP key/description
when not granted. This is not a promise to conceal permission names from inspection
of application JavaScript; it is a server-enforced data and UI projection rule.

New writers must store network addresses **only** in the dedicated IP field, not
in actor names, summaries, notes, metadata, errors, or debug output. Legacy text
redaction is defense in depth, not a general guarantee against arbitrarily encoded
or intentionally obfuscated secrets. No new server debugging statements log IPs.

Audit listing/export/cards currently cover the **latest 800 events**. UI copy
explicitly describes this window; it does not claim all-time totals or a
tamper-evident ledger. Full paginated historical browsing/server-side aggregations,
retention and the requested visual modal/card redesign are deferred.

## Database and rollout safety

No migrations were added. The existing tables required are `staff_accounts`,
`auth_sessions`, `permission_overrides`, and `audit_logs`, as already defined by
`src/db/schema.ts`. Missing schema/configuration fails closed; it does not trigger a
schema push or demo fallback. Confirm the deployed schema matches that existing
contract before releasing. Do not run `scripts/seed.mjs` or `drizzle-kit push` against
production as part of this PR.

Keep `NEXT_PUBLIC_APP_ENV=production` at **build time** for real authentication.
No environment variable was added or changed for runtime. Keep the existing
`DATABASE_URL`, `AUTH_SECRET` and Discord configuration. Permission changes do not
require secret rotation or token changes.

Testing adds an optional **test-only** variable, `TEST_DATABASE_URL`. It is never
read by the application. Integration tests require its database name to start with
`phase4_test`, create a uniquely named temporary schema, derive that isolated schema
from the current Drizzle model, then remove **only that temporary schema**. Use a
local disposable PostgreSQL instance with no real data and a role with temporary
schema privileges. This is test fixture setup, not a production migration runner.

## Validation

Baseline: Node 22.22.3, clean `npm ci`, 30 tests passing, lint **55 errors / 17
warnings**, 4 moderate development-only audit findings, 0 production findings.

Phase 4A validation:

- `npm ci`, `npm run typecheck`, production-mode and demo-mode production builds.
- Unit and existing regression suites plus optional real PostgreSQL integration:
  `TEST_DATABASE_URL=postgresql://.../phase4_test_security npm test`.
- **60 tests pass**, no skips with the disposable DB configured. Without that URL,
  the DB parent test is explicitly skipped; no database is implicitly discovered.
- Real PostgreSQL tests cover immutable authentication during policy updates,
  rank defaults/individual overrides, current DB rank vs old token rank, account
  status, stale concurrent writes, audit rollback, passive idle checks, Owner
  authority, rank ceilings, impersonation, IP grants/redaction/revocation and
  filtered catalog responses.
- Browser probes against a real `next start` production build and disposable data:
  password login, Owner manager render and UI write, authenticated audit/modal,
  API denial immediately after revocation, open page/modal removal within the
  foreground poll window, live regrant, unchanged HttpOnly auth cookie, IP grant and
  revocation, read-only permission visibility, offline masking/reconnect recovery,
  desktop and mobile permission settings, dark/reduced-motion mode, no uncaught
  browser errors. The login homepage behavior was not changed.
- Lint remains **55 errors / 17 warnings**, the existing baseline; no new findings.
- `npm audit`: same **4 moderate dev-only** findings (Drizzle tooling/esbuild chain).
  `npm audit --omit=dev`: **0 vulnerabilities**. No force-upgrade was applied.

Real Discord provider exchange, production data, cross-region Vercel infrastructure,
and complete assistive-technology/manual device coverage were not exercised.
Tests are not a claim that every original Phase 4 UI request is complete.

## Remaining approved-direction Phase 4 plan (not implemented)

### 4B — staff identity, directory and administrative records

Review an additive migration plan before implementation. Preserve `staff_accounts.id`
as permanent identity; mutable rank identifiers cannot replace it. Separate account
status from active/former staff records. Add nullable profile fields, stable
chronological staff numbering/history and creator/updated timestamps without
inventing personal data. Migrate staff contracts and connect account creation,
profile editing, directory and administrative records end-to-end. Add scoped
read/write permissions and audit transactions. Review media storage limits first.

### 4C — evaluations/standing, training, mentorship and teams

The existing `overallFromScores` and mock completion implementation must be reviewed
before migrating. **Important discrepancy:** mock completion currently derives and
overwrites standing from evaluation score, while the requested direction explicitly
separates them. Confirm the intended rules; do not blindly copy that coupling.
Quarterly team schedules also hold independent completion/missed flags, which mock
evaluation completion does not consistently reconcile. Completion needs one audited
transaction updating the linked assignment/schedule without inventing a new formula.

Preserve the Junior Moderator Academy content in `src/data/training.ts`. Current
progress is a mock module record with score, completion/assignment/due dates; there
is not yet a complete persistent graduation/extension model. Confirm graduation and
extension policy rather than adding new requirements. Separate mentor/team resource
restrictions from global grants, migrate warnings/history, and make automated
missed-schedule handling explicit and idempotent rather than a page-load side effect.

### 4D — routing and requested layout/UI corrections

Render login at `/` with safe return paths; retain App Router protected routes.
Audit shared hover timing, sticky Settings navigation, the existing left-sidebar
default, four real orientation layouts, navigation-only selection prevention,
team-avatar stacking, stable draggable actions overlay and root impersonation frame.
Preserve reduced-motion accessibility. Finish audit-modal/card visual improvements.

### 4E — persistent settings, effects and internationalization

Introduce explicit per-account settings migration/API with version/conflict checks.
Persist sidebar orientation, effects enabled/reduced/disabled, and language through
that API. Use centralized keys and English fallback for English, Spanish, Tagalog,
French, German and Japanese; cover the shell/core controls first and report missing
coverage. Locale-aware formatting/plurals and reviewed dynamic-content translation
metadata need a defined contract. No machine translation or overwriting originals.
**This slice has zero new translations; all current UI remains English.**

### 4F — changelogs and final Phase 4 regression

Add authenticated read access and controlled management with explicit storage and
keys. Represent V2 without inventing historical release numbers/dates. Preserve the
known original dashboard period supplied by the user only as documented context,
not as fabricated release entries. Add semantic-versioning guidance and collapsible
categorized entries, then run the full original request's integration/UI matrix.
Do not begin Phase 5 or merge/deploy without approval.

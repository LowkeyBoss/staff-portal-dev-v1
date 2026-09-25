# Phase 4G — Resource collaboration and Staff Applications

This phase adds a persistent, versioned staff-application workflow and completes the approved Resource collaborator acknowledgement/review path. The production application data lives in PostgreSQL; the demo keeps synthetic records in the mock store and labels them as fictional sample data.

## Resource collaborators

- A collaborator is a contributor, not the document author. An invitation is not an edit grant until acknowledged.
- Contributor changes are stored in `document_collaborator_drafts`, separately from published `documents` content/revisions. The author reviews and merges or discards a draft; only the author (or an authorized manager) publishes.
- Each draft records `base_document_updated_at`. A stale base produces a conflict that the author must resolve; it does not silently overwrite the current document.
- The invite/acknowledgement, draft, review, publish and conflict operations use the existing permission, audit and notification services. The public reader only receives published content.
- Migration `0002_phase4g_applications_collaboration.sql` adds `acknowledged_at`, isolated drafts and notification storage. It is additive and must be reviewed/applied manually in the intended environment.

## Staff Applications architecture

The UI uses the existing `ApplicationsService` boundary. In production it calls the protected API routes and PostgreSQL; in demo it uses `src/services/mock/applications.ts`. Production must not fall back to browser-local sample data when the database/API fails.

### Form and response policy

- Application version labels are manual. A version history has a stable `history_key`; `(history_key, version_label)` is unique.
- Only drafts are editable. Publishing locks the exact form version; edits require duplicating it into a new draft. Archive/restore changes lifecycle state but does not rewrite historical form contents.
- Question IDs are stable and unique within the form version. Choice answers are checked against exact option IDs; type, requiredness, size and configured bounds are validated on the server.
- A submission stores the exact `form_id`, manual version label, stable question IDs/answers and immutable `form_snapshot`. Review status and an optional email-matched staff-profile link are the only mutable review fields; the answer payload is never edited by the review API.
- Multiple responses from the same email are permitted or rejected according to the submitted form version's settings. The public POST takes a transaction/advisory lock around the duplicate check.
- Demo forms/responses carry `is_demo=true` and the staff-only application-management surface explicitly states that the content is fictional. Applicant pages belong to the separate `pridehaven.xyz` website; this repository exposes only the public API contract and does not host that workflow. Synthetic examples do not represent Pride Haven history.

### PostgreSQL schema and migrations

Migration order is recorded in `drizzle/meta/_journal.json`:

1. `0000_phase4b_staff.sql` — staff/auth foundation.
2. `0001_phase4f_documentation.sql` — documents/revisions foundation.
3. `0002_phase4g_applications_collaboration.sql` — collaborator acknowledgement/drafts, notifications, form versions, availability/status history, immutable submission snapshots, profile privacy.
4. `0003_public_application_rate_limit.sql` — shared public-submission rate buckets keyed by an AUTH_SECRET-keyed HMAC address digest.

Important tables declared in `src/db/schema.ts`:

- `application_forms`, with unique form history/version labels and JSONB question/settings snapshots.
- `staff_application_settings` and append-only `application_status_events`.
- `application_form_events` for lifecycle/audit history.
- `application_submissions`, with the exact version snapshot, answer map, review metadata, optional staff link and demo flag.
- `staff_application_privacy`, one self-managed history-visibility preference per staff account.
- `public_application_rate_limit_hits`, recording each allowed attempt under an AUTH_SECRET-keyed HMAC address digest; raw client IP addresses are not stored in this table.

No migration has been applied to a live or disposable database in this session. Review the SQL and apply it manually only to the explicitly intended database; do not run seeding or schema push as part of deployment/build.

### API contract

| Method and route | Contract / server enforcement |
|---|---|
| `GET /api/public/applications` | Returns current open/closed state and the selected active published form from PostgreSQL; no hard-coded website copy/form state. |
| `POST /api/public/applications` | Public response submission; validates exact active form/questions, honeypot, email and size; does not accept client-supplied staff identity. CORS is same-origin by default; the separate public website origin must be listed in `PUBLIC_APPLICATION_ORIGINS`. |
| `GET /api/applications` | Requires `view:application_forms`; returns forms/settings/status history, never applicant answers. |
| `POST/PATCH /api/applications` | Requires `view:application_forms` plus the action-specific `create:application_forms`, `edit:application_forms`, `publish:application_forms`, `manage:application_versions`, `restore:application_versions`, or `manage:application_availability` permission. Mutations also require the existing CSRF, session and impersonation checks. Publishing and selecting an active public version are separate operations. |
| `GET/PATCH /api/applications/submissions` | GET requires `view:application_submissions`; PATCH requires both view and `manage:application_submissions`. Applicant PII/answers are returned only after server-side checks, and submissions are blocked during impersonation. Linking a response requires an exact normalized email match. |
| `GET/PUT /api/applications/privacy` | Settings → Account Settings → Privacy reads/updates only the authenticated member's own persistent database preference; no target ID is accepted. The default is private, including for admins. Writes are audited; privacy is unavailable during impersonation. |
| `GET /api/staff/{id}/applications` | Self-access is preserved. Other viewers need directory access and `view:staff_applications`, plus the member's opt-in; `view:staff_applications_bypass` permits an audited bypass. Impersonation is denied. Authorization and consent checks happen before answer snapshots are queried or returned. |

The profile Applications tab distinguishes pending, successful empty/one/many, privacy-denied, permission-denied, and retryable error states. It does not use a client timeout or turn a failed request into an empty history. A demo history read appends its required audit record and commits the mock store; that commit invalidates the shared async cache. `useAsync` previously discarded a still-current request when its cache generation changed, leaving the tab pending. It now suppresses only stale cache writes while allowing the request's success/error state to settle; a behavioral regression test covers the audit/commit path. Production database/network stalls were not reproduced in this sandbox, so no production-stall cause is claimed fixed.

The public submission endpoint allows five attempts per client address in a true rolling hour. A PostgreSQL transaction and advisory lock serialize each address across application instances; per-attempt rows are pruned, and a 429 returns the computed `Retry-After`. The existing generic authentication limiter in `src/server/rate-limit.ts` remains per-process; that is separate from the shared public-application budget and should be replaced with a shared store in a later auth-hardening phase.

The public website is a separate repository and is not changed here. It must consume this API contract instead of maintaining a hard-coded application form/state. Cross-repository integration, deployed CORS configuration and a real-browser submission against production PostgreSQL remain release work.

## Shared overlay and keyboard policy

- Modal, search and portal-rendered popover layers register with `overlay-manager.tsx`. The manager assigns monotonic stacking order, delegates Escape to only the top layer, and handles popover outside dismissal.
- A portalled popover nested in a dialog shares the dialog's Tab boundary so keyboard focus cannot leak to dashboard content behind the dialog. Focusable nodes are de-duplicated and hidden/inert ancestors are excluded.
- Modal retains dialog semantics, initial focus, Escape/backdrop policy, body scroll lock, focus trap and focus restoration. The impersonation frame remains pointer-transparent and below interactive overlays.
- Dashboard shortcut policy should use the shared editable-target detector and blocking-overlay registry; keyboard and browser validation is required before release.

## Document version policy

- Classification is system-generated: **patch** when paragraph-normalized reader-visible body is unchanged; **minor** for other reader-visible content/structure edits; **major** when at least half and at least 250 words are removed from a prior body of 300+ words, or at least half (minimum three) of six or more stable handbook sections are removed. Reordering/additions alone are not major.
- Read time is derived at 200 words/minute, rounded up, minimum one minute.
- Historical restoration promotes the selected historical body into the current document without adding a version/revision row. History is retained, and the restore action is audited.
- Dashboard navigation uses ordinary Next.js links rendered as anchors. The bottom-left link-destination/status display is browser-native chrome: page JavaScript and CSS cannot disable or restyle it, and the portal does not intercept or break anchor behavior to hide it. The retired fake `linkPreview` appearance field is removed from active preferences and ignored when submitted by older clients; it cannot flash or toggle native browser UI on first load, refresh, navigation, hover, or sign-in changes.

## Link destination previews (Settings → Interface)

- The retired `linkPreview` field claimed to toggle browser chrome and could never do so; it stays removed and is still ignored/stripped when submitted by older clients.
- The replacement is explicit about scope: `linkPreviewBehavior` (default `"disabled"`) turns on an **in-portal** hover/keyboard-focus card that names the internal page a link opens. Coarse-pointer devices never receive it, Escape and scrolling dismiss it, and it is implemented with one delegated listener so nothing changes while it is off.
- It cannot and does not change the browser's own status-bar URL, tab previews, hover banners or context menu. Settings copy says this in the same words the code behaves by.

## Validation and remaining release gates

Record actual final command results in the pull request/handoff. Unit tests exercise demo lifecycle, deterministic synthetic form/history snapshots, repeat-submission policy, profile privacy, bypass audit, impersonation, date validation, request invalidation/error/retry behavior, profile presentation states, permission defaults/overrides, application API security contracts, document classification/collaboration and navigation regressions. Typecheck/build do not establish PostgreSQL connectivity or migration correctness.

Before real use, apply/review migrations on a disposable PostgreSQL database, run integration tests against that database, verify trusted reverse-proxy IP headers and CORS from the actual public website, and test the application workflows, modals, dropdowns, keyboard focus, calendar/dashboard shortcuts and impersonation layering in a supported browser. Do not claim the separate public website has been integrated or that production data is verified until those checks pass.

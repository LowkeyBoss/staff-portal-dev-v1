# Phase 4F: Documentation and Knowledge Management — Handoff

Branch `arena/01a0c88b-staff-portal-dev-v1`, base `b7d9eb8`.
Commits: `760c619`, `e57c309`, `f13511a`, `7e8f877`, `ecf591c`, `5e72a33`.
80 files changed, 10,257 insertions, 809 deletions, 34 new files.

> **Two limits that apply to everything below.** There is no real PostgreSQL in
> this environment (no `postgres`, `psql`, `initdb`, or Docker), so all SQL is
> verified against **pg-mem, an emulator**. Production database behaviour is
> **not verified**. Browser automation is unavailable (`playwright install`
> fails), so there are **no visual or interaction claims** anywhere in this
> report. Everything stated as verified was verified by running code.

---

## 1. What was implemented

**Reader (parts 1, 18, 19, 20).** The handbook is now a persistent shell: the
chapter rail and the table of contents stay mounted while only the central
article changes. Unknown slugs show an explicit not-found state. The resource
reader gained the table of contents it was missing, the shared metadata row,
heading anchors, and search over body text.

**Editor (parts 5, 6).** A full formatting toolbar with selection-aware
transforms, undo/redo, keyboard shortcuts, link and table dialogs, code-block
language and callout pickers, and Write/Split/Preview. The preview renders
through the same component as the reader. The Markdown pipeline was rewritten
on remark/rehype with no raw-HTML path.

**Management (parts 3, 7, 8, 9, 10, 11, 23).** Four tools: Handbook Manager,
Resource Manager, Article Manager, Calendar Manager, all on the existing Tools
page under a new Knowledge group.

**Foundation (parts 12, 13, 14, 15, 24, 26, 27).** Seven tables, an idempotent
migration, a server service layer, six API routes, thirteen permissions in the
Global Permissions Manager, audit logging on every mutation, and a re-runnable
content migration.

**Not implemented.** See section 18.

## 2. Architecture decisions

**The persistent shell is a Next.js layout, not an SPA.** `handbook/layout.tsx`
stays mounted across `[slug]` changes by construction. Every chapter keeps a
real server-routable URL that survives a refresh, and server-side authorization
is untouched. Chapter data is fetched once through the existing `useAsync`
module cache under key `handbook:list`, so switching chapters issues zero
network requests. The chapter injects its headings into the shell's stable
right column through React context (`setToc`), so the container never remounts.

**One `documents` table for both systems, discriminated by `type`.** This is
what lets the two systems share versioning, revisions, collaborators,
permissions and audit while keeping their readers deliberately different.
Handbook rows use `sections` (jsonb), resource rows use `content` (text).

**Policy predicates are shared between client and server.**
`canEditDocument`, `canPublishDocument`, `canManageCollaborators` and
`canRestoreVersions` live in `src/lib/documents.ts` and are called by both the
service layer and the UI. The UI calls them to explain *why* a control is
disabled; the server calls them to decide. They cannot drift because there is
one implementation.

**Toolbar transforms are pure functions.** `src/lib/markdown-edit.ts` holds
them with no DOM dependency, which is what made them testable. That decision
immediately caught a real table-generation bug.

## 3. Database and schema changes

`src/db/schema.ts` (7 appended tables) and
`drizzle/0001_phase4f_documentation.sql` (idempotent, 22 statements).

| Table | Purpose |
|---|---|
| `documents` | Both systems. `type`, `slug`, `sections` jsonb vs `content` text, `authorId`, `status`, `hidden`, **`position` int**, `version`, `publishedContent`/`publishedSections` split from the working copy, `hasDraft`, **`archivedAt`** for soft delete |
| `document_revisions` | Immutable snapshots. `kind` = `published` or `restored`, UNIQUE(document_id, version) |
| `document_collaborators` | UNIQUE(document_id, staff_id) |
| `document_bookmarks` | Per user, UNIQUE(staff_id, document_id) |
| `document_relations` | `canonical_source`, `related`, `supersedes`, `superseded_by` |
| `document_slug_aliases` | Old slugs keep resolving after a rename |
| `calendar_events` | Backs the existing calendar |

Ordering is an explicit persisted `position` column, never array order. Ids are
stable UUIDs and section ids are derived from heading text, never positional.

## 4. API routes

All six enforce authorization server-side before doing anything.

| Route | Methods |
|---|---|
| `/api/documents` | GET (reader or manage scope), POST create, PATCH `save`/`publish`/`hide`/`show`/`archive`/`unarchive`, DELETE |
| `/api/documents/revisions` | GET history, GET `?compare=&to=` line diff, POST restore |
| `/api/documents/collaborators` | POST add, DELETE remove |
| `/api/documents/order` | PATCH persisted ordering |
| `/api/documents/bookmarks` | GET, POST toggle |
| `/api/calendar-events` | GET, POST, PATCH `edit`/`archive`/`restore`, DELETE |

`authorId` is never read from the request body. Bookmark identity always comes
from `auth.actor.id`, never the payload. Valid event categories are derived
from `Object.keys(EVENT_TYPE_META)` rather than redefined.

**One change to shared code:** `jsonObject` now takes an explicit byte ceiling.
The global 16 KB guard is unchanged for every pre-existing route; only the
documentation routes opt into 256 KB, because a long chapter legitimately
exceeds 16 KB and was previously rejected before the service limits applied.

## 5. Permissions added

Thirteen keys, all in `src/lib/permissions.ts` and the GPM catalog.

Handbook: `view:handbook_manager`, `manage:handbook`, `publish:handbook`,
`restore:handbook_versions`.
Resources: `view:resource_manager`, `create:resources`, `publish:own_resources`,
`manage:resources`, `restore:resource_versions`.
Articles: `view:article_manager`, `manage:other_authors_articles`.
Calendar: `view:calendar_manager`, `manage:calendar_events`.

Default grants: all staff read the handbook and resources; **Senior Moderator**
gains resource authoring; **Admin** gains handbook management and cross-author
oversight; **Owner** inherits everything. `view:ip_details` and
`manage:permissions` remain owner-only and were not touched.

## 6. Global Permissions Manager changes

Two new catalog groups, `documentation` (11 entries) and `calendar` (2), in
`src/config/permissions.catalog.ts`. Every entry has a human label, a
description over 25 characters, and a `kind`. No second permission system, no
hardcoded rank checks in handlers. The read-only Settings > Permissions page
renders straight from this catalog, so the new permissions appear there with no
change to that page.

## 7. Tools added

Handbook Manager (`manage:handbook` to create), Resource Manager
(`create:resources`), Article Manager (cross-author, read-only by default), and
Calendar Manager. All four use the existing Tools card system with
permission-aware visibility. The Resources page gained a Create resource action
gated on `create:resources`.

The three document tools share one implementation
(`document-manager.tsx` + `document-workbench.tsx`). Article Manager grants
nothing by itself: the server decides what comes back, so a user without
oversight permission simply sees a narrower list.

## 8. Handbook reader and navigation changes

Persistent left rail with search over headings and body, stable right TOC,
neighbour prefetch via `router.prefetch`, `aria-current="page"` on the active
chapter, a mobile chapter picker, localized skeletons rather than a full-page
one, `motion-reduce` on transitions, and an explicit "Chapter not found" state.

## 9. Editor capabilities

Bold, italic, strikethrough, inline code, H2/H3, bulleted and numbered lists,
blockquote, clear formatting, links, tables, dividers, code blocks with a
language picker, callouts with a type picker, undo/redo, and
Ctrl+B/I/E/K/Z/Shift+Z/Y plus Tab to indent. Write, Split and Preview modes.
Live word count and reading time.

Behaviours worth noting: applying a marker to already-marked text removes it;
an empty selection inserts a selected placeholder so the next keystroke
replaces it; a competing block prefix is replaced rather than stacked.

**Not implemented:** image upload, add/remove table row and column controls
after insertion, and mentions. See section 18.

## 10. Versioning and revision architecture

Publishing derives the next semver automatically from the chosen significance
(patch, minor, major); the author never types a number. The next version is
picked against **all historical versions**, not just the current one, so a
number can never collide, and UNIQUE(document_id, version) enforces that in the
database. First publish is `1.0.0`.

Restoring republishes the old content as a **brand new version** marked
`kind: "restored"` with `restoredFromVersion` recorded. History only grows;
nothing is rewritten or deleted. Each entry carries version, timestamp, author,
change summary and status, and can be viewed (clearly marked as historical) or
compared against current with an LCS line diff.

## 11. Collaboration model

Author, collaborator, editor, publisher and manager are kept distinct.

- **Author** owns the document and controls publishing.
- **Collaborator** can edit and save drafts, and **cannot publish**. This is
  enforced in `canPublishDocument` on the server and covered by a test.
- **Manager** (`manage:resources`) can act across authors.
- Handbook editing keys off `manage:handbook`, not authorship, because the
  Admin team maintains it while Carlos remains the author.

Collaborators are always added with role `editor`; the role is fixed server-side
rather than chosen by the client.

## 12. Calendar integration

No second event system. Categories, labels, icons and colours all come from the
existing `EVENT_TYPE_META`, and the API derives its valid set from the same
object. The manager supports create, edit, duplicate, delete, optional start
and end times, all-day, location and description.

Timezone is not hardcoded. The form builds an absolute instant from the
viewer's own zone and stores it as an instant, so the event renders at the
correct local time for everyone.

## 13. Migration and seed strategy

`scripts/seed-documents.mjs` (`npm run seed:documents`, supports `--dry-run`).

Matches on `(type, slug)` and inserts only what is missing, so re-running
changes nothing and **a document someone has since edited is never
overwritten**. Runs in a transaction and refuses to start if the Phase 4F
migration has not been applied, rather than half-seeding.

The 7 duplicate handbook/resource pairs are recorded as `canonical_source`
relations. **Nothing is deleted.** The staff-expectations conflict is attached
as a note on the relation, and the script prints both unresolved contradictions
and states that no policy was rewritten.

## 14. Security model

The server is the boundary. Every route authorizes before acting; authorship
and staff identity always come from the session. Verified by direct HTTP calls:
all six routes return `401` with only `{"code","error"}` and no payload, and
auth is checked *before* the body is read (a 300 KB unauthenticated body still
returns 401, not 413 or 500). Mutations remain blocked while impersonating.
IDOR and draft-leak rejection are covered by the service tests.

UI hiding is treated as explanation, never as security.

## 15. Audit logging

Through the existing `audit()` helper only. Covered actions: create, save
draft, publish, hide, show, archive, unarchive, collaborator added, collaborator
removed, reorder, version restored, slug alias created, and the calendar event
mutations. Verified by querying the `audit_logs` table after each operation in
the service tests. Existing IP privacy behaviour is untouched.

## 16. Tests performed and exact results

Every number below is from a run in this session, not an estimate.

| Suite | Result | What it proves |
|---|---|---|
| `service.test.mts` (real SQL on pg-mem) | **60 / 60** | Versioning, restore-creates-new-version, collaborator-cannot-publish, IDOR rejection, draft-leak prevention, soft delete, slug aliases, persisted ordering, per-user bookmarks, audit rows, input validation |
| `catalog.test.mts` | **71 / 71** | Catalog completeness and descriptions; default grants per rank; owner-only permissions still owner-only |
| `permcheck.mjs` | **40 / 40** | All 13 keys declared and catalogued, no orphans, tier inheritance |
| `render.test.tsx` | **31 / 31** | Every audited renderer defect, plus sanitization |
| `editor.test.tsx` | **30 / 30** | Toolbar transforms, plus round-trips through the real renderer |
| `doccore.mjs` | **24 / 24** | Version maths, slugs, headings, diff, policy predicates |
| `shell.test.mjs` | **21 / 21** | Persistent-shell structure, no silent chapter-1 fallback |
| `seed.test.mjs` | **18 / 18** | Row counts, Carlos authorship, idempotency, edited rows survive a re-run |
| Migration SQL | **22 / 22 statements** | Executes on pg-mem, UNIQUE constraints enforced |
| Repo suite (`npm test`) | **53 pass, 0 fail**, 2 skipped | No regression |
| Unauthenticated API probes | **6 / 6 return 401** | No payload leak, auth before body parse |

**Total: 295 new assertions, 0 failing.**

Three of these caught real bugs that are now fixed: `buildTable` emitted the
wrong cell count for body rows; the seed passed a JS array into a `jsonb`
column (real Postgres would also have rejected it); and the four
`view:*_manager` catalog entries were checked for a `kind` value.

**Not tested behaviourally:** anything requiring a browser (drag and drop,
focus order, screen-reader output, layout shift, mobile rendering), and
anything requiring a real PostgreSQL server (connection pooling, real
transaction isolation, migration against an existing production database).

## 17. Build, typecheck and lint

- `npx tsc --noEmit` — **exit 0**.
- `npm run build` — **succeeds**, all four tool routes present.
- `npx eslint .` — **58 findings, down from 72 at base `b7d9eb8`**.
- **Findings in the 34 new files: 0.** Verified by matching the lint output
  against the list of added files.

The 58 remaining are pre-existing baseline (mostly
`react-hooks/set-state-in-effect` and `react/no-unescaped-entities` in files
this phase did not touch). Three findings introduced during this work were
fixed rather than left.

## 18. Remaining limitations

1. **Production database behaviour is unverified.** pg-mem is an emulator and
   differs from Postgres in real ways. Before trusting this in production:
   apply the migration to a real database, run `npm run seed:documents
   --dry-run`, then run it for real.
2. **No visual or interaction verification.** Drag-and-drop reordering,
   keyboard focus order, screen-reader announcements, reduced motion, layout
   shift and mobile rendering are all written to spec but **unverified**.
   Accessible non-pointer reordering exists as real focusable buttons, so
   keyboard reordering does not depend on drag working.
3. **Editor gaps:** no image or media upload (deliberately omitted rather than
   faked), no add/remove row and column controls once a table exists, no
   mentions.
4. **Article Manager** has no dedicated audit-history view yet; audit records
   are written and visible in the existing Audit Log.
5. **`handbook-view.tsx`** still exists and is now unreferenced. Left in place
   rather than deleted as part of a large change.
6. **The demo path is unchanged.** Mock services still back local development;
   production resolves to the API implementations. This was verified by reading
   the registry, not by running a production build against a database.
7. **Stale/review status** is not implemented as a filter in Article Manager.

## 19. Decisions that need Carlos or the team

1. **The two policy contradictions in section 20 need a human ruling.** Nothing
   will reconcile them automatically.
2. **Should the seven duplicated resources be archived** now that each points
   at its canonical handbook chapter? They are currently live and independently
   editable. The relation records which is canonical, but two editable copies
   of a policy is still a hazard. Archiving is one command per document and was
   deliberately not done automatically.
3. **Should collaborators ever publish?** The model supports a future
   `publish:collaborator` grant. The current default is author-only.
4. **Version significance is chosen by the publisher.** If you would rather it
   be derived from the size of the diff, that is a small change.
5. **Resource categories** are currently the existing four (handbook,
   templates, guides, policies). The "handbook" category on resources is
   arguably redundant now that real handbook documents exist.

## 20. Policy contradictions left unresolved

Both were surfaced, neither was edited. They are printed by the migration
script on every run and recorded in `CONTENT_REVIEW_NOTES`.

1. **staff-expectations, both copies at version 2.6, stating different rules.**
   The handbook chapter lists four ranks including an Administrator row (5
   active days, oversight duties). The resource lists three ranks, omits
   Administrator, and adds 24h/48h responsiveness targets. Same version number,
   different policy. A human must decide which is correct.

2. **The punishment ladder is missing two offenses.** The handbook ladder omits
   "Outing / deadnaming" (immediate ban) and "Advertising / DM ads" (warning,
   3-day mute, ban), both of which the moderation quick reference enforces.
   Either the handbook is incomplete or the quick reference is overreaching.

No policy text was invented, rewritten, or silently reconciled anywhere in this
phase.

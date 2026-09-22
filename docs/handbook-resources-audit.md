# Staff Handbook & Resources — Technical Audit

**Scope:** read-only audit of the Handbook and Resources documentation systems.
**Repo state:** `staff-portal-dev-v1`, branch `arena/01a0c88b-staff-portal-dev-v1`, base commit `b7d9eb8`.
**Nature of this document:** analysis only. No code, content, schema, or data was modified. No commits, no PR.

**Verification legend**

| Tag | Meaning |
|---|---|
| **Implemented** | Read in source and/or empirically confirmed at runtime. |
| **Partial** | Exists but incomplete or only works on one of the two systems. |
| **Demo-only** | Works against mock data; throws or has no backing in production. |
| **Unverified** | Could not be confirmed in this sandbox (no browser automation available). |

Empirical work performed: `npm install`; dev server run on port 3100 (Next 16.3.5, Turbopack); HTTP probes of six documentation routes; programmatic parsing of `src/data/knowledge.ts` via the repo's own TS loader; faithful re-implementation of the `Markdown` block classifier and inline tokenizer to exercise edge cases. Browser automation (Playwright) could not be installed in this sandbox, so all visual, responsive, dark-mode, focus-order, and animation claims are marked **Unverified** or reasoned from source and labelled as such.

---

## 1. Executive Summary

The portal has **two separate documentation systems that look like siblings but share almost nothing except a renderer**. Handbook is a structured, sectioned, single-reader experience. Resources is a flat-content library with categories, tags, sort, and bookmarks. They have different data shapes, different service contracts, different metadata, and different failure behaviour.

The five findings that matter most:

1. **Neither system is production-capable.** `src/db/schema.ts` defines 14 tables and **none** of them cover handbook articles, resources, or bookmarks. There are **zero API routes** under `src/app/api/` for either system. In production, `src/services/index.ts` wires both services to `unavailableService<T>()`, a Proxy whose every method throws *"…is not yet available in production. This workflow is awaiting its Phase 4 persistence integration."* Both systems are **Demo-only** end to end.

2. **All documentation content is a build-time constant.** `HANDBOOK` (12 articles) and `RESOURCES` (24 entries) are hard-coded arrays in `src/data/knowledge.ts`. The mock services read the imported module constants directly rather than mutable store state, so content is immutable **even in the demo**. There is no authoring, editing, publishing, or archiving capability anywhere — and no permission exists that would grant one.

3. **The Carlos author rule is violated by 10 of 12 Handbook articles.** Only `introduction` and `staff-conduct` are authored by Carlos (`PH-0001`). The other ten are attributed to Amai (×4), Sab (×3), Aidyn (×2), and Hydra (×1).

4. **Content is duplicated across the two systems with identical version numbers but different text.** A `handbook` category *inside* Resources mirrors six real Handbook articles, carrying the same `authorId` and the same `version` string while containing 2–4× less content — and in at least one case, **materially different policy**. `staff-expectations` is v2.6 in both stores; the Handbook copy lists four ranks in its activity table, the Resources copy lists three. Two sources of truth claim to be the same version and disagree on policy.

5. **An unknown Handbook slug silently renders Article 1.** `handbook-view.tsx:27` does `articles?.find(a => a.slug === slug) ?? articles?.[0]`. Visiting `/dashboard/handbook/anything-at-all` returns HTTP 200 and displays the Introduction as though it were the requested page, with no 404 and no notice. Resources handles the same case correctly with a proper empty state.

Secondary but consequential: the shared Markdown renderer is a hand-written line parser with real tokenizer defects (nested emphasis shatters, `2 * 3 * 4` italicises, links containing parentheses truncate, `---` renders as literal text); four heading levels collapse to two; Handbook and Resources use **two incompatible anchor-id schemes**; `readTime` is fabricated (the "Staff Handbook" resource claims 25 minutes for 54 words); and five content strings have had emoji or arrow glyphs stripped, leaving grammatically broken sentences shipped to staff.

The **good news**: because there is no write path and no API, the security exposure is currently negligible. Both systems are read-only views over a constant. The work ahead is construction, not remediation of a live vulnerability.

---

## 2. Current Handbook Architecture

**Status: Implemented (as a demo-only read surface).**

### Routes

| Route | File | Lines | Role |
|---|---|---|---|
| `/dashboard/handbook` | `src/app/(portal)/dashboard/handbook/page.tsx` | 12 | Thin wrapper: `RequirePermission permission="view:handbook"` → `<HandbookView />` |
| `/dashboard/handbook/[slug]` | `src/app/(portal)/dashboard/handbook/[slug]/page.tsx` | 14 | Same wrapper; passes `slug` from `useParams()` into `<HandbookView slug={slug} />` |

Both route files are near-empty shells. **The entire Handbook UI lives in one component**, `src/components/domain/handbook-view.tsx` (157 lines), which serves both the index and the article view — the index is simply the article view with `slug` undefined, falling through to article 1.

### Component structure

`HandbookView` renders a three-column grid:

- **Left rail** — numbered article list (`01`, `02`, …), plus a search box filtering over title, description, and section bodies. On small screens the rail is replaced by a `SelectMenu`.
- **Centre** — article header (title, description, metadata row), then `section.heading` + `<Markdown content={section.body} />` per section, then a prev/next footer and a "Chapter N of M" indicator.
- **Right rail (`xl` and up)** — table of contents built from `article.sections`, with an `IntersectionObserver` scroll-spy (`rootMargin: "-90px 0px -70% 0px"`) setting `aria-current`. An inline `xl:hidden` TOC variant exists for narrower viewports.

### Data flow

`HandbookView` calls **`handbookService.list()` only**. A grep for `handbookService.` across the repo returns solely `.list()` — **`HandbookService.getBySlug` is dead code**, defined in the interface and implemented in the mock but never invoked. The component fetches the full 12-article array and resolves the current article client-side.

### Data source

`src/data/knowledge.ts` exports `HANDBOOK: HandbookArticle[]`, built through an `article()` factory helper. Each article carries `id, slug, title, description, authorId, version, updatedAt, sections[]`. Section count is 3 for every article except `emergency-procedures` (4) and `faq` (2).

### Not-found handling — **defect**

```ts
// handbook-view.tsx:27
const current = articles?.find(a => a.slug === slug) ?? articles?.[0];
```

No 404, no redirect, no notice. Confirmed empirically: a deliberately bogus slug returns HTTP 200. (The page is client-rendered, so the 200 alone proves nothing about the rendered DOM — but the source makes the behaviour unambiguous.)

### Absent from Handbook

No back link to the index, no breadcrumbs, no read time, no tags, no categories, no `createdAt`, no draft/published state, no per-section permalinks.

---

## 3. Current Resources Architecture

**Status: Implemented (as a demo-only read surface).**

### Routes

| Route | File | Lines | Role |
|---|---|---|---|
| `/dashboard/resources` | `src/app/(portal)/dashboard/resources/page.tsx` | 112 | Library index — category cards, search, sort, bookmark filter, card grid |
| `/dashboard/resources/[slug]` | `src/app/(portal)/dashboard/resources/[slug]/page.tsx` | 109 | Reader — tags, meta row, `Markdown`, bookmark/copy sidebar, related list |

Unlike Handbook, Resources puts its logic **directly in the route files**. There is no `resources-view.tsx` equivalent to `handbook-view.tsx`. The only extracted component is `ResourceCard` in `src/components/domain/cards.tsx`.

### Index page

- Four category cards (`handbook`, `templates`, `guides`, `policies`) driven by `RESOURCE_CATEGORY_META`, each showing a label, description, and live count.
- Search input, **debounced 200 ms**, matching title + description + tags.
- Sort control: updated / title / readTime.
- Bookmarks-only filter toggle.
- Results as a `ResourceCard` grid.

### Reader page

- Tag chips, metadata row, `<Markdown content={resource.content} />`.
- Sidebar: bookmark toggle (`aria-pressed`), copy-to-clipboard (surfaced for templates), and a **related-resources list filtered by matching category, capped at 4**.
- An "All resources" back link — which Handbook lacks.
- **No table of contents**, despite 20 of 24 resources using `##` headings.

### Not-found handling — **correct**

`resources/[slug]/page.tsx:43` renders a proper `EmptyState`: *"Resource not found — It may have been renamed or archived,"* with a back button. This is the behaviour Handbook should have and does not.

### Data source & bookmarks

`RESOURCES: Resource[]` (24 entries) from the same `knowledge.ts`, via a `resource()` factory. Bookmarks live in in-memory mock store state at `getState().favorites[userId]` — **lost on page reload**, never persisted, no DB table.

---

## 4. Shared Systems

Genuinely shared between the two systems:

| Shared thing | Path | Notes |
|---|---|---|
| **Markdown renderer** | `src/components/ui/markdown.tsx` | The single most-shared asset. One 121-line parser serves both. |
| **Data module** | `src/data/knowledge.ts` | Both arrays, both factories, plus `RESOURCE_CATEGORY_META`, `PUNISHMENT_GUIDELINES`, `MODERATION_PROCEDURES`. |
| **Permission gate component** | `RequirePermission` | Same wrapper, different permission key. |
| **Author resolution** | `src/data/staff.ts` | Both resolve `authorId` → roster member. All IDs resolve correctly. |
| **Global search** | `src/services/mock/search.ts`, `src/components/layout/global-search.tsx` | Indexes both; `handbook` and `resource` are distinct result types with their own labels/icons (`#60a5fa` / `#34d399`), both capped at 5. |
| **Navigation config** | `src/config/navigation.ts` | Lines 43–44 register both; line 89 repeats Resources in a second nav surface. |
| **Date helpers** | `src/data/dates.ts` | `iso(daysOffset)` generates timestamps relative to *now*, so demo data always looks fresh. |
| **UI primitives** | `src/components/ui/` | `Card`, `Badge`, `Avatar`, `Icon`, `SelectMenu`, `EmptyState`, controls. |
| **Production-unavailable stub** | `src/services/unavailable.ts` | Both systems fall into the same throwing Proxy. |

**Not shared, though it looks like it should be:** there is no shared article-layout component, no shared metadata-row component, no shared TOC, and no shared reader chrome. The visual similarity between the two readers is **coincidental duplication**, not reuse — which is precisely why their metadata rows have drifted (see §10).

---

## 5. Differences Between Handbook and Resources

| Dimension | Handbook | Resources | Should they differ? |
|---|---|---|---|
| Content shape | `sections: ContentSection[]` (structured) | `content: string` (one flat markdown blob) | **Yes, arguably** — but the split should be deliberate, not accidental. See below. |
| Entry count | 12 | 24 | Yes |
| UI location | One component, `handbook-view.tsx` | Logic inline in two route files | **No** — Resources should be extracted for parity and testability. |
| Index experience | Numbered linear chapter list | Category cards + grid | **Yes.** A handbook is sequential; a library is browsable. |
| Search | Immediate, over title + description + section bodies | Debounced 200 ms, over title + description + tags (**not content**) | **No.** Resources should search body content too; Handbook should debounce. |
| Sort | None | updated / title / readTime | Yes — a handbook has a canonical order. |
| Categories | None | 4 categories | Yes |
| Tags | None | Exactly 2 per entry | No — Handbook would benefit from tags. |
| Bookmarks | None | Yes (in-memory) | **No** — should be uniform. |
| TOC | Yes, with scroll-spy | **None** | **No.** Resources needs one. |
| Prev/next | Yes | None (related-by-category instead) | **Yes.** Sequential vs associative navigation is correct per system. |
| Back link | **None** | "All resources" | **No** — Handbook needs one. |
| Breadcrumbs | None | None | No — but both should have them. |
| Read time | **Absent** | Present (but fabricated) | **No** — should be uniform and derived. |
| `createdAt` | **Absent** | Present | **No** |
| Not-found | Silently renders article 1 | Proper `EmptyState` | **No.** Handbook is simply wrong. |
| Copy to clipboard | None | Yes (templates) | Yes — templates are meant to be copied. |
| `getBySlug` usage | Defined, **never called** | Used | **No** — dead code. |

**On the structural split:** the `sections[]` vs `content: string` divergence is the root cause of most metadata and navigation asymmetry. Handbook gets a TOC *because* it has sections; Resources can't easily have one *because* it doesn't. A single content model with optional sectioning would collapse most of the differences in this table without erasing the legitimate ones (sequential vs browsable, chapters vs categories).

---

## 6. Existing Content Inventory

### Handbook — 12 articles

| # | Slug | Author | Role | Version | Updated | Sections | Carlos rule |
|---|---|---|---|---|---|---|---|
| 1 | `introduction` | Carlos (PH-0001) | owner | 3.2 | 6d ago | 3 | ✅ |
| 2 | `staff-expectations` | Amai (PH-0002) | admin | 2.6 | 11d | 3 | ❌ |
| 3 | `moderation` | Sab (PH-0004) | admin | 4.1 | 4d | 3 | ❌ |
| 4 | `member-reports` | Sab (PH-0004) | admin | 2.3 | 19d | 3 | ❌ |
| 5 | `punishments` | Sab (PH-0004) | admin | 3.0 | 9d | 3 | ❌ |
| 6 | `escalation` | Aidyn (PH-0006) | senior_mod | 2.1 | 14d | 3 | ❌ |
| 7 | `staff-conduct` | Carlos (PH-0001) | owner | 3.4 | 8d | 3 | ✅ |
| 8 | `promotions` | Amai (PH-0002) | admin | 2.2 | 26d | 3 | ❌ |
| 9 | `demotions` | Amai (PH-0002) | admin | 1.8 | 30d | 3 | ❌ |
| 10 | `leave-and-inactivity` | Hydra (PH-0003) | admin | 2.0 | 22d | 3 | ❌ |
| 11 | `emergency-procedures` | Aidyn (PH-0006) | senior_mod | 3.1 | 3d | 4 | ❌ |
| 12 | `faq` | Amai (PH-0002) | admin | 2.9 | 5d | 2 | ❌ |

**Carlos rule: 10 of 12 violate it.** Offenders by author: Amai ×4 (`staff-expectations`, `promotions`, `demotions`, `faq`), Sab ×3 (`moderation`, `member-reports`, `punishments`), Aidyn ×2 (`escalation`, `emergency-procedures`), Hydra ×1 (`leave-and-inactivity`). Per instruction, no data was changed and no alternative authors were invented.

No Handbook section body is empty or a stub (checked: every section ≥ 80 characters).

### Resources — 24 entries

By category: **templates 8, guides 7, policies 5, handbook 4.**
By author: Amai 6, Sab 5, Carlos 4, Aidyn 4, Hydra 3, Miko 1, Mora 1.
Every entry has exactly **2 tags**. `readTime` spans 1–25 minutes.

| Slug | Category | Author | v | readTime | Words | Implied min @200wpm |
|---|---|---|---|---|---|---|
| `staff-handbook` | handbook | Carlos | 3.2 | **25** | 54 | 0.3 |
| `staff-expectations` | handbook | Amai | 2.6 | 6 | 64 | 0.3 |
| `promotion-guidelines` | handbook | Amai | 2.2 | 5 | 50 | 0.3 |
| `moderation-guidelines` | handbook | Sab | 4.1 | 8 | 44 | 0.2 |
| `warning-template` | templates | — | — | 2 | 86 | 0.4 |
| `ban-template` | templates | — | — | 2 | 62 | 0.3 |
| `report-response` | templates | — | — | 2 | 65 | 0.3 |
| `ticket-response` | templates | — | — | 3 | 83 | 0.4 |
| `promotion-announcement` | templates | — | — | 1 | 34 | 0.2 |
| `demotion-announcement` | templates | — | — | 1 | 44 | 0.2 |
| `evaluation-template` | templates | — | — | 4 | 57 | 0.3 |
| `leave-request` | templates | — | — | 1 | 29 | 0.1 |
| `difficult-members` | guides | — | — | 7 | 74 | 0.4 |
| `staff-conflicts` | guides | — | — | 5 | 58 | 0.3 |
| `raids` | guides | — | — | 6 | 78 | 0.4 |
| `sensitive-reports` | guides | — | — | 8 | 63 | 0.3 |
| `evidence-collection` | guides | — | — | 4 | 50 | 0.3 |
| `escalation-guide` | guides | Aidyn | 2.1 | 3 | 36 | 0.2 |
| `moderation-tooling` | guides | — | — | 6 | 80 | 0.4 |
| `code-of-conduct` | policies | Carlos | 3.4 | 5 | 49 | 0.2 |
| `activity-policy` | policies | — | — | 4 | 48 | 0.2 |
| `inactivity-policy` | policies | Hydra | 2.0 | 3 | 39 | 0.2 |
| `disciplinary-policy` | policies | — | — | 5 | 32 | 0.2 |
| `privacy-guidelines` | policies | — | — | 4 | 55 | 0.3 |

**Every single resource is 1–25× longer in claimed read time than its actual length justifies.** The longest resource is 461 characters (`warning-template`). `staff-handbook` claims a 25-minute read for 355 characters. `readTime` is a hand-typed fiction (§10).

---

## 7. Handbook Content Audit

**Coverage** is genuinely good: onboarding → expectations → moderation → reports → punishments → escalation → conduct → promotions → demotions → leave → emergencies → FAQ. That is a coherent curriculum with no obvious missing chapter.

**Depth is thin.** Articles run 561–1,019 characters of body text across 2–4 sections. `leave-and-inactivity` is 561 characters total. These read as outlines, not operational documentation — a new Junior Moderator could not resolve a real incident from them alone.

**Broken text shipped to staff.** Five confirmed sites where an emoji or arrow glyph has been stripped, leaving text that is grammatically incomplete:

| Location | Text as stored | Problem |
|---|---|---|
| `knowledge.ts:44` — `member-reports` / Triage | *"Claim a report by reacting with so the team knows it is handled."* | **Missing emoji** after "reacting with". Sentence is broken. |
| `knowledge.ts:86` — `faq` / Tools | *"In the Resources library under \*Guides Moderation Tooling\*."* | Missing separator — should read "Guides → Moderation Tooling". |
| `knowledge.ts:133` — `escalation-guide` (Resources) | *"Junior Mod Moderator Senior Moderator Administrator Owner."* | **Entire rank chain has lost its arrows.** Reads as a run-on. |
| `knowledge.ts:159` — `MODERATION_PROCEDURES` / mute | *"Choose a duration from the ladder (1h 7d)."* | Missing en-dash/arrow — should be "1h–7d". |
| `knowledge.ts:165` — `MODERATION_PROCEDURES` / emergency | *"Raid: /lockdown ping Senior + Admin  /massban."* | Missing arrows; note the **double space** where a glyph was removed. |

Character-frequency analysis of `knowledge.ts` confirms the pattern: the file contains 75 em-dashes, 2 en-dashes, and 2 `≤` — but **zero arrows and zero emoji**, despite five sentences whose grammar requires one. This is consistent with a one-off encoding-stripping pass over the source.

**Policy contradiction against the moderation page.** The `punishments` article's ladder table and the `PUNISHMENT_GUIDELINES` constant (rendered on the moderation page) are **not the same policy**:

| Offense | In `punishments` article | In `PUNISHMENT_GUIDELINES` |
|---|---|---|
| Spam / flooding | ✅ same | ✅ same |
| Disrespect / insults | ✅ same | ✅ same |
| NSFW outside allowed channels | ✅ same | ✅ same |
| Slurs / hate speech | ✅ same | ✅ same |
| **Outing / deadnaming** | **absent** | Ban / — / — |
| Doxxing / threats | ✅ same | ✅ same |
| **Advertising / DM ads** | **absent** | Warning / 3d mute / Ban |
| Ban evasion | ✅ same | ✅ same |

Two offenses are enforceable per the moderation page but **do not appear in the handbook chapter that documents the punishment ladder**. A moderator reading the handbook would not know that outing/deadnaming carries an immediate ban.

**Style inconsistency:** en-GB spellings (`behaviour` ×8, `memorise`, `prioritise`) with no en-US counterparts — internally consistent, but worth pinning in a style guide. All 23 apostrophes are straight (`'`), zero curly — fine, but should be a stated convention.

Descriptions: 12/12 end with a period. Consistent. ✅

---

## 8. Resources Content Audit

**The `handbook` category inside Resources should not exist in its current form.** Four entries duplicate real Handbook articles, and two more duplicate them from other categories. In all six cases the resource carries the **identical author and identical version string** as the Handbook article, while containing 2.2–3.7× less text:

| Handbook article | Resource | Version | Author | HB chars | RS chars | Ratio |
|---|---|---|---|---|---|---|
| `introduction` | `staff-handbook` | 3.2 (both) | PH-0001 | 1019 | 355 | 2.9× |
| `moderation` | `moderation-guidelines` | 4.1 (both) | PH-0004 | 937 | 253 | 3.7× |
| `promotions` | `promotion-guidelines` | 2.2 (both) | PH-0002 | 804 | 366 | 2.2× |
| `escalation` | `escalation-guide` | 2.1 (both) | PH-0006 | 677 | 231 | 2.9× |
| `staff-conduct` | `code-of-conduct` | 3.4 (both) | PH-0001 | 669 | 311 | 2.2× |
| `leave-and-inactivity` | `inactivity-policy` | 2.0 (both) | PH-0003 | 561 | 233 | 2.4× |

`staff-expectations` is the worst case: **the same slug exists in both stores** (the only cross-store slug collision), both at v2.6, both by Amai — and **the policy differs**. Handbook lists four ranks in the activity table (Junior Moderator, Moderator, Senior Moderator, **Administrator — 5 active days, Oversight duties**). The resource lists **three**, omitting Administrator entirely, and adds responsiveness SLAs (24h staff pings, 48h tickets) that the Handbook version does not contain. Neither is a subset of the other. Two documents claiming to be "version 2.6 of Staff Expectations" state different rules.

`staff-handbook` (the resource) is a **pure pointer document** — its content is essentially "the real handbook is over there" plus a bulleted list of chapters. It nonetheless carries `readTime: 25`, the highest in the library, for 54 words. It is a navigation stub masquerading as a 25-minute document.

**Templates are the strongest content in either system.** The eight template resources are concrete, copy-ready, and well matched to the copy-to-clipboard affordance. They are the one place where the content and the UI were designed together.

**Guides and policies are thin** — 32–80 words each. `disciplinary-policy` is 32 words and claims a 5-minute read.

Descriptions: 24/24 end with a period. ✅ Tags: exactly 2 on every entry — suspiciously uniform, suggesting they were filled to a quota rather than derived from content.

---

## 9. Formatting System

### What the implementation actually is

**A hand-written, line-based parser in `src/components/ui/markdown.tsx` (121 lines).** It is **not** markdown-it, remark, marked, MDX, or any library. It is not rich text, not HTML, and not JSON blocks. Its own doc comment says: *"Lightweight markdown renderer for trusted, internally-authored content."*

Architecture: `content.split("\n")`, then a `while` loop over lines dispatching on prefix — a **block classifier**. Inline formatting is a second pass, a single regex alternation:

```js
/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|\*[^*]+\*)/g
```

Order matters: `**bold**` is tried before `*italic*`, backtick code before links. There is **no AST, no nesting, and no recursion** — which is the root cause of every defect below. `dangerouslySetInnerHTML` is never used, so raw HTML is inert (a genuine security positive, §13).

### Feature support matrix

Usage counts are from the real content: Handbook = 37 section bodies, Resources = 24 documents.

| Feature | Supported? | Where | How It Renders | Consistent? | Problems | Improvement |
|---|---|---|---|---|---|---|
| **Bold** `**x**` | ✅ Implemented | Both (HB 22, RS 11) | `<strong class="font-semibold text-fg">` | Yes | Fails inside italic; `un**bold**ed` matches mid-word (CommonMark would too, so acceptable) | Adopt a real parser |
| **Italic** `*x*` | ✅ Implemented | Both (HB 7, RS 2) | `<em>` — **no class, inherits muted body colour** | Yes | `_underscore_` unsupported; **`2 * 3 * 4` becomes italic** ("`* 3 *`" tokenizes) | Support `_`; require non-space after opening `*` |
| **Headings** | ⚠️ Partial | RS only (20 docs use `##`); HB uses none | `#`/`##`→`<h2>`, `###`/`####`→`<h3>` | **No** | **4 levels collapse to 2.** `#####`/`######` fall through to paragraph and render as literal `##### text` | Map levels 1:1, h2–h6 |
| **Paragraphs** | ✅ Implemented | Both | `<p class="text-muted">` | Yes | Body text is `text-muted`, de-emphasised vs headings' `text-fg` — reduces contrast | Use `text-fg` for body |
| **Bulleted lists** | ✅ Implemented | Both (HB 9, RS 12) | `<ul>` | Yes | `*` bullets never used in content, though supported | — |
| **Numbered lists** | ✅ Implemented | Both (HB 7, RS 6) | `<ol>` | Yes | Always renumbers from 1; `start` not honoured | — |
| **Tables** | ✅ Implemented | Both (HB 2, RS 2) | `<table>`; header row + separator consumed | Yes | **Alignment row `:---:` is parsed then discarded**; no overflow wrapper → wide tables likely overflow on mobile (**Unverified**); requires leading `\|` | Honour alignment; wrap in `overflow-x-auto` |
| **Blockquotes** `>` | ✅ Implemented | Both (HB 2, RS 3) | `<blockquote>` | Yes | **Consecutive lines joined with `" "`** — multi-paragraph quotes collapse into one run-on | Preserve paragraph breaks |
| **Links** `[t](u)` | ✅ Implemented | **Neither — 0 occurrences in all content** | `<a class="text-accent">` | N/A | **No `target`, no `rel="noopener noreferrer"`, no external-link affordance.** URLs containing `(` truncate: `[x](https://e.com/a(b))` captures `https://e.com/a(b` | Add `rel`/`target`; balance parens |
| **Code blocks** ` ``` ` | ✅ Implemented | RS only (6) | `<pre><code>` in bordered card, `overflow-x-auto` | Yes | **Language tag ignored — no syntax highlighting.** Unterminated fence silently swallows rest of document | Highlight; guard unterminated fences |
| **Inline code** | ✅ Implemented | Both (HB 1, RS 2) | `<code>` accent-coloured | Yes | Cannot contain a backtick | — |
| **Images** | ❌ Not supported | Unused (0) | `![alt](url)` classifies as **paragraph → renders as literal text** | N/A | No image support at all in a documentation system | Add `<img>` with alt + sizing |
| **Videos** | ❌ Not supported | Unused (0) | N/A | N/A | No embed capability | Add if needed |
| **Dividers** `---` | ❌ **Not supported** | Unused (0) | **Classifies as paragraph → renders the literal characters `---`** | N/A | Confirmed by re-implementing the classifier: `---` matches no block rule and falls through | Add `<hr>` |
| **Callouts / admonitions** | ❌ Not supported | Unused | N/A | N/A | No note/warning/danger blocks — a real gap for safety-critical moderation docs | Add `> [!WARNING]` style |
| **Mentions** (`@user`, `#channel`) | ❌ Not supported | `#reports`, `#support` appear as plain text | Plain text | N/A | Discord-style references aren't linked or styled | Add channel/role tokens |
| **Emojis** | ⚠️ Pass-through only | **0 in content** | Would render as text | N/A | **Five sentences are missing the emoji/arrow they were written around** (§7) | Restore glyphs |
| **Line breaks** | ⚠️ Partial | Both | Blank line = block separator; **single newline inside a paragraph is joined with a space** | Yes | No `<br>`; two-space hard break unsupported | Support hard breaks |
| **Nested formatting** | ❌ **Broken** | Both | Single-pass regex, no recursion | **No** | `*it **bo** it*` tokenizes as `["*it *", "*bo*", "* it*"]` — **emphasis shatters into three wrong spans**. `**[text](u)**` renders the link markup as literal bold text | Recursive inline parsing |
| **Nested lists** | ❌ **Not supported** | Unused (0) | Regex `/^\s*[-*]\s+/` matches indented items but **leading whitespace is stripped — all depth flattened to one level** | N/A | Silent data loss: the nesting renders, just wrongly, at depth 1 | Track indent depth |
| **Table alignment** | ❌ Not supported | Unused | `:---:` detected to skip the row, then discarded | N/A | All columns left-aligned | Parse and apply |
| **Table overflow** | ❌ No handling | HB `punishments` is 4 columns | No wrapper element | N/A | Likely horizontal overflow on mobile (**Unverified** — no browser) | `overflow-x-auto` wrapper |
| **Long URLs** | ⚠️ Untested | No links exist | No `break-words` on `<a>` | N/A | Would likely overflow (**Unverified**) | Add `break-all` |
| **Special characters** | ✅ Safe | Both | React escapes everything | Yes | No XSS vector; but no escape mechanism either — you cannot render a literal `**` | Add backslash escapes |
| **Strikethrough** `~~x~~` | ❌ Not supported | Unused | Literal text | N/A | — | Add if wanted |
| **Task lists** `- [ ]` | ❌ Not supported | Unused | Renders as a bullet containing literal `[ ]` | N/A | Would be useful for onboarding checklists | Add checkbox rendering |
| **Footnotes** | ❌ Not supported | Unused | Literal | N/A | — | Low priority |
| **Raw HTML** | ❌ Not supported (**by design**) | Unused | Escaped as text | Yes | Intentional and correct | Keep |

### Live defect exposure

Re-running the trigger patterns against all 61 real documents: **stray ` * ` → 0, literal `---` → 0, `_emphasis_` → 0, unbalanced `**` → 0, links with parens → 0.** All `**` pairs are balanced on a per-line basis outside code fences.

**So: none of the tokenizer defects are currently firing.** They are latent. The content happens to avoid every trap — which is luck, not design, and will not survive the first author who writes "reports rose 2 * 3 * 4 fold" or a nested list.

### Anchor-id collisions

`slugify` is exported and applied to every rendered heading (`id = slugify(text)`). Across the 24 resources, **`#log-entry` is generated by two documents** (`warning-template`, `ban-template`). No duplicates *within* a single document. Since anchors are per-page, this is currently harmless — but it breaks the moment cross-document anchor linking or a combined-page view is introduced.

---

## 10. Metadata System

### Handbook fields

| Field | Classification | Notes |
|---|---|---|
| `id` | Required · Manually entered · Mock-only | Hand-written in `article()` |
| `slug` | Required · Manually entered · Mock-only | URL key; **collides with a Resources slug** (`staff-expectations`) |
| `title` | Required · Manually entered · Mock-only | |
| `description` | Required · Manually entered · Mock-only | 12/12 end with a period |
| `authorId` | Required · Manually entered · Mock-only | All resolve to real roster members; **10/12 violate the Carlos rule** |
| `version` | Required · Manually entered · Mock-only | Free-text `"3.2"`; **not validated, not semver, no history** |
| `updatedAt` | Required · Auto-generated (relative) · Mock-only | `iso(-daysAgo)` — recomputed at module load, so it always looks recent |
| `sections[]` | Required · Manually entered · Mock-only | `{ id, heading, body }`; `id` is positional `"${slug}-${n}"` |
| `createdAt` | **Absent** | Cannot show "created" or compute document age |
| `readTime` | **Absent** | Handbook shows no read time at all |
| `tags` | **Absent** | |
| `category` | **Absent** | |
| `status` | **Absent** | No draft/published/archived |

### Resources fields

| Field | Classification | Notes |
|---|---|---|
| `id` | Required · Manually entered · Mock-only | |
| `slug` | Required · Manually entered · Mock-only | |
| `title` | Required · Manually entered · Mock-only | |
| `category` | Required · Manually entered · Mock-only | One of 4; typed as `ResourceCategory` |
| `description` | Required · Manually entered · Mock-only | 24/24 end with a period |
| `authorId` | Required · Manually entered · Mock-only | No author rule applies |
| `version` | Required · Manually entered · Mock-only | Same free-text weakness; **duplicated from Handbook articles** |
| `readTime` | Required · **Manually entered** · Mock-only | **Should be Derived. It is fiction** — see below |
| `tags[]` | Required · Manually entered · Mock-only | Exactly 2 on all 24 |
| `content` | Required · Manually entered · Mock-only | Flat markdown string |
| `createdAt` | Required · Auto-generated (relative) · Mock-only | `iso()` |
| `updatedAt` | Required · Auto-generated (relative) · Mock-only | `iso()` |
| `status` | **Absent** | |
| `sections` | **Absent** | Blocks a TOC |

**No field in either system is Persisted.** There is no table, no API, no write path. Everything above is Mock-only by definition.

### `readTime` is fabricated

Every resource's declared `readTime` exceeds its word-count-implied duration by 1–25×. `staff-handbook`: 25 minutes for 54 words (~0.3 min at 200 wpm). `disciplinary-policy`: 5 minutes for 32 words. Not one of the 24 values is defensible. This should be **Derived** at render time from word count, not hand-typed — at which point it becomes trivially correct and free for Handbook too.

### `createdAt` / `updatedAt` sanity

Checked: **no resource has `createdAt` after `updatedAt`**, and **none has `createdAt === updatedAt`** — so every resource claims at least one revision, consistent with versions above 1.0. Internally coherent. ✅

But both are generated by `iso(-n)` relative to module-load time, so **the corpus never ages**. Restart the server tomorrow and everything is still "3 days ago." Good for demos, actively misleading as a staleness signal — a document that genuinely hasn't been reviewed in a year will always look fresh.

### Display drift between the two readers

| Slot | Handbook | Resources |
|---|---|---|
| Author | Avatar + "By {name}" | Avatar + "By {name}" ✅ |
| `Clock` icon | "Updated {long date}" | "{n} min read" — **same icon, different meaning** |
| `Tag` icon | "**Version** {v}" | "**v**{v}" — **different format** |
| Extra | Badge "{n} sections" | Plain-text "Updated {date}" |

Because no shared metadata component exists, the two rows were built twice and drifted. `ResourceCard` adds a third variant: avatar + displayName (fallback `"Staff"`), `Clock` + readTime, `v{version}`.

---

## 11. Versioning

**Status: Partial — a version *string* exists; version *control* does not.**

Both systems carry a free-text `version` field rendered in the metadata row. That is the entire feature. There is:

- no version history and no previous revisions;
- no changelog per document;
- no "what changed" summary;
- no diff;
- no author-of-this-revision (only a single static `authorId`);
- no validation of the version string;
- no enforcement that editing content bumps the version (moot — there is no editing).

### Compared against the dashboard's own changelog system

The portal already contains a **fully realised versioning implementation** — and the contrast is instructive, because it shows the team knows how to do this properly:

| Capability | Changelog system | Handbook / Resources |
|---|---|---|
| DB table | ✅ `changelogEntries` (`schema.ts:309`) | ❌ none |
| API routes | ✅ `src/app/api/changelogs/route.ts` | ❌ none |
| Server-side permission checks | ✅ `requirePermission(auth, "manage:changelog")` on every mutating handler (lines 47, 72, 98) | ❌ none |
| Management permission | ✅ `manage:changelog` — *"Create, publish, archive and remove"* | ❌ **no equivalent exists** |
| Lifecycle status | ✅ `status` column: `draft \| published \| archived` | ❌ none |
| Version format validation | ✅ `SEMVER_RE` | ❌ free text |
| Structured change sections | ✅ `sections` jsonb: `added/changed/fixed/removed/security/deprecated` | ❌ none |
| Release timestamp | ✅ `releasedAt` | ❌ none |
| Authorship trail | ✅ `createdBy` + `createdByName` | ❌ single static `authorId` |
| Audit logging | ✅ `audit(...)` | ❌ none |
| Indexed | ✅ `changelog_version_idx` | ❌ n/a |

The changelog uses **three-part semver** (`2.0.0`, `2.1.0`); documentation uses **two-part** (`3.2`, `4.1`) — inconsistent within the same product.

**The most damaging versioning defect is duplication-driven:** six Handbook/Resources pairs share a version number while holding different content (§8). `staff-expectations` v2.6 exists twice with contradictory policy. A version number that doesn't uniquely identify content is worse than no version number, because it invites false confidence.

**Recommendation direction:** documentation versioning should be modelled on `changelogEntries`, not reinvented — same status lifecycle, same semver validation, same audit trail.

---

## 12. Navigation & Information Architecture

### Sidebar

`src/config/navigation.ts:43–44` registers both: Handbook (`BookOpen`, gated on `view:handbook`) and Resources (`Library`, gated on `view:resources`). **Line 89 repeats Resources in a second nav surface** — a duplicate entry worth confirming is intentional.

### Global search

`src/components/layout/global-search.tsx` treats them as distinct result types with their own labels and colours (handbook `#60a5fa`, resources `#34d399`), ordered `staff → handbook → resource → announcement → training → evaluation`. Handbook is indexed on title + description + section headings + bodies; Resources on title + description + tags + content. Both capped at 5. Results deep-link to `/dashboard/handbook/{slug}` and `/dashboard/resources/{slug}`.

Note the asymmetry with in-page search: **global search indexes resource `content`, but the Resources index page search does not** — searching "raid" in the library may miss documents that global search finds.

Empty-state copy: *"Try a staff name, a handbook topic or a template."* ✅ Good, concrete.

### Navigation feature matrix

| Feature | Handbook | Resources |
|---|---|---|
| Index listing | Numbered `01…12` linear list | Category cards + card grid |
| In-page search | ✅ immediate, incl. section bodies | ✅ debounced 200 ms, **excludes content** |
| Mobile nav | `SelectMenu` | Category cards reflow (**Unverified**) |
| Sort | ❌ | ✅ updated / title / readTime |
| Filter | ❌ | ✅ category cards + bookmarks toggle |
| TOC | ✅ + scroll-spy | ❌ **missing** |
| Prev / next | ✅ + "Chapter N of M" | ❌ |
| Related content | ❌ | ✅ same-category, max 4 |
| Back to index | ❌ **missing** | ✅ "All resources" |
| Breadcrumbs | ❌ | ❌ |
| Cross-system link | Hardcoded "Browse resources" button | ❌ no link back to Handbook |
| Anchor permalinks | ❌ | ❌ |

### The two-anchor-scheme problem

Handbook's TOC is built from `section.id`, which is **positional**: `"${slug}-1"`, `"${slug}-2"`. Meanwhile the shared `Markdown` component emits `id = slugify(heading_text)` on every heading it renders. The Handbook therefore has **two unrelated id namespaces on the same page** — the TOC targets `#introduction-2`, while any `##` heading inside a section body gets `#our-values`. Resources uses only the slugify scheme.

Positional ids are also **unstable**: insert a section at position 2 and every deep link below it silently retargets to different content. No redirects, no aliases.

Nothing anywhere offers copy-link or anchor-on-hover.

---

## 13. Permissions & Security

### The full permission surface

Exactly **two** permissions exist across both systems:

| Permission | Tier | Grants |
|---|---|---|
| `view:handbook` | **BASE** | Read all 12 handbook articles |
| `view:resources` | **BASE** | Read all 24 resources |

Because both sit in `BASE`, **every role — including `junior_mod` — can read all documentation.** There is no per-article, per-category, or per-sensitivity gating. `sensitive-reports` and `privacy-guidelines` are as readable as the FAQ.

**There is no `manage:handbook`, `edit:resources`, `publish:*`, or `archive:*` permission.** Confirmed by grep across `src/config/permissions.catalog.ts`. Compare `manage:changelog`, which exists and is enforced. Documentation has no management permission because it has no management capability.

### UI-level enforcement

Both index routes and both detail routes wrap in `RequirePermission`. This is **client-side only** — it controls rendering, not data access.

### Server/API-level enforcement

**None exists, because no API exists.** `find src/app/api -type d` plus grep confirms **zero endpoints** touch handbook or resources. There is no server-side `requirePermission` call for either system anywhere in the codebase.

### UI-hidden-but-API-reachable hunt

Specifically searched for. **Result: no such controls, for a structural reason — there is no API to reach.** Content is compiled into the client bundle as a module constant.

The honest framing:

- ✅ There is **no privilege-escalation path**, because there are no privileged operations.
- ⚠️ But `RequirePermission` is **not a security boundary**. All 12 articles and all 24 resources are in the JavaScript bundle served to any authenticated user. A user whose `view:handbook` was revoked would still have the full text in their downloaded bundle. Since everything is BASE-tier and non-sensitive, impact today is negligible — **but this must not be carried into Phase 4.** The moment documentation moves to a DB with per-document permissions, server-side enforcement is mandatory.
- ⚠️ Bookmarks (`getState().favorites[userId]`) are keyed by user id in a shared in-memory store with no ownership check on the client. In-memory and per-session, so not exploitable now; would be a real IDOR if lifted to an API without an ownership check.

### Positive security findings

- **No `dangerouslySetInnerHTML` anywhere in the renderer.** All content flows through React's escaping. No XSS vector even though the parser processes user-authorable markup.
- Raw HTML in content is inert (rendered as literal text).
- All `authorId` values resolve to real roster members — no dangling references, no injected names.
- Copy-to-clipboard uses the standard async Clipboard API with no injection surface.

### Gaps to close before Phase 4

1. No audit logging of documentation reads or (future) writes — the changelog system has `audit()`; documentation has nothing.
2. No rate limiting (moot without an API).
3. Links render without `rel="noopener noreferrer"` — currently unexploited only because **zero links exist in the content**. This becomes live the day someone adds one.

---

## 14. Demo vs Production

| Component | Classification | Evidence |
|---|---|---|
| Handbook content | **Demo-only** | Hard-coded `HANDBOOK[]` in `knowledge.ts` |
| Resources content | **Demo-only** | Hard-coded `RESOURCES[]` |
| `handbookService` | **Demo-only** | `services/index.ts:42–45` → `unavailableService<T>()` in production |
| `resourceService` | **Demo-only** | Same |
| `moderationService` | **Demo-only** | Same |
| `searchService` | **Demo-only** | Same — global search breaks entirely in production |
| Bookmarks | **Demo-only** | In-memory `getState().favorites[userId]`; **lost on reload** |
| Database tables | **Not implemented** | 14 tables in `schema.ts`, none for documentation |
| API endpoints | **Not implemented** | Zero routes |
| Markdown renderer | **Production-ready** | Pure client component, no backend dependency — the one genuinely shippable piece |
| `RequirePermission` gating | **Partial** | Real, but client-side only; no server counterpart to pair with |
| Navigation entries | **Production-ready** | Static config |
| Permission definitions | **Partial** | `view:*` exist; no management permissions |
| Author resolution | **Demo-only** | Reads the mock staff roster |
| `updatedAt` / `createdAt` | **Demo-only** | `iso()` relative to module load |
| `readTime` | **Demo-only** | Hand-typed and factually wrong |
| Responsive / dark mode / a11y behaviour | **Unverified** | No browser automation available |

### The production failure mode

`src/services/unavailable.ts` returns a Proxy whose every method throws:

> *"… is not yet available in production. This workflow is awaiting its Phase 4 persistence integration."*

So in production today, `/dashboard/handbook` and `/dashboard/resources` do not degrade gracefully — **`handbookService.list()` throws**. Whether that surfaces as the component's error state or an unhandled boundary was **not verified** (the dev server runs the mock path). Worth a deliberate test before any production deploy.

### Mutability trap

Even in demo, the mock services import the module constants `HANDBOOK`/`RESOURCES` **directly**, rather than reading mutable store state the way other mock services do. So even a hypothetical demo-mode editor could not persist a change for the session. Any future authoring work must first move this content into the mock store.

---

## 15. Accessibility

Measured by grep; **all rendered/interactive behaviour is Unverified** (no browser, no axe run, no screen-reader test).

| File | a11y attributes found |
|---|---|
| `handbook-view.tsx` | `aria-label` ×2, `aria-labelledby` ×1, `aria-current` ×1 |
| `resources/page.tsx` | `aria-pressed` ×2, `aria-hidden` ×1 |
| `resources/[slug]/page.tsx` | `aria-pressed` ×1 |
| `markdown.tsx` | **zero** |

### Positives

- `aria-current` on the active TOC item — correct pattern for scroll-spy.
- `aria-pressed` on bookmark and filter toggles — correct for toggle buttons.
- Semantic HTML throughout the renderer: real `<table>`, `<ul>`, `<ol>`, `<blockquote>`, `<pre><code>`, `<h2>`, `<h3>`.
- No `dangerouslySetInnerHTML`, so no injected inaccessible markup.

### Concerns

1. **Heading hierarchy is broken by design.** Four markdown levels collapse to two (`h2`/`h3`). A document using `#`, `##`, `###`, `####` produces `h2, h2, h3, h3` — screen-reader heading navigation cannot distinguish the levels, and the document outline is flattened. **This is the single most significant a11y defect**, and it affects both systems through the shared renderer.
2. **Tables have no `<caption>` and no `scope` on header cells.** Header cells are rendered but not associated with their columns for assistive tech.
3. **Body text is `text-muted`** while headings are `text-fg`. Contrast ratio **Unverified**, but deliberately de-emphasising the primary reading content of a documentation system is the wrong default and risks failing WCAG AA.
4. **`markdown.tsx` has zero a11y attributes** — no `role`, no `aria-*`, no `sr-only`. Code blocks aren't labelled or focusable despite being scrollable regions (keyboard users cannot scroll an `overflow-x-auto` region without focus).
5. **Links have no external-link indication** — no `rel`, no `target`, no icon, no screen-reader-only "opens in new tab". Latent (zero links exist today).
6. **No skip-to-content link** in the documentation layouts.
7. **Table horizontal overflow** has no wrapper, so no keyboard-scrollable region.
8. **Handbook's silent-fallback not-found is an a11y failure too**: no announcement, no status message — a screen-reader user requesting a bad URL is read the Introduction with no indication anything went wrong.
9. Focus management on search/filter/sort interactions: **Unverified**.
10. Reduced motion: **no `motion-reduce:` or `prefers-reduced-motion` handling in any of the four documentation files.** The IntersectionObserver scroll-spy only changes styling (no scrolling animation), so risk is probably low — but any transition on TOC highlight or card hover is unguarded. **Unverified.**

---

## 16. Responsive Design

**All claims Unverified** — reasoned from Tailwind classes only; no browser was available.

Observed from source:

- Handbook uses an `xl:` breakpoint to switch between the three-column layout (with TOC rail) and a stacked layout with an inline `xl:hidden` TOC.
- The Handbook article list collapses to a `SelectMenu` on small screens — a deliberate and good mobile pattern.
- Resources uses a responsive card grid; exact column counts not verified.
- Code blocks carry `overflow-x-auto` ✅.

Likely problems:

1. **Tables have no overflow wrapper.** The `punishments` ladder is 4 columns wide; the `staff-expectations` table is 3. On a narrow viewport these will either overflow the container or force-compress. This is the highest-confidence responsive defect. (`overflow-x-auto` is applied to `<pre>` but **not** to `<table>`.)
2. **Long URLs** would overflow — no `break-words`/`break-all` on `<a>`. Latent (no links exist).
3. **Resources has no mobile navigation equivalent** to Handbook's `SelectMenu`; category cards simply reflow.
4. The Resources category tile applies **`text-2xl` to a span containing a 4×4 icon** — a size class that cannot affect the icon, suggesting a leftover from an emoji-based design. Harmless but indicates unreviewed layout code.
5. Zero-count categories render an en-dash `–` rather than `0`.

---

## 17. Visual Design

**Largely Unverified** (no rendering). From source:

**Coherent:**
- Consistent design-token usage: `text-fg`, `text-muted`, `bg-surface-2`, `bg-surface-3`, `border-border`, `text-accent`. Both systems draw from the same palette, so dark/light theming should work uniformly (**Unverified**).
- Category colours are defined once in `RESOURCE_CATEGORY_META` (`#a78bfa` handbook, `#60a5fa` templates, `#34d399` guides, `#fbbf24` policies) and reused in global search.
- Typographic rhythm in the renderer is deliberate: `mt-8 mb-3` for h2, `mt-6 mb-2` for h3, `first:mt-0` to avoid a leading gap.
- Code blocks are styled as bordered cards — visually distinct.

**Problems:**
1. **Body copy is `text-muted`.** In a documentation product the body *is* the content; rendering it in the de-emphasised token inverts the intended hierarchy.
2. **`<em>` gets no class**, so italic text inherits muted colour while `<strong>` explicitly gets `text-fg` — emphasis is visually *weaker* than surrounding bold text, and inconsistent between the two emphasis types.
3. **Two visual languages for the same metadata** (§10): `Version 3.2` vs `v3.2`, and the `Clock` icon meaning "updated" in one system and "read time" in the other. The same icon must not mean two things in one product.
4. **Four heading levels render as two visual weights** — authors cannot express depth.
5. No visual treatment for callouts/warnings, so safety-critical guidance (raids, crisis disclosures, doxxing) renders identically to routine prose.
6. `text-2xl` on an icon-bearing span (§16).

---

## 18. AI-Looking Text / Copy Audit

Method: character-frequency analysis plus targeted pattern matching over all 61 documents. **Legitimate hyphenated compounds were explicitly excluded** — `real-world`, `read-only`, `server-side`, `client-side`, `user-facing`, `copy-ready`, `one-line`, `take-over`, `check-in`, `self-harm` are all correct English and are **not** flagged.

### Findings

1. **Em-dash density — the strongest signal. 75 em-dashes (U+2014) in `knowledge.ts`, 61 of them inside article/resource bodies.** Against a corpus of roughly 1,400 words of body text, that is an em-dash roughly every 23 words. Eight documents carry three or more:

   | Document | Em-dashes |
   |---|---|
   | HB `moderation` / section 2 | 5 |
   | HB `punishments` / section 1 | 5 |
   | HB `introduction` / section 3 | 4 |
   | HB `promotions` / section 2 | 3 |
   | HB `leave-and-inactivity` / section 3 | 3 |
   | RS `promotion-guidelines` | 3 |
   | RS `evaluation-template` | 3 |
   | RS `inactivity-policy` | 3 |

   Examples: *"Timeout / mute — 1h, 12h, 24h, 3d, 7d"*, *"Allowed for severe harm — hate speech…"*, *"**Moderator** — Academy complete…"*, *"**Day 7** — friendly check-in DM…"*. The recurring construction is **bolded label + em-dash + explanation**, repeated across documents by different nominal authors. Real multi-author documentation does not converge on one punctuation habit this tightly.

2. **Structural uniformity.** Every one of the 24 resource descriptions ends with a period; all 12 handbook descriptions do too. **Every resource has exactly 2 tags** — not 1, not 3, across 24 entries. Handbook articles have exactly 3 sections each, with only two exceptions. This regularity is machine-like.

3. **Generic category descriptions.** *"Core policies every staff member must know."* / *"Copy-ready messages for common staff actions."* / *"Practical walkthroughs for tricky situations."* / *"Formal rules governing the staff team."* — four descriptions with identical rhythm (adjective + noun + qualifying clause), none conveying information a reader couldn't infer from the category name.

4. **Duplicated phrasing across "different" authors.** The six duplicated Handbook/Resources pairs (§8) share vocabulary and sentence structure despite being attributed to five different staff members. Aidyn's `escalation-guide` and Aidyn's `escalation` article share phrasing — expected — but Carlos's, Amai's, and Sab's documents share the same **voice**, which is not.

5. **Robotic metadata wording.** *"It may have been renamed or archived."* is capable-sounding boilerplate for a system that has **no archive feature and no rename capability** — the copy describes functionality that does not exist. Similarly *"Chapter N of M"* is mechanical where "Next: Staff Conduct" would be human.

6. **Missing-glyph artefacts (§7).** Five sentences whose emoji/arrows were stripped. *"reacting with so the team knows"* is a sentence no human author would ship. These are strong evidence of machine-generated content run through a sanitiser.

7. **Pointer-document padding.** `staff-handbook` exists only to say "the real handbook is elsewhere," yet carries a full metadata complement including a 25-minute read time — content generated to fill a category slot.

### Not flagged

- **Zero standalone `-` separator lines** and **zero ` - ` spaced hyphens** in any body text. ✅
- All hyphens found are legitimate in-word compounds.
- En-GB spelling is internally consistent (`behaviour` ×8) — a style choice, not an AI tell.
- Straight apostrophes throughout (23, zero curly) — consistent.

### Verdict

**The content reads as AI-generated.** The strongest evidence is not any single phrase but the *statistical* profile: uniform em-dash-led explanatory clauses, exactly-2-tags on all 24 entries, identical description punctuation, one voice across seven nominal authors, and five sentences with stripped glyphs. The content should be rewritten by the actual staff team — in their own voice, with real examples, real channel names, and real incidents.

---

## 19. Content Quality Audit

Beyond §7/§8/§18:

1. **Depth is insufficient for the stated purpose.** Handbook articles are 561–1,019 characters; resources are 181–461. `disciplinary-policy` is 32 words. A staff handbook that a Junior Moderator is expected to act from cannot be 250 words per topic. These are outlines.

2. **No examples anywhere.** Not one worked example, screenshot, sample transcript, or annotated case. For moderation training — where judgement is the skill — this is the largest content gap. The templates are the only concrete artefacts.

3. **Zero links in 61 documents.** No cross-references between related articles, no links from Handbook to the corresponding resource, no external references to Discord ToS or platform guidelines. The renderer supports links; the content uses none. Every reference is prose ("see the Resources library under Guides…") rather than a clickable link — and one of those prose references is itself broken (§7).

4. **Policy contradictions between sources.** §7: `punishments` omits two offenses present in `PUNISHMENT_GUIDELINES`. §8: `staff-expectations` differs between Handbook and Resources at the same version number. A staff member consulting two portal surfaces gets two answers.

5. **No ownership or review metadata.** No "last reviewed", no review cadence, no owner distinct from author. Combined with relative-date generation (§10) that makes everything look fresh, there is no way to identify stale documentation.

6. **Terminology drift.** "Junior Mod" vs "Junior Moderator" appear in different documents. Rank names should be canonical.

7. **Empty-state copy over-promises** (§18 item 5): "renamed or archived" describes non-existent features.

8. **No glossary**, despite portal-specific terms (Good Standing, Academy, Moderator Training, active day) used without definition.

9. **`faq` has only 2 sections** and covers only two questions — the thinnest article in a category that should be the broadest.

---

## 20. Technical Flaws

| # | Flaw | Severity | Location | Evidence |
|---|---|---|---|---|
| T1 | No persistence layer for either system | **Critical** | `src/db/schema.ts` | 14 tables, none for documentation |
| T2 | No API endpoints | **Critical** | `src/app/api/` | Zero routes found |
| T3 | Both services throw in production | **Critical** | `services/index.ts:42–45` | `unavailableService<T>()` Proxy |
| T4 | Handbook unknown slug renders article 1 | **High** | `handbook-view.tsx:27` | `?? articles?.[0]`; bogus slug → HTTP 200 |
| T5 | `HandbookService.getBySlug` is dead code | Medium | `services/mock/knowledge.ts` | grep: only `.list()` ever called |
| T6 | Nested emphasis shatters | **High** | `markdown.tsx:7` | `*it **bo** it*` → `["*it *","*bo*","* it*"]` |
| T7 | Four heading levels collapse to two | **High** | `markdown.tsx:59` | `level <= 2 ? h2 : h3`; h5/h6 → literal text |
| T8 | `---` renders as literal text | Medium | `markdown.tsx` | No `<hr>` branch; falls to paragraph |
| T9 | Nested lists flattened | Medium | `markdown.tsx` | Indent stripped, depth discarded |
| T10 | Table alignment parsed then discarded | Low | `markdown.tsx` | `:---:` consumed, never applied |
| T11 | No table overflow wrapper | Medium | `markdown.tsx` | `overflow-x-auto` on `<pre>` only |
| T12 | Links lack `rel`/`target` | Medium (latent) | `markdown.tsx:19` | `<a href>` only |
| T13 | Links with `(` in URL truncate | Low (latent) | `markdown.tsx:7` | `[x](…/a(b))` → `…/a(b` |
| T14 | `2 * 3 * 4` italicises | Low (latent) | `markdown.tsx:7` | tokenizes `"* 3 *"` |
| T15 | Unterminated code fence swallows document | Medium | `markdown.tsx:41–50` | `while` runs to EOF, no guard |
| T16 | Blockquote lines joined with `" "` | Medium | `markdown.tsx` | Multi-paragraph quotes collapse |
| T17 | Two incompatible anchor schemes | **High** | `handbook-view.tsx` + `markdown.tsx:27` | positional `${slug}-${n}` vs `slugify(text)` |
| T18 | Positional section ids are unstable | Medium | `knowledge.ts` | Inserting a section retargets deep links |
| T19 | Cross-document anchor collision | Low | 2 resources | `#log-entry` in `warning-template` + `ban-template` |
| T20 | Slug collision across stores | Medium | `knowledge.ts` | `staff-expectations` in both arrays |
| T21 | Mock services read constants, not store | Medium | `services/mock/knowledge.ts` | Blocks any future demo-mode editing |
| T22 | Bookmarks lost on reload | Medium | in-memory `favorites` | No persistence |
| T23 | Resources logic not extracted into a component | Low | both route files | Handbook has `handbook-view.tsx`; Resources doesn't |
| T24 | Resources index search excludes `content` | Medium | `resources/page.tsx` | Global search indexes it; page search doesn't |
| T25 | Duplicate nav entry for Resources | Low | `navigation.ts:89` | Second registration |
| T26 | No syntax highlighting | Low | `markdown.tsx` | Language tag ignored |
| T27 | Relative dates never age | Medium | `dates.ts` `iso()` | Recomputed at module load |
| T28 | No loading skeleton verified for Resources | **Unverified** | — | Handbook has loading/error/empty states; Resources not confirmed |

---

## 21. UX Flaws

| # | Flaw | Severity | Notes |
|---|---|---|---|
| U1 | Bad Handbook URL silently shows the wrong article | **Critical** | User believes they're reading the requested page. Worst possible failure mode for reference documentation. |
| U2 | Resources has no TOC | **High** | 20 of 24 use `##` headings; no way to scan or jump. |
| U3 | Handbook has no back link to the index | Medium | Resources has "All resources"; Handbook offers no return path. |
| U4 | No breadcrumbs in either system | Medium | No positional context. |
| U5 | No anchor permalinks / copy-link | Medium | Cannot share a link to a specific rule — a core documentation need. |
| U6 | Handbook shows no read time | Low | Resources does; inconsistent expectation-setting. |
| U7 | Read times are wrong by 1–25× | Medium | 25 minutes for 54 words destroys trust in all metadata. |
| U8 | Same `Clock` icon means two different things | Medium | "Updated" in Handbook, "read time" in Resources. |
| U9 | `Version 3.2` vs `v3.2` | Low | Same field, two formats. |
| U10 | Bookmarks vanish on reload | **High** | Feature appears to work, then silently loses data — worse than not offering it. |
| U11 | Duplicate content with same version, different policy | **High** | Users can't tell which is authoritative. |
| U12 | Library search misses body content | Medium | Searching "raid" may return nothing while global search finds it. |
| U13 | Resources search debounced, Handbook not | Low | Different responsiveness for the same gesture. |
| U14 | No cross-links between the systems | Medium | Handbook has a hardcoded "Browse resources" button; Resources offers no route back. |
| U15 | Category filtering only via cards | Low | No chips or multi-select; can't combine categories. |
| U16 | Zero-count category renders `–` not `0` | Low | Ambiguous. |
| U17 | Empty state cites non-existent features | Low | "renamed or archived". |
| U18 | No print/export | Low | Staff may want offline reference. |
| U19 | No "last reviewed" indicator | Medium | Cannot judge trustworthiness; worsened by never-ageing dates. |
| U20 | Broken sentences in shipped content | **High** | "reacting with so the team knows" (§7). |
| U21 | No search-result highlighting | Low | Matches not indicated in results. |
| U22 | No recently-viewed / continue-reading | Low | Handbook is linear but doesn't remember position. |
| U23 | Production error state unverified | **Unverified** | Services throw; user-facing result unknown. |

---

## 22. Data Model Flaws

```ts
HandbookArticle { id, slug, title, description, authorId, version, updatedAt, sections: ContentSection[] }
ContentSection  { id, heading, body }
Resource        { id, slug, title, category, description, authorId, version, readTime, tags[], content, createdAt, updatedAt }
```

| # | Flaw | Severity |
|---|---|---|
| D1 | **Two incompatible content models** — `sections[]` vs flat `content: string`. Root cause of the TOC gap, the metadata drift, and the inability to share reader components. | **Critical** |
| D2 | **No `status` field in either model.** No draft/published/archived — despite `changelogEntries` having exactly this (`status: draft \| published \| archived`). | **High** |
| D3 | **Handbook has no `createdAt`.** Cannot compute document age or sort by creation. | Medium |
| D4 | **Handbook has no `readTime`.** | Medium |
| D5 | **Handbook has no `tags` or `category`.** No cross-cutting discovery. | Medium |
| D6 | **`readTime` is stored, not derived** — and every stored value is wrong. | **High** |
| D7 | **`version` is unvalidated free text**, two-part, while the changelog uses validated three-part semver via `SEMVER_RE`. | Medium |
| D8 | **No version history.** A single mutable string with no revisions, no diffs, no per-revision author. | **High** |
| D9 | **Single `authorId`** — no contributors, no reviewer, no owner, no `lastReviewedBy`. | Medium |
| D10 | **No relations between documents.** "Related" is computed by category equality; no explicit links, no prerequisites, no supersedes/superseded-by — which is exactly what the six duplicate pairs need. | **High** |
| D11 | **Positional `ContentSection.id`** (`${slug}-${n}`) — not stable under reordering. | Medium |
| D12 | **Slugs are not globally unique** — `staff-expectations` in both stores. Blocks any unified documents table. | **High** |
| D13 | **No ordering field.** Handbook order is array order — implicit and fragile. | Medium |
| D14 | **`tags` is `string[]` with no vocabulary**, no normalisation, no typo protection. | Low |
| D15 | **`category` is Resources-only** and closed to 4 values; no sub-categories. | Low |
| D16 | **No view/engagement data**, no acknowledgement tracking — notable for a *staff* handbook where "has this person read the conduct policy?" is a real compliance question. | Medium |
| D17 | **No locale field** despite the portal having i18n. | Medium |
| D18 | **No attachments/media field.** | Low |
| D19 | **Timestamps are ISO strings, not `Date`/`timestamptz`.** The changelog table uses `timestamp({ withTimezone: true })`. | Low |
| D20 | **No soft delete / no `deletedAt`.** | Low |

---

## 23. Security Concerns

Ordered by real risk. **Today's overall exposure is low** because the systems are read-only views over a compiled constant with no write path.

| # | Concern | Current risk | Phase-4 risk |
|---|---|---|---|
| S1 | `RequirePermission` is client-side only; no server enforcement exists for either system | **Low** (no API, all content BASE-tier) | **Critical** — must be paired with server-side `requirePermission` before any DB-backed documentation ships |
| S2 | All content ships in the client bundle | **Low** (non-sensitive, BASE-tier) | **High** if per-document or sensitivity-based permissions are introduced |
| S3 | Links rendered without `rel="noopener noreferrer"` | **Low** (zero links exist) | **Medium** — live the day a link is authored, especially with external URLs |
| S4 | Bookmarks keyed by `userId` in a shared store with no ownership check | **Low** (in-memory, per-session) | **Medium** — IDOR if lifted to an API without an ownership check |
| S5 | No audit logging for documentation access or changes | **Low** | **Medium** — `changelogEntries` has `audit()`; documentation must match, especially for policy documents |
| S6 | No rate limiting | N/A | **Medium** once an API exists |
| S7 | No sensitivity tiering — `sensitive-reports`, `privacy-guidelines`, `evidence-collection` are BASE-readable by `junior_mod` | **Medium** — a policy question worth an explicit decision now | **Medium** |
| S8 | No CSRF consideration | N/A | **Medium** once mutations exist |
| S9 | Markdown parser has no input-length or nesting bounds | **Low** (trusted content) | **Medium** if authoring is opened up — unterminated fence already swallows a document (T15) |

**Confirmed non-issues** (verified, worth recording so they aren't re-litigated):

- ✅ **No XSS.** `dangerouslySetInnerHTML` appears nowhere in the renderer; all content passes through React escaping. Raw HTML in content renders inert as literal text.
- ✅ **No injection via author IDs.** All `authorId` values resolve to real roster members; no dangling or fabricated references.
- ✅ **No privilege escalation path.** No mutating operation exists to escalate into.
- ✅ **No UI-hidden-but-API-reachable controls.** Specifically hunted; none found, because no API exists.

---

## 24. Inconsistencies

**Between Handbook and Resources**

1. Not-found: silent article-1 fallback vs proper `EmptyState`.
2. Content model: `sections[]` vs flat `content`.
3. Code organisation: extracted component vs inline route logic.
4. TOC: present with scroll-spy vs absent.
5. Back link: absent vs present.
6. Read time: absent vs present-but-wrong.
7. `createdAt`: absent vs present.
8. Tags: absent vs exactly 2.
9. Bookmarks: absent vs present.
10. Search: immediate + body-inclusive vs debounced + body-excluding.
11. Version display: `Version 3.2` vs `v3.2`.
12. `Clock` icon: "updated" vs "read time".
13. Anchor scheme: positional vs slugified.
14. `getBySlug`: dead vs used.
15. Cross-link: Handbook → Resources button exists; no reverse.

**Within the documentation content**

16. `staff-expectations` v2.6 exists twice with **different policy** (4 ranks vs 3).
17. Six Handbook/Resources pairs share version + author with 2.2–3.7× content difference.
18. `punishments` article omits two offenses present in `PUNISHMENT_GUIDELINES`.
19. "Junior Mod" vs "Junior Moderator".
20. Five sentences missing stripped emoji/arrow glyphs.
21. Resource `readTime` values bear no relation to length.

**Against the wider dashboard**

22. Two-part versions (`3.2`) vs the changelog's validated three-part semver (`2.1.0`).
23. Changelog has DB + API + `requirePermission` + audit + status lifecycle; documentation has none.
24. `manage:changelog` exists; no `manage:handbook` or `manage:resources`.
25. Other mock services read mutable store state; documentation services read module constants.
26. Resources registered twice in navigation (`navigation.ts:43–44` and `:89`).

**Within the renderer**

27. `<strong>` gets `text-fg`; `<em>` gets no class → emphasis weaker than bold.
28. `overflow-x-auto` on `<pre>` but not `<table>`.
29. `slugify` exported and applied, but the Handbook TOC ignores it.
30. Table alignment parsed then discarded.

---

## 25. Recommended Improvements

Grouped by theme; sequencing is in §27. **These are recommendations, not existing functionality.**

### A. Correctness (content is currently wrong or misleading)

- A1. Fix the Handbook not-found fallback — render an `EmptyState` matching the Resources pattern.
- A2. Restore the five stripped glyphs (§7). Re-read the whole corpus for other encoding damage.
- A3. Reconcile `punishments` with `PUNISHMENT_GUIDELINES` — add "Outing / deadnaming" and "Advertising / DM ads", or establish one as the single source.
- A4. Resolve the `staff-expectations` v2.6 contradiction; decide which activity table is policy.
- A5. Derive `readTime` from word count at render time; delete the stored field.
- A6. Reassign Handbook authorship to satisfy the Carlos rule (10 articles) — **a data decision for the user, not an audit action.**
- A7. Canonicalise rank terminology.

### B. De-duplication

- B1. Decide the role of the `handbook` category inside Resources. Recommended: replace the six duplicates with pointer entries that link to the canonical Handbook article, or remove the category.
- B2. Make slugs globally unique across both stores.
- B3. Add explicit document relations (`relatedTo`, `supersedes`, `canonicalSource`) instead of category-equality inference.

### C. Renderer

- C1. **Replace the hand-written parser with a real markdown pipeline** (remark/rehype or markdown-it) — resolves T6–T16 together. Keep the sanitiser posture: no raw HTML.
- C2. If keeping the parser: recursive inline parsing (T6); map h1–h6 1:1 (T7); add `<hr>` (T8); indent-aware lists (T9); apply alignment (T10); wrap tables in `overflow-x-auto` (T11); add `rel`/`target` (T12); guard unterminated fences (T15); preserve blockquote paragraphs (T16).
- C3. Add callout/admonition blocks — safety-critical guidance should not look like prose.
- C4. Move body text from `text-muted` to `text-fg`; give `<em>` explicit styling.
- C5. Add syntax highlighting.
- C6. Add image support with alt text.

### D. Navigation & IA

- D1. Add a TOC to Resources (requires sectioning, §E1).
- D2. Unify anchors on `slugify`; drop positional ids; add redirects for old ids.
- D3. Add anchor permalinks with copy-link on hover.
- D4. Add breadcrumbs to both.
- D5. Add a back link to the Handbook reader.
- D6. Bidirectional cross-links between the systems.
- D7. Include body content in the Resources index search; debounce Handbook search.
- D8. Highlight search matches.
- D9. Remove the duplicate nav registration (confirm intent first).

### E. Data model

- E1. **Converge on one content model.** Recommended: a single `documents` concept with `type: handbook | resource`, optional `sections[]`, and a `category`/`chapterOrder` discriminator. Preserves the legitimate UX differences (sequential vs browsable) while eliminating D1, D3–D5, and the component duplication.
- E2. Add `status: draft | published | archived`, mirroring `changelogEntries`.
- E3. Add `createdAt` to Handbook; add `tags`/`category` to Handbook.
- E4. Validate `version` with the existing `SEMVER_RE`; move to three-part semver.
- E5. Add a revisions table: version, author, timestamp, change summary, content snapshot.
- E6. Add `lastReviewedAt` / `lastReviewedBy` / `reviewCadence`.
- E7. Add an explicit `order` field.
- E8. Add `locale`.
- E9. Make relative-date generation demo-only; use real timestamps in production.

### F. Persistence & API

- F1. Add `handbook_articles` (or unified `documents`) and `resources` tables, plus `document_bookmarks`, modelled on `changelogEntries`.
- F2. Add REST routes under `src/app/api/`, following `src/app/api/changelogs/route.ts`.
- F3. Enforce `requirePermission` **server-side** on every handler.
- F4. Add `audit()` calls on all mutations.
- F5. Persist bookmarks with an ownership check.
- F6. Move mock services to read mutable store state (T21) so demo-mode editing becomes possible.
- F7. Verify and fix production behaviour when services throw.

### G. Permissions

- G1. Add `manage:handbook` and `manage:resources` (create/edit/publish/archive), mirroring `manage:changelog`, registered in the **existing Global Permissions Manager** — not a second system.
- G2. Decide whether sensitive guides warrant a tier above BASE.
- G3. Never rely on UI hiding — server must reject and omit.

### H. Accessibility

- H1. Fix heading hierarchy (same fix as C2/T7) — **highest-value a11y change**.
- H2. Add `<caption>` and `scope` to tables.
- H3. Verify body-text contrast; move off `text-muted`.
- H4. Make scrollable code blocks keyboard-focusable and labelled.
- H5. Add external-link affordance.
- H6. Add skip-to-content.
- H7. Announce not-found states to assistive tech.
- H8. Add `prefers-reduced-motion` handling to any transitions.
- H9. Run axe + screen-reader testing (**could not be done in this sandbox**).

### I. Content

- I1. Rewrite in the team's own voice (§18) — reduce em-dash-led constructions, vary structure, drop the exactly-2-tags uniformity.
- I2. Expand depth substantially; add worked examples and real scenarios.
- I3. Add real cross-reference links (currently zero).
- I4. Add a glossary.
- I5. Expand the FAQ well beyond two questions.
- I6. Rewrite generic category descriptions.
- I7. Fix empty-state copy that cites non-existent features.
- I8. Document the en-GB spelling convention in a style guide.

---

## 26. Potential Future Documentation Architecture

**Exploratory only. This is not an implementation plan, not a commitment, and nothing here exists today.**

### Option 1 — Unify into one documents system

A single `documents` table with `type: 'handbook' | 'resource'`, optional `sections[]`, shared metadata, shared reader component, and type-specific navigation chrome (chapter nav for handbook, category browse for resources).

*Attractions:* eliminates D1, the metadata drift, the duplicate content, and the component duplication in one move; one renderer, one permission model, one API.
*Costs:* a genuinely large refactor; risks flattening the legitimate distinction between sequential and browsable material; the type discriminator may accumulate conditionals until it's two systems again wearing one table.

### Option 2 — Keep two systems, share aggressively

Keep the models distinct but extract shared `DocumentReader`, `DocumentMeta`, `DocumentTOC`, and `DocumentSearch` components, and share one persistence pattern.

*Attractions:* incremental, lower risk, preserves the intentional UX differences, fixes the drift that actually hurts (metadata, anchors, not-found).
*Costs:* two models to maintain; duplication can recur without discipline.

### Option 3 — Handbook as a curated view over Resources

One content store; the Handbook becomes an ordered, curated reading path across documents.

*Attractions:* structurally eliminates the duplicate-content problem — the Handbook would *be* the canonical documents, in order.
*Costs:* the largest conceptual change; a handbook chapter and a standalone resource genuinely have different editorial requirements; ordering/curation becomes its own feature.

### Cross-cutting ideas worth considering under any option

- **Follow the changelog pattern.** `changelogEntries` already demonstrates the right shape: status lifecycle, semver validation, audit, server-side permission checks, indexing. Documentation should copy it rather than invent something new.
- **Revisions as first-class rows**, enabling real version history, diffs, and rollback.
- **Acknowledgement tracking** — "has this staff member read the conduct policy?" is a genuine compliance need for a *staff* handbook and there is currently no way to answer it.
- **Review cadence with staleness surfacing** — real timestamps plus `lastReviewedAt`, so out-of-date documents are visible rather than perpetually "3 days ago".
- **Authoring UI** gated behind `manage:*` permissions with server enforcement, draft preview, and audit.
- **i18n**, given the portal already has i18n infrastructure.
- **Full-text search** (Postgres `tsvector`) replacing client-side filtering once content is in a database.

### Explicit non-recommendations

- Do **not** build a second permission system — extend the Global Permissions Manager.
- Do **not** add raw HTML or `dangerouslySetInnerHTML` to the renderer; the current no-HTML posture is a genuine security asset.
- Do **not** treat the two systems as identical by default. Sequential-chapters vs browsable-library is a real and worth-keeping distinction; the metadata, anchor, not-found, and renderer inconsistencies are not.

---

## 27. Priority Matrix

Ranked by **implementation urgency only**. Per instruction, this does **not** rank Handbook against Resources; items affecting both are marked *(Both)*.

### P0 — Blocks production

| Item | Ref | Why |
|---|---|---|
| Persistence layer (tables) | F1, T1 | *(Both)* Nothing can ship without it |
| API endpoints | F2, T2 | *(Both)* No read/write path |
| Server-side permission enforcement | F3, G1, S1 | *(Both)* Client-only gating is not a boundary |
| Resolve production service throw | F7, T3 | *(Both)* Routes currently break in production |
| Management permissions | G1 | *(Both)* No way to authorise authoring |

### P1 — Correctness; fix before or alongside P0

| Item | Ref | Why |
|---|---|---|
| Handbook not-found fallback | A1, T4, U1 | Shows the wrong article as if it were right |
| Restore stripped glyphs | A2, U20 | Broken sentences shipped to staff |
| Reconcile punishment ladders | A3 | Two offenses undocumented in the handbook |
| Resolve `staff-expectations` v2.6 conflict | A4, U11 | Same version, contradictory policy |
| Derive `readTime` | A5, D6, U7 | Every value is wrong |
| Carlos author rule (10 articles) | A6 | Explicit requirement; **user decision** |
| Heading hierarchy h1–h6 | C2, T7, H1 | *(Both)* Largest a11y defect |
| Nested emphasis | C1/C2, T6 | *(Both)* Silent corruption |
| Persist bookmarks | F5, T22, U10 | Feature silently loses data |

### P2 — Significant quality and UX

| Item | Ref |
|---|---|
| De-duplicate Handbook/Resources content | B1, D10 |
| Globally unique slugs | B2, D12, T20 |
| Unify anchor schemes | D2, T17, T18 |
| TOC for Resources | D1, U2 |
| `status` lifecycle field | E2, D2 |
| Version history / revisions | E5, D8 |
| Semver validation | E4, D7 |
| Table overflow wrapper | C2, T11 |
| Blockquote paragraph preservation | C2, T16 |
| `---` divider support | C2, T8 |
| Guard unterminated fences | C2, T15 |
| Link `rel`/`target` | C2, T12, S3 |
| Body text off `text-muted` | C4, H3 |
| Resources search includes content | D7, T24, U12 |
| Back link + breadcrumbs | D4, D5, U3, U4 |
| Table `caption`/`scope` | H2 |
| Audit logging | F4, S5 |
| Content depth + examples | I2 |
| Content voice rewrite | I1 |

### P3 — Polish and consistency

| Item | Ref |
|---|---|
| Unify metadata display (icons, version format) | U8, U9 |
| Anchor permalinks / copy-link | D3, U5 |
| Nested lists | C2, T9 |
| Table alignment | C2, T10 |
| Syntax highlighting | C5, T26 |
| Callout blocks | C3 |
| Image support | C6 |
| Extract Resources into a component | T23 |
| Mock services read store state | F6, T21 |
| Remove duplicate nav entry | D9, T25 |
| Remove dead `getBySlug` | T5 |
| `lastReviewedAt` | E6, U19 |
| Glossary, FAQ expansion, cross-links | I3, I4, I5 |
| Reduced-motion handling | H8 |
| Search highlighting | U21 |
| `text-2xl` on icon span | §16 |
| Zero-count `–` → `0` | U16 |
| Empty-state copy | I7, U17 |

### P4 — Future exploration (§26)

Unified architecture decision; acknowledgement tracking; i18n; Postgres full-text search; authoring UI; print/export.

---

## 28. What I Learned About the Documentation System

**They are two systems, not one.** The visual resemblance between the Handbook reader and the Resources reader is duplication, not reuse. They share exactly one meaningful asset — `markdown.tsx` — plus the data file they happen to live in. Everything else (content model, service contract, metadata, navigation, failure behaviour, code organisation) is independent, and has drifted accordingly. Anyone who assumes a fix in one applies to the other will be wrong.

**The renderer is the real centre of gravity.** One 121-line hand-written parser determines what can be expressed in *all* documentation. Its limits are the system's limits: no images, no dividers, no callouts, no nested lists, and four heading levels collapsed into two. Every content author is silently constrained by it. It is also the only piece that is genuinely production-ready.

**The defects are latent, not active — and that's fragile.** The tokenizer breaks on nested emphasis, on `2 * 3 * 4`, on parenthesised URLs, and on `---`. Not one of these fires in the current corpus. The content avoids every trap by coincidence. The first author who writes a nested list or a link to a Wikipedia URL with parentheses will produce visibly broken output with no warning.

**The portal already knows how to build this properly.** `changelogEntries` has a table, API routes, `requirePermission` on every mutating handler, `SEMVER_RE` validation, a draft/published/archived lifecycle, `createdBy`, audit logging, and an index. The documentation system has none of it. This is not a team that doesn't know the pattern — it is a subsystem that hasn't been built yet. The Phase 4 work should copy the changelog, not design something new.

**Duplication without a relation model is the deepest structural flaw.** Six Handbook articles are mirrored inside Resources with the same author and the same version string but 2.2–3.7× less content — and in the `staff-expectations` case, genuinely different policy at the identical version number. There is no `canonicalSource`, no `supersedes`, no link between the pair. Two files must be hand-edited in lockstep forever, and the data model provides no way to express that they are related at all. This is the flaw most likely to cause a real operational error — a moderator acting on the wrong version of a rule.

**Version numbers here are decoration.** A `version` field with no history, no diffs, no validation, no revision authorship, and no enforcement that content changes bump it is a label, not version control. Because the same label is currently attached to differing content, it is worse than absent: it manufactures confidence that isn't warranted.

**Metadata drifted precisely where no component was shared.** Handbook and Resources both render an author, a version, and a date. Because each was built separately, the same `Clock` icon means "updated" in one and "read time" in the other, and the same field renders as `Version 3.2` and `v3.2`. This is a direct, traceable consequence of not extracting a shared metadata component — a small, concrete argument for the shared-components approach in §26.

**The content is machine-generated and shows it.** Not from any single phrase, but from the statistics: an em-dash every ~23 words in a bolded-label-plus-dash construction, exactly two tags on all 24 resources, all 36 descriptions ending in a period, one voice across seven nominal authors, and five sentences with their emoji and arrows stripped out — leaving text like *"Claim a report by reacting with so the team knows"* in the live handbook. The scaffolding is reasonable; the prose needs the actual staff team to write it.

**Security is fine today for a structural reason, and that reason is temporary.** There is no API, no write path, and no privileged operation — so there is nothing to escalate into, and the client-side-only `RequirePermission` gating costs nothing right now. The moment documentation gains a database and an endpoint, that same gating becomes a critical gap. The absence of vulnerabilities today reflects the absence of functionality, not the presence of defence.

**What's genuinely good:** the chapter coverage is a coherent curriculum with no missing topic; the templates are concrete, well-written, and well-matched to the copy-to-clipboard affordance; the Handbook's TOC with `IntersectionObserver` scroll-spy and `aria-current` is a properly-built component; the `SelectMenu` mobile collapse is a thoughtful pattern; design tokens are used consistently enough that theming should work uniformly; and the renderer's refusal to touch `dangerouslySetInnerHTML` is a deliberate, correct security decision worth preserving through any rewrite.

---

## Appendix — Audit Method & Limitations

**Performed:** full source reads of all 8 documentation files; grep/`sed` inspection of types, services, schema, permissions, navigation, global search, and the changelog subsystem for comparison; programmatic parsing of `src/data/knowledge.ts` through the repo's own TS loader to extract inventories, field parity, content lengths, and heading-anchor collisions; faithful re-implementation of the `Markdown` block classifier and inline tokenizer to exercise ~30 edge cases; character-frequency and pattern analysis for the copy audit; `npm install` and a dev server on port 3100; HTTP probes of six routes.

**Limitations:**

- **No browser automation.** Playwright could not be installed (apt font-package failures; direct download failed). All visual, responsive, dark-mode, focus-order, contrast, and animation findings are **Unverified** or reasoned from source and labelled as such.
- **HTTP status is uninformative here.** Every documentation route is client-rendered and returns 200 regardless of slug validity; the not-found finding rests on source reading, which is unambiguous.
- **`tests/helpers/load-ts.mjs` cannot load `.tsx`** (its CommonJS transpile does not strip JSX). `slugify` and the parser logic were therefore re-implemented from the source rather than imported — faithful to the original, but a re-implementation.
- **Production behaviour not exercised.** The dev server runs the mock path; the production throw path was read in source, not triggered.

**Not modified:** no source file, no content, no schema, no data. No commits, no branches, no PR. One scratch file was written outside the repo at `/tmp/probe.mjs` (and siblings) and is not part of the workspace.

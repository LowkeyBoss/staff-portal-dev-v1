# Interface translations

The portal has a centralized dictionary in `src/lib/i18n.ts`. English is the
source of truth: every key exists in English, and any missing translation in
another locale falls back to English at runtime. Nothing is machine translated
and nothing is presented as an official translation when it is community level.

## What is translated today

| Locale | Label | Coverage of the current dictionary | Notes |
| ------ | ----- | ---------------------------------- | ----- |
| en | English | 100% (source) | Default for everyone. |
| es | Español | ~60% of current keys | Full navigation, settings labels, common actions. |
| tl | Filipino | ~55% of current keys | Full navigation, settings labels, common actions. |
| fr | Français | ~55% of current keys | Full navigation, settings labels, common actions. |
| de | Deutsch | ~55% of current keys | Full navigation, settings labels, common actions. |
| ja | 日本語 | ~55% of current keys | Full navigation, settings labels, common actions. |

Coverage percentages are measured against the keys that exist in the
dictionary today, not against every string in the product. The Settings
language card shows the same numbers.

Translation currently covers:

- Primary navigation labels (sidebar, mobile nav, top navigation rail).
- Top bar controls and their accessibility labels (menu, search, theme,
  notifications, account menu, sign out).
- Settings section labels and the language, effects and navigation position
  cards, including their hints.
- Common actions (save, cancel, retry, search, loading) and shared notices.

## What is not translated yet

- Page level headings and long descriptions beyond the settings cards
  (dashboard, directory, management, mentorship, standing, teams and others
  still render English strings directly).
- Form field labels on individual feature pages.
- Error messages produced by server routes (they are policy text and are kept
  in English so citations in the audit log stay precise).
- Accessibility labels inside feature components (only top bar ones are keyed
  so far).

Widening coverage means adding keys to `src/lib/i18n.ts` and replacing the
literal strings with `useT()` lookups, one area at a time. The system is
extensible: adding a locale means adding one dictionary object and one entry
in `SUPPORTED_LANGUAGES`; a missing key never breaks a page because of the
English fallback.

## Author content is never translated

Bios, warnings, notes, announcements, handbook articles, resources and
changelog entries are written by members in their own words. The translation
system only touches interface chrome. Author content renders exactly as
written, and no interface claims such content has been translated.

## Dates and times

`formatDateTime` in `src/lib/i18n.ts` uses the browser `Intl` tables for the
selected locale (`fil-PH` for Filipino), with an English fallback for
environments whose `Intl` data is incomplete. It avoids hydration mismatches
because it is only used from client components after mount.

## How the language is chosen

1. Default is English.
2. The signed-in member's saved preference loads from `/api/settings`
   (persisted per account, so it follows the member across devices).
3. Choosing a language in Settings applies it immediately and persists it.
4. `<html lang>` is updated after mount to match, which keeps server rendered
   markup stable (no hydration mismatch).

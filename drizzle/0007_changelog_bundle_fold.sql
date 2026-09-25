-- One changelog entry = one complete dashboard update (a bundle of semantic
-- sections). Migration 0005 recorded the seven implementation changes as seven
-- individual category rows; fold them into a single bundle entry so the
-- timeline shows only complete updates. The bundle keeps the ORIGINAL earliest
-- recorded_at/created_at from those rows — no timestamp is invented.
-- Idempotent: runs only while the individual impl-* rows still exist.
INSERT INTO "changelog_entries" (
  "id", "version", "title", "summary", "status", "sections", "category",
  "recorded_at", "build", "source", "created_by", "created_by_name",
  "created_at", "updated_at"
)
SELECT
  'impl-folded-bundle', '',
  'Staff Records, Staff History and shared dialog systems',
  'Implementation pass adding restricted Staff Records, the Staff History Manager, shared premium dialogs, refreshed application dialogs, restored toast progress, single-prompt session renewal and the continuous development log.',
  'published',
  jsonb_build_array(
    jsonb_build_object('category', 'added', 'items', jsonb_build_array(
      'Private Staff Records manager. Restricted internal warnings, concerns and administrative actions can be created, edited, resolved, archived and deleted with server-enforced permissions, rank ceilings and audit trails.',
      'Staff History Manager. Authorized staff can manage dated profile milestones, search/filter events and preview the exact profile timeline, always newest by actual event date.'
    )),
    jsonb_build_object('category', 'fixed', 'items', jsonb_build_array(
      'Toast progress restored. Shared notifications show a green remaining-time bar synchronized with dismissal, including hover and keyboard focus pause and reduced-motion handling.',
      'Single session renewal warning. Extend Session now renews the server-authoritative session token and resets the countdown without a follow-up popup or toast; failures stay in the warning dialog.'
    )),
    jsonb_build_object('category', 'improved', 'items', jsonb_build_array(
      'Shared premium modal system. Dashboard dialogs share responsive surfaces, animated backdrops, accessible close controls, focus trapping, keyboard navigation, reduced-motion behavior and managed overlay stacking.',
      'Staff Application dialogs refreshed. Application previews, details, historical views, draft editing, version restore and confirmations use the shared premium modal presentation without changing their data.'
    )),
    jsonb_build_object('category', 'changed', 'items', jsonb_build_array(
      'Continuous chronological changelog. Changelog entries now record authoritative date and time, category, source and optional build metadata. The newest changes lead; older releases remain undated where their dates are unknown.'
    ))
  ),
  NULL,
  (SELECT min("recorded_at") FROM "changelog_entries" WHERE "id" IN ('impl-toast-progress','impl-session-renewal','impl-staff-records','impl-staff-history','impl-modal-system','impl-app-modals','impl-development-log')),
  NULL,
  'Implementation migration 0005',
  NULL,
  NULL,
  (SELECT min("created_at") FROM "changelog_entries" WHERE "id" IN ('impl-toast-progress','impl-session-renewal','impl-staff-records','impl-staff-history','impl-modal-system','impl-app-modals','impl-development-log')),
  now()
WHERE EXISTS (
  SELECT 1 FROM "changelog_entries"
  WHERE "id" IN ('impl-toast-progress','impl-session-renewal','impl-staff-records','impl-staff-history','impl-modal-system','impl-app-modals','impl-development-log')
);
--> statement-breakpoint
DELETE FROM "changelog_entries"
WHERE "id" IN ('impl-toast-progress','impl-session-renewal','impl-staff-records','impl-staff-history','impl-modal-system','impl-app-modals','impl-development-log');

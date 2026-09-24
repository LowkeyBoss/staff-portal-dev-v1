import type { ChangelogEntry } from "@/lib/types";
import type { DevelopmentLogEntry } from "@/lib/development-log";

/** Historical context retained verbatim. No original event timestamp is known. */
const V2_INITIAL: ChangelogEntry = {
  id: "builtin-v2-0-0",
  version: "2.0.0",
  title: "Dashboard Launched",
  summary: "The Pride Haven staff portal moves to its new V2 dashboard, built around a persistent shell, the centralized permissions manager and a refreshed design system.",
  sections: [
    { category: "added", items: [
      "New V2 dashboard for the Pride Haven staff team, with a refreshed, persistent shell.",
      "Built-in versioning guide on this page.",
    ] },
    { category: "changed", items: [
      "V2 replaces the original dashboard, which was created in February 2026 and remained active until June 2026. Precise per-release changes from that period are unknown and are intentionally not listed.",
    ] },
  ],
  status: "published",
  releasedAt: null,
  createdBy: null,
  createdAt: "",
  updatedAt: "",
};

/**
 * Improvement pass shipped on top of the V2 launch. Only user-facing changes
 * that are actually complete are listed; implementation and security internals
 * deliberately stay out of the public changelog.
 */
const V2_1: ChangelogEntry = {
  id: "builtin-v2-1-0",
  version: "2.1.0",
  title: "Profile Media, Time Zones & Session Administration",
  summary: "An improvement pass across account media, the time zone picker, image rendering, the sidebar and the Tools area.",
  sections: [
    { category: "added", items: [
      "Profile picture and banner can now be edited by clicking the image itself — hover or focus either one to open a single editor that handles uploads, image URLs, live preview and removal.",
      "Images can be dragged straight onto your profile picture or banner to start editing.",
      "Tools › Sessions & Tokens is now an administrative session manager: review the active sessions of every account you're permitted to administer, see device, sign-in time, last activity, expiry and token status, revoke an individual session or every session on an account, and rotate an account's token version.",
    ] },
    { category: "changed", items: [
      "The time zone selector now lists friendly place names with the current local time in each zone, following your 12 or 24-hour preference, and disambiguates places that share a name.",
      "The time zone list's Filter box is now a Search box that actually searches place names, regions and countries.",
      "Images across the portal — avatars, banners, team art, content images and dashboard backgrounds — now render through a shared system that keeps each image's proportions correct for the shape it's displayed in, with no stretching or unexpected cropping.",
      "The sidebar header and every sidebar icon now share one alignment grid, so the logo, navigation, collapse control and footer controls line up in both the expanded and collapsed states.",
    ] },
    { category: "removed", items: [
      "The separate Change, Use URL and Remove buttons under Account › Profile — every one of those actions now lives in the image editor you get by clicking the picture or banner.",
    ] },
    { category: "fixed", items: [
      "Actions that were visible without the matching permission — creating suggestions and requests, and data exports — are now shown only to members who hold the relevant permission.",
    ] },
  ],
  status: "published",
  releasedAt: null,
  createdBy: null,
  createdAt: "",
  updatedAt: "",
};


export const BUILT_IN_LOG: DevelopmentLogEntry[] = [V2_1, V2_INITIAL].map((entry) => ({
  id: entry.id, title: entry.title, description: entry.summary,
  category: null, recordedAt: null, precision: null, status: "published",
  version: entry.version, build: null, author: null, source: "Built-in historical context",
  legacySections: entry.sections, createdAt: null, updatedAt: null,
}));

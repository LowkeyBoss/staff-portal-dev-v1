import type { RequestStatus, RequestType, StaffRequest, Suggestion, SuggestionStatus } from "@/lib/types";
import type { IconName } from "@/config/icons";
import { iso } from "./dates";

/** Mirrors the backend request types (leave/resource/access/general). */
export const REQUEST_TYPE_META: Record<RequestType, { label: string; icon: IconName; hex: string; description: string }> = {
  leave: { label: "Leave", icon: "requestLeave", hex: "#38bdf8", description: "Time away from staff duties." },
  resource: { label: "Resource", icon: "requestOther", hex: "#a78bfa", description: "Ask for a tool, channel or asset." },
  access: { label: "Access", icon: "requestTechnical", hex: "#818cf8", description: "Request access to something." },
  general: { label: "General", icon: "requestOther", hex: "#94a3b8", description: "Anything else." },
};

export const REQUEST_STATUS_META: Record<RequestStatus, { label: string; icon: IconName; hex: string }> = {
  open: { label: "Open", icon: "statusPending", hex: "#a1a1aa" },
  in_review: { label: "In Review", icon: "statusUnderReview", hex: "#60a5fa" },
  approved: { label: "Approved", icon: "statusApproved", hex: "#34d399" },
  denied: { label: "Denied", icon: "statusDenied", hex: "#f87171" },
  cancelled: { label: "Cancelled", icon: "statusResolved", hex: "#a78bfa" },
};

/** Mirrors the backend suggestion statuses (open/planned/implemented/declined). */
export const SUGGESTION_STATUS_META: Record<SuggestionStatus, { label: string; icon: IconName; hex: string }> = {
  open: { label: "Open", icon: "suggestionConsidering", hex: "#a1a1aa" },
  planned: { label: "Planned", icon: "suggestionDevelopment", hex: "#fbbf24" },
  implemented: { label: "Implemented", icon: "suggestionImplemented", hex: "#e879f9" },
  declined: { label: "Declined", icon: "suggestionDeclined", hex: "#f87171" },
};

const req = (id: string, staffId: string, type: RequestType, title: string, description: string, status: RequestStatus, daysAgo: number, extra: Partial<StaffRequest> = {}): StaffRequest => ({
  id, staffId, type, title, description, status, reviewerId: null, reviewerNote: null, createdAt: iso(-daysAgo, 10), updatedAt: iso(-daysAgo + 1, 10), ...extra,
});

export const REQUESTS_SEED: StaffRequest[] = [
  req("RQ-301", "PH-0019", "general", "Move to weekend coverage", "My classes changed — I can cover Saturday and Sunday evenings instead of weekday afternoons starting next week.", "open", 5),
  req("RQ-302", "PH-0009", "general", "Consideration for Senior Moderator", "I've completed Moderator Training modules 1–2 and would love to be considered in the next cycle. Happy to take on mentoring.", "in_review", 3, { reviewerId: "PH-0002" }),
  req("RQ-303", "PH-0007", "leave", "Exam leave", "University exams over the next three weeks. I can still be pinged for genuine emergencies.", "approved", 2, { reviewerId: "PH-0003", reviewerNote: "Approved — good luck with exams! Standing frozen until you're back." }),
  req("RQ-304", "PH-0011", "resource", "Report bot not tagging me", "The report bot stopped tagging me when I claim reports with  — others see the claim but I don't get the thread ping.", "approved", 6, { reviewerId: "PH-0003", reviewerNote: "Role permission on the reports thread was missing. Fixed." }),
  req("RQ-306", "PH-0010", "general", "Event staffing rota", "Instead of ad-hoc sign-ups, a rotating event staffing schedule would spread the load more evenly.", "approved", 12, { reviewerId: "PH-0003", reviewerNote: "Love it. Moving this to the suggestions board for implementation." }),
  req("RQ-307", "PH-0001", "general", "Portal feedback thread", "Opening a thread for staff to share feedback on the new portal during the demo period.", "approved", 9, { reviewerId: "PH-0002", reviewerNote: "Thread created in #staff-lounge." }),
  req("RQ-308", "PH-0015", "leave", "Short break — family trip", "Away for 6 days for a family trip. No internet access.", "denied", 15, { reviewerId: "PH-0003", reviewerNote: "Not denied as such — you don't need a formal leave for under 7 days! Just post in #staff-away. Closing this one." }),
  req("RQ-309", "PH-0015", "general", "Overnight coverage swap", "Can I swap my Tuesday overnight with Egg's Thursday evening slot?", "open", 1),
];

const sug = (id: string, title: string, description: string, authorId: string, status: SuggestionStatus, daysAgo: number, voteCount: number, votedByMe = false): Suggestion => ({
  id, title, description, authorId, status, statusNote: null, votes: voteCount, votedByMe, createdAt: iso(-daysAgo, 11), updatedAt: iso(-daysAgo, 11),
});

export const SUGGESTIONS_SEED: Suggestion[] = [
  sug("SG-401", "Shift hand-off notes channel", "A dedicated #hand-off channel where the outgoing shift posts a 3-line summary: open situations, watched members, anything pending. Would save so much re-reading.", "PH-0011", "open", 1, 5),
  sug("SG-402", "Rotating event staffing schedule", "Replace ad-hoc sign-ups with a rotating rota so the same three people don't cover every event.", "PH-0010", "planned", 12, 6),
  sug("SG-403", "Mentor shadowing week", "New junior moderators spend their first week shadowing a mentor's report handling in a private thread before touching the queue.", "PH-0005", "planned", 20, 5),
  sug("SG-404", "Standing score explanation on profile", "Show a short 'why' next to the standing score — the main factors from the last evaluation — so people don't have to open the full evaluation.", "PH-0009", "open", 4, 2),
  sug("SG-405", "Monthly staff appreciation post", "A monthly post in #staff-announcements calling out three people for specific great work. Cheap, motivating.", "PH-0003", "implemented", 60, 7),
  sug("SG-406", "Auto-close stale tickets after 7 days", "Tickets with no member reply for 7 days get an automatic closing message and archive.", "PH-0008", "planned", 25, 4),
  sug("SG-407", "Allow junior mods to issue 3-day mutes", "Would reduce the escalation burden for repeat spam cases.", "PH-0019", "declined", 30, 1),
  sug("SG-408", "Quarterly anonymous staff survey", "A short anonymous survey each quarter about workload, morale and leadership. Results shared with everyone.", "PH-0006", "open", 2, 3),
];

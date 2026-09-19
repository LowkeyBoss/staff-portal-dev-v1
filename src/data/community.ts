import type { RequestStatus, RequestType, StaffRequest, Suggestion, SuggestionStatus } from "@/lib/types";
import type { IconName } from "@/config/icons";
import { iso } from "./dates";

export const REQUEST_TYPE_META: Record<RequestType, { label: string; icon: IconName; hex: string; description: string }> = {
  leave: { label: "Leave Request", icon: "requestLeave", hex: "#38bdf8", description: "Time away from staff duties." },
  schedule: { label: "Schedule Request", icon: "requestSchedule", hex: "#818cf8", description: "Change your shift or coverage hours." },
  promotion: { label: "Promotion Request", icon: "requestPromotion", hex: "#34d399", description: "Ask to be considered for the next rank." },
  concern: { label: "Concern / Report", icon: "requestConcern", hex: "#f87171", description: "Raise a concern about a member or staff situation." },
  suggestion: { label: "Suggestion", icon: "requestSuggestion", hex: "#fbbf24", description: "Propose an improvement to staff processes." },
  technical: { label: "Technical Issue", icon: "requestTechnical", hex: "#a78bfa", description: "Bots, permissions or portal problems." },
  other: { label: "Other", icon: "requestOther", hex: "#94a3b8", description: "Anything else." },
};

export const REQUEST_STATUS_META: Record<RequestStatus, { label: string; icon: IconName; hex: string }> = {
  pending: { label: "Pending", icon: "statusPending", hex: "#a1a1aa" },
  under_review: { label: "Under Review", icon: "statusUnderReview", hex: "#60a5fa" },
  approved: { label: "Approved", icon: "statusApproved", hex: "#34d399" },
  denied: { label: "Denied", icon: "statusDenied", hex: "#f87171" },
  resolved: { label: "Resolved", icon: "statusResolved", hex: "#a78bfa" },
};

export const SUGGESTION_STATUS_META: Record<SuggestionStatus, { label: string; icon: IconName; hex: string }> = {
  considering: { label: "Considering", icon: "suggestionConsidering", hex: "#a1a1aa" },
  under_review: { label: "Under Review", icon: "suggestionReview", hex: "#60a5fa" },
  in_development: { label: "In Development", icon: "suggestionDevelopment", hex: "#fbbf24" },
  approved: { label: "Approved", icon: "suggestionApproved", hex: "#34d399" },
  implemented: { label: "Implemented", icon: "suggestionImplemented", hex: "#e879f9" },
  declined: { label: "Declined", icon: "suggestionDeclined", hex: "#f87171" },
};

const req = (id: string, staffId: string, type: RequestType, title: string, description: string, status: RequestStatus, daysAgo: number, extra: Partial<StaffRequest> = {}): StaffRequest => ({
  id, staffId, type, title, description, status, startDate: null, endDate: null, reviewerId: null, reviewerNote: null, createdAt: iso(-daysAgo, 10), updatedAt: iso(-daysAgo + 1, 10), ...extra,
});

export const REQUESTS_SEED: StaffRequest[] = [
  req("RQ-301", "PH-0016", "schedule", "Move to weekend coverage", "My classes changed — I can cover Saturday and Sunday evenings instead of weekday afternoons starting next week.", "pending", 5),
  req("RQ-302", "PH-0009", "promotion", "Consideration for Senior Moderator", "I've completed Moderator Training modules 1–2 and would love to be considered in the next cycle. Happy to take on mentoring.", "under_review", 3, { reviewerId: "PH-0002" }),
  req("RQ-303", "PH-0007", "leave", "Exam leave", "University exams over the next three weeks. I can still be pinged for genuine emergencies.", "approved", 2, { reviewerId: "PH-0003", reviewerNote: "Approved — good luck with exams! Standing frozen until you're back.", startDate: iso(-2), endDate: iso(19) }),
  req("RQ-304", "PH-0011", "technical", "Report bot not tagging me", "The report bot stopped tagging me when I claim reports with  — others see the claim but I don't get the thread ping.", "resolved", 6, { reviewerId: "PH-0003", reviewerNote: "Role permission on the reports thread was missing. Fixed." }),
  req("RQ-305", "PH-0013", "concern", "Feeling overwhelmed by improvement plan", "I want to meet the plan but 15 report actions per week feels hard alongside design work. Could we discuss a phased target?", "under_review", 4, { reviewerId: "PH-0004" }),
  req("RQ-306", "PH-0010", "suggestion", "Event staffing rota", "Instead of ad-hoc sign-ups, a rotating event staffing schedule would spread the load more evenly.", "approved", 12, { reviewerId: "PH-0003", reviewerNote: "Love it. Moving this to the suggestions board for implementation." }),
  req("RQ-307", "PH-0001", "other", "Portal feedback thread", "Opening a thread for staff to share feedback on the new portal during the demo period.", "resolved", 9, { reviewerId: "PH-0002", reviewerNote: "Thread created in #staff-lounge." }),
  req("RQ-308", "PH-0018", "leave", "Short break — family trip", "Away for 6 days for a family trip. No internet access.", "denied", 15, { reviewerId: "PH-0003", reviewerNote: "Not denied as such — you don't need a formal leave for under 7 days! Just post in #staff-away. Closing this one.", startDate: iso(-15), endDate: iso(-9) }),
  req("RQ-309", "PH-0015", "schedule", "Overnight coverage swap", "Can I swap my Tuesday overnight with Theo's Thursday evening slot?", "pending", 1),
];

const sug = (id: string, title: string, description: string, authorId: string, category: string, status: SuggestionStatus, daysAgo: number, votes: string[]): Suggestion => ({
  id, title, description, authorId, category, status, votes, createdAt: iso(-daysAgo, 11), updatedAt: iso(-daysAgo, 11),
});

export const SUGGESTIONS_SEED: Suggestion[] = [
  sug("SG-401", "Shift hand-off notes channel", "A dedicated #hand-off channel where the outgoing shift posts a 3-line summary: open situations, watched members, anything pending. Would save so much re-reading.", "PH-0011", "Process", "under_review", 1, ["PH-0005", "PH-0009", "PH-0010", "PH-0015", "PH-0017", "PH-0018"]),
  sug("SG-402", "Rotating event staffing schedule", "Replace ad-hoc sign-ups with a rotating rota so the same three people don't cover every event.", "PH-0010", "Events", "in_development", 12, ["PH-0001", "PH-0003", "PH-0005", "PH-0006", "PH-0011", "PH-0016", "PH-0009"]),
  sug("SG-403", "Mentor shadowing week", "New junior moderators spend their first week shadowing a mentor's report handling in a private thread before touching the queue.", "PH-0005", "Training", "approved", 20, ["PH-0001", "PH-0002", "PH-0006", "PH-0015", "PH-0017"]),
  sug("SG-404", "Standing score explanation on profile", "Show a short 'why' next to the standing score — the main factors from the last evaluation — so people don't have to open the full evaluation.", "PH-0009", "Portal", "considering", 4, ["PH-0010", "PH-0016"]),
  sug("SG-405", "Monthly staff appreciation post", "A monthly post in #staff-announcements calling out three people for specific great work. Cheap, motivating.", "PH-0003", "Culture", "implemented", 60, ["PH-0001", "PH-0002", "PH-0005", "PH-0008", "PH-0010", "PH-0011", "PH-0012", "PH-0015"]),
  sug("SG-406", "Auto-close stale tickets after 7 days", "Tickets with no member reply for 7 days get an automatic closing message and archive.", "PH-0008", "Tooling", "approved", 25, ["PH-0004", "PH-0006", "PH-0010", "PH-0012"]),
  sug("SG-407", "Allow junior mods to issue 3-day mutes", "Would reduce the escalation burden for repeat spam cases.", "PH-0018", "Policy", "declined", 30, ["PH-0016"]),
  sug("SG-408", "Quarterly anonymous staff survey", "A short anonymous survey each quarter about workload, morale and leadership. Results shared with everyone.", "PH-0006", "Culture", "considering", 2, ["PH-0005", "PH-0010", "PH-0011", "PH-0013"]),
];

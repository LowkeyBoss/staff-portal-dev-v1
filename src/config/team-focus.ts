import type { TeamFocus } from "@/lib/types";
import type { IconName } from "./icons";

/**
 * A team's focus. Every team trains and evaluates its members — that is the default
 * remit — but a team can additionally specialise in one area of the server.
 */
export const TEAM_FOCUS_META: Record<TeamFocus, { label: string; icon: IconName; hex: string; description: string }> = {
  training: { label: "Training & development", icon: "moduleLesson", hex: "#a78bfa", description: "The default focus: onboarding, training tracks and evaluations." },
  partnerships: { label: "Partnerships", icon: "heart", hex: "#f472b6", description: "Finding and maintaining server partnerships." },
  confessions: { label: "Confessions", icon: "procedureEvidence", hex: "#22d3ee", description: "Moderating the anonymous confessions channel." },
  support: { label: "Support & tickets", icon: "procedureTickets", hex: "#34d399", description: "Owning the ticket queue and member support." },
  events: { label: "Events", icon: "eventServer", hex: "#fbbf24", description: "Planning and running community events." },
  appeals: { label: "Appeals & policy", icon: "categoryPolicies", hex: "#60a5fa", description: "Punishment appeals and policy stewardship." },
  recruitment: { label: "Recruitment", icon: "historyAdded", hex: "#c084fc", description: "Staff applications, interviews and onboarding." },
  media: { label: "Media & design", icon: "procedureEvidence", hex: "#fb7185", description: "Branding, announcements and visual assets." },
};

export const TEAM_FOCUS_ORDER: TeamFocus[] = ["training", "support", "appeals", "partnerships", "events", "confessions", "recruitment", "media"];

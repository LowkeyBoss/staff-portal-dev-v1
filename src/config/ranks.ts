import type { Role } from "@/lib/types";
import type { IconName } from "./icons";

/**
 * ============================================================================
 *  Rank theming — edit this file to change rank colours and icons.
 * ============================================================================
 *  `hex`  is the primary rank colour (pastel for Junior Mod → Admin, gold for Owner)
 *  `hex2` is the gradient partner used on banners, avatars and progress bars.
 *  `icon` is a key from `src/config/icons.ts`.
 *  `customIcon` lets you swap in a custom Discord emoji / uploaded image URL —
 *  it takes priority over `icon` wherever the rank is rendered.
 * ============================================================================
 */
export interface RankTheme {
  label: string;
  short: string;
  plural: string;
  description: string;
  icon: IconName;
  /** Custom Discord emoji / uploaded image URL. Overrides `icon` when set. */
  customIcon: string | null;
  hex: string;
  hex2: string;
  /** Owner-style animated shimmer on chips and banners. */
  premium?: boolean;
}

export const RANKS: Record<Role, RankTheme> = {
  junior_mod: {
    label: "Junior Moderator",
    short: "Jr. Mod",
    plural: "Junior Moderators",
    description: "New staff members learning the ropes under mentorship.",
    icon: "rankJunior",
    customIcon: null,
    hex: "#86efac", // pastel green
    hex2: "#4ade80",
  },
  moderator: {
    label: "Moderator",
    short: "Mod",
    plural: "Moderators",
    description: "Core moderation team handling reports, tickets and enforcement.",
    icon: "rankModerator",
    customIcon: null,
    hex: "#93c5fd", // pastel blue
    hex2: "#60a5fa",
  },
  senior_mod: {
    label: "Senior Moderator",
    short: "Sr. Mod",
    plural: "Senior Moderators",
    description: "Experienced moderators who mentor others and handle escalations.",
    icon: "rankSenior",
    customIcon: null,
    hex: "#fde68a", // pastel yellow
    hex2: "#fcd34d",
  },
  admin: {
    label: "Administrator",
    short: "Admin",
    plural: "Administrators",
    description: "Leadership responsible for staff management and server direction.",
    icon: "rankAdmin",
    customIcon: null,
    hex: "#f9a8d4", // pastel pink
    hex2: "#f472b6",
  },
  owner: {
    label: "Owner",
    short: "Owner",
    plural: "Owners",
    description: "Final authority over Pride Haven and the staff team.",
    icon: "rankOwner",
    customIcon: null,
    hex: "#f7d774", // premium gold
    hex2: "#c98a1b",
    premium: true,
  },
};

/** CSS custom properties that drive the rank chip / outline / gradient utilities. */
export function rankVars(role: Role): Record<string, string> {
  const t = RANKS[role];
  return { "--rank": t.hex, "--rank-2": t.hex2 } as Record<string, string>;
}

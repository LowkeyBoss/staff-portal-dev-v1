import type { Role } from "@/lib/types";

/** Presentation-only abbreviation for the expanded sidebar account footer. */
export function sidebarFooterRoleLabel(role: Role, fullLabel: string): string {
  if (role === "junior_mod") return "Jr. Moderator";
  if (role === "senior_mod") return "Sr. Moderator";
  return fullLabel;
}

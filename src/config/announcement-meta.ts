import type { AnnouncementPriority } from "@/lib/types";
import type { IconName } from "./icons";

export const PRIORITY_META: Record<AnnouncementPriority, { label: string; icon: IconName; hex: string }> = {
  info: { label: "Informational", icon: "eventImportant", hex: "#60a5fa" },
  important: { label: "Important", icon: "standingOutstanding", hex: "#fbbf24" },
  urgent: { label: "Urgent", icon: "procedureEmergency", hex: "#f87171" },
};

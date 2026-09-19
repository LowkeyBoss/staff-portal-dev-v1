import type { CalendarEventType } from "@/lib/types";
import type { IconName } from "./icons";

export const EVENT_TYPE_META: Record<CalendarEventType, { label: string; icon: IconName; hex: string; color: string }> = {
  meeting: { label: "Meeting", icon: "eventMeeting", hex: "#a78bfa", color: "#a78bfa" },
  evaluation: { label: "Evaluation", icon: "eventEvaluation", hex: "#fbbf24", color: "#fbbf24" },
  birthday: { label: "Birthday", icon: "eventBirthday", hex: "#f472b6", color: "#f472b6" },
  training: { label: "Training deadline", icon: "eventTraining", hex: "#34d399", color: "#34d399" },
  server_event: { label: "Server event", icon: "eventServer", hex: "#22d3ee", color: "#22d3ee" },
  important: { label: "Important date", icon: "eventImportant", hex: "#60a5fa", color: "#60a5fa" },
  maintenance: { label: "Maintenance", icon: "eventMaintenance", hex: "#a1a1aa", color: "#a1a1aa" },
};

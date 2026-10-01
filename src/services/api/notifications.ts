import type { NotificationService } from "../types";
import type { Notification } from "@/lib/types";
import { apiRequest, apiRequestOk } from "./client";

export const apiNotificationService: NotificationService = {
  async list() {
    return (await apiRequest<{ notifications: Notification[] }>("/notifications")).notifications;
  },
  async markRead(id) {
    await apiRequestOk("/notifications", { method: "PATCH", body: JSON.stringify({ action: "read", id }) });
  },
  async markAllRead() {
    await apiRequestOk("/notifications", { method: "PATCH", body: JSON.stringify({ action: "read-all" }) });
  },
};

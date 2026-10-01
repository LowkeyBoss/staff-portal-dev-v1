import type { NotificationService } from "../types";
import type { Notification, NotificationType } from "@/lib/types";
import { ApiError, apiRequest, apiRequestOk } from "./client";

const NOTIFICATION_TYPES: readonly NotificationType[] = [
  "evaluation", "evaluation_reminder", "announcement", "training", "birthday", "promotion",
  "request", "warning", "security", "document", "application", "system",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseNotification(value: unknown): Notification | null {
  if (!isRecord(value)
    || typeof value.id !== "string" || !value.id
    || typeof value.userId !== "string" || !value.userId
    || typeof value.type !== "string" || !NOTIFICATION_TYPES.includes(value.type as NotificationType)
    || typeof value.title !== "string"
    || typeof value.body !== "string"
    || !(value.href === null || (typeof value.href === "string" && value.href.startsWith("/") && !value.href.startsWith("//") && !value.href.includes("\\")))
    || typeof value.read !== "boolean"
    || typeof value.createdAt !== "string" || !Number.isFinite(Date.parse(value.createdAt))) {
    return null;
  }
  return value as unknown as Notification;
}

function parseNotificationList(payload: unknown): Notification[] {
  if (!isRecord(payload) || !Array.isArray(payload.notifications)) {
    throw new ApiError(502, "The notifications service returned an unexpected response.", "invalid_response");
  }
  const notifications = payload.notifications.map(parseNotification);
  if (notifications.some((notification) => notification === null)) {
    throw new ApiError(502, "The notifications service returned an invalid notification.", "invalid_response");
  }
  return notifications as Notification[];
}

export const apiNotificationService: NotificationService = {
  async list() {
    return parseNotificationList(await apiRequest<unknown>("/notifications"));
  },
  async markRead(id) {
    await apiRequestOk("/notifications", { method: "PATCH", body: JSON.stringify({ action: "read", id }) });
  },
  async markAllRead() {
    await apiRequestOk("/notifications", { method: "PATCH", body: JSON.stringify({ action: "read-all" }) });
  },
};

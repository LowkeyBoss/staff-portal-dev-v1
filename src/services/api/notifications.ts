import { APP_CONFIG } from "@/config/app.config";
import type { NotificationService } from "../types";
import type { Notification } from "@/lib/types";
import { ApiError } from "./permissions";

async function request<T>(init?: RequestInit): Promise<T> {
  const response = await fetch(`${APP_CONFIG.api.baseUrl}/notifications`, {
    ...init,
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, (data as { error?: string }).error ?? "Request failed.");
  return data as T;
}

export const apiNotificationService: NotificationService = {
  async list() {
    return (await request<{ notifications: Notification[] }>()).notifications;
  },
  async markRead(id) {
    await request({ method: "PATCH", body: JSON.stringify({ action: "read", id }) });
  },
  async markAllRead() {
    await request({ method: "PATCH", body: JSON.stringify({ action: "read-all" }) });
  },
};

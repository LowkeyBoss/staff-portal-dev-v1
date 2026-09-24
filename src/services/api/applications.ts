import { APP_CONFIG } from "@/config/app.config";
import type {
  ApplicationFormInput, ApplicationManagerSnapshot, ApplicationPrivacySetting, ApplicationProfileHistoryItem,
  ApplicationPublicState, ApplicationSubmission, ApplicationSubmitInput, ApplicationSubmissionStatus,
} from "@/lib/applications";
import type { ApplicationsService } from "../types";
import { ApiError } from "./permissions";

/**
 * Browser-facing applications API request. A rejected transport or HTTP error
 * remains an error for the caller to display and retry; it is never converted
 * to an empty application history. There is intentionally no client timeout:
 * profile-history stalls must be traced to their request/backend cause rather
 * than hidden by a synthetic deadline.
 */
export async function requestApplicationsApi<T>(path: string, init?: RequestInit): Promise<T> {
  try {
    const response = await fetch(`${APP_CONFIG.api.baseUrl}${path}`, {
      ...init,
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const payload = data as { code?: string; error?: string };
      throw new ApiError(response.status, payload.error ?? "Request failed.", payload.code);
    }
    return data as T;
  } catch (error) {
    if (error instanceof ApiError || init?.signal?.aborted) throw error;
    throw new ApiError(0, "Unable to reach the application service. Check your connection and try again.", "network_error");
  }
}

const manager = (init?: RequestInit) => requestApplicationsApi<ApplicationManagerSnapshot>("/applications", init);

export const apiApplicationsService: ApplicationsService = {
  get: () => manager(),
  set: (patch) => manager({ method: "PATCH", body: JSON.stringify({ action: "settings", ...patch }) }),
  createForm: (input: ApplicationFormInput) => manager({ method: "POST", body: JSON.stringify({ action: "create-form", ...input }) }),
  saveForm: (id: string, input: ApplicationFormInput) => manager({ method: "PATCH", body: JSON.stringify({ action: "save-form", id, ...input }) }),
  duplicateForm: (id: string, versionLabel: string) => manager({ method: "POST", body: JSON.stringify({ action: "duplicate-form", id, versionLabel }) }),
  transitionForm: (id: string, action: "publish" | "archive" | "restore" | "activate") => manager({ method: "PATCH", body: JSON.stringify({ action, id }) }),
  listSubmissions: (query = "") => requestApplicationsApi<{ submissions: ApplicationSubmission[] }>(`/applications/submissions${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`).then((data) => data.submissions),
  updateSubmission: (input: { id: string; status?: ApplicationSubmissionStatus; applicantStaffId?: string | null }) => requestApplicationsApi<{ submissions: ApplicationSubmission[] }>("/applications/submissions", { method: "PATCH", body: JSON.stringify(input) }).then((data) => data.submissions),
  getPublic: () => requestApplicationsApi<ApplicationPublicState>("/public/applications"),
  submitPublic: (input: ApplicationSubmitInput) => requestApplicationsApi<{ ok: true; message: string }>("/public/applications", { method: "POST", body: JSON.stringify(input) }).then(({ message }) => ({ message })),
  getProfileHistory: (staffId: string) => requestApplicationsApi<{ applications: ApplicationProfileHistoryItem[] }>(`/staff/${encodeURIComponent(staffId)}/applications`).then((data) => data.applications),
  getPrivacy: () => requestApplicationsApi<ApplicationPrivacySetting>("/applications/privacy"),
  setPrivacy: (showHistory: boolean) => requestApplicationsApi<ApplicationPrivacySetting>("/applications/privacy", { method: "PUT", body: JSON.stringify({ showHistory }) }),
};

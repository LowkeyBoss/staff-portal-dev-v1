import { APP_CONFIG } from "@/config/app.config";
import type {
  ApplicationFormInput, ApplicationManagerSnapshot, ApplicationPrivacySetting, ApplicationProfileHistoryItem,
  ApplicationPublicState, ApplicationSubmission, ApplicationSubmitInput, ApplicationSubmissionStatus,
} from "@/lib/applications";
import type { ApplicationsService } from "../types";
import { ApiError } from "./permissions";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${APP_CONFIG.api.baseUrl}${path}`, {
    ...init,
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, (data as { error?: string }).error ?? "Request failed.");
  return data as T;
}

const manager = (init?: RequestInit) => request<ApplicationManagerSnapshot>("/applications", init);

export const apiApplicationsService: ApplicationsService = {
  get: () => manager(),
  set: (patch) => manager({ method: "PATCH", body: JSON.stringify({ action: "settings", ...patch }) }),
  createForm: (input: ApplicationFormInput) => manager({ method: "POST", body: JSON.stringify({ action: "create-form", ...input }) }),
  saveForm: (id: string, input: ApplicationFormInput) => manager({ method: "PATCH", body: JSON.stringify({ action: "save-form", id, ...input }) }),
  duplicateForm: (id: string, versionLabel: string) => manager({ method: "POST", body: JSON.stringify({ action: "duplicate-form", id, versionLabel }) }),
  transitionForm: (id: string, action: "publish" | "archive" | "restore" | "activate") => manager({ method: "PATCH", body: JSON.stringify({ action, id }) }),
  listSubmissions: (query = "") => request<{ submissions: ApplicationSubmission[] }>(`/applications/submissions${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`).then((data) => data.submissions),
  updateSubmission: (input: { id: string; status?: ApplicationSubmissionStatus; applicantStaffId?: string | null }) => request<{ submissions: ApplicationSubmission[] }>("/applications/submissions", { method: "PATCH", body: JSON.stringify(input) }).then((data) => data.submissions),
  getPublic: () => request<ApplicationPublicState>("/public/applications"),
  submitPublic: (input: ApplicationSubmitInput) => request<{ ok: true; message: string }>("/public/applications", { method: "POST", body: JSON.stringify(input) }).then(({ message }) => ({ message })),
  getProfileHistory: (staffId: string) => request<{ applications: ApplicationProfileHistoryItem[] }>(`/staff/${encodeURIComponent(staffId)}/applications`).then((data) => data.applications),
  getPrivacy: () => request<ApplicationPrivacySetting>("/applications/privacy"),
  setPrivacy: (showHistory: boolean) => request<ApplicationPrivacySetting>("/applications/privacy", { method: "PUT", body: JSON.stringify({ showHistory }) }),
};

import type {
  ApplicationFormInput, ApplicationManagerSnapshot, ApplicationPrivacySetting, ApplicationProfileHistoryItem,
  ApplicationPublicState, ApplicationSubmission, ApplicationSubmitInput, ApplicationSubmissionStatus,
} from "@/lib/applications";
import type { ApplicationsService } from "../types";
import { ApiError, apiRequest } from "./client";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Applications requests share the central credentialed API transport. */
export function requestApplicationsApi<T>(path: string, init?: RequestInit): Promise<T> {
  return apiRequest<T>(path, init);
}

const manager = async (init?: RequestInit): Promise<ApplicationManagerSnapshot> => {
  const data = await requestApplicationsApi<unknown>("/applications", init);
  const method = init?.method?.toUpperCase();
  if (!isRecord(data) || !isRecord(data.settings) || !Array.isArray(data.forms) || !Array.isArray(data.statusHistory)
    || data.forms.some((form) => !isRecord(form) || typeof form.id !== "string" || !form.id)
    || data.statusHistory.some((event) => !isRecord(event) || typeof event.id !== "string" || !event.id)
    || (method && method !== "GET" && data.ok !== true)) {
    throw new ApiError(502, "The applications service returned an unsupported or unconfirmed manager response.", "invalid_response");
  }
  return data as unknown as ApplicationManagerSnapshot;
};

export const apiApplicationsService: ApplicationsService = {
  get: () => manager(),
  set: (patch) => manager({ method: "PATCH", body: JSON.stringify({ action: "settings", ...patch }) }),
  createForm: (input: ApplicationFormInput) => manager({ method: "POST", body: JSON.stringify({ action: "create-form", ...input }) }),
  saveForm: (id: string, input: ApplicationFormInput) => manager({ method: "PATCH", body: JSON.stringify({ action: "save-form", id, ...input }) }),
  duplicateForm: (id: string, versionLabel: string) => manager({ method: "POST", body: JSON.stringify({ action: "duplicate-form", id, versionLabel }) }),
  transitionForm: (id: string, action: "publish" | "archive" | "restore" | "activate") => manager({ method: "PATCH", body: JSON.stringify({ action, id }) }),
  async listSubmissions(query = "") {
    const data = await requestApplicationsApi<unknown>(`/applications/submissions${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`);
    if (!isRecord(data) || !Array.isArray(data.submissions)
      || data.submissions.some((submission) => !isRecord(submission) || typeof submission.id !== "string" || !submission.id)) {
      throw new ApiError(502, "The applications service returned an unsupported submissions response.", "invalid_response");
    }
    return data.submissions as ApplicationSubmission[];
  },
  async updateSubmission(input: { id: string; status?: ApplicationSubmissionStatus; applicantStaffId?: string | null }) {
    const data = await requestApplicationsApi<unknown>("/applications/submissions", { method: "PATCH", body: JSON.stringify(input) });
    if (!isRecord(data) || data.ok !== true || !Array.isArray(data.submissions)
      || data.submissions.some((submission) => !isRecord(submission) || typeof submission.id !== "string" || !submission.id)) {
      throw new ApiError(502, "The backend did not confirm the application-submission change.", "invalid_response");
    }
    return data.submissions as ApplicationSubmission[];
  },
  async getPublic() {
    const data = await requestApplicationsApi<unknown>("/public/applications");
    if (!isRecord(data) || typeof data.open !== "boolean" || typeof data.closedMessage !== "string"
      || !(data.opensAt === null || typeof data.opensAt === "string") || !(data.form === null || isRecord(data.form))) {
      throw new ApiError(502, "The external public-applications response does not match the portal contract; application status is not shown.", "invalid_response");
    }
    return data as unknown as ApplicationPublicState;
  },
  async submitPublic(input: ApplicationSubmitInput) {
    const data = await requestApplicationsApi<unknown>("/public/applications", { method: "POST", body: JSON.stringify(input) });
    if (!isRecord(data) || data.ok !== true || typeof data.message !== "string") {
      throw new ApiError(502, "The backend did not confirm the application submission.", "invalid_response");
    }
    return { message: data.message };
  },
  async getProfileHistory(staffId: string) {
    const data = await requestApplicationsApi<unknown>(`/staff/${encodeURIComponent(staffId)}/applications`);
    if (!isRecord(data) || !Array.isArray(data.applications)) throw new ApiError(502, "The applications history response has an unsupported shape.", "invalid_response");
    return data.applications as ApplicationProfileHistoryItem[];
  },
  async getPrivacy() {
    const data = await requestApplicationsApi<unknown>("/applications/privacy");
    if (!isRecord(data) || typeof data.showHistory !== "boolean" || typeof data.editable !== "boolean") throw new ApiError(502, "The applications-privacy response has an unsupported shape.", "invalid_response");
    return data as unknown as ApplicationPrivacySetting;
  },
  async setPrivacy(showHistory: boolean) {
    const data = await requestApplicationsApi<unknown>("/applications/privacy", { method: "PUT", body: JSON.stringify({ showHistory }) });
    if (!isRecord(data) || data.ok !== true || typeof data.showHistory !== "boolean" || typeof data.editable !== "boolean") throw new ApiError(502, "The backend did not confirm the applications-privacy change.", "invalid_response");
    return data as unknown as ApplicationPrivacySetting;
  },
};

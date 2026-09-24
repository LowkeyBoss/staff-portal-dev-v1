import type { HistoryEvent } from "@/lib/types";
import type { InternalStaffRecord } from "@/lib/staff-governance";
import { governanceRequest } from "./permissions";
import type { StaffHistoryManagerService, StaffRecordsManagerService } from "../types";

const query = (filters: object | undefined) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters ?? {})) if (value && value !== "all") params.set(key, value === true ? "1" : String(value));
  return params.size ? `?${params}` : "";
};

export const apiStaffRecordsManagerService: StaffRecordsManagerService = {
  list: async (filters) => (await governanceRequest<{ records: InternalStaffRecord[] }>(`/staff-records${query(filters)}`)).records,
  create: async (input) => (await governanceRequest<{ record: InternalStaffRecord }>("/staff-records", { method: "POST", body: JSON.stringify(input) })).record,
  edit: async (id, patch) => (await governanceRequest<{ record: InternalStaffRecord }>("/staff-records", { method: "PATCH", body: JSON.stringify({ action: "edit", id, ...patch }) })).record,
  resolve: async (id, resolution) => (await governanceRequest<{ record: InternalStaffRecord }>("/staff-records", { method: "PATCH", body: JSON.stringify({ action: "resolve", id, resolution }) })).record,
  archive: async (id) => (await governanceRequest<{ record: InternalStaffRecord }>("/staff-records", { method: "PATCH", body: JSON.stringify({ action: "archive", id }) })).record,
  restore: async (id) => (await governanceRequest<{ record: InternalStaffRecord }>("/staff-records", { method: "PATCH", body: JSON.stringify({ action: "restore", id }) })).record,
  remove: async (id) => { await governanceRequest(`/staff-records?id=${encodeURIComponent(id)}`, { method: "DELETE" }); },
};

export const apiStaffHistoryManagerService: StaffHistoryManagerService = {
  list: async (filters) => (await governanceRequest<{ history: HistoryEvent[] }>(`/staff/history${query(filters)}`)).history,
  create: async (input) => (await governanceRequest<{ event: HistoryEvent }>("/staff/history", { method: "POST", body: JSON.stringify(input) })).event,
  edit: async (id, patch) => (await governanceRequest<{ event: HistoryEvent }>("/staff/history", { method: "PATCH", body: JSON.stringify({ action: "edit", id, ...patch }) })).event,
  archive: async (id) => (await governanceRequest<{ event: HistoryEvent }>("/staff/history", { method: "PATCH", body: JSON.stringify({ action: "archive", id }) })).event,
  restore: async (id) => (await governanceRequest<{ event: HistoryEvent }>("/staff/history", { method: "PATCH", body: JSON.stringify({ action: "restore", id }) })).event,
  remove: async (id) => { await governanceRequest(`/staff/history?id=${encodeURIComponent(id)}`, { method: "DELETE" }); },
};

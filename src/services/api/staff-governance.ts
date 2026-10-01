import type { HistoryEvent } from "@/lib/types";
import type { InternalStaffRecord } from "@/lib/staff-governance";
import { governanceRequest } from "./permissions";
import { apiRequestOk, requireApiEntity, requireApiEntityArray } from "./client";
import type { StaffHistoryManagerService, StaffRecordsManagerService } from "../types";

const query = (filters: object | undefined) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters ?? {})) if (value && value !== "all") params.set(key, value === true ? "1" : String(value));
  return params.size ? `?${params}` : "";
};

export const apiStaffRecordsManagerService: StaffRecordsManagerService = {
  async list(filters) {
    return requireApiEntityArray<InternalStaffRecord>(await governanceRequest<unknown>(`/staff-records${query(filters)}`), "records", "Staff-record service");
  },
  async create(input) {
    return requireApiEntity<InternalStaffRecord>(await governanceRequest<unknown>("/staff-records", { method: "POST", body: JSON.stringify(input) }), "record", "Staff-record service");
  },
  async edit(id, patch) {
    return requireApiEntity<InternalStaffRecord>(await governanceRequest<unknown>("/staff-records", { method: "PATCH", body: JSON.stringify({ action: "edit", id, ...patch }) }), "record", "Staff-record service");
  },
  async resolve(id, resolution) {
    return requireApiEntity<InternalStaffRecord>(await governanceRequest<unknown>("/staff-records", { method: "PATCH", body: JSON.stringify({ action: "resolve", id, resolution }) }), "record", "Staff-record service");
  },
  async archive(id) {
    return requireApiEntity<InternalStaffRecord>(await governanceRequest<unknown>("/staff-records", { method: "PATCH", body: JSON.stringify({ action: "archive", id }) }), "record", "Staff-record service");
  },
  async restore(id) {
    return requireApiEntity<InternalStaffRecord>(await governanceRequest<unknown>("/staff-records", { method: "PATCH", body: JSON.stringify({ action: "restore", id }) }), "record", "Staff-record service");
  },
  async remove(id) {
    await apiRequestOk(`/staff-records?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  },
};

export const apiStaffHistoryManagerService: StaffHistoryManagerService = {
  async list(filters) {
    return requireApiEntityArray<HistoryEvent>(await governanceRequest<unknown>(`/staff/history${query(filters)}`), "history", "Staff-history service");
  },
  async create(input) {
    return requireApiEntity<HistoryEvent>(await governanceRequest<unknown>("/staff/history", { method: "POST", body: JSON.stringify(input) }), "event", "Staff-history service");
  },
  async edit(id, patch) {
    return requireApiEntity<HistoryEvent>(await governanceRequest<unknown>("/staff/history", { method: "PATCH", body: JSON.stringify({ action: "edit", id, ...patch }) }), "event", "Staff-history service");
  },
  async archive(id) {
    return requireApiEntity<HistoryEvent>(await governanceRequest<unknown>("/staff/history", { method: "PATCH", body: JSON.stringify({ action: "archive", id }) }), "event", "Staff-history service");
  },
  async restore(id) {
    return requireApiEntity<HistoryEvent>(await governanceRequest<unknown>("/staff/history", { method: "PATCH", body: JSON.stringify({ action: "restore", id }) }), "event", "Staff-history service");
  },
  async remove(id) {
    await apiRequestOk(`/staff/history?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  },
};

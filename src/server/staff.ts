import "server-only";
import { randomUUID } from "node:crypto";
import type { AccountRow } from "./auth";
import type { StaffMember, Standing, StandingPoint } from "@/lib/types";

/** Semver-ish version accepted by the changelog system. */
export const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
/** Login usernames: lowercase letters, digits, dots, dashes, underscores. */
export const USERNAME_RE = /^[a-z0-9][a-z0-9_.-]{1,31}$/;
export const MMDD_RE = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const MMDDYYYY_RE = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])-\d{4}$/;
/** http(s) URLs or same-origin data images; length caps block storage abuse. */
export function safeImage(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") return undefined as never;
  if (value.startsWith("data:image/") && value.length <= 700_000) return value;
  if (/^https:\/\/[^\s"'<>]+$/i.test(value) && value.length <= 2048) return value;
  return undefined as never;
}
export function boundedText(value: unknown, max: number): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") return undefined as never;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}
export function parseDate(value: unknown): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") return undefined as never;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined as never : d;
}

export const DEFAULT_CRITERIA = [
  { key: "moderation", label: "Moderation", max: 10 },
  { key: "communication", label: "Communication", max: 10 },
  { key: "teamwork", label: "Teamwork", max: 10 },
  { key: "activity", label: "Activity", max: 10 },
  { key: "judgment", label: "Judgment", max: 10 },
] as const;

/** Mean of criterion results normalized to a 0-10 scale (the existing formula). */
export function overallFromCriterionScores(scores: Record<string, number>, criteria: Array<{ key: string; max: number }>): number {
  if (!criteria.length) return 0;
  const total = criteria.reduce((sum, c) => sum + Math.min(Math.max(scores[c.key] ?? 0, 0), c.max) / c.max * 10, 0);
  return Math.round(total / criteria.length * 10) / 10;
}

export const ZERO_STATISTICS: StaffMember["statistics"] = {
  reportsHandled: 0, ticketsHandled: 0, moderations: 0, messages30d: 0, voiceHours30d: 0, activityScore: 0,
  activityTrend: [0, 0, 0, 0, 0, 0, 0, 0], actionMix: { warnings: 0, mutes: 0, kicks: 0, bans: 0 }, avgResponseMinutes: 0, hourly: Array.from({ length: 24 }, () => 0),
};

export interface ProjectionOptions {
  /** Viewer is the account itself. */
  self?: boolean;
  /** Viewer holds view:sensitive_info (email, Discord identity, hidden birthdays). */
  sensitive?: boolean;
  standingHistory?: StandingPoint[];
  trainingProgress?: number;
  mentorId?: string | null;
  account?: Partial<StaffMember["account"]>;
}

/**
 * Explicit account projection. Empty/absent profile fields are absent data, never
 * invented placeholders. Discord identity, email and hidden birthdays require the
 * sensitive-information permission (or the account itself).
 */
export function toStaffMember(account: AccountRow, options: ProjectionOptions = {}): StaffMember {
  const showSensitive = !!options.sensitive || !!options.self;
  const birthday = account.birthday && (options.self || options.sensitive || account.birthdayVisible) ? account.birthday : "";
  return {
    id: account.id,
    modId: account.modId,
    discordId: showSensitive ? account.discordId ?? "" : "",
    discordUsername: showSensitive ? account.discordUsername ?? account.username : "",
    username: account.username,
    displayName: account.displayName,
    email: showSensitive ? account.email ?? "" : "",
    avatar: account.avatarUrl,
    banner: account.bannerUrl,
    pronouns: account.pronouns ?? "",
    role: (account.rank ?? "") as StaffMember["role"],
    status: (account.status === "away" || account.status === "on_leave" || account.status === "inactive" ? account.status : "active") as StaffMember["status"],
    staffSince: account.staffSince ? account.staffSince.toISOString() : account.createdAt.toISOString(),
    birthday,
    birthYear: null,
    birthdayVisible: account.birthdayVisible,
    timezone: account.timezone ?? "",
    bio: account.bio ?? "",
    standing: (account.standing as Standing | null) ?? null,
    standingScore: null,
    standingHistory: options.standingHistory ?? [],
    statistics: ZERO_STATISTICS,
    trainingProgress: options.trainingProgress ?? 0,
    mentorId: options.mentorId ?? null,
    account: {
      status: account.status as StaffMember["account"]["status"],
      statusReason: account.statusReason,
      statusSince: account.statusSince,
      tokenVersion: account.tokenVersion,
      mustChangePassword: account.mustChangePassword,
      ...options.account,
    },
    createdAt: account.createdAt.toISOString(),
    updatedAt: account.updatedAt.toISOString(),
  };
}

export function newId(): string {
  return randomUUID();
}

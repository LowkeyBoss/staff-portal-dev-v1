import { boolean, index, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Authentication & governance tables.
 *
 * These back the production environment (NEXT_PUBLIC_APP_ENV=production). In demo/beta the
 * portal runs entirely on the mock service layer, so these tables stay untouched.
 */

export const staffAccounts = pgTable(
  "staff_accounts",
  {
    /** Internal staff id, e.g. PH-0001. */
    id: text("id").primaryKey(),
    /** Custom mod ID issued to every staff member — carried in the access token. */
    modId: text("mod_id").notNull(),
    /** Website login username. */
    username: text("username").notNull().unique(),
    email: text("email"),
    discordId: text("discord_id").unique(),
    discordUsername: text("discord_username"),
    displayName: text("display_name").notNull(),
    avatarUrl: text("avatar_url"),
    bannerUrl: text("banner_url"),
    /** junior_mod | moderator | senior_mod | admin | owner */
    rank: text("rank").notNull(),
    /** MM-DD */
    birthday: text("birthday"),
    /** active | disabled | terminated */
    status: text("status").notNull().default("active"),
    statusReason: text("status_reason"),
    statusSince: text("status_since"),
    /** scrypt hash — never stored or transmitted in plain text. */
    passwordHash: text("password_hash"),
    /** Increment to invalidate every outstanding access token for this account. */
    tokenVersion: integer("token_version").notNull().default(1),
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("staff_accounts_discord_idx").on(t.discordId), index("staff_accounts_status_idx").on(t.status)],
);

export const authSessions = pgTable(
  "auth_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => staffAccounts.id, { onDelete: "cascade" }),
    tokenVersion: integer("token_version").notNull().default(1),
    device: text("device"),
    location: text("location"),
    ip: text("ip"),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    lastActiveAt: timestamp("last_active_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("auth_sessions_user_idx").on(t.userId)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    actorId: text("actor_id"),
    actorName: text("actor_name").notNull(),
    impersonating: text("impersonating"),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    targetName: text("target_name"),
    severity: text("severity").notNull().default("info"),
    summary: text("summary").notNull(),
    detail: text("detail"),
    meta: jsonb("meta"),
    ip: text("ip"),
  },
  (t) => [index("audit_logs_at_idx").on(t.at), index("audit_logs_actor_idx").on(t.actorId), index("audit_logs_action_idx").on(t.action)],
);

export const permissionOverrides = pgTable(
  "permission_overrides",
  {
    id: text("id").primaryKey(),
    /** rank | user */
    scope: text("scope").notNull(),
    /** Role key or staff id. */
    target: text("target").notNull(),
    permission: text("permission").notNull(),
    /** allow | deny */
    effect: text("effect").notNull(),
    note: text("note"),
    updatedBy: text("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("permission_overrides_target_idx").on(t.target)],
);

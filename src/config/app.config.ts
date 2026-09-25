import type { Role } from "@/lib/types";

/**
 * ============================================================================
 *  Pride Haven Staff Portal — central application configuration
 * ============================================================================
 *  This is the file to edit before deploying.
 *
 *  environment:
 *   - "demo"       → sample data, demo credentials, "Demo environment" banner,
 *                    Discord sign-in shown as unavailable.
 *   - "beta"       → identical to demo but labelled as a beta build.
 *   - "production" → real authentication. No demo UI at all. Sign-in requires a
 *                    valid access token issued by /api/auth (Discord OAuth or
 *                    username + password verified against the database). Any
 *                    attempt to reach /dashboard/* without a valid, unexpired,
 *                    current-version token is redirected to /login.
 *
 *  Set it with NEXT_PUBLIC_APP_ENV (e.g. in vercel.json / Vercel env vars):
 *      NEXT_PUBLIC_APP_ENV=production
 * ============================================================================
 */

export type AppEnvironment = "demo" | "beta" | "production";

/**
 * Parses a numeric NEXT_PUBLIC_* policy variable. Vercel environment variables can be
 * set to an empty string, and `Number("")` is 0 — which for a token TTL would issue
 * tokens that are expired at birth (a real production login-loop failure mode). Any
 * missing, non-finite, or non-positive value therefore falls back to the default.
 */
export function parsePolicyNumber(value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export interface AppConfig {
  appName: string;
  shortName: string;
  orgName: string;
  tagline: string;

  environment: AppEnvironment;
  /** Label shown on the login card in non-production environments. */
  environmentLabel: string;

  api: { baseUrl: string };

  /** Authentication + token policy. */
  auth: {
    /**
     * Cookie that carries the signed access token. Single source of truth for BOTH the
     * edge middleware and the server auth code (Phase 2 resolved the Phase 1 mismatch
     * where middleware read PH_TOKEN_COOKIE while auth used a hardcoded name).
     */
    cookieName: string;
    /** Cookie carrying the signed, expiring Discord OAuth state (Phase 2). */
    oauthStateCookieName: string;
    /** Cookie carrying the signed read-only impersonation marker (Phase 2). */
    impersonationCookieName: string;
    /** Access token lifetime. After this the user must re-authenticate. */
    accessTokenTtlMinutes: number;
    /** Hard cap on a session, even with activity. */
    sessionTtlHours: number;
    /** Idle time before the session is considered stale. */
    idleTimeoutMinutes: number;
    /** Show a warning this many minutes before expiry. */
    expiryWarningMinutes: number;
    issuer: string;
    /** Demo-only credential accepted by the mock auth service. */
    demoPassword: string;
    /** Discord OAuth (production). Configured via server env vars. */
    discord: { redirectPath: string; scope: string; stateTtlSeconds: number };
  };

  /** Identity used while the backend is not connected (demo/beta only). */
  demoUser: { id: string; username: string; displayName: string; role: Role };

  features: {
    demoMode: boolean;
    demoLogin: boolean;
    discordLogin: boolean;
    showManagement: boolean;
    showAnalytics: boolean;
    showTraining: boolean;
    demoRoleSwitcher: boolean;
    impersonation: boolean;
  };

  mock: { minDelayMs: number; maxDelayMs: number; seedVersion: number };
  storage: Record<string, string>;
}

const environment = (process.env.NEXT_PUBLIC_APP_ENV as AppEnvironment | undefined) ?? "demo";
const isProduction = environment === "production";

/** Current dashboard version, surfaced on the changelog page. */
export const DASHBOARD_VERSION = "2.1.0";

export const APP_CONFIG: AppConfig = {
  appName: "Pride Haven Staff Portal",
  shortName: "Pride Haven",
  orgName: "Pride Haven",
  tagline: "The official headquarters of the Pride Haven staff team.",

  environment,
  environmentLabel: environment === "beta" ? "Beta environment" : "Demo environment",

  api: { baseUrl: process.env.NEXT_PUBLIC_API_BASE_URL ?? "/api" },

  auth: {
    // PH_TOKEN_COOKIE, when set, is honored consistently by the middleware AND the
    // server auth code (both read this value). Defaults to "ph_token".
    cookieName: (process.env.PH_TOKEN_COOKIE ?? "").trim() || "ph_token",
    oauthStateCookieName: "ph_oauth_state",
    impersonationCookieName: "ph_impersonating",
    accessTokenTtlMinutes: parsePolicyNumber(process.env.NEXT_PUBLIC_TOKEN_TTL_MINUTES, 60),
    sessionTtlHours: parsePolicyNumber(process.env.NEXT_PUBLIC_SESSION_TTL_HOURS, 12),
    idleTimeoutMinutes: parsePolicyNumber(process.env.NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES, 45),
    expiryWarningMinutes: 5,
    issuer: "pridehaven-staff-portal",
    demoPassword: "pridehaven",
    discord: { redirectPath: "/api/auth/discord/callback", scope: "identify email", stateTtlSeconds: 600 },
  },

  demoUser: { id: "PH-0001", username: "carlos", displayName: "Carlos", role: "owner" },

  features: {
    demoMode: !isProduction,
    demoLogin: !isProduction,
    discordLogin: isProduction,
    showManagement: true,
    showAnalytics: true,
    showTraining: true,
    demoRoleSwitcher: !isProduction,
    impersonation: true,
  },

  // Bump when the mock state shape changes so stored demo data is reseeded.
  // 11: acknowledgement and isolated-draft collaboration shape.
  mock: { minDelayMs: 200, maxDelayMs: 560, seedVersion: 12 },

  storage: {
    session: "ph.session",
    theme: "ph.theme",
    accentVars: "ph.accent-vars",
    accentId: "ph.accent-id",
    accentCustom: "ph.accent-custom",
    palette: "ph.palette",
    paletteCustom: "ph.palette-custom",
    appearance: "ph.appearance",
    // Cache is only restored for the authenticated account that wrote it.
    appearanceOwner: "ph.appearance-owner",
    language: "ph.language",
    mockStore: "ph.mock-store",
    sidebar: "ph.sidebar-collapsed",
    prefs: "ph.preferences",
    demoRole: "ph.demo-role",
    impersonation: "ph.impersonation",
  },
};

/** True when the portal runs on the mock service layer with demo credentials. */
export const IS_DEMO = !isProduction;
export const IS_BETA = environment === "beta";
export const IS_PRODUCTION = isProduction;
/** Whether the login screen should advertise the demo/beta environment. */
export const SHOW_DEMO_UI = !isProduction;

"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { APP_CONFIG, IS_PRODUCTION } from "@/config/app.config";
import { ACCENTS, customAccent, findAccent, isGradientAccent, type AccentDef } from "@/config/accents";
import { CUSTOM_PALETTE_ID, findPalette } from "@/config/themes";
import { DEFAULT_EFFECTS, findBackground } from "@/config/backgrounds";
import type { AppearanceSettings } from "@/lib/types";
import { normalizeAppearance } from "@/lib/appearance";
export { normalizeAppearance } from "@/lib/appearance";
import { setSessionMedia } from "@/lib/media-session";
import { translate } from "@/lib/i18n";
import { darken, isHex, lighten, readableAccent, shiftHue } from "@/lib/color";
import { setTimeFormatPreference } from "@/lib/utils";
import {setDateFormatPreference} from "@/lib/utils";
import {type DateFormat} from "@/lib/dates";
import { settingsService } from "@/services";

export type ThemeMode = "dark" | "light" | "system";

export interface ThemeContextValue {
  theme: ThemeMode;
  resolvedTheme: "dark" | "light";
  setTheme(mode: ThemeMode): void;

  accentId: string;
  accentCustom: string | null;
  accent: AccentDef;
  setAccent(id: string, customHex?: string | null): void;

  paletteId: string;
  paletteCustom: string | null;
  setPalette(id: string, customTint?: string | null): void;

  appearance: AppearanceSettings;
  /** Only the authenticated portal layout may hydrate account appearance. */
  activateAppearance(accountId: string): void;
  /** Drop account appearance from rendered state without changing saved settings. */
  deactivateAppearance(): void;
  setAppearance(patch: Partial<AppearanceSettings>): void;
  /** Confirm a background change with the existing settings service before
   * displaying it as saved. Errors propagate to the Background UI. */
  saveAppearance(patch: Partial<AppearanceSettings>): Promise<void>;
  /** Adopt a server-authoritative appearance returned by preset edit/delete. */
  adoptAppearance(value: AppearanceSettings): void;
  reduceMotion: boolean;
  setReduceMotion(v: boolean): void;

  dateFormat:DateFormat; setDateFormat(value:DateFormat):Promise<void>;
  language: string;
  setLanguage(code: string): void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const resolveMode = (mode: ThemeMode): "dark" | "light" =>
  mode === "system" ? (typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : mode;

const read = <T,>(key: string, fallback: T): T => {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    const raw = window.localStorage.getItem(key);
    return (raw as T) ?? fallback;
  }
};
const patchedAppearance = (current: AppearanceSettings, patch: Partial<AppearanceSettings>): AppearanceSettings => ({
  ...current, ...patch, backToTop: { ...current.backToTop, ...(patch.backToTop ?? {}) },
});

const write = (key: string, value: unknown) => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, typeof value === "string" ? value : JSON.stringify(value));
  } catch {
    /* ignore */
  }
};

function reportSettingsSaveError(cause: unknown): void {
  if (typeof window === "undefined") return;
  const message = cause instanceof Error ? cause.message : "Saved settings could not be updated.";
  window.dispatchEvent(new CustomEvent("ph:settings-save-error", { detail: { message } }));
}

/** The cache is an optimization, never an unauthenticated source of appearance.
 * Write the owner only after the image (including legacy data URLs) succeeds. */
const cacheAppearance = (accountId: string, appearance: AppearanceSettings) => {
  try {
    window.localStorage.setItem(APP_CONFIG.storage.appearance, JSON.stringify(appearance));
    window.localStorage.setItem(APP_CONFIG.storage.appearanceOwner, accountId);
  } catch {
    // A failed quota write must not reassign another account's cached image.
    try { window.localStorage.removeItem(APP_CONFIG.storage.appearanceOwner); } catch { /* storage unavailable */ }
  }
};

const applyAppearanceAttributes = (appearance: AppearanceSettings) => {
  const root = document.documentElement;
  root.setAttribute("data-scrollbars", appearance.scrollbars);
  root.setAttribute("data-density", appearance.density);
  root.setAttribute("data-reduce-motion", String(appearance.reduceMotion));
  root.setAttribute("data-effects", appearance.effects ?? "enabled");
  root.style.setProperty("--effects-intensity", String(Math.min(1.4, Math.max(0.5, appearance.effectsIntensity ?? 1))));
  root.setAttribute("data-sidebar", appearance.sidebarOrientation ?? "left");
  root.setAttribute("data-url-bar", String(appearance.urlBar));
  setTimeFormatPreference(appearance.timeFormat);
};

/** Computes every accent-driven CSS variable from a single gradient definition. */
export function accentVars(def: AccentDef, dark: boolean): Record<string, string> {
  const base = dark ? lighten(def.from, 0.28) : def.from;
  return {
    "--brand-from": def.from,
    "--brand-to": def.to,
    "--accent": readableAccent(base, dark),
    "--accent-2": readableAccent(dark ? lighten(def.to, 0.28) : def.to, dark),
    "--accent-3": readableAccent(shiftHue(def.from, 40), dark),
    "--accent-4": readableAccent(shiftHue(def.to, -40), dark),
  };
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() => read<ThemeMode>(APP_CONFIG.storage.theme, "dark"));
  const [resolvedTheme, setResolved] = useState<"dark" | "light">(() => resolveMode(read<ThemeMode>(APP_CONFIG.storage.theme, "dark")));
  const [accentId, setAccentId] = useState<string>(() => read<string>(APP_CONFIG.storage.accentId, "pride"));
  const [accentCustom, setAccentCustom] = useState<string | null>(() => read<string | null>(APP_CONFIG.storage.accentCustom, null));
  const [paletteId, setPaletteId] = useState<string>(() => read<string>(APP_CONFIG.storage.palette, "midnight"));
  const [paletteCustom, setPaletteCustom] = useState<string | null>(() => read<string | null>(APP_CONFIG.storage.paletteCustom, null));
  // Server and first client paint must match. Reading a custom background from
  // localStorage during render makes hydration replace the entire dashboard
  // after reload (the server rendered Aurora, the browser rendered an image).
  // Restore the cached preference immediately after hydration instead.
  const [appearance, setAppearanceState] = useState<AppearanceSettings>(() => normalizeAppearance(null));
  const appearanceRef = useRef(appearance);
  const appearanceVersion = useRef(0);
  const activeAppearanceAccount = useRef<string | null>(null);
  const appearanceSession = useRef(0);
  const loadSequence = useRef(0);
  const settingsLoadError = useRef<string | null>(null);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  // Language always starts as English so server rendered markup and the first
  // client render match exactly; the saved preference applies right after mount.
  const [dateFormat,setFormatState]=useState<DateFormat>("MM-DD-YYYY");
  const adoptFormat=(format:DateFormat)=>{setDateFormatPreference(format);setFormatState(format);};
  const [language, setLanguageState] = useState<string>("en");

  const accent = useMemo<AccentDef>(() => {
    if (accentId === "custom" && accentCustom && isHex(accentCustom)) {
      return customAccent(accentCustom);
    }
    return findAccent(accentId) ?? ACCENTS[0]!;
  }, [accentId, accentCustom]);

  /* ---- account appearance is activated only by authenticated portal auth ---- */
  const loadAccountSettings = useCallback((accountId: string) => {
    const request = ++loadSequence.current;
    const version = appearanceVersion.current;
    void settingsService.load().then((remote) => {
      // A public navigation, sign-out, account switch or newer edit/load wins
      // over any response that was already in flight.
      if (!remote || activeAppearanceAccount.current !== accountId || request !== loadSequence.current || version !== appearanceVersion.current) return;
      settingsLoadError.current = null;
      const next = normalizeAppearance({ ...appearanceRef.current, ...remote.appearance });
      appearanceRef.current = next;
      appearanceVersion.current++;
      setAppearanceState(next);
      cacheAppearance(accountId, next);
      if (remote.theme) setThemeState(remote.theme);
      if (remote.accentId) setAccentId(remote.accentId);
      setAccentCustom(remote.accentCustom ?? null);
      if (remote.paletteId) setPaletteId(remote.paletteId);
      setPaletteCustom(remote.paletteCustom ?? null);
      adoptFormat(remote.dateFormat??"MM-DD-YYYY");
      if (remote.language) setLanguageState(remote.language);
    }).catch((cause: unknown) => {
      if (activeAppearanceAccount.current !== accountId || request !== loadSequence.current) return;
      const message = cause instanceof Error ? cause.message : "Saved account settings could not be loaded.";
      const fingerprint = `${accountId}:${message}`;
      if (settingsLoadError.current === fingerprint || typeof window === "undefined") return;
      settingsLoadError.current = fingerprint;
      window.dispatchEvent(new CustomEvent("ph:settings-load-error", { detail: { message } }));
    });
  }, []);

  const activateAppearance = useCallback((accountId: string) => {
    if (!accountId || activeAppearanceAccount.current === accountId) return;
    adoptFormat("MM-DD-YYYY");
    activeAppearanceAccount.current = accountId;
    ++appearanceSession.current;
    ++loadSequence.current;
    // Old/unowned caches are left untouched but never displayed. The service
    // remains authoritative and restores even legacy data-URL backgrounds.
    const owner = read<string | null>(APP_CONFIG.storage.appearanceOwner, null);
    const cached = owner === accountId ? read<Partial<AppearanceSettings> | null>(APP_CONFIG.storage.appearance, null) : null;
    const next = normalizeAppearance(cached);
    appearanceRef.current = next;
    appearanceVersion.current++;
    setAppearanceState(next);
    loadAccountSettings(accountId);
  }, [loadAccountSettings]);

  const deactivateAppearance = useCallback(() => {
    if (activeAppearanceAccount.current === null) return;
    adoptFormat("MM-DD-YYYY");
    activeAppearanceAccount.current = null;
    ++appearanceSession.current;
    ++loadSequence.current;
    const next = normalizeAppearance(null);
    appearanceRef.current = next;
    appearanceVersion.current++;
    // Reset document preferences before the public page can paint; do not touch
    // the cache, per-account service settings or saved preset collection.
    applyAppearanceAttributes(next);
    setAppearanceState(next);
    setSessionMedia(null);
  }, []);

  useEffect(() => {
    const stored = read<string>(APP_CONFIG.storage.language, "en");
    const id = stored !== "en" ? window.setTimeout(() => setLanguageState(stored), 0) : null;
    const onImpersonationChanged = () => {
      if (activeAppearanceAccount.current) loadAccountSettings(activeAppearanceAccount.current);
    };
    const onFocus = () => {
      if (document.visibilityState === "visible" && activeAppearanceAccount.current) loadAccountSettings(activeAppearanceAccount.current);
    };
    window.addEventListener("ph:impersonation-changed" as never, onImpersonationChanged);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      if (id !== null) window.clearTimeout(id);
      window.removeEventListener("ph:impersonation-changed" as never, onImpersonationChanged);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [loadAccountSettings]);

  /* ---- mode ---- */
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const r = resolveMode(theme);
      setResolved(r);
      root.classList.toggle("dark", r === "dark");
    };
    apply();
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);

  /* ---- accent ---- */
  useEffect(() => {
    const vars = accentVars(accent, resolvedTheme === "dark");
    const root = document.documentElement;
    Object.entries(vars).forEach(([k, v]) => root.style.setProperty(k, v));
    root.setAttribute("data-accent", accentId);
    // Gradient identities (Pride / flag / custom) opt into the slow brand-shift
    // animation via this attribute; solid accents never animate.
    root.setAttribute("data-accent-gradient", String(isGradientAccent(accent)));
    // Persist the computed vars so the pre-hydration boot script can apply them verbatim.
    write(APP_CONFIG.storage.accentVars, { vars, dark: resolvedTheme === "dark" });
  }, [accent, accentId, resolvedTheme]);

  /* ---- palette ---- */
  useEffect(() => {
    const root = document.documentElement;
    if (paletteId === CUSTOM_PALETTE_ID && paletteCustom && isHex(paletteCustom)) {
      root.setAttribute("data-palette", "custom");
      root.style.setProperty("--tint", paletteCustom);
    } else {
      const preset = findPalette(paletteId);
      root.setAttribute("data-palette", paletteId);
      root.style.setProperty("--tint", preset?.tint ?? "#7c3aed");
    }
  }, [paletteId, paletteCustom]);

  /* ---- appearance ---- */
  useEffect(() => {
    applyAppearanceAttributes(appearance);
    document.documentElement.setAttribute("lang", language === "tl" ? "tl" : language);
  }, [appearance, language]);

  const setTheme = useCallback((mode: ThemeMode) => {
    write(APP_CONFIG.storage.theme, mode);
    setThemeState(mode);
    if (activeAppearanceAccount.current) void settingsService.saveTheme({ theme: mode }).catch(reportSettingsSaveError);
  }, []);
  const setAccent = useCallback((id: string, customHex: string | null = null) => {
    setAccentId(id);
    setAccentCustom(customHex);
    write(APP_CONFIG.storage.accentId, id);
    write(APP_CONFIG.storage.accentCustom, customHex);
    if (activeAppearanceAccount.current) void settingsService.saveTheme({ accentId: id, accentCustom: customHex }).catch(reportSettingsSaveError);
  }, []);
  const setPalette = useCallback((id: string, customTint: string | null = null) => {
    setPaletteId(id);
    setPaletteCustom(customTint);
    write(APP_CONFIG.storage.palette, id);
    write(APP_CONFIG.storage.paletteCustom, customTint);
    if (activeAppearanceAccount.current) void settingsService.saveTheme({ paletteId: id, paletteCustom: customTint }).catch(reportSettingsSaveError);
  }, []);
  // Serialize whole-appearance PUTs. A queued save from a previous session
  // must never run using the next account's credentials.
  const persistAppearance = useCallback((next: AppearanceSettings) => {
    const accountId = activeAppearanceAccount.current;
    const session = appearanceSession.current;
    if (!accountId) return Promise.reject(new Error("Sign in to save your appearance."));
    const task = saveQueue.current.then(() => {
      if (activeAppearanceAccount.current !== accountId || appearanceSession.current !== session) throw new Error("Your session changed. Please try again.");
      return settingsService.saveAppearance(next);
    });
    saveQueue.current = task.catch(() => undefined);
    return task;
  }, []);
  const adoptAppearance = useCallback((value: AppearanceSettings) => {
    const accountId = activeAppearanceAccount.current;
    if (!accountId) return;
    const next = normalizeAppearance(value);
    appearanceRef.current = next;
    appearanceVersion.current++;
    setAppearanceState(next);
    cacheAppearance(accountId, next);
  }, []);
  const setAppearance = useCallback((patch: Partial<AppearanceSettings>) => {
    if (!activeAppearanceAccount.current) return;
    const next = patchedAppearance(appearanceRef.current, patch);
    adoptAppearance(next); // original optimistic behavior for unrelated settings
    void persistAppearance(next).catch(reportSettingsSaveError);
  }, [adoptAppearance, persistAppearance]);
  const saveAppearance = useCallback(async (patch: Partial<AppearanceSettings>) => {
    const accountId = activeAppearanceAccount.current;
    const version = appearanceVersion.current;
    const next = patchedAppearance(appearanceRef.current, patch);
    await persistAppearance(next);
    if (accountId === activeAppearanceAccount.current && version === appearanceVersion.current) adoptAppearance(next);
  }, [adoptAppearance, persistAppearance]);
  const setReduceMotion = useCallback((v: boolean) => setAppearance({ reduceMotion: v }), [setAppearance]);
  const setDateFormat=useCallback(async(value:DateFormat)=>{const id=activeAppearanceAccount.current;if(!id)return;await settingsService.saveDateFormat(value);if(id===activeAppearanceAccount.current)adoptFormat(value);},[]);
  const setLanguage = useCallback((code: string) => {
    write(APP_CONFIG.storage.language, code);
    setLanguageState(code);
    if (activeAppearanceAccount.current) void settingsService.saveLanguage(code).catch(reportSettingsSaveError);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, resolvedTheme, setTheme, accentId, accentCustom, accent, setAccent, paletteId, paletteCustom, setPalette, appearance, activateAppearance, deactivateAppearance, setAppearance, saveAppearance, adoptAppearance, reduceMotion: appearance.reduceMotion, setReduceMotion, dateFormat, setDateFormat, language, setLanguage }),
    [theme, resolvedTheme, setTheme, accentId, accentCustom, accent, setAccent, paletteId, paletteCustom, setPalette, appearance, activateAppearance, deactivateAppearance, setAppearance, saveAppearance, adoptAppearance, setReduceMotion, dateFormat, setDateFormat, language, setLanguage],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** Current interface language, safe outside the provider (falls back to "en"). */
export function useLanguage(): { language: string; setLanguage(code: string): void } {
  const ctx = useTheme();
  return { language: ctx.language ?? "en", setLanguage: ctx.setLanguage };
}

/** Translate an interface string in the current language (English fallback). */
export function useT(): (key: string) => string {
  const { language } = useTheme();
  return useCallback((key: string) => translate(key, language), [language]);
}

/** Avatar shape preference, safe to call outside the provider (falls back to circle). */
export function useAvatarShape(): "circle" | "rounded" | "squircle" | "square" | "hex" {
  const ctx = useContext(ThemeContext);
  return ctx?.appearance.avatarShape ?? "circle";
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}

export { ACCENTS, DEFAULT_EFFECTS, findBackground, darken, lighten };

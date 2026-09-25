"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Bell, Check, Clock, Download, Eye, EyeOff, Film, FlaskConical, Gauge, KeyRound, Laptop, Link2, LogOut, Monitor, MonitorSmartphone, Moon, Palette, RefreshCw, ShieldCheck, Smartphone, Sun, Upload, User, Image as ImageIcon, Trash2 } from "lucide-react";
import type { AccountStatus, AppearanceSettings, Role, UserPreferences } from "@/lib/types";
import { APP_CONFIG, IS_DEMO, IS_PRODUCTION, SHOW_DEMO_UI } from "@/config/app.config";
import { ROLE_META, ROLE_ORDER, effectivePermissions, isOverrideDriven } from "@/lib/permissions";
import { SUPPORTED_LANGUAGES } from "@/lib/i18n";
import { ACCENTS, ACCENT_GROUPS, customAccent, isGradientAccent } from "@/config/accents";
import { CUSTOM_PALETTE_ID, PALETTES } from "@/config/themes";
import { BACKGROUNDS, BACKGROUND_GROUPS } from "@/config/backgrounds";
import { isHex } from "@/lib/color";
import { cn, formatClock, formatDate, formatRelative } from "@/lib/utils";
import { setSessionMedia, getSessionMedia } from "@/lib/media-session";
import { applicationsService, authService, sessionService, settingsService, uploadService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useLocalStorageState } from "@/hooks/use-misc";
import { useMinuteClock } from "@/hooks/use-clock";
import { useAuth } from "@/providers/auth-provider";
import { useTheme, useLanguage, useT, accentVars, type ThemeMode } from "@/providers/theme-provider";
import { useToast } from "@/components/ui/toast";
import { Card, CardHeader, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/tabs";
import { Field, Input, Switch, Textarea } from "@/components/ui/form";
import { SelectMenu, type SelectOption } from "@/components/ui/select-menu";
import { IconText } from "@/components/ui/icon";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/modal";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/feedback";
import { AccountStatusBadge, RoleBadge, ToneChip } from "@/components/domain/badges";
import { ProfileMedia } from "@/components/domain/profile-media";
import { TimezoneSelect } from "@/components/domain/timezone-select";
import { RequirePermission } from "@/components/domain/require-permission";
import { BackToToolsLink } from "@/components/domain/tool-page";
import { BackgroundMedia, CoverImage } from "@/components/ui/media";

type Section = "account" | "appearance" | "interface" | "background" | "notifications" | "permissions" | "security" | "demo";
const DEFAULT_PREFS: UserPreferences = { notifications: { announcements: true, evaluations: true, training: true, birthdays: true, requests: true, security: true } };

export default function SettingsPage() {
  return (
    <RequirePermission permission="view:settings">
      <Settings />
    </RequirePermission>
  );
}

/** Deep-link contract used by the Tools hub: `?section=<id>&from=tools`. */
const SETTINGS_SECTIONS: readonly Section[] = ["account", "appearance", "interface", "background", "notifications", "permissions", "security", "demo"];

function readSettingsLink(): { section: Section | null; fromTools: boolean } {
  if (typeof window === "undefined") return { section: null, fromTools: false };
  const params = new URLSearchParams(window.location.search);
  const requested = params.get("section");
  return {
    section: SETTINGS_SECTIONS.includes(requested as Section) ? (requested as Section) : null,
    fromTools: params.get("from") === "tools",
  };
}

function Settings() {
  const t = useT();
  // Read once on mount: the Tools hub links here with ?section=appearance&from=tools so the
  // Appearance Studio card lands on the right section and keeps the shared back link.
  const [hubLink] = useState(readSettingsLink);
  const [section, setSection] = useState<Section>(hubLink.section ?? "account");
  const sections: Array<{ id: Section; label: string; icon: typeof User; show: boolean }> = [
    { id: "account", label: t("settings.section.account"), icon: User, show: true },
    { id: "appearance", label: t("settings.section.appearance"), icon: Palette, show: true },
    { id: "interface", label: "Interface", icon: MonitorSmartphone, show: true },
    { id: "background", label: t("settings.section.background"), icon: ImageIcon, show: true },
    { id: "notifications", label: t("settings.section.notifications"), icon: Bell, show: true },
    { id: "permissions", label: t("settings.section.permissions"), icon: ShieldCheck, show: true },
    { id: "security", label: t("settings.section.security"), icon: KeyRound, show: true },
    { id: "demo", label: t("settings.section.demo"), icon: FlaskConical, show: SHOW_DEMO_UI && APP_CONFIG.features.demoRoleSwitcher },
  ];
  const visible = sections.filter((s) => s.show);
  return (
    <div>
      {hubLink.fromTools && <BackToToolsLink />}
      <PageHeader eyebrow={hubLink.fromTools ? "Tools" : "You"} title={hubLink.fromTools ? "Appearance Studio" : "Settings"} description="Your account, how the portal looks and feels, what you're notified about, what you're allowed to do, and how your access is secured." />
      {IS_PRODUCTION && <p className="mb-5 rounded-xl border border-border p-3 text-sm text-muted">Account, appearance, background, notification and language preferences are saved to your account and follow you across devices. Permissions and security are enforced by the server.</p>}
      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4 lg:sticky lg:top-6 lg:mx-0 lg:max-h-[calc(100dvh-3rem)] lg:flex-col lg:self-start lg:overflow-y-auto lg:px-0">
          {visible.map((s) => (
            <button key={s.id} type="button" onClick={() => setSection(s.id)} aria-current={section === s.id ? "page" : undefined} className={cn("flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition", section === s.id ? "bg-accent/12 text-fg" : "text-muted hover:bg-surface-2 hover:text-fg")}>
              <s.icon className={cn("h-4 w-4", section === s.id ? "text-accent" : "text-subtle")} />{s.label}
            </button>
          ))}
        </nav>
        <div key={section} className="min-w-0 animate-fade-in space-y-6">
          {section === "account" && <AccountSection />}
          {section === "appearance" && <AppearanceSection />}
          {section === "interface" && <InterfaceSection />}
          {section === "background" && <BackgroundSection />}
          {section === "notifications" && <NotificationsSection />}
          {section === "permissions" && <PermissionsSection />}
          {section === "security" && <SecuritySection />}
          {section === "demo" && <DemoSection />}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Account                                                            */
/* ------------------------------------------------------------------ */
function AccountSection() {
  // Account now contains only Profile settings — Privacy moved to Privacy & Security.
  return (
    <div className="space-y-5">
      <AccountProfileSection />
    </div>
  );
}

function AccountProfileSection() {
  const { user, realUser, readOnly, updateProfile } = useAuth();
  const toast = useToast();
  const [displayName, setDisplayName] = useState(user?.displayName ?? "");
  const [pronouns, setPronouns] = useState(user?.pronouns ?? "");
  const [bio, setBio] = useState(user?.bio ?? "");
  const [timezone, setTimezone] = useState(user?.timezone ?? "UTC");
  const [avatar, setAvatar] = useState(user?.avatar ?? "");
  const [banner, setBanner] = useState(user?.banner ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  const dirty = displayName !== user.displayName || pronouns !== user.pronouns || bio !== user.bio || timezone !== user.timezone || (avatar || null) !== user.avatar || (banner || null) !== user.banner;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (displayName.trim().length < 2) return setError("Display name must be at least 2 characters.");
    if (bio.length > 240) return setError("Bio must be 240 characters or fewer.");
    const validMedia = (value: string) => !value || /^https?:\/\//.test(value) || /^data:image\//.test(value);
    if (!validMedia(avatar) || !validMedia(banner)) return setError("Profile images must be full http(s) URLs or supported image uploads.");
    setError(null);
    setBusy(true);
    try {
      await updateProfile({ displayName: displayName.trim(), pronouns: pronouns.trim(), bio: bio.trim(), timezone, avatar: avatar.trim() || null, banner: banner.trim() || null });
      toast.success("Settings saved", "Your profile has been updated.");
    } catch (err) {
      toast.error("Unable to save changes", err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="space-y-5" onSubmit={save} noValidate>
      <Card>
        <CardHeader title="Profile" description="How you appear to the rest of the staff team." action={readOnly ? <Badge tone="warning">Read-only while impersonating</Badge> : undefined} />
        <div className="space-y-5">
          <ProfileMedia
            role={user.role}
            name={displayName || user.displayName}
            avatar={avatar || null}
            banner={banner || null}
            onAvatar={(v) => setAvatar(v ?? "")}
            onBanner={(v) => setBanner(v ?? "")}
            disabled={readOnly}
          />
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <RoleBadge role={user.role} />
            <AccountStatusBadge status={user.account.status} />
            <ToneChip color="#a1a1aa" size="sm">Mod ID {user.modId}</ToneChip>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Display name" htmlFor="st-name" required><Input id="st-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} disabled={readOnly} /></Field>
            <Field label="Pronouns" htmlFor="st-pronouns"><Input id="st-pronouns" value={pronouns} onChange={(e) => setPronouns(e.target.value)} disabled={readOnly} /></Field>
            <Field label="Bio" htmlFor="st-bio" hint={`${bio.length}/240`}><Textarea id="st-bio" rows={3} value={bio} onChange={(e) => setBio(e.target.value)} disabled={readOnly} /></Field>
            <Field label="Time zone" hint="Used for dates and times across the portal where a zone applies.">
              <TimezoneSelect value={timezone} onChange={setTimezone} disabled={readOnly} />
            </Field>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <div className="text-xs text-muted">Mod ID <span className="font-mono text-fg">{user.modId}</span> · Website username <span className="font-mono text-fg">@{user.username}</span> · Discord <span className="font-mono text-fg">@{user.discordUsername || "not linked"}</span></div>
          <div className="flex items-center gap-3">
            {error && <span role="alert" className="text-sm text-danger">{error}</span>}
            <Button type="submit" loading={busy} disabled={!dirty || readOnly} leftIcon={<Check className="h-4 w-4" />}>Save changes</Button>
          </div>
        </div>
        {realUser && realUser.id !== user.id && <p className="mt-3 text-xs text-subtle">Profile edits apply to your own account ({realUser.displayName}); impersonation is read-only.</p>}
      </Card>

      <LanguageCard />
    </form>
  );
}

function AccountPrivacySection() {
  const { user, readOnly, updateProfile } = useAuth();
  const toast = useToast();
  const privacy = useAsync(() => applicationsService.getPrivacy(), [], { enabled: !readOnly });
  const [savingHistory, setSavingHistory] = useState(false);
  const [savingBirthday, setSavingBirthday] = useState(false);

  const saveHistory = async (showHistory: boolean) => {
    setSavingHistory(true);
    try {
      const next = await applicationsService.setPrivacy(showHistory);
      privacy.setData(next);
      toast.success(showHistory ? "Application history shared" : "Application history hidden", showHistory
        ? "Authorized staff can view linked snapshots when they also have application-history permission."
        : "Your application history is private again, except for separately authorized and audited bypass access.");
    } catch (error) {
      toast.error("Unable to update privacy", error instanceof Error ? error.message : undefined);
    } finally {
      setSavingHistory(false);
    }
  };

  const saveBirthdayVisibility = async (birthdayVisible: boolean) => {
    if (!user || readOnly) return;
    setSavingBirthday(true);
    try {
      await updateProfile({ birthdayVisible });
      toast.success(birthdayVisible ? "Birthday visibility enabled" : "Birthday hidden", birthdayVisible
        ? "Your birthday can appear on the Birthdays page and calendar."
        : "Your birthday is hidden from other staff on the Birthdays page and calendar.");
    } catch (error) {
      toast.error("Unable to update birthday privacy", error instanceof Error ? error.message : undefined);
    } finally {
      setSavingBirthday(false);
    }
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Application history privacy" description="Choose whether linked application snapshots may be viewed from your staff profile." icon={ShieldCheck} action={readOnly ? <Badge tone="warning">Read-only while impersonating</Badge> : undefined} />
        {readOnly
          ? <p className="rounded-lg border border-amber-500/25 bg-amber-500/8 px-3 py-3 text-sm leading-6 text-amber-900 dark:text-amber-200" role="status">Privacy controls apply only to your own account. They are hidden during impersonation; no target profile’s privacy setting is displayed.</p>
          : privacy.loading && !privacy.data
            ? <p className="text-sm text-muted" role="status" aria-live="polite">Loading your privacy setting…</p>
            : privacy.error && !privacy.data
              ? <ErrorState compact title="Privacy setting unavailable" description={privacy.error} onRetry={privacy.reload} />
              : privacy.data
                ? <div className="space-y-4">
                  <div className="rounded-xl border border-border bg-surface-2/60 p-4">
                    <Switch
                      checked={privacy.data.showHistory}
                      onChange={(value) => void saveHistory(value)}
                      disabled={savingHistory || !privacy.data.editable}
                      label="Let authorized staff view my application history"
                      description="This applies only to linked application snapshots. You can change it at any time."
                    />
                  </div>
                  <p className="text-xs leading-5 text-muted">Application-history responses remain private by default. Sharing still requires the separate view permission; a privacy-bypass permission is independently granted and audited. Your own history remains available to you.</p>
                  {privacy.error && <ErrorState compact title="Couldn’t refresh privacy settings" description={privacy.error} onRetry={privacy.reload} />}
                </div>
                : <ErrorState compact title="Privacy setting unavailable" description="The privacy setting could not be loaded." onRetry={privacy.reload} />}
      </Card>

      <Card>
        <CardHeader title="Birthday visibility" description="Control whether your birthday appears to other staff on the Birthdays page and calendar." icon={User} action={readOnly ? <Badge tone="warning">Read-only while impersonating</Badge> : undefined} />
        {readOnly
          ? <p className="rounded-lg border border-amber-500/25 bg-amber-500/8 px-3 py-3 text-sm leading-6 text-amber-900 dark:text-amber-200" role="status">Birthday privacy controls are hidden during impersonation; only your own account’s setting may be viewed or changed.</p>
          : user
            ? <div className="rounded-xl border border-border bg-surface-2/60 p-4">
              <Switch
                checked={user.birthdayVisible}
                onChange={(value) => void saveBirthdayVisibility(value)}
                disabled={savingBirthday}
                label="Show my birthday"
                description="When off, your date is hidden from other staff unless they have the separate sensitive-information permission."
              />
            </div>
            : <p className="text-sm text-muted" role="status">Your account settings are unavailable.</p>}
      </Card>
    </div>
  );
}

/** Interface language (4H): English default, persisted per account. */
function LanguageCard() {
  const { language, setLanguage } = useLanguage();
  const toast = useToast();
  return (
    <Card>
      <CardHeader title="Language" description="Interface language. Content written by members (bios, notes, announcements) stays exactly as authored. Untranslated strings fall back to English." />
      <div className="grid gap-2 sm:grid-cols-3">
        {SUPPORTED_LANGUAGES.map((l) => (
          <button key={l.code} type="button" onClick={() => { setLanguage(l.code); toast.success(`Language: ${l.label}`); }} aria-pressed={language === l.code}
            className={cn("rounded-xl border p-3 text-left transition hover:-translate-y-0.5", language === l.code ? "border-accent/60 bg-accent/8 ring-1 ring-accent/30" : "border-border hover:border-border-strong hover:bg-surface-2")}>
            <span className="block text-sm font-semibold text-fg">{l.label}</span>
            <span className="mt-0.5 block text-[11px] text-muted">{l.code === "en" ? "Full coverage" : `Partial coverage (~${Math.round(l.coverage * 100)}%) with English fallback`}</span>
          </button>
        ))}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/*  Appearance                                                         */
/* ------------------------------------------------------------------ */
function InterfaceSection() {
  const { appearance, setAppearance } = useTheme();
  const toast = useToast();
  return (
    <>
      <Card>
        <CardHeader title="Interface" description="Scrollbars, density and the URL bar." />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Field label="Scrollbars" hint="Hidden by default; accent tinting follows your accent colour.">
            <SelectMenu ariaLabel="Scrollbar style" value={appearance.scrollbars} onChange={(v) => setAppearance({ scrollbars: v })} options={[{ value: "hidden", label: "Hidden", description: "No visible scrollbars anywhere" }, { value: "default", label: "Default", description: "Subtle neutral scrollbars" }, { value: "accent", label: "Accent coloured", description: "Scrollbars follow your accent" }]} />
          </Field>
          <Field label="Density">
            <SelectMenu ariaLabel="Interface density" value={appearance.density} onChange={(v) => setAppearance({ density: v })} options={[{ value: "comfortable", label: "Comfortable", description: "Default spacing" }, { value: "compact", label: "Compact", description: "Tighter spacing, more on screen" }]} />
          </Field>
          <Field label="Time format" hint="Examples show your device's actual local time and update every minute.">
            <TimeFormatSelect value={appearance.timeFormat} onChange={(v) => setAppearance({ timeFormat: v })} />
          </Field>
          <Field label="Week starts on" hint="Used by the calendar and birthday views.">
            <SelectMenu ariaLabel="Week start" value={appearance.weekStartsOn} onChange={(v) => setAppearance({ weekStartsOn: v })} options={[{ value: "sunday", label: "Sunday" }, { value: "monday", label: "Monday" }]} />
          </Field>
          <Field label="Profile picture shape" hint="Applies to every avatar in the portal.">
            <SelectMenu ariaLabel="Avatar shape" value={appearance.avatarShape} onChange={(v) => setAppearance({ avatarShape: v })} options={[{ value: "circle", label: "Circle" }, { value: "rounded", label: "Rounded square" }, { value: "squircle", label: "Squircle" }, { value: "square", label: "Square" }, { value: "hex", label: "Hexagon" }]} />
          </Field>
          <Field label="Navigation position" hint="Where the persistent sidebar docks on desktop.">
            <SelectMenu ariaLabel="Navigation position" value={appearance.sidebarOrientation} onChange={(v) => { setAppearance({ sidebarOrientation: v }); toast.success(`Navigation moved to the ${v} side`); }} options={[{ value: "left", label: "Left (default)" }, { value: "right", label: "Right" }]} />
          </Field>
        </div>
        <div className="mt-4 grid gap-3 border-t border-border pt-4">
          <Switch checked={appearance.urlBar} onChange={(v) => setAppearance({ urlBar: v })} label="Show URL / breadcrumb bar" description="Displays the current route and breadcrumb trail under the top navigation. Off by default." />
          <Switch checked={appearance.compactTables} onChange={(v) => setAppearance({ compactTables: v })} label="Compact tables" description="Reduce row height in data tables." />
          <Switch checked={appearance.confirmDestructive} onChange={(v) => setAppearance({ confirmDestructive: v })} label="Confirm destructive actions" description="Always ask before removing staff, denying requests or clearing data." />
          <Switch checked={appearance.autoMarkAnnouncementsRead} onChange={(v) => setAppearance({ autoMarkAnnouncementsRead: v })} label="Auto-mark announcements read" description="Mark announcements as read when you expand them." />
        </div>
      </Card>

      <Card>
        <CardHeader title="Back to top" description="A floating shortcut that appears once you scroll down, and returns you to the top with a smooth animation." />
        <Switch checked={appearance.backToTop.enabled} onChange={(v) => setAppearance({ backToTop: { ...appearance.backToTop, enabled: v } })} label="Enable the back-to-top button" description="Disabled by default. It follows your accent colour and never overlaps the sidebar or navigation." />
        {appearance.backToTop.enabled && (
          <div className="mt-4 grid gap-4 border-t border-border pt-4 sm:grid-cols-3">
            <Field label="Position">
              <SelectMenu ariaLabel="Button position" value={appearance.backToTop.position} onChange={(v) => setAppearance({ backToTop: { ...appearance.backToTop, position: v } })} options={[{ value: "bottom-right", label: "Bottom right" }, { value: "bottom-left", label: "Bottom left" }, { value: "bottom-center", label: "Bottom centre" }]} />
            </Field>
            <Field label="Icon">
              <SelectMenu ariaLabel="Button icon" value={appearance.backToTop.icon} onChange={(v) => setAppearance({ backToTop: { ...appearance.backToTop, icon: v } })} options={[{ value: "arrow", label: "Arrow" }, { value: "chevron", label: "Chevron" }, { value: "caret", label: "Caret" }, { value: "rocket", label: "Rocket" }]} />
            </Field>
            <Field label="Shape">
              <SelectMenu ariaLabel="Button shape" value={appearance.backToTop.shape} onChange={(v) => setAppearance({ backToTop: { ...appearance.backToTop, shape: v } })} options={[{ value: "circle", label: "Circle" }, { value: "rounded", label: "Rounded" }, { value: "square", label: "Square" }, { value: "pill", label: "Pill" }]} />
            </Field>
          </div>
        )}
      </Card>
    </>
  );
}

function AppearanceSection() {
  const { theme, setTheme, accentId, accentCustom, setAccent, paletteId, paletteCustom, setPalette, appearance, setAppearance, resolvedTheme } = useTheme();
  const toast = useToast();
  const [hex, setHex] = useState(accentCustom ?? "#7c3aed");
  const [tint, setTint] = useState(paletteCustom ?? "#7c3aed");
  const modes: Array<{ id: ThemeMode; label: string; icon: typeof Sun; desc: string }> = [
    { id: "dark", label: "Dark", icon: Moon, desc: "The signature Pride Haven look." },
    { id: "light", label: "Light", icon: Sun, desc: "Bright and easy in daylight." },
    { id: "system", label: "System", icon: Monitor, desc: "Follow your device setting." },
  ];

  return (
    <>
      <Card>
        <CardHeader title="Theme mode" description="Dark, light or follow the system. Both themes are fully designed." />
        <div className="grid gap-3 sm:grid-cols-3">
          {modes.map((m) => (
            <button key={m.id} type="button" onClick={() => { setTheme(m.id); toast.success(`${m.label} theme enabled`); }} aria-pressed={theme === m.id} className={cn("rounded-2xl border p-4 text-left transition hover:-translate-y-0.5", theme === m.id ? "border-accent/60 bg-accent/8 ring-1 ring-accent/30" : "border-border hover:border-border-strong hover:bg-surface-2")}>
              <div className={cn("mb-3 h-16 rounded-xl border border-border", m.id === "dark" ? "bg-[#100f19]" : m.id === "light" ? "bg-white" : "bg-gradient-to-r from-white to-[#100f19]")}>
                <div className="flex h-full items-end gap-1 p-2"><span className="h-2 w-8 rounded bg-brand" /><span className="h-2 w-5 rounded bg-border-strong" /></div>
              </div>
              <p className="flex items-center gap-2 text-sm font-semibold text-fg"><m.icon className="h-4 w-4 text-accent" />{m.label}</p>
              <p className="mt-0.5 text-xs text-muted">{m.desc}</p>
            </button>
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader title="Palette" description="The tint mixed into every surface. Pick a preset or enter a custom colour." />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
          {PALETTES.map((p) => (
            <button key={p.id} type="button" onClick={() => setPalette(p.id)} aria-pressed={paletteId === p.id} className={cn("flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition hover:-translate-y-0.5", paletteId === p.id ? "border-accent/60 bg-accent/8 ring-1 ring-accent/30" : "border-border hover:border-border-strong hover:bg-surface-2")}>
              <span className="h-8 w-8 shrink-0 rounded-lg ring-1 ring-border-strong" style={{ background: resolvedTheme === "dark" ? `color-mix(in oklab, ${p.tint} 12%, #0b0a12)` : `color-mix(in oklab, ${p.tint} 8%, #ffffff)` }} />
              <span className="min-w-0"><span className="block truncate text-[13px] font-medium text-fg">{p.label}</span><span className="block truncate text-[11px] text-muted">{p.description}</span></span>
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-end">
          <Field label="Custom palette tint" htmlFor="st-tint" hint="Any hex. Applies instantly." className="flex-1">
            <div className="flex gap-2">
              <input id="st-tint" type="color" value={isHex(tint) ? tint : "#7c3aed"} onChange={(e) => setTint(e.target.value)} className="h-10 w-12 shrink-0 cursor-pointer rounded-xl border border-border bg-surface-2 p-1" aria-label="Custom tint colour picker" />
              <Input value={tint} onChange={(e) => setTint(e.target.value)} placeholder="#7c3aed" />
            </div>
          </Field>
          <Button variant="secondary" disabled={!isHex(tint)} onClick={() => { setPalette(CUSTOM_PALETTE_ID, tint); toast.success("Custom palette applied"); }}>Apply custom palette</Button>
        </div>
      </Card>

      <Card>
        <CardHeader title="Accent" description="Drives buttons, focus rings, charts and highlights. Accents built from two distinct hues — the Pride signature, flag identities and custom colours — are true gradients, are marked as such, and drift slowly in colour across the portal. Single-hue accents stay solid and are never labelled as gradients." />
        {ACCENT_GROUPS.map((g) => (
          <div key={g.id} className="mb-5 last:mb-0">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-subtle">{g.label}</p>
            <div className="flex flex-wrap gap-2">
              {ACCENTS.filter((a) => a.group === g.id).map((a) => {
                const active = accentId === a.id;
                const gradient = isGradientAccent(a);
                return (
                  <button key={a.id} type="button" title={a.note ?? a.label} aria-pressed={active} onClick={() => { setAccent(a.id); toast.success(`${a.label} accent applied`); }} className={cn("flex items-center gap-2 rounded-full border py-1.5 pl-1.5 pr-3 text-[13px] font-medium transition hover:-translate-y-0.5", active ? "border-accent/60 bg-accent/10 text-fg ring-1 ring-accent/30" : "border-border text-muted hover:text-fg")}>
                    <span className={cn("h-6 w-6 rounded-full ring-2 ring-surface", gradient && "outline outline-2 outline-offset-1 outline-accent/40")} style={{ background: gradient ? `linear-gradient(135deg, ${a.from}, ${a.to})` : a.from }} />
                    {a.label}
                    {gradient && <span aria-label="Gradient accent" className="rounded-full bg-accent/12 px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-accent">Gradient</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <div className="mt-5 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-end">
          <Field label="Custom accent" htmlFor="st-hex" hint="Enter any hex code — previews as a true gradient." className="flex-1">
            <div className="flex items-center gap-2">
              <input id="st-hex" type="color" value={isHex(hex) ? hex : "#7c3aed"} onChange={(e) => setHex(e.target.value)} className="h-10 w-12 shrink-0 cursor-pointer rounded-xl border border-border bg-surface-2 p-1" aria-label="Custom accent colour picker" />
              <Input value={hex} onChange={(e) => setHex(e.target.value)} placeholder="#7c3aed" invalid={!!hex && !isHex(hex)} />
              {isHex(hex) && (() => {
                const preview = customAccent(hex);
                return <span className="h-10 w-10 shrink-0 rounded-xl ring-1 ring-border-strong" style={{ background: `linear-gradient(135deg, ${preview.from}, ${preview.to})` }} aria-hidden />;
              })()}
            </div>
          </Field>
          <Button disabled={!isHex(hex)} onClick={() => { setAccent("custom", hex); toast.success("Custom accent applied"); }}>Apply accent</Button>
        </div>
        {accentId === "custom" && accentCustom && (() => {
          const def = customAccent(accentCustom);
          const isGrad = isGradientAccent(def);
          return (
            <div className="mt-3 flex items-center gap-2.5 rounded-xl border border-border bg-surface-2 p-2.5">
              <span className="h-8 w-8 shrink-0 rounded-full ring-2 ring-surface" style={{ background: isGrad ? `linear-gradient(135deg, ${def.from}, ${def.to})` : def.from }} aria-hidden />
              <p className="text-xs text-muted">Active custom accent: <span className="font-mono text-fg">{accentCustom}</span> → gradient <span className="font-mono text-fg">{def.from} → {def.to}</span> · {Object.entries(accentVars(def, resolvedTheme === "dark")).map(([k, v]) => `${k} ${v}`).join(" · ")}</p>
            </div>
          );
        })()}
      </Card>

      

      <Card>
        <CardHeader title="Motion &amp; effects" description="Full effects by default. Reduced softens motion (and follows your system preference); Disabled removes it." />
        <Field label="Animations and effects" htmlFor="st-effects">
          <SelectMenu ariaLabel="Animations and effects" id="st-effects" value={appearance.effects} onChange={(v) => { setAppearance({ effects: v }); toast.success(v === "enabled" ? "Full effects enabled" : v === "reduced" ? "Motion reduced" : "Effects disabled"); }} options={[{ value: "enabled", label: "Enabled (default)" }, { value: "reduced", label: "Reduced" }, { value: "disabled", label: "Disabled" }]} />
        </Field>
        {appearance.effects !== "disabled" && (
          <div className="mt-4 border-t border-border pt-4">
            <div className="mb-1.5 flex items-center justify-between text-sm"><label htmlFor="st-intensity" className="font-medium text-fg">Effect intensity</label><span className="font-display text-base font-semibold text-accent">{Math.round((appearance.effectsIntensity ?? 1) * 100)}%</span></div>
            <input id="st-intensity" type="range" min={0.5} max={1.4} step={0.05} value={appearance.effectsIntensity ?? 1} onChange={(e) => setAppearance({ effectsIntensity: Number(e.target.value) })} className="w-full" aria-valuetext={`${Math.round((appearance.effectsIntensity ?? 1) * 100)} percent`} />
            <p className="mt-1 text-xs text-muted">Scales the ambient background glow and drift. Subtle (50%) to vivid (140%).</p>
          </div>
        )}
        <div className="mt-2">
          <Switch checked={appearance.reduceMotion} onChange={(v) => { setAppearance({ reduceMotion: v }); toast.success(v ? "Reduced motion enabled" : "Animations restored"); }} label="Reduce motion (strongest)" description="Removes animations and transitions entirely, overriding the level above." />
        </div>
      </Card>
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  Animated background (permission-gated)                             */
/* ------------------------------------------------------------------ */
function AnimatedBackgroundCard() {
  const { appearance, setAppearance } = useTheme();
  const { can } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState<"upload" | "url">("upload");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ url: string; source: "gif" | "video" } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const cfg = appearance.animatedBackground;
  if (!can("manage:animated_backgrounds")) return null;

  const sessionUrl = typeof window !== "undefined" ? getSessionMedia() : null;
  const effectiveUrl = cfg.mediaUrl ?? sessionUrl;
  const sessionOnly = !cfg.mediaUrl && Boolean(sessionUrl);
  const isVideo = cfg.source === "video" || (effectiveUrl?.toLowerCase().endsWith(".mp4") ?? false);

  const sourceOf = (file: File | string): "gif" | "video" =>
    typeof file === "string" ? (file.toLowerCase().endsWith(".mp4") ? "video" : "gif") : file.type === "video/mp4" ? "video" : "gif";

  const applySettings = (source: "gif" | "video", mediaUrl: string | null, title: string, description: string, success: boolean) => {
    setAppearance({ animatedBackground: { ...cfg, source, mediaUrl, enabled: true } });
    (success ? toast.success : toast.warning)(title, description);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const mediaUrl = await uploadService.uploadMedia(file);
      applySettings(sourceOf(file), mediaUrl, "Animated background applied", "Saved and now playing behind the dashboard.", true);
    } catch (err) {
      // No media storage (or rejected file): preview in-memory for this session
      // only — never written to localStorage, never claimed as persisted.
      const objectUrl = URL.createObjectURL(file);
      setPending({ url: objectUrl, source: sourceOf(file) });
      toast.error("Can't save this file yet", err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const applyPending = () => {
    if (!pending) return;
    setSessionMedia(pending.url);
    setPending(null);
    applySettings(pending.source, null, "Session-only preview", "Media storage isn't configured, so this plays only until you close the tab. The setting itself is saved.", false);
  };

  const onUrlApply = async () => {
    setBusy(true);
    try {
      const mediaUrl = await uploadService.useUrl(url);
      applySettings(sourceOf(mediaUrl), mediaUrl, "Animated background applied", "Saved and now playing behind the dashboard.", true);
      setUrl("");
    } catch (err) {
      toast.error("Invalid URL", err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const clearMedia = () => {
    setSessionMedia(null);
    setPending(null);
    setAppearance({ animatedBackground: { ...cfg, mediaUrl: null, enabled: false } });
    toast.info("Animated background removed", "The portal is back on its static background.");
  };

  return (
    <Card className={sessionOnly ? "border-warning/40" : undefined}>
      <CardHeader title="Animated background" description="Play a GIF or MP4 behind the dashboard instead of a static background. Requires the Animated backgrounds permission. A readability scrim is always layered on top, and media that fails to load falls back to the static background. GIFs are hidden when reduced motion is enabled." />
      <div className="space-y-4">
        {/* Live preview */}
        <div className={cn("relative h-44 overflow-hidden rounded-2xl border bg-surface-2", sessionOnly ? "border-warning/50" : "border-border")}>
          {effectiveUrl ? (
            <BackgroundMedia
              src={effectiveUrl}
              video={isVideo}
              fit="cover"
              position="50% 50%"
              style={{ filter: "saturate(90%) brightness(0.85)" }}
              onError={() => toast.error("Background media failed to load", "Falling back to the static background.")}
            />
          ) : (
            <div className="grid h-full place-items-center text-subtle"><Film className="h-6 w-6" /><span className="sr-only">No animated background set</span></div>
          )}
          <div className="absolute inset-0 bg-[color-mix(in_oklab,var(--bg)_45%,transparent)]" aria-hidden />
          {sessionOnly && <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-warning px-2.5 py-1 text-[11px] font-bold text-warning-foreground shadow-sm"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-warning-foreground" /> Session-only — not saved</span>}
          {cfg.enabled && effectiveUrl && !sessionOnly && <span className="absolute left-3 top-3"><Badge tone="success" size="sm" dot="bg-success">Playing</Badge></span>}
        </div>
        {sessionOnly && (
          <div className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-[13px] leading-5 text-fg">
            <p className="font-semibold">This animated background is a session-only preview.</p>
            <p className="mt-1 text-xs text-muted">Media storage (Cloudinary) isn&apos;t configured, so this file can&apos;t be saved permanently. It will play only until you close the tab. To make it persistent, configure Cloudinary or use a direct https:// URL. The dashboard falls back to your static background on reload.</p>
          </div>
        )}

        {pending && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-warning/40 bg-warning/10 p-3">
            <p className="min-w-0 flex-1 text-[13px] leading-5 text-fg">
              <span className="font-semibold">Ready for session-only preview.</span> This upload can&apos;t be saved permanently here, but you can preview it now – it lasts until you close the tab.
            </p>
            <Button size="sm" onClick={applyPending}>Preview this session</Button>
            <Button size="sm" variant="ghost" onClick={() => { URL.revokeObjectURL(pending.url); setPending(null); }}>Cancel</Button>
          </div>
        )}

        {/* Source selection */}
        <div className="inline-flex self-start rounded-xl border border-border bg-surface-2 p-0.5" role="tablist" aria-label="Animated background source">
          {(["upload", "url"] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={cn("inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition", mode === m ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg")}>
              {m === "upload" ? <Upload className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
              {m === "upload" ? "Upload" : "Use a URL"}
            </button>
          ))}
        </div>

        {mode === "upload" ? (
          <div className="flex flex-wrap items-center gap-3">
            <input ref={fileRef} type="file" accept="image/gif,video/mp4" className="sr-only" aria-label="Choose GIF or MP4 file" disabled={busy} onChange={(e) => void onFile(e.target.files?.[0])} />
            <Button variant="secondary" loading={busy} leftIcon={busy ? undefined : <Upload className="h-4 w-4" />} onClick={() => fileRef.current?.click()}>Choose GIF or MP4</Button>
            <p className="text-xs text-subtle">GIF up to 25 MB · MP4 up to 100 MB. With media storage configured the file is saved and persists; otherwise it previews for this session only.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <Field label="Media URL" htmlFor="anim-url" className="flex-1" hint="Direct .gif or .mp4 address (https).">
              <Input id="anim-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…/loop.mp4" />
            </Field>
            <Button variant="secondary" loading={busy} onClick={() => void onUrlApply()} disabled={!url.trim()}>Apply URL</Button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <Switch
            checked={cfg.enabled && Boolean(effectiveUrl)}
            onChange={(v) => { setAppearance({ animatedBackground: { ...cfg, enabled: v } }); toast.success(v ? "Animated background on" : "Animated background off"); }}
            disabled={!effectiveUrl}
            label="Play animated background"
            description={effectiveUrl ? "Replaces the static dashboard background while enabled." : "Add a GIF, video or URL first."}
          />
          {effectiveUrl && (
            <Button variant="ghost" size="sm" leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={clearMedia}>Remove background</Button>
          )}
        </div>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/*  Background                                                         */
/* ------------------------------------------------------------------ */
function BackgroundSection() {
  const { appearance, setAppearance } = useTheme();
  const toast = useToast();
  const [url, setUrl] = useState(appearance.backgroundImage ?? "");
  const [resolution, setResolution] = useState<{ w: number; h: number } | null>(null);
  const [showCustomPos, setShowCustomPos] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Position presets for quick selection
  const POSITION_PRESETS = [
    { value: "50% 50%", label: "Center" },
    { value: "50% 0%", label: "Top" },
    { value: "50% 100%", label: "Bottom" },
    { value: "0% 50%", label: "Left" },
    { value: "100% 50%", label: "Right" },
    { value: "0% 0%", label: "Top left" },
    { value: "100% 0%", label: "Top right" },
    { value: "0% 100%", label: "Bottom left" },
    { value: "100% 100%", label: "Bottom right" },
  ] as const;

  const GRID_POSITIONS = [
    "0% 0%", "50% 0%", "100% 0%",
    "0% 50%", "50% 50%", "100% 50%",
    "0% 100%", "50% 100%", "100% 100%",
  ];

  const parsePosition = (pos: string) => {
    const parts = pos.trim().split(/\s+/);
    const xStr = parts[0] ?? "50%";
    const yStr = parts[1] ?? "50%";
    const x = parseInt(xStr, 10);
    const y = parseInt(yStr, 10);
    return {
      x: Number.isNaN(x) ? 50 : Math.min(100, Math.max(0, x)),
      y: Number.isNaN(y) ? 50 : Math.min(100, Math.max(0, y)),
    };
  };

  const pos = parsePosition(appearance.backgroundPosition ?? "50% 50%");
  const isCustomActive = appearance.backgroundId === "custom" && !!appearance.backgroundImage;

  // Resolution check for current custom image
  useEffect(() => {
    if (!appearance.backgroundImage) {
      setResolution(null);
      return;
    }
    // Only check for data URLs and https images, not for preset
    const src = appearance.backgroundImage;
    if (src.startsWith("data:") || /^https?:\/\//.test(src)) {
      const img = new Image();
      img.onload = () => setResolution({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => setResolution(null);
      img.src = src;
    } else {
      setResolution(null);
    }
  }, [appearance.backgroundImage]);

  // Keep url input in sync when backgroundImage changes externally
  useEffect(() => {
    if (appearance.backgroundImage && !appearance.backgroundImage.startsWith("data:")) {
      setUrl(appearance.backgroundImage);
    }
  }, [appearance.backgroundImage]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 4_000_000) {
      toast.error("Image too large", "Keep custom backgrounds under 4 MB.");
      return;
    }
    if (!file.type.startsWith("image/")) {
      toast.error("Invalid file", "Please select an image file.");
      return;
    }
    setBusy(true);
    try {
      // Resolution check before upload
      const objectUrl = URL.createObjectURL(file);
      const dims = await new Promise<{ w: number; h: number } | null>((resolve) => {
        const img = new Image();
        img.onload = () => {
          resolve({ w: img.naturalWidth, h: img.naturalHeight });
          URL.revokeObjectURL(objectUrl);
        };
        img.onerror = () => {
          resolve(null);
          URL.revokeObjectURL(objectUrl);
        };
        img.src = objectUrl;
      });
      if (dims && (dims.w < 1920 || dims.h < 1080)) {
        toast.warning("Small image", "This image may appear soft on larger displays. A 1920×1080 or larger image is recommended.");
      }

      // Try Cloudinary via existing upload architecture for new uploads
      try {
        const secureUrl = await uploadService.uploadImage(file, "backgrounds");
        setUrl(secureUrl);
        setAppearance({ backgroundId: "custom", backgroundImage: secureUrl });
        toast.success("Custom background applied", "Uploaded via media storage and now saved.");
      } catch (err) {
        // Fallback to data URL when Cloudinary not configured – preserves existing architecture
        const reader = new FileReader();
        reader.onload = () => {
          const value = String(reader.result);
          setUrl(value);
          setAppearance({ backgroundId: "custom", backgroundImage: value });
          toast.success("Custom background applied", "Saved locally – original quality preserved.");
        };
        reader.onerror = () => toast.error("Could not read file");
        reader.readAsDataURL(file);
      }
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleUrlApply = () => {
    if (!/^https?:\/\//.test(url.trim())) {
      toast.error("Invalid URL", "Enter a full https:// image URL.");
      return;
    }
    setAppearance({ backgroundId: "custom", backgroundImage: url.trim() });
    toast.success("Custom background applied", "Using direct URL – original quality preserved.");
  };

  const handleRemove = () => {
    setAppearance({ backgroundId: "aurora", backgroundImage: null, backgroundFit: "cover", backgroundPosition: "50% 50%" });
    setUrl("");
    setResolution(null);
    toast.success("Custom background removed", "Returned to Aurora preset.");
  };

  const slider = (label: string, value: number, min: number, max: number, key: "blur" | "opacity" | "saturation" | "speed" | "scrim", unit = "", hint?: string) => (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-sm"><span className="font-medium text-fg">{label}</span><span className="tabular-nums text-accent">{value}{unit}</span></div>
      {hint && <p className="mb-1.5 text-[11px] text-muted">{hint}</p>}
      <input type="range" min={min} max={max} value={value} onChange={(e) => setAppearance({ [key]: Number(e.target.value) } as never)} className="w-full" aria-label={label} />
    </div>
  );

  return (
    <>
      <AnimatedBackgroundCard />

      {/* Large live preview – uses same fit/position logic as dashboard */}
      <Card>
        <CardHeader title="Live preview" description="Shows your background exactly as it appears on the dashboard – same fit, position, and effects. Updates instantly." />
        <div className="relative h-72 overflow-hidden rounded-2xl border border-border bg-bg">
          {isCustomActive && appearance.backgroundImage ? (
            <BackgroundMedia
              src={appearance.backgroundImage}
              video={false}
              fit={appearance.backgroundFit}
              position={appearance.backgroundPosition}
              style={{ opacity: Math.min(1, appearance.opacity / 100), filter: `saturate(${appearance.saturation}%)` }}
            />
          ) : (
            // Show selected preset in preview when custom not active
            (() => {
              const def = BACKGROUNDS.find((b) => b.id === appearance.backgroundId) ?? BACKGROUNDS[0]!;
              if (def.id === "custom") {
                return <div className="grid h-full place-items-center text-subtle"><ImageIcon className="h-8 w-8" /><span className="mt-2 text-xs">No custom image set</span></div>;
              }
              return def.layers.slice(0, 4).map((l, i) => (
                <span key={i} className="absolute rounded-full" style={{ backgroundImage: l.image, width: `${(l.size ?? 60) * 0.7}%`, height: `${(l.size ?? 60) * 0.7}%`, left: `${i * 22 - 5}%`, top: i % 2 === 0 ? "-10%" : "20%", filter: `blur(${appearance.blur * 0.15}px)`, opacity: (l.opacity ?? 0.85) * (appearance.opacity / 100) }} />
              ));
            })()
          )}
          {appearance.scrim > 0 && <div className="absolute inset-0" style={{ background: `color-mix(in oklab, var(--bg) ${appearance.scrim}%, transparent)` }} />}
          {appearance.vignette && <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,transparent_40%,rgba(0,0,0,0.45))]" />}
          <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
            <Badge tone="neutral" size="sm">{appearance.backgroundFit === "contain" ? "Contain" : "Cover"} · {appearance.backgroundPosition}</Badge>
            {isCustomActive && resolution && <Badge tone={resolution.w < 1920 || resolution.h < 1080 ? "warning" : "neutral"} size="sm">{resolution.w}×{resolution.h}</Badge>}
          </div>
        </div>
        {isCustomActive && resolution && (resolution.w < 1920 || resolution.h < 1080) && (
          <p className="mt-3 rounded-xl border border-warning/30 bg-warning/10 p-2.5 text-xs leading-5 text-fg">⚠️ This image is {resolution.w}×{resolution.h}. This image may appear soft on larger displays. A 1920×1080 or larger image is recommended. Original quality is preserved – no resize or compression.</p>
        )}
        {!isCustomActive && (
          <p className="mt-3 text-xs text-muted">Select a preset below or upload a custom image. Custom images use Cover + Center by default – original quality preserved, no stretch, aspect ratio preserved via object-fit.</p>
        )}
      </Card>

      <Card>
        <CardHeader title="Presets" description="Animated, static, pride-themed. Click to apply instantly – effects and theme still apply." />
        {BACKGROUND_GROUPS.map((g) => (
          <div key={g.id} className="mb-5 last:mb-0">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-subtle">{g.label}</p>
            <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-4">
              {BACKGROUNDS.filter((b) => b.group === g.id).map((b) => {
                const active = appearance.backgroundId === b.id && (b.id !== "custom" || !isCustomActive ? true : false);
                // For custom tile, active when custom active
                const isActive = b.id === "custom" ? isCustomActive : appearance.backgroundId === b.id;
                return (
                  <button key={b.id} type="button" aria-pressed={isActive} onClick={() => { setAppearance({ backgroundId: b.id }); toast.success(`${b.label} background applied`); }} className={cn("overflow-hidden rounded-2xl border p-2 text-left transition hover:-translate-y-0.5", isActive ? "border-accent/60 ring-1 ring-accent/30" : "border-border hover:border-border-strong")}>
                    <span className="relative block h-16 w-full overflow-hidden rounded-xl" style={{ background: "var(--surface-2)" }}>
                      {b.id === "custom" ? (
                        appearance.backgroundImage ? <CoverImage src={appearance.backgroundImage} /> : <span className="grid h-full place-items-center text-subtle"><ImageIcon className="h-5 w-5" /></span>
                      ) : (
                        b.layers.slice(0, 3).map((l, i) => (
                          <span key={i} className="absolute rounded-full" style={{ backgroundImage: l.image, width: `${(l.size ?? 60) * 0.9}%`, height: `${(l.size ?? 60) * 0.9}%`, left: i * 22 - 10 + "%", top: i % 2 === 0 ? "-20%" : "20%", filter: "blur(14px)", opacity: l.opacity ?? 0.85 }} />
                        ))
                      )}
                      {isActive && <span className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-accent text-white"><Check className="h-3 w-3" /></span>}
                    </span>
                    <span className="mt-2 block text-[13px] font-medium text-fg">{b.label}</span>
                    <span className="block truncate text-[11px] text-muted">{b.description}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </Card>

      <Card>
        <CardHeader title="Custom background" description="Upload an image or paste a direct URL. Original quality is preserved – no resize, no compression, no low-res preview used as background. Cloudinary is used for new uploads when configured, otherwise a safe data URL fallback preserves existing architecture." />
        <div className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Field label="Image URL" htmlFor="bg-url" className="flex-1" hint="Direct https:// image URL – stored as-is, no transformation."><Input id="bg-url" value={url.startsWith("data:") ? "" : url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /></Field>
            <div className="flex gap-2">
              <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-border-strong px-4 text-sm font-medium text-fg transition hover:bg-surface-2">
                <ImageIcon className="h-4 w-4" /> {busy ? "Uploading…" : "Upload image"}
                <input ref={fileRef} type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => onFile(e.target.files?.[0])} />
              </label>
              <Button disabled={!/^https?:\/\//.test(url) || busy} onClick={handleUrlApply}>Apply URL</Button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Fit" htmlFor="bg-fit" hint={appearance.backgroundFit === "cover" ? "Cover (default) – fills viewport, preserves ratio, crops overflow." : "Contain – shows full image, no crop, dashboard background behind."}>
              <SelectMenu ariaLabel="Background fit" id="bg-fit" value={appearance.backgroundFit} onChange={(v) => setAppearance({ backgroundFit: v as any })} options={[{ value: "cover", label: "Cover", description: "Fills viewport, crops overflow (default)" }, { value: "contain", label: "Contain", description: "Full image, no crop, letterboxed" }]} />
            </Field>
            <Field label="Position" htmlFor="bg-pos" hint="Focal point – controls which part stays visible when using Cover. Uses CSS object-position.">
              <SelectMenu
                ariaLabel="Background position"
                id="bg-pos"
                value={POSITION_PRESETS.some((p) => p.value === appearance.backgroundPosition) ? appearance.backgroundPosition : "custom"}
                onChange={(v) => {
                  if (v === "custom") {
                    setShowCustomPos(true);
                  } else {
                    setAppearance({ backgroundPosition: v });
                    setShowCustomPos(false);
                  }
                }}
                options={[...POSITION_PRESETS.map((p) => ({ value: p.value, label: p.label })), { value: "custom", label: "Custom…" }]}
              />
            </Field>
          </div>

          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-subtle">Quick position – click to set focal point</p>
            <div className="grid w-fit grid-cols-3 gap-1.5 rounded-xl border border-border bg-surface-2 p-1.5">
              {GRID_POSITIONS.map((posValue) => {
                const active = appearance.backgroundPosition === posValue;
                return (
                  <button key={posValue} type="button" aria-pressed={active} onClick={() => setAppearance({ backgroundPosition: posValue })} className={cn("h-9 w-12 rounded-lg border text-[10px] font-medium transition", active ? "border-accent bg-accent/15 text-accent" : "border-border bg-surface text-muted hover:text-fg hover:border-border-strong")} title={posValue}>
                    {posValue === "50% 50%" ? "·" : posValue.replace(/%/g, "").replace(/\s+/g, " ")}
                  </button>
                );
              })}
            </div>
            {(showCustomPos || !POSITION_PRESETS.some((p) => p.value === appearance.backgroundPosition)) && (
              <div className="mt-4 grid gap-4 rounded-xl border border-border bg-surface-2/60 p-3 sm:grid-cols-2">
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-sm"><span className="font-medium text-fg">Horizontal</span><span className="tabular-nums text-accent">{pos.x}%</span></div>
                  <input type="range" min={0} max={100} value={pos.x} onChange={(e) => setAppearance({ backgroundPosition: `${e.target.value}% ${pos.y}%` })} className="w-full" aria-label="Horizontal position" />
                </div>
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-sm"><span className="font-medium text-fg">Vertical</span><span className="tabular-nums text-accent">{pos.y}%</span></div>
                  <input type="range" min={0} max={100} value={pos.y} onChange={(e) => setAppearance({ backgroundPosition: `${pos.x}% ${e.target.value}%` })} className="w-full" aria-label="Vertical position" />
                </div>
                <p className="col-span-full text-[11px] text-muted">Custom: {appearance.backgroundPosition} – controls object-position, same as dashboard rendering.</p>
              </div>
            )}
          </div>

          {isCustomActive && (
            <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-medium text-fg">Current custom background</p>
                <p className="truncate text-xs text-muted">{appearance.backgroundImage?.startsWith("data:") ? `Uploaded image – ${resolution ? `${resolution.w}×${resolution.h}` : "data URL"} – original quality preserved` : appearance.backgroundImage}</p>
              </div>
              <Button variant="ghost" size="sm" leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={handleRemove}>Remove custom background</Button>
            </div>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader title="Background effects" description="Fine-tune readability and motion. Blur intentionally affects only preset gradient layers – custom and animated media stay sharp so source quality is preserved. Opacity, saturation, scrim and vignette affect all backgrounds." />
        <div className="grid gap-5 sm:grid-cols-2">
          {slider("Blur (presets only)", appearance.blur, 0, 200, "blur", "px", "Applies to preset blobs only – custom/animated stay sharp")}
          {slider("Opacity", appearance.opacity, 0, 100, "opacity", "%", "Overall background opacity")}
          {slider("Saturation", appearance.saturation, 0, 200, "saturation", "%", "Color intensity")}
          {slider("Animation speed", appearance.speed, 0, 200, "speed", "%", "Preset blob drift speed – 0 pauses")}
          {slider("Readability scrim", appearance.scrim, 0, 80, "scrim", "%", "Darkens background behind content for readability")}
          <div className="space-y-3 pt-1">
            <Switch checked={appearance.vignette} onChange={(v) => setAppearance({ vignette: v })} label="Vignette" description="Darken corners for focus – affects all backgrounds." />
            <Switch checked={appearance.parallax} onChange={(v) => setAppearance({ parallax: v })} label="Parallax on scroll" description="Subtle drift as you scroll – disabled when reduced motion." />
          </div>
        </div>
        <Button variant="secondary" className="mt-5" leftIcon={<RefreshCw className="h-4 w-4" />} onClick={() => { setAppearance({ blur: 120, opacity: 100, saturation: 100, speed: 100, scrim: 0, vignette: false, parallax: false }); toast.success("Effects reset"); }}>Reset effects</Button>
      </Card>
    </>
  );
}



/* ------------------------------------------------------------------ */
/*  Notifications                                                      */
/* ------------------------------------------------------------------ */
function NotificationsSection() {
  const toast = useToast();
  const [prefs, setPrefs] = useLocalStorageState<UserPreferences>(APP_CONFIG.storage.prefs, DEFAULT_PREFS);
  const items: Array<{ key: keyof UserPreferences["notifications"]; label: string; desc: string }> = [
    { key: "announcements", label: "Announcements", desc: "New staff announcements and handbook updates." },
    { key: "evaluations", label: "Evaluations", desc: "Completed evaluations, reminders and standing changes." },
    { key: "training", label: "Training", desc: "Assignments and upcoming deadlines." },
    { key: "birthdays", label: "Birthdays", desc: "A nudge on the day a teammate has a birthday." },
    { key: "requests", label: "Requests", desc: "Updates on requests you submitted or need to review." },
    { key: "security", label: "Security", desc: "New sign-ins, revoked sessions and token changes." },
  ];
  return (
    <Card>
      <CardHeader title="Notification preferences" description="Choose what shows up in your notification centre." />
      <div className="divide-y divide-border">
        {items.map((it) => (
          <div key={it.key} className="py-3.5 first:pt-0 last:pb-0">
            <Switch checked={prefs.notifications[it.key] ?? true} onChange={(v) => { setPrefs((p) => { const next = { ...p, notifications: { ...p.notifications, [it.key]: v } }; void settingsService.saveNotifications(next.notifications); return next; }); toast.success("Settings saved"); }} label={it.label} description={it.desc} />
          </div>
        ))}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/*  Permissions (read-only)                                            */
/* ------------------------------------------------------------------ */
function PermissionsSection() {
  const { user, overrides, permissionCatalog } = useAuth();
  const granted = useMemo(() => (user ? new Set(effectivePermissions(user)) : new Set<string>()), [user]);
  if (!user) return null;
  const overridden = overrides.filter((o) => (o.scope === "user" && o.target === user.id) || (o.scope === "rank" && o.target === user.role));
  return (
    <>
      <Card>
        <CardHeader title="Your permissions" description={`Read-only summary of everything you can view and do, based on your rank (${ROLE_META[user.role].label}).`} icon={ShieldCheck} action={<RoleBadge role={user.role} size="sm" />} />
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="rounded-xl border border-border bg-surface-2/60 p-3"><p className="text-xs text-muted">Granted</p><p className="font-display text-2xl font-semibold text-emerald-500">{granted.size}</p></div>
          <div className="rounded-xl border border-border bg-surface-2/60 p-3"><p className="text-xs text-muted">Restricted</p><p className="font-display text-2xl font-semibold text-fg">{permissionCatalog.flatMap((g) => g.items).length - granted.size}</p></div>
          <div className="rounded-xl border border-border bg-surface-2/60 p-3"><p className="text-xs text-muted">Overrides applied</p><p className="font-display text-2xl font-semibold text-accent">{overridden.length}</p></div>
        </div>
      </Card>
      {permissionCatalog.map((group) => (
        <Card key={group.id}>
          <CardHeader title={group.label} description={group.description} />
          <ul className="divide-y divide-border">
            {group.items.map((p) => {
              const allowed = granted.has(p.id);
              const overriddenHere = isOverrideDriven(user, p.id as never);
              return (
                <li key={p.id} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                  <span className={cn("mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg", allowed ? "bg-emerald-500/15 text-emerald-500" : "bg-surface-3 text-subtle")}>
                    {allowed ? <Check className="h-3.5 w-3.5" /> : <span className="h-2 w-2 rounded-full bg-current" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-fg">{p.label}</span>
                      <Badge tone={p.kind === "do" ? "accent" : "neutral"} size="sm">{p.kind === "do" ? "Action" : "View"}</Badge>
                      {overriddenHere && <Badge tone="warning" size="sm">Overridden</Badge>}
                      <code className="hidden text-[11px] text-subtle sm:inline">{p.id}</code>
                    </span>
                    <span className="mt-0.5 block text-xs leading-5 text-muted">{p.description}</span>
                  </span>
                  <span className={cn("shrink-0 text-xs font-semibold", allowed ? "text-emerald-500" : "text-subtle")}>{allowed ? "Allowed" : "No access"}</span>
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  Security                                                           */
/* ------------------------------------------------------------------ */

function SecuritySection() {
  const { user, readOnly, can } = useAuth();
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [reveal, setReveal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmOthers, setConfirmOthers] = useState(false);
  const canViewSessions = can("view:sessions") || user?.role === "owner";
  const canViewLoginHistory = can("view:login_history") || user?.role === "owner";

  const { data, loading, reload, setData } = useAsync(async () => {
    if (!user) return { sessions: [], logins: [] };
    // Only fetch what user is allowed to see — server also enforces permission.
    const tasks: Promise<any>[] = [];
    const keys: string[] = [];
    if (canViewSessions) {
      tasks.push(authService.listSessions(user.id));
      keys.push("sessions");
    }
    if (canViewLoginHistory) {
      tasks.push(authService.getLoginHistory(user.id));
      keys.push("logins");
    }
    if (tasks.length === 0) return { sessions: [], logins: [] };
    const results = await Promise.all(tasks);
    const out: any = { sessions: [], logins: [] };
    keys.forEach((k, i) => { out[k] = results[i]; });
    return out;
  }, [user?.id, canViewSessions, canViewLoginHistory]);

  if (!user) return null;
  const eyeButton = (
    <button type="button" onClick={() => setReveal((r) => !r)} aria-label={reveal ? "Hide passwords" : "Show passwords"} aria-pressed={reveal} className="rounded-lg p-1.5 text-subtle transition hover:bg-surface-3 hover:text-fg">
      {reveal ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
    </button>
  );

  const change = async (e: FormEvent) => {
    e.preventDefault();
    if (!current) return setError("Enter your current password.");
    if (next.length < 10) return setError("New password must be at least 10 characters.");
    if (!/[0-9]/.test(next) || !/[A-Za-z]/.test(next)) return setError("Use a mix of letters and numbers.");
    if (next !== confirm) return setError("Passwords don't match.");
    setError(null);
    setBusy(true);
    try {
      await authService.changePassword(user.id, current, next);
      toast.success("Password updated", IS_DEMO ? "Demo mode: the shared demo password stays unchanged." : undefined);
      setCurrent(""); setNext(""); setConfirm("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to change password.");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (sessionId: string) => {
    try {
      await authService.revokeSession(sessionId, user.id);
      setData((d: any) => (d ? { ...d, sessions: d.sessions.filter((s: any) => s.id !== sessionId) } : d));
      toast.success("Session revoked", "That device must sign in again.");
    } catch (err) {
      toast.error("Unable to revoke session", err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <>
      <Card className="border-accent/25 bg-accent/5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent/15 text-accent"><KeyRound className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-fg">Access token · version {user.account.tokenVersion}</p>
            <p className="text-xs text-muted">Tokens expire {APP_CONFIG.auth.accessTokenTtlMinutes} minutes after sign-in and are rejected if an administrator rotates your token version.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <AccountStatusBadge status={user.account.status} />
            <ToneChip color={IS_PRODUCTION ? "#34d399" : "#fbbf24"} size="sm">{IS_PRODUCTION ? "Production auth" : APP_CONFIG.environmentLabel}</ToneChip>
          </div>
        </div>
      </Card>

      {/* Privacy settings moved from Account → Privacy & Security */}
      <AccountPrivacySection />

      <form onSubmit={change} noValidate>
        <Card>
          <CardHeader title="Password" description="Use at least 10 characters with a mix of letters and numbers." icon={KeyRound} />
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Current password" htmlFor="pw-current"><Input id="pw-current" type={reveal ? "text" : "password"} autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} disabled={readOnly} /></Field>
            <Field label="New password" htmlFor="pw-next"><Input id="pw-next" type={reveal ? "text" : "password"} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} disabled={readOnly} /></Field>
            <Field label="Confirm new password" htmlFor="pw-confirm"><Input id="pw-confirm" type={reveal ? "text" : "password"} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} disabled={readOnly} rightSlot={eyeButton} /></Field>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            {error ? <p role="alert" className="text-sm text-danger">{error}</p> : <button type="button" onClick={() => setReveal((r) => !r)} className="inline-flex items-center gap-1.5 text-xs font-medium text-muted transition hover:text-fg">{reveal ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}{reveal ? "Hide" : "Show"} passwords</button>}
            <Button type="submit" loading={busy} disabled={readOnly}>Update password</Button>
          </div>
        </Card>
      </form>

      <Card>
        <CardHeader title="Two-factor authentication" description="Adds a second step when signing in." icon={Smartphone} action={<Badge tone="neutral">Coming with production Discord sign-in</Badge>} />
        <p className="text-sm leading-6 text-muted">2FA is provisioned through Discord once the backend is connected. Until then, access is protected by short-lived signed tokens, per-account token versioning and revocable sessions.</p>
      </Card>

      {canViewSessions && (
        <Card>
          <CardHeader title="Active sessions" description="Every device currently holding a valid access token. Revoking one signs that device out immediately; it disappears from this list and must authenticate again." icon={Laptop} action={<Button size="xs" variant="secondary" onClick={() => setConfirmOthers(true)}>Sign out everywhere else</Button>} />
          {loading || !data ? <SkeletonList rows={3} /> : data.sessions.length === 0 ? <EmptyState compact title="No other sessions" description="You're only signed in here." /> : (
            <ul className="divide-y divide-border">
              {data.sessions.map((s: any) => {
                const expired = new Date(s.expiresAt) < new Date();
                return (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <span className="grid h-9 w-9 place-items-center rounded-xl bg-surface-2 text-muted">{/iphone|android|mobile/i.test(s.device) ? <Smartphone className="h-4 w-4" /> : <Laptop className="h-4 w-4" />}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2"><span className="text-sm font-medium text-fg">{s.device}</span>{s.current && <Badge tone="success" size="sm">This session</Badge>}{expired && <Badge tone="danger" size="sm">Expired</Badge>}</span>
                      <span className="block text-xs text-muted">{s.location} · active {formatRelative(s.lastActive)} · token v{s.tokenVersion}</span>
                    </span>
                    {!s.current && <Button size="xs" variant="ghost" leftIcon={<LogOut className="h-3.5 w-3.5" />} onClick={() => void revoke(s.id)}>Revoke</Button>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      {canViewLoginHistory && (
        <Card>
          <CardHeader title="Login history" description="Recent sign-in attempts against your account, including failures." />
          {loading || !data ? <SkeletonList rows={3} /> : (
            <ul className="divide-y divide-border">
              {data.logins.length === 0 ? <li className="py-3 text-sm text-muted">No login history recorded yet.</li> : data.logins.map((l: any) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
                  <span className="text-fg">{l.device} · <span className="text-muted">{l.location}</span></span>
                  <span className="flex items-center gap-2 text-xs text-muted"><Badge tone={l.success ? "success" : "danger"} size="sm">{l.success ? "Success" : "Failed"}</Badge>{formatDate(l.at, "datetime")}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <ConfirmDialog open={confirmOthers} onClose={() => setConfirmOthers(false)} tone="danger" confirmLabel="Sign out everywhere else" title="Revoke all other sessions?" description="Every other device holding a token for your account will be signed out immediately and will need to authenticate again." onConfirm={async () => { await authService.revokeOtherSessions(user.id); setData((d: any) => (d ? { ...d, sessions: d.sessions.filter((s: any) => s.current) } : d)); setConfirmOthers(false); toast.success("Other sessions revoked"); }} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  Demo tools                                                         */
/* ------------------------------------------------------------------ */
function DemoSection() {
  const { user, realUser, demoRole, setDemoRole } = useAuth();
  const toast = useToast();
  const [confirmReset, setConfirmReset] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Role | "">(demoRole ?? "");
  const [status, setStatus] = useState<AccountStatus>(realUser?.account.status ?? "active");
  const [statusReason, setStatusReason] = useState(realUser?.account.statusReason ?? "");
  // eslint-disable-next-line react-hooks/set-state-in-effect -- The selected demo role mirrors changes from the shared auth provider.
  useEffect(() => setSelected(demoRole ?? ""), [demoRole]);
  if (!realUser) return null;

  const apply = async () => {
    setBusy(true);
    await setDemoRole(selected || null);
    setBusy(false);
    toast.success("Demo role applied", selected ? `Previewing the portal as ${ROLE_META[selected].label}.` : "Back to your configured rank.");
  };

  const applyStatus = async () => {
    setBusy(true);
    try {
      await sessionService.setAccountStatus(realUser.id, status, statusReason, realUser.id);
      toast.success(`Account status set to ${status}`, status === "active" ? "Sign-in will succeed." : "Sign out and try signing in to see the blocked screen.");
    } catch (e) {
      toast.error("Unable to change status", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const exportData = () => {
    const payload = { exportedAt: new Date().toISOString(), account: { id: realUser.id, modId: realUser.modId, username: realUser.username, rank: realUser.role }, preferences: localStorage.getItem(APP_CONFIG.storage.prefs), appearance: localStorage.getItem(APP_CONFIG.storage.appearance) };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `pridehaven-settings-${realUser.id}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast.success("Settings exported");
  };

  return (
    <>
      <Card>
        <CardHeader title="Preview another rank" description="Temporarily change your permission level to see what each rank experiences. Navigation and pages update instantly." icon={FlaskConical} />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field label="Role override" htmlFor="demo-role" className="flex-1">
            <SelectMenu<Role | ""> ariaLabel="Demo role override" value={selected} onChange={(v) => setSelected(v)} options={[{ value: "", label: `Configured rank (${ROLE_META[APP_CONFIG.demoUser.role].label})` }, ...ROLE_ORDER.map((r) => ({ value: r, label: ROLE_META[r].label, icon: ROLE_META[r].icon, iconSrc: ROLE_META[r].customIcon, color: ROLE_META[r].hex }))]} />
          </Field>
          <Button onClick={() => void apply()} loading={busy} disabled={selected === (demoRole ?? "")}>Apply</Button>
        </div>
        <p className="mt-3 text-xs text-muted">Signed in as <span className="font-medium text-fg">{realUser.displayName}</span> · effective rank {user ? ROLE_META[user.role].label : ""}. In production, ranks come from the backend and this panel is hidden.</p>
      </Card>

      <Card>
        <CardHeader title="Account status simulator" description="See exactly what a disabled or terminated account experiences at sign-in." icon={Gauge} />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field label="Status" htmlFor="demo-status" className="sm:w-56">
            <SelectMenu<AccountStatus> ariaLabel="Account status" value={status} onChange={setStatus} options={(["active", "disabled", "terminated"] as AccountStatus[]).map((s) => ({ value: s, label: s[0]!.toUpperCase() + s.slice(1), description: s === "active" ? "Normal access" : s === "disabled" ? "Temporarily blocked" : "Permanently blocked" }))} />
          </Field>
          <Field label="Reason shown to the member" htmlFor="demo-reason" className="flex-1"><Input id="demo-reason" value={statusReason} onChange={(e) => setStatusReason(e.target.value)} placeholder="e.g. Pending administrator review" /></Field>
          <Button variant="secondary" onClick={() => void applyStatus()} loading={busy}>Apply status</Button>
        </div>
        <p className="mt-3 text-xs text-muted">Sign out and back in as <span className="font-mono">{realUser.username}</span> to see the blocked-access screen.</p>
      </Card>

      <Card>
        <CardHeader title="Your data" description="Export or reset the local demo dataset." icon={Download} />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={exportData}>Export my settings</Button>
          <Button variant="danger" leftIcon={<RefreshCw className="h-4 w-4" />} onClick={() => setConfirmReset(true)}>Reset demo data</Button>
        </div>
      </Card>
      <ConfirmDialog open={confirmReset} onClose={() => setConfirmReset(false)} tone="danger" confirmLabel="Reset data" title="Reset all demo data?" description="Requests, suggestions, evaluations, audit entries and other demo changes will be reverted." onConfirm={async () => { const { resetDemoData } = await import("@/services"); resetDemoData(); setConfirmReset(false); toast.success("Demo data reset"); setTimeout(() => window.location.reload(), 400); }} />
    </>
  );
}

/**
 * Time-format picker whose options demonstrate each format using the viewer's
 * REAL local clock (browser locale and timezone), ticking every minute so the
 * examples never go stale. The saved preference itself is unchanged.
 */
function TimeFormatSelect({ value, onChange }: { value: "12h" | "24h"; onChange(v: "12h" | "24h"): void }) {
  const now = useMinuteClock();
  const option = (kind: "12h" | "24h"): SelectOption<"12h" | "24h"> => ({
    value: kind,
    label: kind === "12h" ? "12-hour" : "24-hour",
    description: `Right now it's ${formatClock(now, kind)} on your device`,
    preview: (
      <IconText iconNode={<Clock className="h-4 w-4 text-accent" aria-hidden />} iconClassName="h-4 w-4 shrink-0 text-accent" className="w-[5.75rem] shrink-0 justify-center gap-1 text-sm text-fg">
        <span className="truncate tabular-nums">{formatClock(now, kind)}</span>
      </IconText>
    ),
  });
  return <SelectMenu ariaLabel="Time format" value={value} onChange={onChange} options={[option("12h"), option("24h")]} />;
}


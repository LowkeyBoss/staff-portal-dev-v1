"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Check, CheckCircle2, ChevronRight, Film, Image as ImageIcon, Images, Link2, LockKeyhole, Pencil, Plus, RefreshCw, SlidersHorizontal, Sparkles, Trash2, Upload, X } from "lucide-react";
import { BACKGROUNDS, BACKGROUND_GROUPS, LIBRARY_BACKGROUNDS, findBackground, findLibraryBackground, type BackgroundDef } from "@/config/backgrounds";
import { appearanceForSavedBackground, backgroundEffectsFrom, isAnimatedImageUrl, isSupportedAnimatedUrl, MAX_CUSTOM_BACKGROUND_BYTES, MediaStorageUnavailableError, type BackgroundEffectsSnapshot, type BackgroundFit, type SavedBackground, type SavedBackgroundInput, type SavedBackgroundKind } from "@/lib/background-presets";
import { cn } from "@/lib/utils";
import { useBackgroundMotionReduced } from "@/hooks/use-background-motion";
import { useAsync } from "@/hooks/use-async";
import { getSessionMedia, setSessionMedia } from "@/lib/media-session";
import type { AppearanceSettings } from "@/lib/types";
import { backgroundUploadService, backgroundsService } from "@/services";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Field, Input, Switch } from "@/components/ui/form";
import { BackgroundMedia } from "@/components/ui/media";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { SelectMenu } from "@/components/ui/select-menu";
import { Tabs } from "@/components/ui/tabs";

type Shelf = "default" | "library" | "mine" | "animated";
type PresetFilter = "all" | "ambient" | "static" | "pride";
const POSITIONS = [
  { value: "50% 50%", label: "Center" }, { value: "50% 0%", label: "Top" },
  { value: "50% 100%", label: "Bottom" }, { value: "0% 50%", label: "Left" },
  { value: "100% 50%", label: "Right" }, { value: "0% 0%", label: "Top left" },
  { value: "100% 0%", label: "Top right" }, { value: "0% 100%", label: "Bottom left" },
  { value: "100% 100%", label: "Bottom right" },
] as const;
const GRID_POSITIONS = ["0% 0%", "50% 0%", "100% 0%", "0% 50%", "50% 50%", "100% 50%", "0% 100%", "50% 100%", "100% 100%"];
const DEFAULT_EFFECT_VALUES: BackgroundEffectsSnapshot = { blur: 120, opacity: 100, saturation: 100, speed: 100, scrim: 0, vignette: false, parallax: false, effectsIntensity: 1 };

function errorMessage(error: unknown): string { return error instanceof Error ? error.message : "Something went wrong. Please try again."; }

/** The same BackgroundMedia renderer is used for the dashboard, live preview,
 * cards and editor. Only the miniature preset gradients use scaled-down CSS
 * layers; no thumbnail or transformed image is ever used as the background. */
function Artwork({ src, preset, video = false, fit = "cover", position = "50% 50%", className, loading = "lazy", autoPlay = false, reduced = false, mediaStyle, effects, onStatus, children }: {
  src?: string | null; preset?: BackgroundDef; video?: boolean; fit?: BackgroundFit; position?: string;
  className?: string; loading?: "lazy" | "eager"; autoPlay?: boolean; reduced?: boolean;
  mediaStyle?: CSSProperties; effects?: BackgroundEffectsSnapshot;
  onStatus?: (ready: boolean) => void; children?: ReactNode;
}) {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const motionBlocked = !!src && !video && reduced && isAnimatedImageUrl(src);
  const broken = !!src && failedSrc === src;
  const loaded = !!src && loadedSrc === src;
  return (
    <div className={cn("relative isolate overflow-hidden bg-bg", className)}>
      {preset ? preset.layers.slice(0, 4).map((layer, i) => (
        <span key={i} aria-hidden className="absolute rounded-full" style={{
          backgroundImage: layer.image,
          width: `${Math.min(130, (layer.size ?? 80) * 1.4)}%`, height: `${Math.min(130, (layer.size ?? 80) * 1.4)}%`,
          left: `${i * 24 - 18}%`, top: i % 2 === 0 ? "-28%" : "25%",
          filter: `blur(${effects ? effects.blur * 0.15 : 18}px) saturate(${effects?.saturation ?? 100}%)`, opacity: (layer.opacity ?? 0.85) * Math.min(1, (effects?.opacity ?? 100) / 100),
        }} />
      )) : src && !motionBlocked && !broken ? (
        <BackgroundMedia
          key={src}
          src={src} video={video} fit={fit} position={position}
          autoPlay={autoPlay && !reduced} loading={loading} style={mediaStyle}
          onLoad={() => { setLoadedSrc(src); onStatus?.(true); }}
          onError={() => { setFailedSrc(src); onStatus?.(false); }}
        />
      ) : null}
      {src && !preset && !loaded && !broken && !motionBlocked && <span className="pointer-events-none absolute inset-0 -z-10 animate-pulse bg-surface-2 motion-reduce:animate-none" aria-hidden />}
      {(!src && !preset || broken || motionBlocked) && (
        <div className="absolute inset-0 grid place-content-center gap-2 px-5 text-center text-subtle" role={broken ? "status" : undefined}>
          {broken ? <ImageIcon className="mx-auto h-7 w-7" aria-hidden /> : motionBlocked ? <Film className="mx-auto h-7 w-7" aria-hidden /> : <Images className="mx-auto h-7 w-7" aria-hidden />}
          <span className="text-xs font-medium">{broken ? "Preview unavailable" : motionBlocked ? "GIF hidden for reduced motion" : "No image yet"}</span>
        </div>
      )}
      {children}
    </div>
  );
}

function formatPosition(position: string): string { return POSITIONS.find((p) => p.value === position)?.label ?? position; }
function activeName(appearance: AppearanceSettings, saved: SavedBackground[], allowed: boolean): string {
  const entry = saved.find((bg) => bg.id === appearance.selectedBackgroundId);
  if (allowed && appearance.animatedBackground.enabled && (appearance.animatedBackground.mediaUrl || getSessionMedia())) return entry?.name ?? "Animated background";
  return entry?.name ?? findLibraryBackground(appearance.backgroundId)?.label ?? findBackground(appearance.backgroundId)?.label ?? "Aurora";
}

function CurrentScene({ appearance, saved, allowed }: { appearance: AppearanceSettings; saved: SavedBackground[]; allowed: boolean }) {
  const reduced = useBackgroundMotionReduced(appearance);
  const [failed, setFailed] = useState<string[]>([]);
  const animated = appearance.animatedBackground;
  const media = animated.enabled && allowed ? (animated.mediaUrl ?? getSessionMedia()) : null;
  const showAnimated = !!media && !failed.includes(media) && (animated.source === "video" || !reduced);
  const library = findLibraryBackground(appearance.backgroundId);
  const staticUrl = library?.image ?? (appearance.backgroundId === "custom" ? appearance.backgroundImage : null);
  const showStatic = !!staticUrl && !failed.includes(staticUrl) && (!isAnimatedImageUrl(staticUrl) || allowed && !reduced);
  const def = findBackground(appearance.backgroundId) ?? BACKGROUNDS[0]!;
  return (
    <div className="relative overflow-hidden rounded-[26px] border border-border-strong bg-bg shadow-card">
      <Artwork
        className="h-[260px] sm:h-[300px]" loading="eager"
        src={showAnimated ? media : showStatic ? staticUrl : null}
        preset={!showAnimated && !showStatic ? (failed.length || def.id === "custom" ? BACKGROUNDS[0] : def) : undefined}
        video={showAnimated && animated.source === "video"}
        autoPlay={showAnimated} reduced={reduced} effects={backgroundEffectsFrom(appearance)}
        mediaStyle={{ opacity: Math.min(1, appearance.opacity / 100), filter: `saturate(${appearance.saturation}%)` }}
        fit={showAnimated ? animated.fit : appearance.backgroundFit}
        position={showAnimated ? animated.position : appearance.backgroundPosition}
        onStatus={(ready) => { if (!ready) { const source = showAnimated ? media : staticUrl; if (source) setFailed((urls) => urls.includes(source) ? urls : [...urls, source]); } }}
      >
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-black/35" aria-hidden />
        {(appearance.scrim > 0 || showAnimated) && <div className="pointer-events-none absolute inset-0" style={{ background: `color-mix(in oklab, var(--bg) ${Math.min(100, showAnimated ? Math.max(45, appearance.scrim) : appearance.scrim)}%, transparent)` }} aria-hidden />}
        {appearance.vignette && <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_35%,rgba(0,0,0,.45))]" aria-hidden />}
        <div className="pointer-events-none absolute inset-4 flex flex-col justify-between sm:inset-5">
          <div className="flex items-start justify-between gap-3">
            <span className="rounded-full border border-white/20 bg-black/40 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-white backdrop-blur-md">Live preview</span>
            <span className="hidden rounded-lg border border-white/20 bg-black/35 px-2.5 py-1 text-[11px] text-white/85 backdrop-blur-md sm:block">Your dashboard · {appearance.backgroundFit === "contain" ? "Contain" : "Cover"}</span>
          </div>
          <div className="max-w-[90%] rounded-2xl border border-white/15 bg-black/40 p-3.5 text-white shadow-lg backdrop-blur-xl sm:max-w-[62%] sm:p-4">
            <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-white/70">Current canvas</span>
            <p className="mt-1 truncate font-display text-lg font-semibold tracking-tight sm:text-xl">{activeName(appearance, saved, allowed)}</p>
            <p className="mt-0.5 truncate text-xs text-white/80">{showAnimated ? "Motion behind your workspace" : library ? "Curated library" : appearance.backgroundId === "custom" && showStatic ? "Personal image" : "Pride Haven original"}</p>
          </div>
        </div>
      </Artwork>
    </div>
  );
}

/** Same shared selects everywhere: no unstyled native dropdown, no overlay
 * clipping inside a dialog. Quick grid and sliders cover focal positioning. */
function DisplayControls({ fit, position, onFit, onPosition }: { fit: BackgroundFit; position: string; onFit(v: BackgroundFit): void; onPosition(v: string): void }) {
  const [customOpen, setCustomOpen] = useState(false);
  const parts = position.split(/\s+/).map((part) => Number.parseInt(part, 10));
  const x = Number.isFinite(parts[0]) ? Math.min(100, Math.max(0, parts[0]!)) : 50;
  const y = Number.isFinite(parts[1]) ? Math.min(100, Math.max(0, parts[1]!)) : 50;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Fit" hint="Cover fills the frame; Contain shows the whole image without stretching.">
          <SelectMenu ariaLabel="Background fit" value={fit} onChange={onFit} options={[{ value: "cover", label: "Cover", description: "Fill the frame, crop overflow" }, { value: "contain", label: "Contain", description: "Show the entire image" }]} />
        </Field>
        <Field label="Position" hint="Choose where the image stays anchored when cropped.">
          <SelectMenu ariaLabel="Background position" value={POSITIONS.some((p) => p.value === position) ? position : "custom"} onChange={(v) => v === "custom" ? setCustomOpen(true) : (onPosition(v), setCustomOpen(false))} options={[...POSITIONS.map((p) => ({ value: p.value, label: p.label })), { value: "custom", label: "Custom focal point…" }]} />
        </Field>
      </div>
      <div>
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-subtle">Quick position · click to set focal point</p>
        <div className="grid w-fit grid-cols-3 gap-1.5 rounded-xl border border-border bg-surface-2 p-1.5">
          {GRID_POSITIONS.map((value) => <button key={value} type="button" aria-label={`Set focal point ${formatPosition(value)}`} aria-pressed={position === value} onClick={() => { onPosition(value); setCustomOpen(false); }} className={cn("grid h-9 w-11 place-items-center rounded-lg border text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60", position === value ? "border-accent bg-accent/15 text-accent" : "border-border bg-surface text-muted hover:border-border-strong hover:text-fg")}><span className="h-1.5 w-1.5 rounded-full bg-current" /></button>)}
        </div>
      </div>
      {(customOpen || !POSITIONS.some((p) => p.value === position)) && (
        <div className="grid gap-4 rounded-xl border border-border bg-surface-2/60 p-3 sm:grid-cols-2">
          <Range label="Horizontal position" value={x} max={100} unit="%" onChange={(v) => onPosition(`${v}% ${y}%`)} />
          <Range label="Vertical position" value={y} max={100} unit="%" onChange={(v) => onPosition(`${x}% ${v}%`)} />
          <p className="sm:col-span-2 text-xs text-muted">Custom focal point: {position} · applied with object-position.</p>
        </div>
      )}
    </div>
  );
}

function Range({ label, value, max, min = 0, step = 1, unit = "", onChange }: { label: string; value: number; max: number; min?: number; step?: number; unit?: string; onChange(v: number): void }) {
  return (
    <div>
      <div className="flex items-start justify-between gap-3 text-[13px]"><label className="min-w-0 flex-1 font-medium text-fg">{label}<input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} className="mt-2 block w-full accent-accent" /></label><span className="shrink-0 font-semibold tabular-nums text-accent">{value}{unit}</span></div>
    </div>
  );
}

function EffectsControls({ value, onChange }: { value: BackgroundEffectsSnapshot; onChange(v: BackgroundEffectsSnapshot): void }) {
  const set = <K extends keyof BackgroundEffectsSnapshot>(key: K, v: BackgroundEffectsSnapshot[K]) => onChange({ ...value, [key]: v });
  return (
    <div className="space-y-4">
      <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
        <Range label="Opacity" value={value.opacity} max={100} unit="%" onChange={(v) => set("opacity", v)} />
        <Range label="Saturation" value={value.saturation} max={200} unit="%" onChange={(v) => set("saturation", v)} />
        <Range label="Readability scrim" value={value.scrim} max={80} unit="%" onChange={(v) => set("scrim", v)} />
        <Range label="Blur (presets only)" value={value.blur} max={200} unit="px" onChange={(v) => set("blur", v)} />
        <Range label="Animation speed" value={value.speed} max={200} unit="%" onChange={(v) => set("speed", v)} />
        <Range label="Effect intensity" value={value.effectsIntensity} min={0.5} max={1.4} step={0.05} onChange={(v) => set("effectsIntensity", v)} />
      </div>
      <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
        <Switch checked={value.vignette} onChange={(v) => set("vignette", v)} label="Vignette" description="Darken the edges for focus." />
        <Switch checked={value.parallax} onChange={(v) => set("parallax", v)} label="Parallax on scroll" description="Subtle drift; disabled under reduced motion." />
      </div>
      <p className="text-xs leading-5 text-subtle">Custom images and video stay sharp. Blur and animation speed only affect the built-in gradient layers; opacity, saturation, scrim and vignette affect every background.</p>
    </div>
  );
}

function DisplayDialog({ open, onClose, appearance, allowedAnimated, onSave }: { open: boolean; onClose(): void; appearance: AppearanceSettings; allowedAnimated: boolean; onSave(patch: Partial<AppearanceSettings>): Promise<void> }) {
  const isImage = !allowedAnimated || !appearance.animatedBackground.enabled;
  const [fit, setFit] = useState<BackgroundFit>(isImage ? appearance.backgroundFit : appearance.animatedBackground.fit);
  const [position, setPosition] = useState(isImage ? appearance.backgroundPosition : appearance.animatedBackground.position);
  const [effects, setEffects] = useState(() => backgroundEffectsFrom(appearance));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const showDisplay = !isImage || appearance.backgroundId === "custom" || !!findLibraryBackground(appearance.backgroundId);
  const save = async () => {
    setBusy(true); setError(null);
    try {
      await onSave({ ...effects, ...(showDisplay ? isImage ? { backgroundFit: fit, backgroundPosition: position } : { animatedBackground: { ...appearance.animatedBackground, fit, position } } : {}) });
      onClose();
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} closeDisabled={busy} title="Display & effects" description="Fine-tune your current canvas. Changes here affect the active view; edit a saved preset to keep its own settings for next time." size="lg" error={error} footer={<><Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={() => void save()} loading={busy}>Apply changes</Button></>}>
      <div className="space-y-6">
        {showDisplay && <><h3 className="text-sm font-semibold text-fg">Image placement</h3><DisplayControls fit={fit} position={position} onFit={setFit} onPosition={setPosition} /><div className="border-t border-border" /></>}
        <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-fg">Background effects</h3><Button variant="ghost" size="xs" leftIcon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => setEffects(DEFAULT_EFFECT_VALUES)}>Reset effects</Button></div>
        <EffectsControls value={effects} onChange={setEffects} />
      </div>
    </Modal>
  );
}

function PresetCard({ def, customUrl, active, busy, disabled, onApply, onCustom }: { def: BackgroundDef; customUrl: string | null; active: boolean; busy: boolean; disabled: boolean; onApply(): void; onCustom(): void }) {
  const isCustom = def.id === "custom";
  return (
    <div className={cn("group min-w-0 overflow-hidden rounded-[20px] border bg-surface/80 p-2.5 shadow-card transition-colors hover:border-border-strong focus-within:border-accent/50", active ? "border-accent/65 ring-1 ring-accent/25" : "border-border")}>
      <Artwork preset={!isCustom ? def : undefined} src={isCustom ? customUrl : null} className="aspect-[16/10] w-full rounded-[14px] border border-border/60">
        {active && <span className="absolute right-2.5 top-2.5 flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-semibold text-white shadow-lg"><Check className="h-3 w-3" aria-hidden /> Active</span>}
        {isCustom && <span className="absolute inset-0 grid place-items-center text-accent"><ImageIcon className="h-8 w-8" aria-hidden /></span>}
      </Artwork>
      <div className="px-1 pb-1 pt-3">
        <p className="truncate text-sm font-semibold text-fg">{def.label}</p>
        <p className="mt-0.5 min-h-9 text-xs leading-[18px] text-muted">{def.description}</p>
        <Button size="sm" variant={active ? "subtle" : "secondary"} disabled={disabled || active} loading={busy} className="mt-3 w-full" onClick={isCustom && !customUrl ? onCustom : onApply}>{active ? "In use" : isCustom && !customUrl ? "Open My Backgrounds" : "Apply background"}</Button>
      </div>
    </div>
  );
}

function LibraryCard({ item, active, busy, disabled, onApply }: { item: typeof LIBRARY_BACKGROUNDS[number]; active: boolean; busy: boolean; disabled: boolean; onApply(): void }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={cn("group min-w-0 overflow-hidden rounded-[20px] border bg-surface/80 p-2.5 shadow-card transition-colors hover:border-border-strong focus-within:border-accent/50", active ? "border-accent/65 ring-1 ring-accent/25" : "border-border")}>
      <Artwork src={item.image} className="aspect-[16/10] w-full rounded-[14px] border border-border/60" onStatus={(ready) => setFailed(!ready)}>
        {active && <span className="absolute right-2.5 top-2.5 flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-semibold text-white shadow-lg"><Check className="h-3 w-3" aria-hidden /> Active</span>}
      </Artwork>
      <div className="px-1 pb-1 pt-3">
        <p className="truncate text-sm font-semibold text-fg">{item.label}</p>
        <p className="mt-0.5 min-h-9 text-xs leading-[18px] text-muted">{item.description}</p>
        <Button size="sm" variant={active ? "subtle" : "secondary"} disabled={disabled || active || failed} loading={busy} className="mt-3 w-full" onClick={onApply}>{active ? "In use" : failed ? "Image unavailable" : "Apply background"}</Button>
      </div>
    </div>
  );
}

function SavedCard({ item, active, busy, disabled, reduced, onApply, onEdit, onDelete }: { item: SavedBackground; active: boolean; busy: boolean; disabled: boolean; reduced: boolean; onApply(): void; onEdit(): void; onDelete(): void }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={cn("group min-w-0 overflow-hidden rounded-[20px] border bg-surface/80 p-2.5 shadow-card transition-colors hover:border-border-strong focus-within:border-accent/50", active ? "border-accent/65 ring-1 ring-accent/25" : "border-border")}>
      <Artwork src={item.mediaUrl} video={item.kind === "video"} reduced={reduced} fit={item.fit} position={item.position} className="aspect-[16/10] w-full rounded-[14px] border border-border/60" onStatus={(ready) => setFailed(!ready)}>
        {active && <span className="absolute right-2.5 top-2.5 flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-semibold text-white shadow-lg"><Check className="h-3 w-3" aria-hidden /> Active</span>}
        {item.kind !== "image" && <span className="absolute bottom-2 left-2 rounded-full border border-white/20 bg-black/55 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-white">{item.kind === "gif" ? "GIF" : "MP4"}</span>}
      </Artwork>
      <div className="px-1 pb-1 pt-3">
        <p className="truncate text-sm font-semibold text-fg" title={item.name}>{item.name}</p>
        <p className="mt-0.5 truncate text-xs text-muted">{item.fit === "cover" ? "Cover" : "Contain"} · {formatPosition(item.position)}</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Button size="sm" variant={active ? "subtle" : "secondary"} disabled={disabled || active || failed} loading={busy} onClick={onApply} className="min-w-0 flex-1">{active ? "In use" : failed ? "Unavailable" : "Apply"}</Button>
          <Button size="icon-sm" variant="ghost" aria-label={`Edit ${item.name}`} title={`Edit ${item.name}`} disabled={disabled} onClick={onEdit}><Pencil className="h-4 w-4" aria-hidden /></Button>
          <Button size="icon-sm" variant="ghost" aria-label={`Delete ${item.name}`} title={`Delete ${item.name}`} disabled={disabled} onClick={onDelete}><Trash2 className="h-4 w-4" aria-hidden /></Button>
        </div>
      </div>
    </div>
  );
}

/** Manages previewable URL/file drafts. Object URLs never enter appearance,
 * the personal library, or localStorage. Only unavailable GIF/MP4 storage
 * offers a clearly labelled session-only preview. */
function MediaPicker({ kind, initialUrl, onChange, onReady, onSessionOnly, onSessionBlob, reduced, disabled }: {
  kind: SavedBackgroundKind; initialUrl: string; onChange(url: string): void; onReady(url: string | null): void;
  onSessionOnly(value: boolean): void; onSessionBlob(url: string | null): void; reduced: boolean; disabled: boolean;
}) {
  const [source, setSource] = useState<"upload" | "url">("url");
  const [url, setUrl] = useState(initialUrl.startsWith("data:") ? "" : initialUrl);
  const [preview, setPreview] = useState(initialUrl);
  const [ready, setReady] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [resolution, setResolution] = useState<{ w: number; h: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const blobRef = useRef<string | null>(null);
  const previewUrl = preview.startsWith("blob:") ? preview : preview || initialUrl;

  const dispose = () => { if (blobRef.current && getSessionMedia() !== blobRef.current) URL.revokeObjectURL(blobRef.current); blobRef.current = null; };
  // MediaPicker is keyed by editing id/type. On unmount release only unused
  // previews; session media is owned and revoked by setSessionMedia instead.
  useEffect(() => {
    const current = blobRef;
    return () => { if (current.current && getSessionMedia() !== current.current) URL.revokeObjectURL(current.current); };
  }, []);

  const previewUrlInput = async () => {
    setMessage(null); setReady(null); onReady(null);
    try {
      const candidate = await backgroundUploadService.useUrl(url);
      if (kind === "image" && isAnimatedImageUrl(candidate)) throw new Error("Use a still image here. GIFs belong in Animated.");
      if (kind !== "image" && !isSupportedAnimatedUrl(candidate, kind)) throw new Error(`Use a direct https .${kind === "gif" ? "gif" : "mp4"} URL.`);
      dispose(); setPreview(candidate); onChange(candidate); onSessionOnly(false); onSessionBlob(null);
    } catch (error) { setMessage(errorMessage(error)); }
  };
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setMessage(null);
    setReady(null); onReady(null);
    const formats = kind === "image" ? ["image/jpeg", "image/png", "image/webp", "image/avif"] : kind === "gif" ? ["image/gif"] : ["video/mp4"];
    const max = kind === "image" ? MAX_CUSTOM_BACKGROUND_BYTES : kind === "gif" ? 25_000_000 : 100_000_000;
    if (!formats.includes(file.type) || file.size < 1 || file.size > max) {
      setMessage(`Choose a ${kind === "image" ? "still PNG, JPG, WebP or AVIF" : kind === "gif" ? "GIF" : "MP4"} under ${max / 1_000_000} MB.`);
      return;
    }
    dispose();
    const objectUrl = URL.createObjectURL(file);
    blobRef.current = objectUrl;
    setPreview(objectUrl);
    onChange(""); onSessionOnly(false); onSessionBlob(null);
    setResolution(null); setUploading(true);
    if (kind === "image") {
      const img = new Image();
      img.onload = () => setResolution({ w: img.naturalWidth, h: img.naturalHeight });
      img.src = objectUrl;
    }
    try {
      const stored = kind === "image" ? await backgroundUploadService.uploadImage(file, "backgrounds") : await backgroundUploadService.uploadMedia(file, "backgrounds");
      setPreview(stored); setReady(null); onReady(null);
      onChange(stored);
      // Confirm the returned full-quality URL loads before enabling Apply.
      // No thumbnail, lossy conversion or transformed URL is used for rendering.
      onSessionOnly(false);
      dispose();
    } catch (error) {
      if (error instanceof MediaStorageUnavailableError && kind !== "image") {
        onSessionOnly(true); onSessionBlob(objectUrl);
        setMessage("Session-only preview: media storage is unavailable. This file cannot be saved to your animated library; use a direct URL to save it.");
      } else {
        setMessage(errorMessage(error));
        onChange("");
      }
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const status = (okay: boolean) => {
    setReady(okay ? previewUrl : null);
    onReady(okay ? previewUrl : null);
    if (!okay) setMessage("This media could not be loaded. Check the URL or try a different file.");
  };
  return (
    <div className="space-y-4">
      <Artwork src={previewUrl} video={kind === "video"} autoPlay={kind === "video"} reduced={reduced} fit="contain" onStatus={status} className="aspect-[16/9] w-full rounded-2xl border border-border bg-bg">
        {uploading && <div className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-black/65 px-3 py-2 text-xs font-medium text-white"><Upload className="h-3.5 w-3.5" aria-hidden /> Uploading original image…</div>}
      </Artwork>
      {kind === "image" && resolution && (resolution.w < 1920 || resolution.h < 1080) && <p role="status" className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs leading-5 text-fg">This image is {resolution.w}×{resolution.h} and may appear soft on larger displays. 1920×1080 or larger is recommended. Original quality is preserved.</p>}
      {message && <p role={message.startsWith("Session-only") ? "status" : "alert"} className={cn("rounded-xl border p-3 text-xs leading-5", message.startsWith("Session-only") ? "border-warning/40 bg-warning/10 text-fg" : "border-danger/30 bg-danger/10 text-danger")}>{message}</p>}
      <Tabs<"upload" | "url"> ariaLabel="Media source" variant="pills" items={[{ value: "upload", label: "Upload", icon: Upload }, { value: "url", label: "Use a URL", icon: Link2 }]} value={source} onChange={setSource} />
      {source === "upload" ? (
        <div className="flex flex-wrap items-center gap-3">
          <input ref={fileRef} type="file" className="sr-only" aria-label={`Choose ${kind === "image" ? "still image" : kind === "gif" ? "GIF" : "MP4"}`} accept={kind === "image" ? "image/png,image/jpeg,image/webp,image/avif" : kind === "gif" ? "image/gif" : "video/mp4"} disabled={disabled || uploading} onChange={(e) => void onFile(e.target.files?.[0])} />
          <Button variant="secondary" size="sm" leftIcon={<Upload className="h-4 w-4" />} loading={uploading} disabled={disabled} onClick={() => fileRef.current?.click()}>Choose {kind === "image" ? "image" : kind === "gif" ? "GIF" : "MP4"}</Button>
          <span className="text-xs text-muted">{kind === "image" ? "PNG, JPG, WebP or AVIF · under 4 MB" : kind === "gif" ? "GIF · under 25 MB" : "MP4 · under 100 MB"}</span>
        </div>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <Field label={kind === "image" ? "Image URL" : "Media URL"} hint={kind === "image" ? "Direct https image URL; no re-encoding." : `Direct https .${kind === "gif" ? "gif" : "mp4"} URL.`} className="min-w-0 flex-1">
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={`https://…/${kind === "video" ? "loop.mp4" : kind === "gif" ? "loop.gif" : "image.jpg"}`} disabled={disabled || uploading} aria-label={kind === "image" ? "Image URL" : "Media URL"} />
          </Field>
          <Button size="sm" variant="secondary" disabled={disabled || uploading || !url.trim()} onClick={() => void previewUrlInput()}>Preview URL</Button>
        </div>
      )}
      {kind === "image" && <p className="text-xs leading-5 text-muted">Cover and Contain preserve the original aspect ratio. Your source is never resized or silently downscaled; uploaded images use Cloudinary when configured, with data-URL compatibility retained.</p>}
      {ready === previewUrl && previewUrl && !uploading && <p role="status" className="flex items-center gap-1.5 text-xs font-medium text-success"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Ready to apply</p>}
    </div>
  );
}

function BackgroundEditor({ kind: initialKind, saved, appearance, reduced, disabled, onSave, onApplyOnly, onSessionPreview, onClose }: {
  kind: SavedBackgroundKind; saved?: SavedBackground; appearance: AppearanceSettings; reduced: boolean; disabled: boolean;
  onSave(input: SavedBackgroundInput, saved?: SavedBackground): Promise<void>;
  onApplyOnly(input: SavedBackgroundInput): Promise<void>;
  onSessionPreview(blobUrl: string, kind: "gif" | "video"): Promise<boolean>;
  onClose?(): void;
}) {
  const [kind, setKind] = useState<SavedBackgroundKind>(saved?.kind ?? initialKind);
  const [name, setName] = useState(saved?.name ?? "");
  const [mediaUrl, setMediaUrl] = useState(saved?.mediaUrl ?? "");
  const [ready, setReady] = useState<string | null>(null);
  const [sessionOnly, setSessionOnly] = useState(false);
  const [sessionBlob, setSessionBlob] = useState<string | null>(null);
  const [fit, setFit] = useState<BackgroundFit>(saved?.fit ?? (kind === "image" ? appearance.backgroundFit : appearance.animatedBackground.fit));
  const [position, setPosition] = useState(saved?.position ?? (kind === "image" ? appearance.backgroundPosition : appearance.animatedBackground.position));
  const [effects, setEffects] = useState(saved?.effects ?? backgroundEffectsFrom(appearance));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pickerKey = `${saved?.id ?? "new"}-${kind}`;
  const available = !!mediaUrl && !busy && (!!ready || (saved?.mediaUrl === mediaUrl && !sessionOnly) || (kind === "gif" && reduced && isSupportedAnimatedUrl(mediaUrl, "gif")));
  const input = (): SavedBackgroundInput => ({ name: name.trim(), kind, mediaUrl, fit, position, effects });
  const run = async (task: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await task(); onClose?.(); }
    catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-5">
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,.9fr)]">
        <MediaPicker key={pickerKey} kind={kind} initialUrl={saved?.mediaUrl ?? ""} reduced={reduced} disabled={disabled || busy} onChange={setMediaUrl} onReady={setReady} onSessionOnly={setSessionOnly} onSessionBlob={setSessionBlob} />
        <div className="space-y-4">
          {!saved && initialKind !== "image" && <Field label="Media type"><SelectMenu ariaLabel="Animated media type" value={kind} onChange={(next) => { setKind(next); setMediaUrl(""); setReady(null); setSessionOnly(false); setSessionBlob(null); }} options={[{ value: "gif", label: "GIF", description: "Animated image" }, { value: "video", label: "MP4 video", description: "Muted looping video" }]} /></Field>}
          <Field label="Name" hint="Give this background a name to find it again."><Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={kind === "image" ? "My favourite scene" : "Evening loop"} disabled={disabled || busy} aria-label="Background name" /></Field>
          <div className="rounded-2xl border border-accent/20 bg-accent/5 p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-fg"><Sparkles className="h-4 w-4 text-accent" aria-hidden /> A preset, not just a file</p>
            <p className="mt-1 text-xs leading-5 text-muted">Save the image, its fit, focal point and effects together. Switch away and return to the same look at any time.</p>
          </div>
          {kind !== "image" && reduced && <p role="status" className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs leading-5 text-fg">Reduced motion is on. GIFs fall back to your static background; videos remain paused. You can still save or change your selection.</p>}
        </div>
      </div>
      <details className="group rounded-2xl border border-border bg-surface-2/40" open={!!saved}>
        <summary className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-semibold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent/60"><span className="inline-flex items-center gap-2"><SlidersHorizontal className="h-4 w-4 text-accent" aria-hidden /> Fit, focal point & effects</span><span className="text-xs font-normal text-muted">{fit === "contain" ? "Contain" : "Cover"} · {formatPosition(position)}</span></summary>
        <div className="space-y-6 border-t border-border px-4 py-4">
          <DisplayControls fit={fit} position={position} onFit={setFit} onPosition={setPosition} />
          <div className="border-t border-border pt-4"><p className="mb-4 text-sm font-semibold text-fg">Effects saved with this background</p><EffectsControls value={effects} onChange={setEffects} /></div>
        </div>
      </details>
      {error && <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        {saved ? <Button loading={busy} disabled={disabled || !available || !name.trim()} onClick={() => void run(() => onSave(input(), saved))} leftIcon={<Check className="h-4 w-4" />}>Save changes</Button>
          : sessionOnly && sessionBlob && kind !== "image" ? <Button loading={busy} disabled={disabled || (!ready && !(reduced && kind === "gif"))} onClick={() => void run(async () => { if (!await onSessionPreview(sessionBlob, kind)) throw new Error("Couldn't start the session preview."); })}>Preview this session</Button>
            : <><Button loading={busy} disabled={disabled || !available || !name.trim()} leftIcon={<Plus className="h-4 w-4" />} onClick={() => void run(() => onSave(input()))}>Save & apply</Button><Button variant="secondary" disabled={disabled || !available} onClick={() => void run(() => onApplyOnly(input()))}>Apply without saving</Button></>}
        {saved && <p className="text-xs text-muted">Editing an active preset updates your dashboard automatically.</p>}
        {!saved && sessionOnly && <p className="text-xs text-warning">Session-only files cannot be saved to your library.</p>}
      </div>
    </div>
  );
}

export function BackgroundSection() {
  const { appearance, saveAppearance, adoptAppearance } = useTheme();
  const { user, can, readOnly } = useAuth();
  const toast = useToast();
  const allowedAnimated = can("manage:animated_backgrounds");
  const reduced = useBackgroundMotionReduced(appearance);
  const [shelf, setShelf] = useState<Shelf>("default");
  const [filter, setFilter] = useState<PresetFilter>("all");
  const [librarySearch, setLibrarySearch] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [editing, setEditing] = useState<SavedBackground | null>(null);
  const [deleting, setDeleting] = useState<SavedBackground | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [editorVersion, setEditorVersion] = useState(0);
  const { data, loading, error, reload, setData } = useAsync(() => backgroundsService.list(), [user?.id, allowedAnimated], { enabled: !!user });
  const saved = data ?? [];
  const staticSaved = saved.filter((bg) => bg.kind === "image");
  const motionSaved = allowedAnimated ? saved.filter((bg) => bg.kind !== "image") : [];
  const visibleShelf: Shelf = !allowedAnimated && shelf === "animated" ? "default" : shelf;
  const items = [
    { value: "default" as const, label: "Default", icon: Sparkles, count: BACKGROUNDS.length },
    { value: "library" as const, label: "Library", icon: Images, count: LIBRARY_BACKGROUNDS.length },
    { value: "mine" as const, label: "My Backgrounds", icon: ImageIcon, count: staticSaved.length },
    ...(allowedAnimated ? [{ value: "animated" as const, label: "Animated", icon: Film, count: motionSaved.length }] : []),
  ];
  const disabled = readOnly || !!busyKey;

  const perform = async <T,>(key: string, work: () => Promise<T>, title: string): Promise<T> => {
    setBusyKey(key); setActionError(null);
    try { const result = await work(); toast.success(title); return result; }
    catch (err) { setActionError(errorMessage(err)); toast.error("Background change failed", errorMessage(err)); throw err; }
    finally { setBusyKey(null); }
  };
  const apply = async (key: string, title: string, patch: Partial<AppearanceSettings>) => {
    try { await perform(key, () => saveAppearance(patch), title); }
    catch { /* displayed inline and by the toast; no false success */ }
  };
  const stopAnimation = { ...appearance.animatedBackground, enabled: false };
  const applyStatic = (id: string, name: string) => apply(id, `${name} applied`, { backgroundId: id, selectedBackgroundId: null, animatedBackground: stopAnimation });
  const applySaved = (background: SavedBackground) => apply(background.id, `${background.name} applied`, appearanceForSavedBackground(background, appearance));
  const saveEditor = async (input: SavedBackgroundInput, original?: SavedBackground) => {
    if (original) {
      await perform(`edit-${original.id}`, async () => {
        const result = await backgroundsService.update(original.id, { name: input.name, mediaUrl: input.mediaUrl, fit: input.fit, position: input.position, effects: input.effects });
        setData((prev) => prev?.map((bg) => bg.id === original.id ? result.background : bg) ?? [result.background]);
        if (result.appearance) adoptAppearance(result.appearance);
      }, "Background updated");
      setEditing(null);
    } else {
      // A create is durable even if a later apply fails. Tell the truth and
      // keep the new card in the user's library so they can try again.
      const created = await perform("create", async () => {
        const entry = await backgroundsService.create(input);
        setData((prev) => [entry, ...(prev ?? [])]);
        return entry;
      }, "Saved to your library");
      try { await perform(created.id, () => saveAppearance(appearanceForSavedBackground(created, appearance)), `${created.name} applied`); }
      catch { toast.warning("Preset saved, but not applied", "Your background is in the library. Try Apply on its card when your connection is restored."); }
      setEditorVersion((n) => n + 1);
    }
  };
  const applyOnly = (input: SavedBackgroundInput) => perform("apply-only", async () => {
    if (input.kind === "image") await saveAppearance({ ...input.effects, backgroundId: "custom", backgroundImage: input.mediaUrl, backgroundFit: input.fit, backgroundPosition: input.position, selectedBackgroundId: null, animatedBackground: stopAnimation });
    else await saveAppearance({ ...input.effects, animatedBackground: { enabled: true, source: input.kind, mediaUrl: input.mediaUrl, fit: input.fit, position: input.position }, selectedBackgroundId: null });
    setSessionMedia(null);
  }, "Background applied");
  const sessionPreview = async (blobUrl: string, kind: "gif" | "video") => {
    try {
      await perform("session", async () => {
        await saveAppearance({ selectedBackgroundId: null, animatedBackground: { enabled: true, source: kind, mediaUrl: null, fit: "cover", position: "50% 50%" } });
        setSessionMedia(blobUrl);
      }, "Session-only preview started");
      return true;
    } catch { return false; }
  };
  const removeCustom = () => apply("remove-custom", "Custom background removed", { backgroundId: "aurora", backgroundImage: null, backgroundFit: "cover", backgroundPosition: "50% 50%", selectedBackgroundId: null, animatedBackground: stopAnimation });
  const removeAnimated = async () => {
    try {
      await perform("remove-animated", () => saveAppearance({ selectedBackgroundId: null, animatedBackground: { ...appearance.animatedBackground, enabled: false, mediaUrl: null } }), "Animated background removed");
      setSessionMedia(null);
    } catch { /* keep the session preview when the server refuses */ }
  };
  const deleteSaved = async () => {
    if (!deleting) return;
    setDeleteError(null); setBusyKey(`delete-${deleting.id}`);
    try {
      const result = await backgroundsService.remove(deleting.id);
      setData((prev) => prev?.filter((bg) => bg.id !== deleting.id) ?? []);
      if (result.appearance) adoptAppearance(result.appearance);
      toast.success("Background deleted", "Removed from your personal library.");
      setDeleting(null);
    } catch (err) { setDeleteError(errorMessage(err)); }
    finally { setBusyKey(null); }
  };

  return (
    <section aria-label="Background settings" className="min-w-0 space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0"><p className="text-[11px] font-bold uppercase tracking-[0.18em] text-accent">Appearance / Background</p><h2 className="mt-1 font-display text-2xl font-semibold tracking-tight text-fg">A canvas for your workspace.</h2><p className="mt-1 max-w-xl text-sm text-muted">Explore Pride Haven originals, curated art, and backgrounds that are entirely yours.</p></div>
        <Button variant="secondary" size="sm" leftIcon={<SlidersHorizontal className="h-4 w-4" />} disabled={disabled} onClick={() => setAdjustOpen(true)}>Display & effects</Button>
      </div>
      <CurrentScene appearance={appearance} saved={saved} allowed={allowedAnimated} />
      {readOnly && <p role="status" className="flex items-center gap-2 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-fg"><LockKeyhole className="h-4 w-4 text-warning" aria-hidden /> Background changes are disabled during read-only impersonation.</p>}
      {actionError && <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"><span>{actionError}</span><button type="button" aria-label="Dismiss error" className="rounded p-1 focus-visible:ring-2 focus-visible:ring-accent/60" onClick={() => setActionError(null)}><X className="h-4 w-4" /></button></div>}
      <Tabs<Shelf> ariaLabel="Background collections" idPrefix="background-collections" panelId="background-collection-panel" variant="pills" className="rounded-2xl border border-border bg-surface/75 p-1.5 shadow-card" items={items} value={visibleShelf} onChange={setShelf} />
      <div role="tabpanel" id="background-collection-panel" aria-labelledby={`background-collections-tab-${visibleShelf}`} tabIndex={0} className="min-w-0 space-y-5 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-accent/60">
        {visibleShelf === "default" && <>
          <div className="flex flex-wrap items-end justify-between gap-3"><div><h3 className="text-lg font-semibold text-fg">Pride Haven originals</h3><p className="text-sm text-muted">Ambient, static and Pride-inspired backgrounds, all included.</p></div><SelectMenu<PresetFilter> ariaLabel="Filter default backgrounds" className="w-full sm:w-44" size="sm" value={filter} onChange={setFilter} options={[{ value: "all", label: "All originals" }, ...BACKGROUND_GROUPS.filter((g) => g.id !== "custom").map((g) => ({ value: g.id as PresetFilter, label: g.id === "ambient" ? "Ambient" : g.id === "static" ? "Static" : "Pride" }))]} /></div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">
            {BACKGROUNDS.filter((b) => filter === "all" || b.group === filter).map((def) => <PresetCard key={def.id} def={def} customUrl={def.id === "custom" ? appearance.backgroundImage : null} active={def.id === appearance.backgroundId && (!appearance.animatedBackground.enabled || !allowedAnimated)} busy={busyKey === def.id} disabled={disabled} onApply={() => void applyStatic(def.id, def.label)} onCustom={() => setShelf("mine")} />)}
          </div>
          <Card padding="sm" className="flex flex-col items-start gap-3 border-accent/20 bg-accent/5 sm:flex-row sm:items-center"><Sparkles className="h-5 w-5 shrink-0 text-accent" aria-hidden /><p className="min-w-0 flex-1 text-sm text-muted">Keep your look comfortable. Adjust scrim, color, vignette and preset motion without changing the original art.</p><Button variant="ghost" size="sm" rightIcon={<ChevronRight className="h-4 w-4" />} onClick={() => setAdjustOpen(true)} disabled={disabled}>Tune the scene</Button></Card>
        </>}
        {visibleShelf === "library" && <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h3 className="text-lg font-semibold text-fg">The curated library</h3><p className="text-sm text-muted">Image backgrounds selected by Pride Haven. No uploads required.</p></div><Input type="search" value={librarySearch} onChange={(e) => setLibrarySearch(e.target.value)} placeholder="Find a background…" aria-label="Search library backgrounds" className="sm:w-56" /></div>
          {LIBRARY_BACKGROUNDS.filter((item) => `${item.label} ${item.description}`.toLowerCase().includes(librarySearch.trim().toLowerCase())).length === 0 ? <EmptyState compact title="No matching artwork" description="Try a different search." icon={Images} /> : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">
              {LIBRARY_BACKGROUNDS.filter((item) => `${item.label} ${item.description}`.toLowerCase().includes(librarySearch.trim().toLowerCase())).map((item) => <LibraryCard key={item.id} item={item} active={appearance.backgroundId === item.id && (!appearance.animatedBackground.enabled || !allowedAnimated)} busy={busyKey === item.id} disabled={disabled} onApply={() => void apply(item.id, `${item.label} applied`, { backgroundId: item.id, backgroundFit: "cover", backgroundPosition: "50% 50%", selectedBackgroundId: null, animatedBackground: stopAnimation })} />)}
            </div>
          )}
        </>}
        {visibleShelf === "mine" && <>
          <div><h3 className="text-lg font-semibold text-fg">My Backgrounds</h3><p className="text-sm text-muted">Your personal collection. Every saved image keeps its own placement and effects.</p></div>
          {appearance.backgroundId === "custom" && appearance.backgroundImage && !appearance.selectedBackgroundId && !appearance.animatedBackground.enabled && <Card padding="sm" className="flex flex-wrap items-center gap-3 border-accent/25 bg-accent/5"><span className="grid h-9 w-9 place-items-center rounded-xl bg-accent/15 text-accent"><ImageIcon className="h-4 w-4" /></span><div className="min-w-0 flex-1"><p className="text-sm font-semibold text-fg">Current unsaved image</p><p className="truncate text-xs text-muted">{appearance.backgroundImage.startsWith("data:") ? "Uploaded image · original quality preserved" : appearance.backgroundImage}</p></div><Button variant="ghost" size="sm" disabled={disabled} onClick={() => void removeCustom()} leftIcon={<Trash2 className="h-4 w-4" />}>Remove custom background</Button></Card>}
          {loading && !data ? <div role="status" aria-label="Loading saved backgrounds" className="grid gap-3 sm:grid-cols-2"><Skeleton className="h-56 rounded-2xl" /><Skeleton className="h-56 rounded-2xl" /></div> : error && !data ? <ErrorState title="Couldn't load My Backgrounds" description={error} onRetry={reload} compact /> : staticSaved.length === 0 ? <EmptyState icon={ImageIcon} title="Your collection starts here" description="Upload a still image or preview a URL below, then save it with your favourite settings." /> : <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">{staticSaved.map((item) => <SavedCard key={item.id} item={item} reduced={reduced} active={appearance.selectedBackgroundId === item.id && appearance.backgroundId === "custom" && !appearance.animatedBackground.enabled} busy={busyKey === item.id} disabled={disabled} onApply={() => void applySaved(item)} onEdit={() => setEditing(item)} onDelete={() => { setDeleting(item); setDeleteError(null); }} />)}</div>}
          {error && data && <ErrorState compact title="Couldn't refresh your collection" description={error} onRetry={reload} />}
          <Card glass className="border-border-strong"><CardHeader title="Create a background" description="Preview first, then apply it once or save a reusable preset." icon={Plus} /><BackgroundEditor key={`new-image-${editorVersion}`} kind="image" appearance={appearance} reduced={reduced} disabled={disabled} onSave={saveEditor} onApplyOnly={applyOnly} onSessionPreview={sessionPreview} /></Card>
        </>}
        {visibleShelf === "animated" && allowedAnimated && <>
          <div><h3 className="text-lg font-semibold text-fg">Animated backgrounds</h3><p className="text-sm text-muted">Your GIF and MP4 collection. Motion respects your accessibility settings.</p></div>
          {appearance.animatedBackground.enabled && (appearance.animatedBackground.mediaUrl || getSessionMedia()) && !appearance.selectedBackgroundId && <Card padding="sm" className="flex flex-wrap items-center gap-3 border-warning/25 bg-warning/5"><Film className="h-5 w-5 text-warning" aria-hidden /><div className="min-w-0 flex-1"><p className="text-sm font-semibold text-fg">Current unsaved animation {appearance.animatedBackground.mediaUrl ? "" : "· session only"}</p><p className="text-xs text-muted">{appearance.animatedBackground.mediaUrl ? "Save it below to keep it in your collection." : "An uploaded preview lasts only until you close this tab; it cannot be saved without media storage."}</p></div><Button variant="ghost" size="sm" disabled={disabled} onClick={() => void removeAnimated()} leftIcon={<Trash2 className="h-4 w-4" />}>Remove background</Button></Card>}
          {loading && !data ? <div role="status" aria-label="Loading animated backgrounds" className="grid gap-3 sm:grid-cols-2"><Skeleton className="h-56 rounded-2xl" /><Skeleton className="h-56 rounded-2xl" /></div> : error && !data ? <ErrorState title="Couldn't load animated backgrounds" description={error} onRetry={reload} compact /> : motionSaved.length === 0 ? <EmptyState icon={Film} title="No motion in your collection yet" description="Add a GIF or MP4 below. Save a direct URL or upload with media storage configured." /> : <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">{motionSaved.map((item) => <SavedCard key={item.id} item={item} reduced={reduced} active={appearance.selectedBackgroundId === item.id && appearance.animatedBackground.enabled} busy={busyKey === item.id} disabled={disabled} onApply={() => void applySaved(item)} onEdit={() => setEditing(item)} onDelete={() => { setDeleting(item); setDeleteError(null); }} />)}</div>}
          {error && data && <ErrorState compact title="Couldn't refresh your collection" description={error} onRetry={reload} />}
          <Card glass className="border-border-strong"><CardHeader title="Add animated media" description="Upload a GIF or MP4, or preview a direct URL before applying. Uploaded media is saved with Cloudinary when configured." icon={Film} /><BackgroundEditor key={`new-motion-${editorVersion}`} kind="gif" appearance={appearance} reduced={reduced} disabled={disabled} onSave={saveEditor} onApplyOnly={applyOnly} onSessionPreview={sessionPreview} /></Card>
        </>}
      </div>
      {adjustOpen && <DisplayDialog open={adjustOpen} onClose={() => setAdjustOpen(false)} appearance={appearance} allowedAnimated={allowedAnimated} onSave={(patch) => perform("effects", () => saveAppearance(patch), "Background effects saved")} />}
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing ? `Edit ${editing.name}` : "Edit background"} description="Change the name, image, fit, focal point and effects saved with this preset." size="xl" closeOnBackdrop={!busyKey} closeOnEscape={!busyKey}>
        {editing && <BackgroundEditor key={editing.id} saved={editing} kind={editing.kind} appearance={appearance} reduced={reduced} disabled={!!busyKey || readOnly} onSave={saveEditor} onApplyOnly={applyOnly} onSessionPreview={sessionPreview} onClose={() => setEditing(null)} />}
      </Modal>
      <ConfirmDialog open={!!deleting} onClose={() => { setDeleting(null); setDeleteError(null); }} title={`Delete ${deleting?.name ?? "background"}?`} description="This removes the saved preset from your personal library. If it's active, your dashboard returns to its previous static background. Remote image files are not deleted from their host." confirmLabel="Delete background" tone="danger" loading={busyKey === `delete-${deleting?.id}`} error={deleteError} onConfirm={deleteSaved} />
    </section>
  );
}

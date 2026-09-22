"use client";

/* User-provided URLs and demo data URLs are intentionally native images;
   next/image cannot optimize an arbitrary host without changing the existing
   upload architecture. */
/* eslint-disable @next/next/no-img-element */
import { useRef, useState, type DragEvent } from "react";
import { Image as ImageIcon, Link2, Loader2, Trash2, Upload } from "lucide-react";
import { ROLE_META } from "@/lib/permissions";
import type { Role } from "@/lib/types";
import { cn } from "@/lib/utils";
import { uploadService } from "@/services";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { Avatar } from "@/components/ui/avatar";

type Target = "avatar" | "banner";

interface Props {
  role: Role;
  name: string;
  avatar: string | null;
  banner: string | null;
  onAvatar(v: string | null): void;
  onBanner(v: string | null): void;
  disabled?: boolean;
}

/**
 * Polished profile picture + banner editor. One hero block shows exactly what
 * the profile card will render: the banner with the avatar overlapping its
 * lower edge. Each target supports upload (file picker or drag & drop),
 * pasted URLs and removal, with per-target busy / error feedback — the same
 * upload architecture as the rest of the portal (Cloudinary URL, or data URL
 * fallback in the demo; nothing is faked).
 */
export function ProfileMedia({ role, name, avatar, banner, onAvatar, onBanner, disabled }: Props) {
  const toast = useToast();
  const [busy, setBusy] = useState<Target | null>(null);
  const [error, setError] = useState<Target | null>(null);
  const [dragging, setDragging] = useState<Target | null>(null);
  const [urlMode, setUrlMode] = useState<Target | null>(null);
  const [urlDraft, setUrlDraft] = useState("");
  const avatarInput = useRef<HTMLInputElement>(null);
  const bannerInput = useRef<HTMLInputElement>(null);
  const [dragDepth, setDragDepth] = useState(0);

  const store: Record<Target, (v: string | null) => void> = { avatar: onAvatar, banner: onBanner };

  const upload = async (target: Target, file: File | undefined) => {
    if (!file) return;
    setError(null);
    setBusy(target);
    try {
      const secureUrl = await uploadService.uploadImage(file, target === "avatar" ? "avatars" : "banners");
      store[target](secureUrl);
      toast.success(target === "avatar" ? "Profile picture uploaded" : "Banner uploaded", uploadService.isConfigured() ? "Stored on Cloudinary." : "Demo: stored locally for this browser.");
    } catch (e) {
      setError(target);
      toast.error("Upload failed", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(null);
    }
  };

  const applyUrl = async (target: Target) => {
    setError(null);
    setBusy(target);
    try {
      const url = await uploadService.useUrl(urlDraft);
      store[target](url);
      setUrlMode(null);
      setUrlDraft("");
      toast.success(target === "avatar" ? "Profile picture URL saved" : "Banner URL saved");
    } catch (e) {
      setError(target);
      toast.error("Invalid URL", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(null);
    }
  };

  const onDrop = (target: Target) => (e: DragEvent) => {
    e.preventDefault();
    setDragDepth(0);
    setDragging(null);
    if (disabled) return;
    const file = e.dataTransfer.files?.[0];
    if (file) void upload(target, file);
  };

  const controls = (target: Target) => {
    const value = target === "avatar" ? avatar : banner;
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={target === "avatar" ? avatarInput : bannerInput}
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label={`Choose ${target === "avatar" ? "profile picture" : "banner"} file`}
            disabled={disabled || busy !== null}
            onChange={(e) => {
              void upload(target, e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <Button size="sm" variant="ghost" leftIcon={<Link2 className="h-3.5 w-3.5" />} onClick={() => { setUrlMode(urlMode === target ? null : target); setUrlDraft(value && !value.startsWith("data:") ? value : ""); }} disabled={disabled || busy !== null}>
            Use a URL
          </Button>
          {value && (
            <Button size="sm" variant="ghost" leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => { store[target](null); toast.info(target === "avatar" ? "Profile picture removed" : "Banner removed"); }} disabled={disabled || busy !== null}>
              Remove
            </Button>
          )}
        </div>
        {urlMode === target && (
          <div className="flex gap-2">
            <Input value={urlDraft} onChange={(e) => setUrlDraft(e.target.value)} placeholder="https://…" aria-label={`${target === "avatar" ? "Profile picture" : "Banner"} URL`} onKeyDown={(e) => e.key === "Enter" && void applyUrl(target)} />
            <Button size="sm" variant="secondary" loading={busy === target} onClick={() => void applyUrl(target)} disabled={!urlDraft.trim()}>Apply</Button>
          </div>
        )}
        {error === target && <p role="alert" className="text-xs text-danger">Upload failed — the file must be an image under 8 MB{uploadService.isConfigured() ? "" : " (demo mode stores it in this browser only)"}.</p>}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Banner */}
      <button
        type="button"
        onClick={() => bannerInput.current?.click()}
        onDragOver={(e) => { e.preventDefault(); if (dragging !== "banner") { setDragging("banner"); setDragDepth(1); } }}
        onDragEnter={(e) => { e.preventDefault(); setDragDepth((d) => d + 1); }}
        onDragLeave={() => setDragDepth((d) => { const next = d - 1; if (next <= 0) { setDragging(null); return 0; } return next; })}
        onDrop={onDrop("banner")}
        className={cn(
          "group relative block h-40 w-full overflow-hidden rounded-2xl border text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:h-48",
          dragging === "banner" ? "border-dashed border-accent/70 bg-accent/8" : "border-border",
          (disabled || busy !== null) && "cursor-not-allowed opacity-80",
        )}
        aria-label="Change banner image"
        disabled={disabled || busy !== null}
      >
        {banner ? (
          <img src={banner} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <div className="rank-gradient absolute inset-0" style={{ "--rank": ROLE_META[role].hex, "--rank-2": ROLE_META[role].hex2 } as React.CSSProperties} />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" aria-hidden />
        {dragging === "banner" && (
          <div className="absolute inset-0 grid place-items-center text-sm font-medium text-fg">Drop image to set as banner</div>
        )}
        {busy === "banner" && (
          <div className="absolute inset-0 grid place-items-center bg-black/45">
            <span className="inline-flex items-center gap-2 rounded-xl bg-surface/90 px-3 py-2 text-sm text-fg"><Loader2 className="h-4 w-4 animate-spin text-accent" /> Uploading…</span>
          </div>
        )}
        <span className={cn("absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-lg bg-black/50 px-2.5 py-1.5 text-xs font-medium text-white backdrop-blur transition", dragging === "banner" && "opacity-0")}>
          <Upload className="h-3.5 w-3.5" aria-hidden />
          Click to change
        </span>
        <span className={cn("grid absolute right-3 top-3 h-9 w-9 place-items-center rounded-xl bg-black/45 text-white backdrop-blur transition", !banner && "opacity-80")}>
          {banner ? <ImageIcon className="h-4 w-4" /> : <ImageIcon className="h-4 w-4 opacity-70" />}
        </span>
      </button>

      {/* Avatar overlapping the banner edge, like the real profile card */}
      <div className="relative -mt-14 flex flex-col gap-4 px-1 sm:-mt-16 sm:flex-row sm:items-end">
        <button
          type="button"
          onClick={() => avatarInput.current?.click()}
          onDragOver={(e) => { e.preventDefault(); if (dragging !== "avatar") { setDragging("avatar"); setDragDepth(1); } }}
          onDragEnter={(e) => { e.preventDefault(); setDragDepth((d) => d + 1); }}
          onDragLeave={() => setDragDepth((d) => { const next = d - 1; if (next <= 0) { setDragging(null); return 0; } return next; })}
          onDrop={onDrop("avatar")}
          className={cn(
            "group relative mx-auto shrink-0 rounded-full ring-4 ring-surface transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:mx-0",
            dragging === "avatar" && "ring-accent/60",
            busy === "avatar" && "opacity-70",
          )}
          aria-label="Change profile picture"
          disabled={disabled || busy !== null}
        >
          <Avatar name={name} src={avatar} size="2xl" rank={role} ring />
          <span className="pointer-events-none absolute inset-0 grid place-items-center rounded-full bg-black/45 text-white opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
            <span className="sr-only">Click to change</span>
            <Upload className="h-5 w-5" aria-hidden />
          </span>
          {busy === "avatar" && <span className="absolute inset-0 grid place-items-center rounded-full bg-surface/70"><Loader2 className="h-6 w-6 animate-spin text-accent" aria-label="Uploading" /></span>}
          {dragging === "avatar" && <span className="absolute -inset-2 rounded-full border-2 border-dashed border-accent/70" aria-hidden />}
        </button>
        <div className="min-w-0 flex-1 space-y-3 pb-1">
          {controls("avatar")}
          <div className="border-t border-border pt-3">
            {controls("banner")}
          </div>
          <p className="text-xs text-subtle">
            {uploadService.isConfigured()
              ? "Images are uploaded to Cloudinary; only the secure URL is stored."
              : "Demo mode: uploads are stored in this browser. Paste a URL for an image that follows you across devices."}
          </p>
        </div>
      </div>
    </div>
  );
}

"use client";

import { useRef, useState } from "react";
import { Image as ImageIcon, Link2, MoveVertical, Trash2, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { uploadService } from "@/services";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";

/**
 * Discord-style banner picker with a live preview.
 *
 * The preview uses the exact aspect ratio the banner renders at, and the vertical slider
 * sets `object-position` so nothing important gets cropped out of frame.
 */
export function BannerEditor({
  value,
  position,
  onChange,
  onPositionChange,
  folder = "teams",
  color = "#a78bfa",
  overlayName,
  overlayAvatar,
  label = "Banner image",
}: {
  value: string | null;
  position: number;
  onChange(v: string | null): void;
  onPositionChange(v: number): void;
  folder?: string;
  color?: string;
  overlayName?: string;
  overlayAvatar?: string | null;
  label?: string;
}) {
  const toast = useToast();
  const [mode, setMode] = useState<"upload" | "url">("upload");
  const [url, setUrl] = useState(value && !value.startsWith("data:") ? value : "");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      onChange(await uploadService.uploadImage(file, folder));
      toast.success("Banner uploaded", uploadService.isConfigured() ? "Hosted on Cloudinary." : "Stored locally — configure Cloudinary to host uploads.");
    } catch (e) {
      toast.error("Upload failed", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const applyUrl = async () => {
    setBusy(true);
    try {
      onChange(await uploadService.useUrl(url));
      toast.success("Banner URL saved");
    } catch (e) {
      toast.error("Invalid URL", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Field label={label} hint="Drag the slider to choose which part of the image stays in frame.">
      <div className="space-y-3">
        {/* Live preview at the true render ratio */}
        <div className="overflow-hidden rounded-2xl border border-border">
          <div className="relative aspect-[1100/280] w-full overflow-hidden" style={{ background: `linear-gradient(135deg, ${color}, color-mix(in oklab, ${color} 35%, #0b0a12))` }}>
            {value ? (
              <img src={value} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: `50% ${position}%` }} />
            ) : (
              <span className="absolute inset-0 grid place-items-center text-white/70"><ImageIcon className="h-6 w-6" /></span>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/30 to-transparent" />
            {(overlayName || overlayAvatar) && (
              <div className="absolute bottom-2 left-3 flex items-end gap-2">
                <span className="grid h-10 w-10 place-items-center overflow-hidden rounded-xl text-sm font-bold text-white ring-[3px] ring-surface" style={{ background: color }}>
                  {overlayAvatar ? <img src={overlayAvatar} alt="" className="h-full w-full object-cover" /> : (overlayName ?? "T").slice(0, 1)}
                </span>
                {overlayName && <span className="pb-0.5 text-sm font-semibold text-fg drop-shadow">{overlayName}</span>}
              </div>
            )}
          </div>
        </div>

        {value && (
          <div className="flex items-center gap-3">
            <MoveVertical className="h-4 w-4 shrink-0 text-subtle" />
            <input type="range" min={0} max={100} value={position} onChange={(e) => onPositionChange(Number(e.target.value))} className="w-full" aria-label="Banner vertical position" />
            <span className="w-10 shrink-0 text-right text-xs tabular-nums text-muted">{position}%</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-border bg-surface-2 p-0.5" role="tablist" aria-label="Banner source">
            {(["upload", "url"] as const).map((m) => (
              <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={cn("inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition", mode === m ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg")}>
                {m === "upload" ? <Upload className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
                {m === "upload" ? "Upload" : "Use a URL"}
              </button>
            ))}
          </div>
          {value && <Button size="sm" variant="ghost" leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => onChange(null)}>Remove</Button>}
        </div>

        {mode === "upload" ? (
          <>
            <input ref={fileRef} type="file" accept="image/*" className="sr-only" onChange={(e) => void upload(e.target.files?.[0])} />
            <Button size="sm" variant="secondary" loading={busy} leftIcon={busy ? undefined : <Upload className="h-3.5 w-3.5" />} onClick={() => fileRef.current?.click()}>Choose image</Button>
          </>
        ) : (
          <div className="flex gap-2">
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
            <Button size="sm" variant="secondary" loading={busy} disabled={!url} onClick={() => void applyUrl()}>Apply</Button>
          </div>
        )}
      </div>
    </Field>
  );
}

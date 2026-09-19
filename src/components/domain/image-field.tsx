"use client";

import { useRef, useState } from "react";
import { Image as ImageIcon, Link2, Loader2, Trash2, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { uploadService } from "@/services";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";

/**
 * Image picker used everywhere images are set (avatars, banners, backgrounds, team art).
 *
 * Default path is **upload** → the file goes to Cloudinary and only the returned secure URL is
 * persisted. Choosing **Use a URL** skips Cloudinary and stores the address directly.
 */
export function ImageField({ label, value, onChange, folder = "staff", hint, rounded = "rounded-xl", className }: { label: string; value: string | null; onChange(v: string | null): void; folder?: string; hint?: string; rounded?: string; className?: string }) {
  const toast = useToast();
  const [mode, setMode] = useState<"upload" | "url">("upload");
  const [url, setUrl] = useState(value && !value.startsWith("data:") ? value : "");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const secureUrl = await uploadService.uploadImage(file, folder);
      onChange(secureUrl);
      toast.success("Image uploaded", uploadService.isConfigured() ? "Stored on Cloudinary and saved to your profile." : "Saved locally — configure Cloudinary to host uploads.");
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
      toast.success("Image URL saved", "Stored directly — no Cloudinary upload needed.");
    } catch (e) {
      toast.error("Invalid URL", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Field label={label} hint={hint} className={className}>
      <div className="flex items-start gap-3">
        <span className={cn("grid h-16 w-16 shrink-0 place-items-center overflow-hidden border border-border bg-surface-2 text-subtle", rounded)}>
          {value ? <img src={value} alt="" className="h-full w-full object-cover" /> : <ImageIcon className="h-5 w-5" />}
        </span>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="inline-flex rounded-xl border border-border bg-surface-2 p-0.5" role="tablist" aria-label={`${label} source`}>
            {(["upload", "url"] as const).map((m) => (
              <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={cn("inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition", mode === m ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg")}>
                {m === "upload" ? <Upload className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
                {m === "upload" ? "Upload" : "Use a URL"}
              </button>
            ))}
          </div>
          {mode === "upload" ? (
            <div className="flex flex-wrap items-center gap-2">
              <input ref={fileRef} type="file" accept="image/*" className="sr-only" onChange={(e) => void upload(e.target.files?.[0])} />
              <Button size="sm" variant="secondary" loading={busy} leftIcon={busy ? undefined : <Upload className="h-3.5 w-3.5" />} onClick={() => fileRef.current?.click()}>Choose file</Button>
              {value && <Button size="sm" variant="ghost" leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => onChange(null)}>Remove</Button>}
            </div>
          ) : (
            <div className="flex gap-2">
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
              <Button size="sm" variant="secondary" loading={busy} onClick={() => void applyUrl()} disabled={!url}>Apply</Button>
            </div>
          )}
        </div>
      </div>
    </Field>
  );
}

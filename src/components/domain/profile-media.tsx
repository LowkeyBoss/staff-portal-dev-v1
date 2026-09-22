"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import { Image as ImageIcon, Link2, Loader2, Pencil, Trash2, Upload } from "lucide-react";
import { ROLE_META } from "@/lib/permissions";
import type { Role } from "@/lib/types";
import { cn } from "@/lib/utils";
import { uploadService } from "@/services";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { Avatar } from "@/components/ui/avatar";
import { BANNER_ASPECT, BannerImage, CoverImage } from "@/components/ui/media";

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

const COPY: Record<Target, { title: string; short: string; editLabel: string; hint: string }> = {
  avatar: {
    title: "Profile picture",
    short: "profile picture",
    editLabel: "Edit profile picture",
    hint: "Shown as a square crop, so keep the subject centred. A square source looks best.",
  },
  banner: {
    title: "Banner",
    short: "banner",
    editLabel: "Edit banner",
    hint: "Rendered at a 1100 × 280 ratio across the portal. Wide images work best.",
  },
};

/**
 * Profile picture + banner editing for Settings › Account.
 *
 * One unified interaction: both the avatar and the banner are buttons that show
 * the same upload/edit overlay on hover **and** on keyboard focus, and both open
 * the same image editor (upload, paste a URL, preview, remove, save/cancel).
 * The old duplicate "Change / Use URL / Remove" button rows are gone — clicking
 * the image is the only entry point, and the editor keeps every capability.
 *
 * Accessibility & motion: each surface is a real `<button>` with an accessible
 * label, a visible focus ring, an overlay that appears on `:focus-visible` as
 * well as `:hover`, and `motion-reduce:transition-none` so the fade is skipped
 * when reduced motion is requested. Overlay contrast is theme-independent
 * (white on a dark scrim), so it stays readable over any image in light or dark.
 */
export function ProfileMedia({ role, name, avatar, banner, onAvatar, onBanner, disabled }: Props) {
  const [editing, setEditing] = useState<Target | null>(null);
  const [dragging, setDragging] = useState<Target | null>(null);
  const [droppedFile, setDroppedFile] = useState<{ target: Target; file: File } | null>(null);

  const onDrop = (target: Target) => (e: DragEvent) => {
    e.preventDefault();
    setDragging(null);
    if (disabled) return;
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    setDroppedFile({ target, file });
    setEditing(target);
  };
  const dragProps = (target: Target) => ({
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      if (!disabled) setDragging(target);
    },
    onDragLeave: () => setDragging((d) => (d === target ? null : d)),
    onDrop: onDrop(target),
  });

  const rankFallback = (
    <div className="rank-gradient absolute inset-0" style={{ "--rank": ROLE_META[role].hex, "--rank-2": ROLE_META[role].hex2 } as React.CSSProperties} />
  );

  return (
    <div className="space-y-4">
      {/* Banner — same interaction model as the avatar below. */}
      <button
        type="button"
        onClick={() => !disabled && setEditing("banner")}
        {...dragProps("banner")}
        className={cn(
          "media-edit group relative block w-full overflow-hidden rounded-2xl border text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none",
          dragging === "banner" ? "border-dashed border-accent/70" : "border-border",
          disabled && "cursor-not-allowed opacity-80",
        )}
        aria-label={`${COPY.banner.editLabel} — opens the image editor`}
        disabled={disabled}
      >
        <BannerImage src={banner} position={50} ratio={BANNER_ASPECT} fallback={rankFallback} className="max-h-56">
          {/* Always-legible scrim under the overlay, independent of the image and theme. */}
          <span className="pointer-events-none absolute inset-0 bg-black/0 transition-colors duration-200 group-hover:bg-black/45 group-focus-visible:bg-black/45 motion-reduce:transition-none" aria-hidden />
          <MediaOverlay label="Click to change banner" />
          {dragging === "banner" && (
            <span className="absolute inset-0 grid place-items-center bg-black/55 text-sm font-medium text-white">Drop image to set as banner</span>
          )}
        </BannerImage>
      </button>

      {/* Avatar overlapping the banner edge, like the real profile card */}
      <div className="relative -mt-14 flex flex-col gap-4 px-1 sm:-mt-16 sm:flex-row sm:items-end">
        <button
          type="button"
          onClick={() => !disabled && setEditing("avatar")}
          {...dragProps("avatar")}
          className={cn(
            "media-edit group relative mx-auto shrink-0 rounded-full ring-4 ring-surface transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none sm:mx-0",
            dragging === "avatar" && "ring-accent/60",
            disabled && "cursor-not-allowed opacity-80",
          )}
          aria-label={`${COPY.avatar.editLabel} — opens the image editor`}
          disabled={disabled}
        >
          <Avatar name={name} src={avatar} size="2xl" rank={role} ring />
          <span className="pointer-events-none absolute inset-0 grid place-items-center rounded-full bg-black/0 text-white transition-colors duration-200 group-hover:bg-black/50 group-focus-visible:bg-black/50 motion-reduce:transition-none" aria-hidden>
            <Upload className="h-5 w-5 opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none" />
          </span>
          {dragging === "avatar" && <span className="absolute -inset-2 rounded-full border-2 border-dashed border-accent/70" aria-hidden />}
        </button>

        <div className="min-w-0 flex-1 space-y-2 pb-1">
          <p className="text-sm font-medium text-fg">Click your picture or banner to edit it</p>
          <p className="text-xs leading-5 text-subtle">
            Upload a file, paste an image URL, preview the result and save — or remove the image to fall back to your rank colours.{" "}
            {uploadService.isConfigured()
              ? "Uploads go to Cloudinary; only the secure URL is stored."
              : "Demo mode: uploads are stored in this browser. Paste a URL for an image that follows you across devices."}
          </p>
        </div>
      </div>

      {editing && (
        <MediaEditor
          target={editing}
          role={role}
          name={name}
          value={editing === "avatar" ? avatar : banner}
          initialFile={droppedFile?.target === editing ? droppedFile.file : null}
          onClose={() => {
            setEditing(null);
            setDroppedFile(null);
          }}
          onSave={(v) => {
            (editing === "avatar" ? onAvatar : onBanner)(v);
            setEditing(null);
            setDroppedFile(null);
          }}
        />
      )}
    </div>
  );
}

/** Shared hover/focus affordance for every editable image surface. */
function MediaOverlay({ label }: { label: string }) {
  return (
    <span
      className="pointer-events-none absolute inset-0 grid place-items-center opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
      aria-hidden
    >
      <span className="inline-flex items-center gap-2 rounded-xl bg-black/60 px-3 py-2 text-xs font-semibold text-white shadow-lg backdrop-blur-sm">
        <Pencil className="h-3.5 w-3.5" />
        {label}
      </span>
    </span>
  );
}

/**
 * The image editor opened by clicking a picture or banner. It is the single
 * place that can upload a file, accept a URL, preview at the true render shape,
 * remove the image and commit the change.
 */
function MediaEditor({
  target,
  role,
  name,
  value,
  initialFile,
  onClose,
  onSave,
}: {
  target: Target;
  role: Role;
  name: string;
  value: string | null;
  initialFile: File | null;
  onClose(): void;
  onSave(v: string | null): void;
}) {
  const toast = useToast();
  const copy = COPY[target];
  const [draft, setDraft] = useState<string | null>(value);
  const [mode, setMode] = useState<"upload" | "url">("upload");
  const [url, setUrl] = useState(value && !value.startsWith("data:") ? value : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const secureUrl = await uploadService.uploadImage(file, target === "avatar" ? "avatars" : "banners");
      setDraft(secureUrl);
    } catch (e) {
      const message = e instanceof Error ? e.message : "The file must be an image under 8 MB.";
      setError(message);
      toast.error("Upload failed", message);
    } finally {
      setBusy(false);
    }
  };

  // A drag-and-drop onto the surface opens the editor with that file already queued.
  const queued = useRef(false);
  useEffect(() => {
    if (initialFile && !queued.current) {
      queued.current = true;
      void upload(initialFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile]);

  const applyUrl = async () => {
    setError(null);
    setBusy(true);
    try {
      setDraft(await uploadService.useUrl(url));
    } catch (e) {
      const message = e instanceof Error ? e.message : "Enter a full http(s) image address.";
      setError(message);
      toast.error("Invalid URL", message);
    } finally {
      setBusy(false);
    }
  };

  const rankFallback = (
    <div className="rank-gradient absolute inset-0" style={{ "--rank": ROLE_META[role].hex, "--rank-2": ROLE_META[role].hex2 } as React.CSSProperties} />
  );

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={copy.title}
      description={copy.hint}
      footer={
        <>
          {draft && (
            <Button variant="ghost" leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => { setDraft(null); setUrl(""); }} disabled={busy}>
              Remove
            </Button>
          )}
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => onSave(draft)} disabled={busy || draft === value}>Save {copy.short}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Preview at the true render shape */}
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-subtle">Preview</p>
          {target === "banner" ? (
            <BannerImage src={draft} position={50} fallback={rankFallback} className="rounded-2xl border border-border">
              {busy && <BusyOverlay />}
            </BannerImage>
          ) : (
            <div className="flex items-center gap-4 rounded-2xl border border-border bg-surface-2/50 p-4">
              <span className="relative">
                <Avatar name={name} src={draft} size="2xl" rank={role} ring />
                {busy && <span className="absolute inset-0 grid place-items-center rounded-full bg-black/45"><Loader2 className="h-6 w-6 animate-spin text-white" aria-label="Uploading" /></span>}
              </span>
              <span className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-surface-3">
                {draft ? <CoverImage src={draft} /> : <ImageIcon className="h-5 w-5 text-subtle" aria-hidden />}
              </span>
              <span className="text-xs leading-5 text-subtle">Shown at the sizes used across the directory, sidebar and profile cards.</span>
            </div>
          )}
        </div>

        {/* Source */}
        <div className="inline-flex rounded-xl border border-border bg-surface-2 p-0.5" role="tablist" aria-label={`${copy.title} source`}>
          {(["upload", "url"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={cn("inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition motion-reduce:transition-none", mode === m ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg")}
            >
              {m === "upload" ? <Upload className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
              {m === "upload" ? "Upload" : "Use a URL"}
            </button>
          ))}
        </div>

        {mode === "upload" ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="sr-only"
              aria-label={`Choose ${copy.short} file`}
              onChange={(e) => {
                void upload(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <Button size="sm" variant="secondary" loading={busy} leftIcon={busy ? undefined : <Upload className="h-3.5 w-3.5" />} onClick={() => fileRef.current?.click()}>
              Choose image
            </Button>
            <span className="text-xs text-subtle">PNG, JPG, GIF or WebP up to 8 MB.</span>
          </div>
        ) : (
          <div className="flex gap-2">
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" aria-label={`${copy.title} URL`} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void applyUrl(); } }} />
            <Button size="sm" variant="secondary" loading={busy} disabled={!url.trim()} onClick={() => void applyUrl()}>Apply</Button>
          </div>
        )}

        {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      </div>
    </Modal>
  );
}

function BusyOverlay() {
  return (
    <span className="absolute inset-0 grid place-items-center bg-black/45">
      <span className="inline-flex items-center gap-2 rounded-xl bg-surface/90 px-3 py-2 text-sm text-fg">
        <Loader2 className="h-4 w-4 animate-spin text-accent" /> Uploading…
      </span>
    </span>
  );
}

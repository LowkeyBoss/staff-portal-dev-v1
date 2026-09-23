"use client";

import { useCallback, useMemo, useState } from "react";
import {
  Archive, ArchiveRestore, ArrowLeft, Eye, EyeOff, ExternalLink, FileText, Globe, Plus, Save, Send, Trash2,
} from "lucide-react";
import { documentsAdminService } from "@/services";
import {
  canEditDocument, canManageCollaborators, canPublishDocument, canRestoreVersions, documentBody,
  DOCUMENT_STATUS_INFO, readingMinutes, RESOURCE_CATEGORY_INFO, RESOURCE_CATEGORIES, slugify,
  type DocumentSection, type PortalDocument, type ResourceCategoryKey,
} from "@/lib/documents";
import { PERMISSION_KEYS } from "@/lib/permissions";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs } from "@/components/ui/tabs";
import { SelectMenu } from "@/components/ui/select-menu";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { Markdown } from "@/components/ui/markdown";
import { Avatar } from "@/components/ui/avatar";
import { DocumentEditor, FIELD } from "@/components/domain/document-editor";
import { CollaboratorsPanel } from "./collaborators-panel";
import { VersionHistory } from "./version-history";

/**
 * The document workbench: the shared editing, publishing, versioning and
 * collaboration surface behind the Handbook Manager, Resource Manager and
 * Article Manager.
 *
 * Every action button mirrors a server-enforced rule. The client computes the
 * same rules with the shared policy functions so the UI can explain *why* an
 * action is unavailable, but the server is always the deciding boundary.
 */
export function DocumentWorkbench({
  document: doc,
  onChanged,
  onBack,
  backLabel = "Back",
}: {
  document: PortalDocument;
  onChanged: (doc: PortalDocument) => void;
  onBack?: () => void;
  backLabel?: string;
}) {
  const user = useCurrentUser();
  const { can } = useAuth();
  const { get } = useStaffDirectory();
  const toast = useToast();

  const actor = useMemo(
    () => ({ id: user.id, permissions: PERMISSION_KEYS.filter((p) => can(p)) }),
    [user.id, can],
  );
  const rights = useMemo(
    () => ({
      edit: canEditDocument(doc, actor),
      publish: canPublishDocument(doc, actor),
      restore: canRestoreVersions(doc, actor),
      collaborators: canManageCollaborators(doc, actor),
    }),
    [doc, actor],
  );

  const [tab, setTab] = useState<"edit" | "versions" | "collaborators">("edit");
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [acknowledging, setAcknowledging] = useState(false);

  const author = get(doc.authorId);
  const isHandbook = doc.type === "handbook";
  const archived = doc.status === "archived" || !!doc.archivedAt;
  const readerHref = isHandbook ? `/dashboard/handbook/${doc.slug}` : `/dashboard/resources/${doc.slug}`;
  const ownInvitation = doc.collaborators.find((collaborator) => collaborator.staffId === user.id);

  const run = async (key: string, fn: () => Promise<PortalDocument>, success: string, detail?: (d: PortalDocument) => string | undefined) => {
    setBusy(key);
    try {
      const updated = await fn();
      onChanged(updated);
      toast.success(success, detail?.(updated));
      return updated;
    } catch (e) {
      toast.error("Something went wrong", e instanceof Error ? e.message : undefined);
      return null;
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      {onBack ? (
        <button type="button" onClick={onBack} className="group inline-flex items-center gap-1.5 text-sm font-medium text-muted transition hover:text-fg">
          <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
          {backLabel}
        </button>
      ) : null}

      {/* Identity + lifecycle actions */}
      <Card padding="md">
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold text-fg">{doc.title}</h2>
              <StatusBadges doc={doc} />
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
              <span className="flex items-center gap-1.5">
                <Avatar name={author?.displayName ?? "Staff"} src={author?.avatar} size="xs" />
                {isHandbook ? "Authored by Carlos · maintained by the admin team" : <>By <span className="font-medium text-fg">{author?.displayName ?? doc.authorId}</span></>}
              </span>
              <span className="font-mono">v{doc.version}</span>
              <span>{doc.collaborators.length} collaborator{doc.collaborators.length === 1 ? "" : "s"}</span>
              <span className="text-subtle">/{isHandbook ? "handbook" : "resources"}/{doc.slug}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {doc.publishedAt && !archived ? (
              <LinkButton href={readerHref} variant="ghost" size="sm" rightIcon={<ExternalLink className="h-3.5 w-3.5" />}>
                Open reader
              </LinkButton>
            ) : null}
            {rights.edit && !archived ? (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={doc.hidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                disabled={busy !== null}
                onClick={() => void run("hide", () => documentsAdminService.setHidden(doc.id, !doc.hidden), doc.hidden ? "Visible again" : "Hidden from readers")}
              >
                {doc.hidden ? "Show" : "Hide"}
              </Button>
            ) : null}
            {rights.edit ? (
              archived ? (
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<ArchiveRestore className="h-4 w-4" />}
                  disabled={busy !== null}
                  onClick={() => void run("unarchive", () => documentsAdminService.restoreArchived(doc.id), "Restored from the archive")}
                >
                  Unarchive
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<Archive className="h-4 w-4" />}
                  disabled={busy !== null}
                  onClick={() => setConfirmArchive(true)}
                >
                  Archive
                </Button>
              )
            ) : null}
          </div>
        </div>
        {!rights.edit && !ownInvitation ? (
          <p className="mt-3 rounded-lg bg-surface-2/70 px-3 py-2 text-xs text-muted">
            You can review this document but you do not have permission to change it.
            {doc.type === "handbook" ? " Handbook changes need the Manage handbook permission." : ""}
          </p>
        ) : null}
        {ownInvitation && !ownInvitation.acknowledgedAt ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent/5 p-4" role="note">
            <div>
              <p className="text-sm font-semibold text-fg">You were invited to contribute</p>
              <p className="mt-1 text-xs text-muted">Acknowledge before editing. Your draft will be isolated from the author copy and reviewed before publication.</p>
            </div>
            <Button
              variant="primary"
              size="sm"
              disabled={acknowledging}
              onClick={async () => {
                setAcknowledging(true);
                try {
                  onChanged(await documentsAdminService.acknowledgeCollaborator(doc.id));
                  toast.success("Invitation acknowledged", "You can now edit a separate contribution.");
                } catch (error) {
                  toast.error("Couldn't acknowledge the invitation", error instanceof Error ? error.message : undefined);
                } finally {
                  setAcknowledging(false);
                }
              }}
            >
              {acknowledging ? "Acknowledging…" : "Acknowledge invitation"}
            </Button>
          </div>
        ) : null}
      </Card>

      <Tabs<"edit" | "versions" | "collaborators">
        variant="pills"
        ariaLabel="Document sections"
        value={tab}
        onChange={setTab}
        items={[
          { value: "edit", label: "Edit" },
          { value: "versions", label: "Version history" },
          { value: "collaborators", label: `Collaborators (${doc.collaborators.length})` },
        ]}
        className="w-fit"
      />

      {tab === "edit" ? (
        <EditorPane
          key={`${doc.id}:${doc.updatedAt}`}
          doc={doc}
          actorId={user.id}
          canEdit={rights.edit && !archived}
          canPublish={rights.publish && !archived}
          busy={busy !== null}
          onSaved={(d) => onChanged(d)}
          onPublish={() => setPublishOpen(true)}
        />
      ) : tab === "versions" ? (
        <Card padding="md">
          <VersionHistory document={doc} canRestore={rights.restore} onRestored={onChanged} />
        </Card>
      ) : (
        <Card padding="md">
          <CollaboratorsPanel document={doc} canManage={rights.collaborators} onChanged={onChanged} />
        </Card>
      )}

      {publishOpen ? (
        <PublishDialog
          doc={doc}
          onClose={() => setPublishOpen(false)}
          onPublished={(d) => onChanged(d)}
        />
      ) : null}

      <ConfirmDialog
        open={confirmArchive}
        onClose={() => setConfirmArchive(false)}
        tone="danger"
        confirmLabel="Archive"
        title={`Archive “${doc.title}”?`}
        description="Archiving removes it from the library without deleting it: every version and the full history are kept, and you can restore it at any time."
        onConfirm={async () => {
          setConfirmArchive(false);
          await run("archive", () => documentsAdminService.archive(doc.id), "Archived");
        }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Status chips                                                       */
/* ------------------------------------------------------------------ */

export function StatusBadges({ doc }: { doc: PortalDocument }) {
  const status = DOCUMENT_STATUS_INFO[doc.status];
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Badge tone={doc.status === "published" ? "success" : doc.status === "draft" ? "warning" : "neutral"} size="sm" dot={status.hex}>
        {status.label}
      </Badge>
      {doc.hidden ? <Badge tone="neutral" size="sm">Hidden</Badge> : null}
      {doc.hasDraft ? <Badge tone="info" size="sm">Unpublished changes</Badge> : null}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/*  The editor pane                                                    */
/* ------------------------------------------------------------------ */

interface DraftState {
  title: string;
  description: string;
  slug: string;
  category: ResourceCategoryKey;
  tags: string[];
  sections: DocumentSection[];
  content: string;
}

function draftOf(doc: PortalDocument, actorId: string): DraftState {
  const ownDraft = doc.authorId !== actorId ? doc.collaboratorDrafts.find((draft) => draft.staffId === actorId)?.payload : undefined;
  const source = ownDraft ?? doc;
  return {
    title: source.title,
    description: source.description,
    slug: source.slug,
    category: source.category ?? "guides",
    tags: [...source.tags],
    sections: source.sections.map((section) => ({ ...section })),
    content: source.content,
  };
}

function EditorPane({
  doc,
  actorId,
  canEdit,
  canPublish,
  busy,
  onSaved,
  onPublish,
}: {
  doc: PortalDocument;
  actorId: string;
  canEdit: boolean;
  canPublish: boolean;
  busy: boolean;
  onSaved: (doc: PortalDocument) => void;
  onPublish: () => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState<DraftState>(() => draftOf(doc, actorId));
  const [tagInput, setTagInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState<"form" | "reader">("form");

  const isHandbook = doc.type === "handbook";
  const isCollaborator = doc.authorId !== actorId && doc.collaborators.some((collaborator) => collaborator.staffId === actorId);
  const contributorDraft = doc.collaboratorDrafts.find((contribution) => contribution.staffId === actorId);
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(draftOf(doc, actorId)), [draft, doc, actorId]);
  const words = useMemo(() => readingMinutes(documentBody({ type: doc.type, content: draft.content, sections: draft.sections })), [draft, doc.type]);

  const set = <K extends keyof DraftState>(key: K, value: DraftState[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const save = async () => {
    if (!dirty) return;
    setSaving(true);
    try {
      const updated = await documentsAdminService.saveDraft(doc.id, {
        title: draft.title,
        description: draft.description,
        slug: draft.slug,
        category: isHandbook ? undefined : draft.category,
        tags: isHandbook ? undefined : draft.tags,
        content: isHandbook ? undefined : draft.content,
        sections: isHandbook ? draft.sections : undefined,
        baseDocumentUpdatedAt: doc.updatedAt,
        collaboratorDraftUpdatedAt: isCollaborator ? contributorDraft?.updatedAt ?? null : null,
      });
      toast.success("Draft saved", "Readers still see the published version until you publish.");
      onSaved(updated);
    } catch (e) {
      toast.error("Couldn't save the draft", e instanceof Error ? e.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const moveSection = (index: number, direction: -1 | 1) => {
    setDraft((d) => {
      const sections = [...d.sections];
      const target = index + direction;
      if (target < 0 || target >= sections.length) return d;
      const [item] = sections.splice(index, 1);
      sections.splice(target, 0, item!);
      return { ...d, sections };
    });
  };

  return (
    <div className="space-y-4">
      <Card padding="md">
        <div className="flex flex-wrap items-center gap-2">
          <Tabs<"form" | "reader">
            variant="pills"
            ariaLabel="Editor view"
            value={view}
            onChange={setView}
            items={[
              { value: "form", label: "Form" },
              { value: "reader", label: "Reader preview" },
            ]}
          />
          <span className="text-xs text-subtle">about {words} min read</span>
          <div className="ml-auto flex items-center gap-1.5">
            {dirty ? <Badge tone="warning" size="sm">Unsaved changes</Badge> : <Badge tone="neutral" size="sm">Draft matches saved copy</Badge>}
            <Button variant="secondary" size="sm" leftIcon={<Save className="h-4 w-4" />} disabled={!canEdit || !dirty || saving || busy} onClick={() => void save()}>
              {saving ? "Saving…" : "Save draft"}
            </Button>
            <Button variant="primary" size="sm" leftIcon={<Send className="h-4 w-4" />} disabled={!canPublish || busy} onClick={onPublish} title={canPublish ? undefined : "Only the author can publish this document"}>
              Publish…
            </Button>
          </div>
        </div>
        {!canPublish && canEdit ? (
          <p className="mt-3 rounded-lg bg-surface-2/70 px-3 py-2 text-xs text-muted">
            You are contributing to an isolated draft. The author reviews your changes and remains the only person who can publish them.
          </p>
        ) : null}
      </Card>

      {view === "reader" ? (
        <Card padding="lg">
          <p className="mb-4 rounded-lg border border-accent/30 bg-accent/8 px-3 py-2 text-xs text-muted" role="note">
            This preview renders the unsaved draft with the exact reader renderer.
          </p>
          <h2 className="text-2xl font-semibold text-fg">{draft.title || "Untitled"}</h2>
          {draft.description ? <p className="mt-1 text-sm text-muted">{draft.description}</p> : null}
          {isHandbook ? (
            draft.sections.map((s) => (
              <section key={s.id} className="mt-6">
                <h3 className="mb-2 text-lg font-semibold text-fg">{s.heading}</h3>
                <Markdown content={s.body} />
              </section>
            ))
          ) : (
            <Markdown content={draft.content} className="mt-4" />
          )}
        </Card>
      ) : (
        <>
          <Card padding="md" className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-muted">Title</span>
                <input value={draft.title} onChange={(e) => set("title", e.target.value)} className={FIELD} disabled={!canEdit} maxLength={160} />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-muted">Address (slug)</span>
                <input value={draft.slug} onChange={(e) => set("slug", slugify(e.target.value))} className={cn(FIELD, "font-mono text-xs")} disabled={!canEdit} maxLength={80} />
              </label>
            </div>
            <label className="block text-sm">
              <span className="mb-1 block text-xs font-medium text-muted">Description</span>
              <textarea value={draft.description} onChange={(e) => set("description", e.target.value)} rows={2} className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg placeholder:text-subtle focus:border-accent/60 focus:outline-none" disabled={!canEdit} maxLength={400} />
            </label>
            {draft.slug !== doc.slug ? (
              <p className="text-xs text-warning">Changing the address keeps the old one working through a redirect, so shared links do not break.</p>
            ) : null}

            {!isHandbook ? (
              <div className="grid gap-4 md:grid-cols-2">
                <label className="block text-sm">
                  <span className="mb-1 block text-xs font-medium text-muted">Category</span>
                  <SelectMenu
                    value={draft.category}
                    onChange={(v) => set("category", v as ResourceCategoryKey)}
                    ariaLabel="Resource category"
                    disabled={!canEdit}
                    options={RESOURCE_CATEGORIES.map((c) => ({ value: c, label: RESOURCE_CATEGORY_INFO[c].label, description: RESOURCE_CATEGORY_INFO[c].description }))}
                  />
                </label>
                <div className="text-sm">
                  <span className="mb-1 block text-xs font-medium text-muted">Tags (up to 12)</span>
                  <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1.5">
                    {draft.tags.map((tag) => (
                      <span key={tag} className="inline-flex items-center gap-1 rounded-md bg-surface-3 px-1.5 py-0.5 text-xs text-fg">
                        #{tag}
                        {canEdit ? (
                          <button type="button" aria-label={`Remove tag ${tag}`} onClick={() => set("tags", draft.tags.filter((t) => t !== tag))} className="text-subtle hover:text-fg">×</button>
                        ) : null}
                      </span>
                    ))}
                    {canEdit ? (
                      <input
                        value={tagInput}
                        onChange={(e) => setTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.key === "Enter" || e.key === ",") && tagInput.trim()) {
                            e.preventDefault();
                            const tag = tagInput.trim().toLowerCase().replace(/\s+/g, "-").slice(0, 32);
                            if (tag && !draft.tags.includes(tag) && draft.tags.length < 12) set("tags", [...draft.tags, tag]);
                            setTagInput("");
                          }
                        }}
                        placeholder="Add tag…"
                        className="min-w-20 flex-1 bg-transparent text-xs text-fg placeholder:text-subtle focus:outline-none"
                      />
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}
          </Card>

          {isHandbook ? (
            <div className="space-y-4">
              {draft.sections.map((section, index) => (
                <Card key={section.id} padding="md">
                  <div className="mb-3 flex items-center gap-2">
                    <span className="font-mono text-xs text-subtle">{String(index + 1).padStart(2, "0")}</span>
                    <input
                      value={section.heading}
                      onChange={(e) => setDraft((d) => ({ ...d, sections: d.sections.map((s, i) => (i === index ? { ...s, heading: e.target.value } : s)) }))}
                      placeholder="Section heading"
                      aria-label={`Section ${index + 1} heading`}
                      className={cn(FIELD, "font-semibold")}
                      disabled={!canEdit}
                      maxLength={200}
                    />
                    <div className="flex shrink-0 items-center gap-0.5">
                      <Button variant="ghost" size="icon-sm" aria-label="Move section up" disabled={!canEdit || index === 0} onClick={() => moveSection(index, -1)}>↑</Button>
                      <Button variant="ghost" size="icon-sm" aria-label="Move section down" disabled={!canEdit || index === draft.sections.length - 1} onClick={() => moveSection(index, 1)}>↓</Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Remove section"
                        disabled={!canEdit || draft.sections.length <= 1}
                        onClick={() => setDraft((d) => ({ ...d, sections: d.sections.filter((_, i) => i !== index) }))}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  <DocumentEditor
                    value={section.body}
                    onChange={(body) => setDraft((d) => ({ ...d, sections: d.sections.map((s, i) => (i === index ? { ...s, body } : s)) }))}
                    minRows={10}
                    label={`Section ${index + 1} content`}
                  />
                </Card>
              ))}
              {canEdit ? (
                <Button
                  variant="secondary"
                  leftIcon={<Plus className="h-4 w-4" />}
                  onClick={() => setDraft((d) => ({ ...d, sections: [...d.sections, { id: `section-${d.sections.length + 1}`, heading: "", body: "" }] }))}
                  disabled={draft.sections.length >= 60}
                >
                  Add section
                </Button>
              ) : null}
            </div>
          ) : (
            <Card padding="md">
              <DocumentEditor value={draft.content} onChange={(v) => set("content", v)} minRows={22} label="Resource content" />
            </Card>
          )}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Publish dialog                                                     */
/* ------------------------------------------------------------------ */

function PublishDialog({
  doc,
  onClose,
  onPublished,
}: {
  doc: PortalDocument;
  onClose: () => void;
  onPublished: (doc: PortalDocument) => void;
}) {
  const toast = useToast();
  const [summary, setSummary] = useState("");
  const [publishing, setPublishing] = useState(false);

  const publish = async () => {
    setPublishing(true);
    try {
      const updated = await documentsAdminService.publish(doc.id, { changeSummary: summary });
      toast.success(`Published as v${updated.version}`, "The new version is live for every reader.");
      onPublished(updated);
      onClose();
    } catch (e) {
      toast.error("Couldn't publish", e instanceof Error ? e.message : undefined);
    } finally {
      setPublishing(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Publish “${doc.title}”`}
      description="Publishing replaces the live copy with the working draft. The version number increments automatically and the change is recorded in the history."
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="sm" leftIcon={<Globe className="h-4 w-4" />} onClick={() => void publish()} disabled={publishing}>
            {publishing ? "Publishing…" : "Publish now"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium text-muted">Change summary (shown in the version history)</span>
          <textarea value={summary} onChange={(e) => setSummary(e.target.value)} rows={2} maxLength={500} placeholder="What changed in this version?" className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg placeholder:text-subtle focus:border-accent/60 focus:outline-none" />
        </label>
        <p className="flex items-start gap-2 rounded-lg bg-surface-2/70 px-3 py-2 text-xs text-muted">
          <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          The system classifies the reader-visible change as major, minor, or patch using the documented content policy. You cannot override the classification or version number.
        </p>
      </div>
    </Modal>
  );
}

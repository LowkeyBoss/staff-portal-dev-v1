"use client";

import { useCallback, useMemo, useState } from "react";
import {
  Eye, EyeOff, Save, Send, Archive, ArchiveRestore, UserPlus, X, AlertTriangle, Users, FileText, Tag as TagIcon,
} from "lucide-react";
import type { PortalDocument, DocumentSection, ResourceCategoryKey } from "@/lib/documents";
import type { Permission } from "@/lib/permissions";
import { RESOURCE_CATEGORY_META } from "@/data/knowledge";
import { canEditDocument, canPublishDocument, canManageCollaborators, slugify } from "@/lib/documents";
import { documentsAdminService } from "@/services/api/documents";
import { staffService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form";
import { Tabs } from "@/components/ui/tabs";
import { Modal, ConfirmDialog } from "@/components/ui/modal";
import { SelectMenu } from "@/components/ui/select-menu";
import { Avatar } from "@/components/ui/avatar";
import { useToast } from "@/components/ui/toast";
import { DocumentEditor } from "./document-editor";
import { DocumentHistory } from "./document-history";
import { SectionOrganizer } from "./section-organizer";

type Tab = "content" | "details" | "collaborators" | "history";

/**
 * The shared editing surface behind the Handbook, Resource and Article
 * managers. It adapts to the document type rather than being duplicated:
 * handbook documents edit an ordered list of sections, resources edit one
 * Markdown body.
 *
 * Every button here is also enforced on the server. The disabled states exist
 * to explain the rules, not to provide them.
 */
export function DocumentWorkbench({
  document: initial,
  onChanged,
  onClose,
}: {
  document: PortalDocument;
  onChanged?: (doc: PortalDocument) => void;
  onClose?: () => void;
}) {
  const me = useCurrentUser();
  const { can } = useAuth();
  const toast = useToast();

  const [doc, setDoc] = useState(initial);
  const [tab, setTab] = useState<Tab>("content");
  const [title, setTitle] = useState(doc.title);
  const [description, setDescription] = useState(doc.description);
  const [slug, setSlug] = useState(doc.slug);
  const [category, setCategory] = useState<ResourceCategoryKey>(doc.category ?? "guides");
  const [tags, setTags] = useState(doc.tags.join(", "));
  const [content, setContent] = useState(doc.content);
  const [sections, setSections] = useState<DocumentSection[]>(doc.sections);
  const [saving, setSaving] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [changeSummary, setChangeSummary] = useState("");
  const [bump, setBump] = useState<"major" | "minor" | "patch">("minor");
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  // The same policy predicates the server uses, so the two cannot disagree.
  const viewer = useMemo(() => ({ id: me?.id ?? "", permissions: permissionsOf(can) }), [me?.id, can]);

  const isHandbook = doc.type === "handbook";
  const mayEdit = canEditDocument(doc, viewer);
  const mayPublish = canPublishDocument(doc, viewer);
  const mayCollab = canManageCollaborators(doc, viewer);

  // Re-seed the form when a different document is opened. Using a render-time
  // reset rather than an effect avoids a second render pass with stale fields.
  const [seededId, setSeededId] = useState(initial.id);
  if (seededId !== initial.id) {
    setSeededId(initial.id);
    setDoc(initial); setTitle(initial.title); setDescription(initial.description); setSlug(initial.slug);
    setCategory(initial.category ?? "guides"); setTags(initial.tags.join(", "));
    setContent(initial.content); setSections(initial.sections);
  }

  const dirty =
    title !== doc.title || description !== doc.description || slug !== doc.slug ||
    (doc.category ?? "guides") !== category || tags !== doc.tags.join(", ") ||
    (isHandbook ? JSON.stringify(sections) !== JSON.stringify(doc.sections) : content !== doc.content);

  const apply = useCallback((next: PortalDocument) => { setDoc(next); onChanged?.(next); }, [onChanged]);

  const saveDraft = useCallback(async () => {
    setSaving(true);
    try {
      const next = await documentsAdminService.saveDraft(doc.id, {
        title, description, slug,
        category: isHandbook ? null : category,
        tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
        ...(isHandbook ? { sections: sections.map((s) => ({ id: s.id, heading: s.heading, body: s.body })) } : { content }),
      });
      apply(next);
      toast.success("Draft saved.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }, [apply, category, content, description, doc.id, isHandbook, sections, slug, tags, title, toast]);

  const publish = useCallback(async () => {
    setSaving(true);
    try {
      if (dirty) {
        await documentsAdminService.saveDraft(doc.id, {
          title, description, slug,
          category: isHandbook ? null : category,
          tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
          ...(isHandbook ? { sections: sections.map((s) => ({ id: s.id, heading: s.heading, body: s.body })) } : { content }),
        });
      }
      const next = await documentsAdminService.publish(doc.id, { changeSummary, bump });
      apply(next);
      setPublishOpen(false);
      setChangeSummary("");
      toast.success(`Published version ${next.version}.`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }, [apply, bump, category, changeSummary, content, description, dirty, doc.id, isHandbook, sections, slug, tags, title, toast]);

  const runAction = useCallback(
    async (fn: () => Promise<PortalDocument>, message: string) => {
      try { apply(await fn()); toast.success(message); }
      catch (e) { toast.error((e as Error).message); }
    },
    [apply, toast],
  );

  return (
    <div className="space-y-4">
      {/* Status bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface-1/50 px-3 py-2">
        <Badge tone={doc.status === "published" ? "success" : "warning"} size="sm">
          {doc.status === "published" ? "Published" : "Draft"}
        </Badge>
        <span className="font-mono text-xs text-muted">v{doc.version}</span>
        {doc.hasDraft ? <Badge tone="info" size="sm">Unpublished changes</Badge> : null}
        {doc.hidden ? <Badge tone="neutral" size="sm">Hidden</Badge> : null}
        {doc.archivedAt ? <Badge tone="danger" size="sm">Archived</Badge> : null}
        {dirty ? <span className="text-[11px] text-warning">Unsaved edits</span> : null}

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {mayEdit ? (
            <Button variant="secondary" size="sm" onClick={saveDraft} loading={saving} disabled={!dirty}>
              <Save className="h-3.5 w-3.5" /><span className="ml-1.5">Save draft</span>
            </Button>
          ) : null}
          {mayPublish ? (
            <Button variant="primary" size="sm" onClick={() => setPublishOpen(true)} disabled={saving}>
              <Send className="h-3.5 w-3.5" /><span className="ml-1.5">Publish</span>
            </Button>
          ) : null}
          {mayEdit ? (
            <Button variant="ghost" size="sm" onClick={() => runAction(() => documentsAdminService.setHidden(doc.id, !doc.hidden), doc.hidden ? "Chapter is visible again." : "Chapter hidden from staff.")}>
              {doc.hidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              <span className="ml-1.5 hidden sm:inline">{doc.hidden ? "Show" : "Hide"}</span>
            </Button>
          ) : null}
          {mayEdit ? (
            doc.archivedAt ? (
              <Button variant="ghost" size="sm" onClick={() => runAction(() => documentsAdminService.restoreArchived(doc.id), "Restored from the archive.")}>
                <ArchiveRestore className="h-3.5 w-3.5" /><span className="ml-1.5 hidden sm:inline">Unarchive</span>
              </Button>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => setConfirmArchive(true)}>
                <Archive className="h-3.5 w-3.5" /><span className="ml-1.5 hidden sm:inline">Archive</span>
              </Button>
            )
          ) : null}
          {onClose ? <Button variant="ghost" size="sm" onClick={onClose}><X className="h-4 w-4" /></Button> : null}
        </div>
      </div>

      {!mayEdit ? (
        <div className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          You have read access to this document but cannot change it. Editing is limited to the author, its collaborators and staff with management permission.
        </div>
      ) : null}
      {mayEdit && !mayPublish ? (
        <div className="flex items-start gap-2 rounded-xl border border-info/30 bg-info/10 px-3 py-2 text-xs text-info">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          You can edit and save drafts here. Only the author can publish a new version of this article.
        </div>
      ) : null}

      <Tabs<Tab>
        ariaLabel="Document sections"
        value={tab}
        onChange={setTab}
        items={[
          { value: "content", label: "Content", icon: FileText },
          { value: "details", label: "Details", icon: TagIcon },
          { value: "collaborators", label: `Collaborators (${doc.collaborators.length})`, icon: Users },
          { value: "history", label: "History", icon: Save },
        ]}
      />

      {tab === "content" ? (
        isHandbook ? (
          <SectionOrganizer sections={sections} onChange={setSections} readOnly={!mayEdit} />
        ) : (
          <DocumentEditor value={content} onChange={setContent} label="Resource content" />
        )
      ) : null}

      {tab === "details" ? (
        <Card className="space-y-4 p-4">
          <Field label="Title" required>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} disabled={!mayEdit} />
          </Field>
          <Field label="Description" hint="Shown in listings and search results.">
            <Input value={description} onChange={(e) => setDescription(e.target.value)} disabled={!mayEdit} />
          </Field>
          <Field label="Address" hint={slug !== doc.slug ? "The old address keeps working. Existing links will redirect here." : "Used in the page URL."}>
            <Input value={slug} onChange={(e) => setSlug(slugify(e.target.value))} disabled={!mayEdit} className="font-mono text-xs" />
          </Field>
          {!isHandbook ? (
            <>
              <Field label="Category">
                <SelectMenu<ResourceCategoryKey>
                  ariaLabel="Resource category"
                  value={category}
                  onChange={setCategory}
                  disabled={!mayEdit}
                  options={(Object.keys(RESOURCE_CATEGORY_META) as ResourceCategoryKey[]).map((c) => ({
                    value: c, label: RESOURCE_CATEGORY_META[c].label, description: RESOURCE_CATEGORY_META[c].description,
                  }))}
                />
              </Field>
              <Field label="Tags" hint="Separate with commas. Up to 12.">
                <Input value={tags} onChange={(e) => setTags(e.target.value)} disabled={!mayEdit} placeholder="onboarding, policy" />
              </Field>
            </>
          ) : null}
          {mayEdit ? (
            <div className="flex justify-end">
              <Button variant="secondary" size="sm" onClick={saveDraft} loading={saving} disabled={!dirty}>Save details</Button>
            </div>
          ) : null}
        </Card>
      ) : null}

      {tab === "collaborators" ? (
        <CollaboratorPanel document={doc} canManage={mayCollab} onChanged={apply} open={addOpen} setOpen={setAddOpen} />
      ) : null}

      {tab === "history" ? (
        <DocumentHistory document={doc} canRestore={mayPublish} onRestored={apply} />
      ) : null}

      <Modal
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        title="Publish a new version"
        description="The version number is worked out automatically. You choose how significant the change is."
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setPublishOpen(false)}>Cancel</Button>
            <Button variant="primary" size="sm" onClick={publish} loading={saving}>Publish</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="What changed?" hint="This appears in the version history.">
            <Input value={changeSummary} onChange={(e) => setChangeSummary(e.target.value)} placeholder="Clarified the escalation steps" />
          </Field>
          <Field label="Significance">
            <SelectMenu<"major" | "minor" | "patch">
              ariaLabel="Version bump"
              value={bump}
              onChange={setBump}
              options={[
                { value: "patch", label: "Small fix", description: "Typos and wording" },
                { value: "minor", label: "Normal update", description: "New or revised guidance" },
                { value: "major", label: "Major rewrite", description: "Policy level changes" },
              ]}
            />
          </Field>
          <p className="text-[11px] text-subtle">Current version is v{doc.version}. The next number is chosen so it never collides with an existing one.</p>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmArchive}
        onClose={() => setConfirmArchive(false)}
        onConfirm={async () => { setConfirmArchive(false); await runAction(() => documentsAdminService.archive(doc.id), "Archived."); }}
        tone="danger"
        title="Archive this document?"
        description="Staff stop seeing it, but nothing is destroyed. Every past version and audit record is kept, and you can bring it back later."
        confirmLabel="Archive"
      />
    </div>
  );
}

/** Reads the caller's effective permission list through the auth provider. */
function permissionsOf(can: (p: Permission) => boolean): string[] {
  return ([
    "manage:handbook", "publish:handbook", "edit:handbook", "create:handbook", "restore:handbook_versions",
    "manage:resources", "manage:other_authors_articles", "manage:articles", "publish:own_resources", "restore:resource_versions",
  ] as Permission[]).filter(can);
}

function CollaboratorPanel({
  document: doc, canManage, onChanged, open, setOpen,
}: {
  document: PortalDocument; canManage: boolean; onChanged: (d: PortalDocument) => void; open: boolean; setOpen: (v: boolean) => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const { data: staff } = useAsync(() => staffService.list(), [], { key: "staff:list" });

  const byId = useMemo(() => new Map((staff ?? []).map((s) => [s.id, s])), [staff]);
  const author = byId.get(doc.authorId);

  const add = useCallback(async (staffId: string) => {
    setBusy(staffId);
    try { onChanged(await documentsAdminService.addCollaborator(doc.id, staffId)); toast.success("Collaborator added."); setOpen(false); }
    catch (e) { toast.error((e as Error).message); }
    finally { setBusy(null); }
  }, [doc.id, onChanged, setOpen, toast]);

  const remove = useCallback(async (staffId: string) => {
    setBusy(staffId);
    try { onChanged(await documentsAdminService.removeCollaborator(doc.id, staffId)); toast.success("Collaborator removed."); }
    catch (e) { toast.error((e as Error).message); }
    finally { setBusy(null); }
  }, [doc.id, onChanged, toast]);

  const candidates = (staff ?? []).filter(
    (s) => s.id !== doc.authorId && !doc.collaborators.some((c) => c.staffId === s.id),
  );

  return (
    <Card className="space-y-3 p-4">
      <div>
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-subtle">Author</p>
        <div className="flex items-center gap-2.5 rounded-xl border border-accent/30 bg-accent/5 p-2.5">
          <Avatar name={author?.displayName ?? doc.authorId} src={author?.avatar ?? null} size="sm" rank={author?.role} />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-fg">{author?.displayName ?? doc.authorId}</p>
            <p className="text-[11px] text-subtle">Owns this document and controls publishing</p>
          </div>
        </div>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <p className="text-xs font-medium uppercase tracking-wide text-subtle">Collaborators</p>
          {canManage ? (
            <Button variant="secondary" size="xs" onClick={() => setOpen(true)}>
              <UserPlus className="h-3.5 w-3.5" /><span className="ml-1">Add</span>
            </Button>
          ) : null}
        </div>
        {doc.collaborators.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted">
            No collaborators yet. Collaborators can edit and save drafts, but only the author publishes.
          </p>
        ) : (
          <div className="space-y-1.5">
            {doc.collaborators.map((c) => {
              const person = byId.get(c.staffId);
              return (
                <div key={c.id} className="flex items-center gap-2.5 rounded-xl border border-border bg-surface-1/40 p-2.5">
                  <Avatar name={person?.displayName ?? c.staffId} src={person?.avatar ?? null} size="sm" rank={person?.role} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-fg">{person?.displayName ?? c.staffId}</p>
                    <p className="text-[11px] text-subtle">Editor. Cannot publish.</p>
                  </div>
                  {canManage ? (
                    <Button variant="ghost" size="xs" onClick={() => remove(c.staffId)} loading={busy === c.staffId}>Remove</Button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Add a collaborator" description="Collaborators can edit this document and save drafts. Publishing stays with the author.">
        <div className="max-h-80 space-y-1 overflow-y-auto">
          {candidates.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">Everyone is already on this document.</p>
          ) : candidates.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => add(s.id)}
              disabled={busy === s.id}
              className="flex w-full items-center gap-2.5 rounded-xl border border-transparent p-2 text-left transition-colors hover:bg-surface-2 disabled:opacity-50 motion-reduce:transition-none"
            >
              <Avatar name={s.displayName} src={s.avatar} size="sm" rank={s.role} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-fg">{s.displayName}</span>
                <span className="block text-[11px] text-subtle">{s.modId}</span>
              </span>
            </button>
          ))}
        </div>
      </Modal>
    </Card>
  );
}

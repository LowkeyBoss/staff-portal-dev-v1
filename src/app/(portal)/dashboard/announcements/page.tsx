"use client";

import { useMemo, useState, type FormEvent } from "react";
import { CheckCheck, Megaphone, Plus } from "lucide-react";
import type { AnnouncementPriority } from "@/lib/types";
import { announcementService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/ui/controls";
import { Modal } from "@/components/ui/modal";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/form";
import { SelectMenu } from "@/components/ui/select-menu";
import { EmptyState, ErrorState, SkeletonCard } from "@/components/ui/feedback";
import { AnnouncementCard } from "@/components/domain/cards";
import { PRIORITY_META } from "@/config/announcement-meta";
import { RequirePermission } from "@/components/domain/require-permission";
import { MetaIcon } from "@/components/ui/icon";

type Filter = "all" | "unread" | AnnouncementPriority;

export default function AnnouncementsPage() {
  return (
    <RequirePermission permission="view:announcements">
      <Announcements />
    </RequirePermission>
  );
}

function Announcements() {
  const user = useCurrentUser();
  const { can } = useAuth();
  const toast = useToast();
  const { get } = useStaffDirectory();
  const [filter, setFilter] = useState<Filter>("all");
  const [composeOpen, setComposeOpen] = useState(false);
  const { data, loading, error, reload, setData } = useAsync(() => announcementService.list(), [], { key: "announcements" });

  const unread = (data ?? []).filter((a) => !a.readBy.includes(user.id)).length;
  const list = useMemo(() => (data ?? []).filter((a) => (filter === "all" ? true : filter === "unread" ? !a.readBy.includes(user.id) : a.priority === filter)), [data, filter, user.id]);

  const markRead = async (id: string) => {
    setData((d) => d?.map((a) => (a.id === id ? { ...a, readBy: [...a.readBy, user.id] } : a)) ?? d);
    await announcementService.markRead(id, user.id);
    toast.success("Announcement marked as read");
  };
  const markAll = async () => {
    setData((d) => d?.map((a) => (a.readBy.includes(user.id) ? a : { ...a, readBy: [...a.readBy, user.id] })) ?? d);
    await announcementService.markAllRead(user.id);
    toast.success("All announcements marked as read");
  };

  return (
    <div>
      <PageHeader
        eyebrow="Staff"
        title="Announcements"
        description="Private announcements for the staff team. Urgent items require acknowledgement within 7 days."
        actions={
          <>
            {unread > 0 && <Button variant="secondary" leftIcon={<CheckCheck className="h-4 w-4" />} onClick={() => void markAll()}>Mark all read</Button>}
            {can("manage:announcements") && <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setComposeOpen(true)}>New announcement</Button>}
          </>
        }
      />
      <FilterChips<Filter>
        className="mb-5"
        ariaLabel="Filter announcements"
        value={filter}
        onChange={(v) => setFilter(v)}
        options={[
          { value: "all", label: "All", count: data?.length },
          { value: "unread", label: "Unread", count: unread },
          { value: "urgent", label: "Urgent", icon: PRIORITY_META.urgent.icon, color: PRIORITY_META.urgent.hex },
          { value: "important", label: "Important", icon: PRIORITY_META.important.icon, color: PRIORITY_META.important.hex },
          { value: "info", label: "Informational", icon: PRIORITY_META.info.icon, color: PRIORITY_META.info.hex },
        ]}
      />
      {loading ? (
        <div className="space-y-4"><SkeletonCard /><SkeletonCard /><SkeletonCard /></div>
      ) : error ? (
        <ErrorState onRetry={reload} />
      ) : list.length === 0 ? (
        <EmptyState icon={Megaphone} title={filter === "unread" ? "You're all caught up" : "No announcements here"} description={filter === "unread" ? "Every announcement has been read. Nice." : "Try a different filter."} />
      ) : (
        <div className="stagger mx-auto max-w-3xl space-y-4">
          {list.map((a) => (
            <AnnouncementCard key={a.id} announcement={a} author={get(a.authorId)} read={a.readBy.includes(user.id)} onMarkRead={() => void markRead(a.id)} defaultExpanded={a.pinned} />
          ))}
        </div>
      )}

      <ComposeModal open={composeOpen} onClose={() => setComposeOpen(false)} onCreated={() => { setComposeOpen(false); reload(); }} />
    </div>
  );
}

function ComposeModal({ open, onClose, onCreated }: { open: boolean; onClose(): void; onCreated(): void }) {
  const user = useCurrentUser();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [priority, setPriority] = useState<AnnouncementPriority>("info");
  const [pinned, setPinned] = useState(false);
  const [errors, setErrors] = useState<{ title?: string; content?: string }>({});
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (title.trim().length < 5) errs.title = "Title should be at least 5 characters.";
    if (content.trim().length < 20) errs.content = "Give the team a bit more detail (20+ characters).";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await announcementService.create({ title: title.trim(), content: content.trim(), priority, pinned }, user.id);
      toast.success("Announcement published", "Every staff member has been notified.");
      setTitle(""); setContent(""); setPriority("info"); setPinned(false);
      onCreated();
    } catch (err) {
      toast.error("Unable to publish", err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="New announcement" description="Published to the whole staff team." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" form="compose-announcement" loading={busy}>Publish</Button></>}>
      <form id="compose-announcement" onSubmit={submit} noValidate className="space-y-4">
        <Field label="Title" htmlFor="an-title" required error={errors.title}><Input id="an-title" value={title} onChange={(e) => setTitle(e.target.value)} invalid={!!errors.title} placeholder="e.g. Handbook v3.3 — Ticket policy updated" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Priority" htmlFor="an-priority">
            <SelectMenu<AnnouncementPriority> ariaLabel="Priority" value={priority} onChange={setPriority} options={(Object.keys(PRIORITY_META) as AnnouncementPriority[]).map((p) => ({ value: p, label: PRIORITY_META[p].label, icon: PRIORITY_META[p].icon, color: PRIORITY_META[p].hex }))} />
          </Field>
          <div className="flex items-end pb-2"><Checkbox checked={pinned} onChange={setPinned} label="Pin to the top" /></div>
        </div>
        <Field label="Content" htmlFor="an-content" required error={errors.content} hint="Markdown supported: **bold**, lists, > quotes."><Textarea id="an-content" rows={7} value={content} onChange={(e) => setContent(e.target.value)} invalid={!!errors.content} placeholder="What does the team need to know?" /></Field>
      </form>
    </Modal>
  );
}

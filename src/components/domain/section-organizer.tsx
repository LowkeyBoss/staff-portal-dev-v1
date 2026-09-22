"use client";

import { useCallback, useState } from "react";
import { ChevronDown, ChevronUp, GripVertical, Plus, Trash2 } from "lucide-react";
import type { DocumentSection } from "@/lib/documents";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { DocumentEditor, FIELD } from "./document-editor";

/**
 * Ordered section editor for handbook chapters.
 *
 * Reordering is available by pointer (drag) and by keyboard (the move buttons,
 * which are real focusable controls rather than drag-only affordances). Section
 * ids are preserved across moves so existing deep links keep resolving.
 */
export function SectionOrganizer({
  sections,
  onChange,
  readOnly,
}: {
  sections: DocumentSection[];
  onChange: (next: DocumentSection[]) => void;
  readOnly?: boolean;
}) {
  const [openId, setOpenId] = useState<string | null>(sections[0]?.id ?? null);
  const [dragId, setDragId] = useState<string | null>(null);

  const move = useCallback(
    (index: number, delta: number) => {
      const target = index + delta;
      if (target < 0 || target >= sections.length) return;
      const next = [...sections];
      [next[index], next[target]] = [next[target], next[index]];
      onChange(next);
    },
    [onChange, sections],
  );

  const update = useCallback(
    (id: string, patch: Partial<DocumentSection>) => {
      onChange(sections.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    },
    [onChange, sections],
  );

  const add = useCallback(() => {
    // A stable id is generated up front; position is never used as identity.
    const id = `sec_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    onChange([...sections, { id, heading: "New section", body: "" }]);
    setOpenId(id);
  }, [onChange, sections]);

  const remove = useCallback((id: string) => onChange(sections.filter((s) => s.id !== id)), [onChange, sections]);

  const onDrop = useCallback(
    (targetId: string) => {
      if (!dragId || dragId === targetId) return;
      const from = sections.findIndex((s) => s.id === dragId);
      const to = sections.findIndex((s) => s.id === targetId);
      if (from < 0 || to < 0) return;
      const next = [...sections];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      onChange(next);
      setDragId(null);
    },
    [dragId, onChange, sections],
  );

  return (
    <div className="space-y-2">
      {sections.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted">
          This chapter has no sections yet.
        </p>
      ) : null}

      {sections.map((section, index) => {
        const open = openId === section.id;
        return (
          <div
            key={section.id}
            draggable={!readOnly}
            onDragStart={() => setDragId(section.id)}
            onDragEnd={() => setDragId(null)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => onDrop(section.id)}
            className={cn(
              "rounded-xl border bg-surface-1/40 transition-colors motion-reduce:transition-none",
              dragId === section.id ? "border-accent/60 opacity-60" : "border-border",
            )}
          >
            <div className="flex items-center gap-1.5 p-2">
              {!readOnly ? (
                <span className="cursor-grab text-subtle active:cursor-grabbing" aria-hidden="true">
                  <GripVertical className="h-4 w-4" />
                </span>
              ) : null}
              <span className="w-6 shrink-0 text-center font-mono text-[11px] text-subtle">{index + 1}</span>

              <input
                value={section.heading}
                onChange={(e) => update(section.id, { heading: e.target.value })}
                disabled={readOnly}
                aria-label={`Section ${index + 1} heading`}
                className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-fg hover:border-border focus:border-accent/60 focus:outline-none"
              />

              {!readOnly ? (
                <>
                  <Button variant="ghost" size="icon-sm" onClick={() => move(index, -1)} disabled={index === 0} title="Move up" aria-label={`Move ${section.heading} up`}>
                    <ChevronUp className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon-sm" onClick={() => move(index, 1)} disabled={index === sections.length - 1} title="Move down" aria-label={`Move ${section.heading} down`}>
                    <ChevronDown className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon-sm" onClick={() => remove(section.id)} title="Remove section" aria-label={`Remove ${section.heading}`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </>
              ) : null}

              <Button variant="ghost" size="xs" onClick={() => setOpenId(open ? null : section.id)} aria-expanded={open}>
                {open ? "Collapse" : "Edit"}
              </Button>
            </div>

            {open ? (
              <div className="border-t border-border p-2">
                <DocumentEditor
                  value={section.body}
                  onChange={(body) => update(section.id, { body })}
                  minRows={12}
                  label={`${section.heading} content`}
                />
              </div>
            ) : null}
          </div>
        );
      })}

      {!readOnly ? (
        <Button variant="secondary" size="sm" onClick={add}>
          <Plus className="h-4 w-4" /><span className="ml-1.5">Add section</span>
        </Button>
      ) : null}
    </div>
  );
}

export { FIELD };

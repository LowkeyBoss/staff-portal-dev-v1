"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlignLeft, Bold, Braces, ChevronDown, Code2, Columns2, Eye, Heading2, Heading3, Italic, Link2, List, ListOrdered,
  Minus, PanelsTopLeft, Pilcrow, Quote, Redo2, Strikethrough, Table2, Undo2, Info,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Markdown, CALLOUT_KINDS } from "@/components/ui/markdown";
import { Modal } from "@/components/ui/modal";
import { buttonClasses } from "@/components/ui/button";
import { readingMinutes } from "@/lib/documents";
import {
  buildTable, clearFormatting as clearFormattingText, indent as indentText, insertBlock as insertBlockText,
  insertLink as insertLinkText, prefixLines as prefixLinesText, wrapSelection, type EditState,
} from "@/lib/markdown-edit";

/**
 * Markdown editor for handbook chapters and resources.
 *
 * The preview pane renders through the very same `Markdown` component the
 * reader uses, so "what you see here" is literally the published output. There
 * is deliberately no second renderer.
 *
 * The editor is a controlled textarea with a formatting toolbar that performs
 * selection-aware transforms. It keeps its own undo/redo stack because
 * programmatic value changes break the browser's native history.
 */

type Mode = "write" | "preview" | "split";

interface HistoryEntry {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

const CODE_LANGUAGES = ["", "ts", "tsx", "js", "json", "bash", "sql", "md", "text"];

export function DocumentEditor({
  value,
  onChange,
  placeholder = "Write the content here. Markdown is supported.",
  minRows = 18,
  label,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  minRows?: number;
  label?: string;
}) {
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<Mode>("write");
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkText, setLinkText] = useState("");
  const [linkHref, setLinkHref] = useState("");
  const [tableOpen, setTableOpen] = useState(false);
  const [tableRows, setTableRows] = useState(3);
  const [tableCols, setTableCols] = useState(3);

  // Own undo/redo: setting textarea.value from code clears native history.
  const history = useRef<HistoryEntry[]>([]);
  const future = useRef<HistoryEntry[]>([]);
  const skipHistory = useRef(false);

  const pushHistory = useCallback(() => {
    const area = areaRef.current;
    history.current.push({
      value,
      selectionStart: area?.selectionStart ?? value.length,
      selectionEnd: area?.selectionEnd ?? value.length,
    });
    if (history.current.length > 200) history.current.shift();
    future.current = [];
  }, [value]);

  const applyValue = useCallback(
    (next: string, selectionStart?: number, selectionEnd?: number) => {
      pushHistory();
      skipHistory.current = true;
      onChange(next);
      requestAnimationFrame(() => {
        const area = areaRef.current;
        if (!area) return;
        area.focus();
        if (selectionStart !== undefined) area.setSelectionRange(selectionStart, selectionEnd ?? selectionStart);
      });
    },
    [onChange, pushHistory],
  );

  const undo = useCallback(() => {
    const previous = history.current.pop();
    if (!previous) return;
    const area = areaRef.current;
    future.current.push({ value, selectionStart: area?.selectionStart ?? 0, selectionEnd: area?.selectionEnd ?? 0 });
    skipHistory.current = true;
    onChange(previous.value);
    requestAnimationFrame(() => areaRef.current?.setSelectionRange(previous.selectionStart, previous.selectionEnd));
  }, [onChange, value]);

  const redo = useCallback(() => {
    const entry = future.current.pop();
    if (!entry) return;
    history.current.push({ value, selectionStart: 0, selectionEnd: 0 });
    skipHistory.current = true;
    onChange(entry.value);
    requestAnimationFrame(() => areaRef.current?.setSelectionRange(entry.selectionStart, entry.selectionEnd));
  }, [onChange, value]);

  /** Runs a pure transform against the live selection and applies the result. */
  const run = useCallback(
    (transform: (state: EditState) => EditState) => {
      const area = areaRef.current;
      if (!area) return;
      const next = transform({ value, start: area.selectionStart, end: area.selectionEnd });
      applyValue(next.value, next.start, next.end);
    },
    [applyValue, value],
  );

  const wrap = useCallback(
    (before: string, after = before, fallback = "") => run((s) => wrapSelection(s, before, after, fallback)),
    [run],
  );
  const prefixLines = useCallback(
    (prefix: string | ((index: number) => string)) => run((s) => prefixLinesText(s, prefix)),
    [run],
  );
  const insertBlock = useCallback((block: string) => run((s) => insertBlockText(s, block)), [run]);
  const clearFormatting = useCallback(() => run(clearFormattingText), [run]);

  const openLinkDialog = useCallback(() => {
    const area = areaRef.current;
    setLinkText(area ? value.slice(area.selectionStart, area.selectionEnd) : "");
    setLinkHref("");
    setLinkOpen(true);
  }, [value]);

  const confirmLink = useCallback(() => {
    setLinkOpen(false);
    run((s) => insertLinkText(s, linkText, linkHref));
  }, [linkHref, linkText, run]);

  const confirmTable = useCallback(() => {
    setTableOpen(false);
    insertBlock(buildTable(tableCols, tableRows));
  }, [insertBlock, tableCols, tableRows]);

  /** Keyboard shortcuts matching common editors. */
  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      const mod = event.metaKey || event.ctrlKey;
      if (!mod) {
        // Tab indents inside the editor rather than leaving the field.
        if (event.key === "Tab") {
          event.preventDefault();
          run(indentText);
        }
        return;
      }
      const key = event.key.toLowerCase();
      const shortcuts: Record<string, () => void> = {
        b: () => wrap("**", "**", "bold text"),
        i: () => wrap("*", "*", "italic text"),
        e: () => wrap("`", "`", "code"),
        k: openLinkDialog,
        z: () => (event.shiftKey ? redo() : undo()),
        y: redo,
      };
      const action = shortcuts[key];
      if (!action) return;
      event.preventDefault();
      action();
    },
    [openLinkDialog, redo, run, undo, wrap],
  );

  useEffect(() => {
    skipHistory.current = false;
  }, [value]);

  const words = useMemo(() => value.trim().split(/\s+/).filter(Boolean).length, [value]);

  const divider = <span className="mx-1 h-5 w-px shrink-0 bg-border" aria-hidden="true" />;

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface-1/40">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-0.5 border-b border-border bg-surface-2/50 px-2 py-1.5">
        <ToolButton icon={<Bold className="h-4 w-4" />} title="Bold" onClick={() => wrap("**", "**", "bold text")} shortcut="Ctrl+B" />
        <ToolButton icon={<Italic className="h-4 w-4" />} title="Italic" onClick={() => wrap("*", "*", "italic text")} shortcut="Ctrl+I" />
        <ToolButton icon={<Strikethrough className="h-4 w-4" />} title="Strikethrough" onClick={() => wrap("~~", "~~", "struck text")} />
        <ToolButton icon={<Code2 className="h-4 w-4" />} title="Inline code" onClick={() => wrap("`", "`", "code")} shortcut="Ctrl+E" />
        {divider}
        <ToolButton icon={<Heading2 className="h-4 w-4" />} title="Heading 2" onClick={() => prefixLines("## ")} />
        <ToolButton icon={<Heading3 className="h-4 w-4" />} title="Heading 3" onClick={() => prefixLines("### ")} />
        <ToolButton icon={<Pilcrow className="h-4 w-4" />} title="Clear formatting" onClick={clearFormatting} />
        {divider}
        <ToolButton icon={<List className="h-4 w-4" />} title="Bulleted list" onClick={() => prefixLines("- ")} />
        <ToolButton icon={<ListOrdered className="h-4 w-4" />} title="Numbered list" onClick={() => prefixLines((i) => `${i + 1}. `)} />
        <ToolButton icon={<Quote className="h-4 w-4" />} title="Blockquote" onClick={() => prefixLines("> ")} />
        {divider}
        <ToolButton icon={<Link2 className="h-4 w-4" />} title="Insert link" onClick={openLinkDialog} shortcut="Ctrl+K" />
        <ToolButton icon={<Table2 className="h-4 w-4" />} title="Insert table" onClick={() => setTableOpen(true)} />
        <ToolButton icon={<Minus className="h-4 w-4" />} title="Divider" onClick={() => insertBlock("---")} />
        <CodeBlockMenu onInsert={(lang) => insertBlock("```" + lang + "\n\n```")} />
        <CalloutMenu onInsert={(kind) => insertBlock(`> [!${kind.toUpperCase()}]\n> `)} />
        {divider}
        <ToolButton icon={<Undo2 className="h-4 w-4" />} title="Undo" onClick={undo} shortcut="Ctrl+Z" />
        <ToolButton icon={<Redo2 className="h-4 w-4" />} title="Redo" onClick={redo} shortcut="Ctrl+Shift+Z" />

        <div className="ml-auto flex items-center gap-0.5 rounded-lg bg-surface p-0.5">
          {([
            ["write", AlignLeft, "Write"],
            ["split", Columns2, "Split"],
            ["preview", Eye, "Preview"],
          ] as const).map(([key, Icon, title]) => (
            <button
              key={key}
              type="button"
              onClick={() => setMode(key)}
              aria-pressed={mode === key}
              title={title}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors motion-reduce:transition-none",
                mode === key ? "bg-surface-3 text-fg" : "text-muted hover:text-fg",
              )}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{title}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Panes */}
      <div className={cn("grid", mode === "split" && "md:grid-cols-2 md:divide-x md:divide-border")}>
        {mode !== "preview" ? (
          <textarea
            ref={areaRef}
            value={value}
            onChange={(e) => {
              if (!skipHistory.current) pushHistory();
              onChange(e.target.value);
            }}
            onKeyDown={onKeyDown}
            rows={minRows}
            placeholder={placeholder}
            aria-label={label ?? "Document content"}
            spellCheck
            className="w-full resize-y bg-transparent px-4 py-3 font-mono text-[13px] leading-6 text-fg placeholder:text-subtle focus:outline-none"
          />
        ) : null}
        {mode !== "write" ? (
          <div className="max-h-[70vh] overflow-y-auto px-4 py-3">
            {value.trim() ? (
              // Identical renderer to the reader: the preview cannot diverge.
              <Markdown content={value} />
            ) : (
              <p className="py-8 text-center text-sm text-muted">Nothing to preview yet.</p>
            )}
          </div>
        ) : null}
      </div>

      <div className="flex items-center justify-between border-t border-border px-3 py-1.5 text-[11px] text-subtle">
        <span>Markdown supported. Raw HTML is not rendered.</span>
        <span className="tabular-nums">
          {words} words · about {readingMinutes(value)} min read
        </span>
      </div>

      <Modal
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        title="Insert link"
        footer={
          <>
            <button type="button" className={buttonClasses("ghost", "sm")} onClick={() => setLinkOpen(false)}>Cancel</button>
            <button type="button" className={buttonClasses("primary", "sm")} onClick={confirmLink} disabled={!linkHref.trim()}>Insert</button>
          </>
        }
      >
        <div className="space-y-3">
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-muted">Text</span>
            <input value={linkText} onChange={(e) => setLinkText(e.target.value)} placeholder="Link text" className={FIELD} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-muted">Address</span>
            <input value={linkHref} onChange={(e) => setLinkHref(e.target.value)} placeholder="https://example.com or /dashboard/handbook" className={FIELD} />
          </label>
          <p className="flex items-start gap-1.5 text-[11px] text-subtle">
            <Info className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
            External links open in a new tab and are marked safe automatically.
          </p>
        </div>
      </Modal>

      <Modal
        open={tableOpen}
        onClose={() => setTableOpen(false)}
        title="Insert table"
        footer={
          <>
            <button type="button" className={buttonClasses("ghost", "sm")} onClick={() => setTableOpen(false)}>Cancel</button>
            <button type="button" className={buttonClasses("primary", "sm")} onClick={confirmTable}>Insert</button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-muted">Columns</span>
            <input type="number" min={1} max={8} value={tableCols} onChange={(e) => setTableCols(Number(e.target.value))} className={FIELD} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-muted">Body rows</span>
            <input type="number" min={1} max={20} value={tableRows} onChange={(e) => setTableRows(Number(e.target.value))} className={FIELD} />
          </label>
        </div>
      </Modal>
    </div>
  );
}

export const FIELD =
  "h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm text-fg placeholder:text-subtle focus:border-accent/60 focus:outline-none";

function ToolButton({ icon, title, onClick, shortcut }: { icon: ReactNode; title: string; onClick: () => void; shortcut?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={shortcut ? `${title} (${shortcut})` : title}
      aria-label={title}
      className="grid h-8 w-8 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent motion-reduce:transition-none"
    >
      {icon}
    </button>
  );
}

function CodeBlockMenu({ onInsert }: { onInsert: (language: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Insert code block"
        title="Insert code block"
        className="flex h-8 items-center gap-0.5 rounded-lg px-1.5 text-muted transition-colors hover:bg-surface-2 hover:text-fg motion-reduce:transition-none"
      >
        <Braces className="h-4 w-4" />
        <ChevronDown className="h-3 w-3" />
      </button>
      {open ? (
        <span className="absolute left-0 top-9 z-20 w-36 rounded-lg border border-border bg-surface-2 p-1 shadow-lg">
          {CODE_LANGUAGES.map((lang) => (
            <button
              key={lang || "plain"}
              type="button"
              onClick={() => { onInsert(lang); setOpen(false); }}
              className="block w-full rounded-md px-2 py-1.5 text-left text-xs text-muted hover:bg-surface-3 hover:text-fg"
            >
              {lang || "Plain text"}
            </button>
          ))}
        </span>
      ) : null}
    </span>
  );
}

function CalloutMenu({ onInsert }: { onInsert: (kind: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Insert callout"
        title="Insert callout"
        className="flex h-8 items-center gap-0.5 rounded-lg px-1.5 text-muted transition-colors hover:bg-surface-2 hover:text-fg motion-reduce:transition-none"
      >
        <PanelsTopLeft className="h-4 w-4" />
        <ChevronDown className="h-3 w-3" />
      </button>
      {open ? (
        <span className="absolute left-0 top-9 z-20 w-36 rounded-lg border border-border bg-surface-2 p-1 shadow-lg">
          {CALLOUT_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => { onInsert(kind); setOpen(false); }}
              className="block w-full rounded-md px-2 py-1.5 text-left text-xs capitalize text-muted hover:bg-surface-3 hover:text-fg"
            >
              {kind}
            </button>
          ))}
        </span>
      ) : null}
    </span>
  );
}

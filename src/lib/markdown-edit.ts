/**
 * Pure text transforms behind the document editor toolbar.
 *
 * These live apart from the React component so they can be tested directly and
 * reused by any other editing surface. Every function takes the current text
 * plus a selection range and returns the new text plus the new selection. None
 * of them touch the DOM.
 */

export interface EditState {
  value: string;
  start: number;
  end: number;
}

const clampRange = (state: EditState): EditState => {
  const length = state.value.length;
  const start = Math.max(0, Math.min(state.start, length));
  const end = Math.max(start, Math.min(state.end, length));
  return { value: state.value, start, end };
};

/**
 * Wraps the selection in `before`/`after`. With an empty selection it inserts
 * the `fallback` placeholder and selects it, so the next keystroke replaces it.
 * Re-applying the same markers to an already wrapped selection removes them.
 */
export function wrapSelection(state: EditState, before: string, after = before, fallback = ""): EditState {
  const { value, start, end } = clampRange(state);
  const selected = value.slice(start, end);

  // Toggle off when the markers are already immediately outside the selection.
  const outerBefore = value.slice(Math.max(0, start - before.length), start);
  const outerAfter = value.slice(end, end + after.length);
  if (selected && outerBefore === before && outerAfter === after) {
    const next = value.slice(0, start - before.length) + selected + value.slice(end + after.length);
    return { value: next, start: start - before.length, end: end - before.length + selected.length };
  }

  // Toggle off when the markers are inside the selection.
  if (selected.startsWith(before) && selected.endsWith(after) && selected.length >= before.length + after.length) {
    const inner = selected.slice(before.length, selected.length - after.length);
    return { value: value.slice(0, start) + inner + value.slice(end), start, end: start + inner.length };
  }

  const body = selected || fallback;
  const next = `${value.slice(0, start)}${before}${body}${after}${value.slice(end)}`;
  return { value: next, start: start + before.length, end: start + before.length + body.length };
}

/** Expands a range to cover whole lines. */
function lineRange(value: string, start: number, end: number): [number, number] {
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const nextBreak = value.indexOf("\n", end);
  return [lineStart, nextBreak === -1 ? value.length : nextBreak];
}

/**
 * Adds a prefix to every selected line, or strips it when all lines already
 * carry it. `prefix` may be a function so ordered lists can number themselves.
 */
export function prefixLines(state: EditState, prefix: string | ((index: number) => string)): EditState {
  const { value, start, end } = clampRange(state);
  const [from, to] = lineRange(value, start, end);
  const lines = value.slice(from, to).split("\n");
  const at = (i: number) => (typeof prefix === "function" ? prefix(i) : prefix);

  const allPrefixed = lines.every((line, i) => line.startsWith(at(i)));
  const updated = lines
    .map((line, i) => {
      if (allPrefixed) return line.slice(at(i).length);
      // Replace any competing block prefix so markers never stack up.
      const stripped = line.replace(/^(#{1,6}\s+|>\s?|[-*]\s+|\d+\.\s+)/, "");
      return `${at(i)}${stripped}`;
    })
    .join("\n");

  return { value: `${value.slice(0, from)}${updated}${value.slice(to)}`, start: from, end: from + updated.length };
}

/** Inserts a standalone block, guaranteeing a blank line above it. */
export function insertBlock(state: EditState, block: string): EditState {
  const { value, start, end } = clampRange(state);
  const before = value.slice(0, start);
  const needsBreak = before.length > 0 && !before.endsWith("\n\n");
  const lead = needsBreak ? (before.endsWith("\n") ? "\n" : "\n\n") : "";
  const text = `${lead}${block}\n`;
  const next = `${before}${text}${value.slice(end)}`;
  return { value: next, start: start + text.length, end: start + text.length };
}

/** Strips inline and block Markdown markers from the selection. */
export function clearFormatting(state: EditState): EditState {
  const { value, start, end } = clampRange(state);
  if (start === end) return { value, start, end };
  const cleaned = value
    .slice(start, end)
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(\*|_)(.*?)\1/g, "$2")
    .replace(/~~(.*?)~~/g, "$1")
    .replace(/`([^`]+)`/g, "$1");
  return { value: `${value.slice(0, start)}${cleaned}${value.slice(end)}`, start, end: start + cleaned.length };
}

/** Replaces the selection with a Markdown link. */
export function insertLink(state: EditState, text: string, href: string): EditState {
  const { value, start, end } = clampRange(state);
  const label = text.trim() || href.trim();
  const markdown = `[${label}](${href.trim()})`;
  const next = `${value.slice(0, start)}${markdown}${value.slice(end)}`;
  return { value: next, start: start + markdown.length, end: start + markdown.length };
}

/** Builds a GitHub-flavoured table skeleton. */
export function buildTable(columns: number, bodyRows: number): string {
  const cols = Math.max(1, Math.min(8, Math.floor(columns)));
  const rows = Math.max(1, Math.min(20, Math.floor(bodyRows)));
  const header = `| ${Array.from({ length: cols }, (_, i) => `Column ${i + 1}`).join(" | ")} |`;
  const divider = `| ${Array.from({ length: cols }, () => "---").join(" | ")} |`;
  const body = Array.from({ length: rows }, () => `| ${Array.from({ length: cols }, () => "  ").join(" | ")} |`).join("\n");
  return `${header}\n${divider}\n${body}`;
}

/** Inserts two spaces at the caret, used for Tab inside the textarea. */
export function indent(state: EditState): EditState {
  const { value, start, end } = clampRange(state);
  if (start !== end) return prefixLines({ value, start, end }, "  ");
  return { value: `${value.slice(0, start)}  ${value.slice(end)}`, start: start + 2, end: start + 2 };
}

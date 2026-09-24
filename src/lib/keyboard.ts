/** Shared keyboard policy for dashboard-wide shortcuts. */
const EDITABLE_SELECTOR = [
  "input:not([type=button]):not([type=submit]):not([type=reset])",
  "textarea",
  "select",
  "[contenteditable='true']",
  "[role='textbox']",
  "[role='searchbox']",
  "[role='combobox']",
  "[data-rich-text-editor]",
  ".ProseMirror",
  "[data-lexical-editor='true']",
].join(",");
const NON_TEXT_INPUT_TYPES = new Set(["button", "submit", "reset", "image", "hidden"]);

/** True when keyboard input belongs to a text-entry control or editor. */
export function isTextEntryTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const node = target as { closest?: (selector: string) => Element | null; isContentEditable?: boolean; tagName?: string; type?: string };
  if (node.isContentEditable) return true;
  const tagName = node.tagName?.toLowerCase();
  if (tagName === "textarea" || tagName === "select") return true;
  if (tagName === "input") return !NON_TEXT_INPUT_TYPES.has((node.type ?? "text").toLowerCase());
  return !!node.closest?.(EDITABLE_SELECTOR);
}

export function isTextEntryEvent(event: Pick<KeyboardEvent, "target">): boolean {
  return isTextEntryTarget(event.target);
}

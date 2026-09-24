import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { loader } from "./helpers/load-ts.mjs";

const load = loader({ stubs: {} });
const { isTextEntryTarget, isTextEntryEvent } = load("src/lib/keyboard.ts");

test("shared dashboard shortcut policy treats editable controls and rich-text targets as text entry", () => {
  const input = { tagName: "INPUT", type: "text", closest: () => null };
  const buttonInput = { tagName: "INPUT", type: "button", closest: () => null };
  const textarea = { tagName: "TEXTAREA", closest: () => null };
  const contentEditable = { tagName: "DIV", isContentEditable: true, closest: () => null };
  const richTextChild = { tagName: "SPAN", closest: (selector) => selector.includes("[data-rich-text-editor]") ? {} : null };
  const button = { tagName: "BUTTON", isContentEditable: false, closest: () => null };

  assert.equal(isTextEntryTarget(input), true);
  assert.equal(isTextEntryTarget(buttonInput), false);
  assert.equal(isTextEntryTarget(textarea), true);
  assert.equal(isTextEntryTarget(contentEditable), true);
  assert.equal(isTextEntryTarget(richTextChild), true);
  assert.equal(isTextEntryTarget(button), false);
  assert.equal(isTextEntryEvent({ target: input }), true);
  assert.equal(isTextEntryTarget(null), false);
});

test("dashboard-wide shortcuts consult both the shared text-entry and overlay policies", async () => {
  const source = await readFile(new URL("../src/components/layout/app-shell.tsx", import.meta.url), "utf8");
  assert.match(source, /isTextEntryEvent\(e\) \|\| hasBlockingOverlay\(\)/);
});

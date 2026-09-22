import { test } from "node:test";
import assert from "node:assert/strict";

/**
 * Behavioral renderer tests. The Markdown component is rendered to real HTML
 * with react-dom/server exactly like the Next.js server would, and the output
 * is asserted — no source grepping. This verifies the renderer's security
 * posture (Part 6): no raw HTML, no dangerous URLs, scrollable tables,
 * heading anchors that match the TOC extractor.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const require_ = createRequire(import.meta.url);

/** Same loading strategy as tests/helpers/load-ts.mjs but with JSX enabled. */
function loader() {
  const cache = new Map();
  function load(file) {
    const absolute = path.resolve(root, file);
    if (cache.has(absolute)) return cache.get(absolute).exports;
    const mod = { exports: {} };
    cache.set(absolute, mod);
    const code = ts.transpileModule(readFileSync(absolute, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText;
    const resolve = (spec) => {
      if (spec === "server-only") return {};
      if (spec.startsWith("@/")) return load(`src/${spec.slice(2)}${spec.endsWith(".tsx") ? "" : ".ts"}`);
      if (spec.startsWith(".")) return load(`${path.join(path.dirname(absolute), spec)}.ts`);
      return require_(spec);
    };
    vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: absolute })(resolve, mod, mod.exports);
    return mod.exports;
  }
  return load;
}

const load = loader();
const React = require_("react");
const { renderToStaticMarkup } = require_("react-dom/server");
const { Markdown, safeUrl } = load("src/components/ui/markdown.tsx");

function render(content, props = {}) {
  return renderToStaticMarkup(React.createElement(Markdown, { content, ...props }));
}

test("raw HTML in content never becomes an element", () => {
  const html = render('Hello <script>alert("xss")</script><img src=x onerror=alert(1)> world.');
  assert.ok(!html.includes("<script"), "script tag rendered");
  assert.ok(!html.includes("onerror"), "event handler attribute rendered");
  assert.ok(!html.includes("<img"), "injected img element rendered");
  // Surviving text like `alert("xss")` is inert text inside a <p>, not markup.
  const tags = html.match(/<(\w+)[\s>]/g) ?? [];
  assert.ok(tags.every((t) => /^<(div|p|strong|em|a|ul|ol|li|span|code|pre)[\s>]/.test(t)), `unexpected element: ${tags.join(",")}`);
});

test("dangerous link schemes are dropped entirely", () => {
  const html = render("[click me](javascript:alert(1)) and [also bad](data:text/html,<script>alert(2)</script>) and [ok](https://example.com)");
  assert.ok(!html.includes("javascript:"), "javascript: href rendered");
  assert.ok(!html.includes("data:text/html"), "data: href rendered");
  assert.ok(html.includes('href="https://example.com"'));
  const anchors = html.match(/<a [^>]*href="[^"]*"/g) ?? [];
  assert.ok(anchors.every((a) => /href="(https?:|mailto:|#|\/)/.test(a)), `unsafe anchor: ${anchors.join(",")}`);
});

test("images with dangerous sources are removed, http(s) images keep alt and lazy loading", () => {
  const malicious = render("![x](javascript:alert(1))");
  assert.ok(!malicious.includes("<img"), "dangerous image rendered");
  const fine = render("![a rainbow](https://example.com/rainbow.png)");
  assert.ok(fine.includes("<img"));
  assert.ok(fine.includes('loading="lazy"'), "images must not block the chapter render");
});

test("safeUrl: allowlist decision used by every link and image", () => {
  assert.equal(safeUrl("https://discord.com/channels/1"), "https://discord.com/channels/1");
  assert.equal(safeUrl("mailto:staff@example.com"), "mailto:staff@example.com");
  assert.equal(safeUrl("#section"), "#section");
  assert.equal(safeUrl("/dashboard/handbook"), "/dashboard/handbook");
  assert.equal(safeUrl("javascript:alert(1)"), null);
  assert.equal(safeUrl("JavaScript:alert(1)"), null);
  assert.equal(safeUrl("data:image/png;base64,AAAA"), null);
  assert.equal(safeUrl("vbscript:msgbox"), null);
  assert.equal(safeUrl(undefined), null);
});

test("external links open safely in a new tab", () => {
  const html = render("[Pride Haven](https://pridehaven.example)");
  assert.ok(html.includes('rel="noopener noreferrer nofollow"') || html.includes('rel="noopener nofollow noreferrer"'), html);
  assert.ok(html.includes('target="_blank"'));
});

test("tables are wrapped in a horizontal scroller, never squashed", () => {
  const html = render("| Rank | Minimum |\n|---|---|\n| Mod | 4 days |\n| Admin | 5 days |");
  assert.ok(html.includes("<table"));
  assert.ok(html.includes("overflow"), `table container lacks overflow: ${html}`);
  // The same markdown renders identically twice — preview/live parity is structural.
  assert.equal(html, render("| Rank | Minimum |\n|---|---|\n| Mod | 4 days |\n| Admin | 5 days |"));
});

test("heading anchors match the TOC extractor exactly", () => {
  const { extractHeadings } = load("src/lib/documents.ts");
  const md = "## Staff Expectations\n\nBody.\n\n## Staff Expectations\n\nDuplicate title.";
  const html = render(md, { headingLinks: true });
  const expected = extractHeadings(md).filter((h) => h.level >= 2).map((h) => h.id);
  for (const id of expected) assert.ok(html.includes(`id="${id}"`), `missing heading anchor ${id}`);
  // Labels carry copy-link buttons when headingLinks is enabled.
  assert.ok(html.includes("Copy link"), "copy-link affordance missing");
});

test("callouts, code blocks and task lists render through the shared renderer", () => {
  const html = render([
    "> [!WARNING] Watch out",
    "> This is serious.",
    "",
    "```js",
    "const answer = 42;",
    "```",
    "",
    "- [x] Read the handbook",
    "- [ ] Pass the evaluation",
  ].join("\n"));
  assert.ok(html.includes("Watch out"), "callout lost");
  assert.ok(html.includes("language-js"), "code block language class missing");
  assert.ok(html.includes('type="checkbox"'), "task list checkbox missing");
  const checked = html.match(/checkbox[^>]*disabled[^>]*checked|checked[^>]*disabled/g);
  assert.ok(checked && checked.length >= 1, "checked task missing");
});

test("fenced code is never executed or interpreted as markdown structure", () => {
  const html = render("```\n# not a heading\n| a | b |\n|---|---|\n| 1 | 2 |\n```");
  assert.ok(!html.includes("<h1"), "heading inside fence became an element");
  assert.ok(!html.includes("<table"), "table inside fence became an element");
});

test("no dangerouslySetInnerHTML output leaks raw content attributes", () => {
  const html = render("Normal **bold** and *emphasis* with [x](/safe).");
  assert.ok(/<strong[^>]*>bold<\/strong>/.test(html));
  assert.ok(/<em[^>]*>emphasis<\/em>/.test(html));
  assert.ok(!html.includes("__html"), "raw html injection marker present");
});

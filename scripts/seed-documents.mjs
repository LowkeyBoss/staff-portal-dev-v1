/**
 * Documentation migration/seed for the production documentation tables.
 *
 *   node scripts/seed-documents.mjs
 *
 * Imports the legacy handbook/resource library into `documents`,
 * `document_revisions` and `document_relations`, applying the product rules in
 * src/data/documents-seed.ts (Carlos authorship, semver normalisation, stable
 * section ids, duplicate-pair linking).
 *
 * Safe to re-run: every insert is ON CONFLICT DO NOTHING and existing rows are
 * never modified, so content a manager has since edited in production is never
 * overwritten. Requires DATABASE_URL (read from .env automatically).
 *
 * Manual tooling only — never wire this (or any seeding) into build/deploy.
 */
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";

if (!process.env.DATABASE_URL && fs.existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

/* Minimal TS loader (same approach as tests/helpers/load-ts.mjs) so the seed
 * rules live in exactly one place: src/data/documents-seed.ts. */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require_ = createRequire(import.meta.url);
function loader() {
  const cache = new Map();
  function load(file) {
    const absolute = path.resolve(root, file);
    if (cache.has(absolute)) return cache.get(absolute).exports;
    const mod = { exports: {} };
    cache.set(absolute, mod);
    const code = ts.transpileModule(readFileSync(absolute, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText;
    const resolve = (spec) => {
      if (spec === "server-only") return {};
      if (spec.startsWith("@/")) return load(`src/${spec.slice(2)}.ts`);
      if (spec.startsWith(".")) return load(`${path.join(path.dirname(absolute), spec)}.ts`);
      return require_(spec);
    };
    vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename: absolute })(resolve, mod, mod.exports);
    return mod.exports;
  }
  return load;
}

const load = loader();
const { handbookSeed, resourceSeed, DUPLICATE_PAIRS } = load("src/data/documents-seed.ts");

/** Production ids match the demo ids exactly: HB-<slug> / RS-<slug>. */
const docId = (type, slug) => `${type === "handbook" ? "HB" : "RS"}-${slug}`;

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const seeds = [...handbookSeed(), ...resourceSeed()];
  let inserted = 0;
  let skipped = 0;
  for (const seed of seeds) {
    const id = docId(seed.type, seed.slug);
    const updatedAt = new Date(Date.now() - seed.daysAgo * 86_400_000);
    const result = await client.query(
      `INSERT INTO documents
        (id, type, slug, title, description, content, sections, category, tags, author_id,
         status, hidden, position, version, published_content, published_sections, has_draft,
         published_at, last_reviewed_at, created_by, updated_by, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
       ON CONFLICT (type, slug) DO NOTHING`,
      [
        id, seed.type, seed.slug, seed.title, seed.description, seed.content,
        JSON.stringify(seed.sections), seed.category, JSON.stringify(seed.tags), seed.authorId,
        seed.status, seed.hidden, seed.position, seed.version,
        seed.type === "resource" ? seed.content : "",
        JSON.stringify(seed.type === "handbook" ? seed.sections : []),
        false, updatedAt, updatedAt, seed.authorId, seed.authorId, updatedAt, updatedAt,
      ],
    );
    if (result.rowCount === 0) {
      skipped += 1;
      continue;
    }
    inserted += 1;
    // One initial revision per document so history is never empty.
    await client.query(
      `INSERT INTO document_revisions
        (id, document_id, version, title, description, content, sections, change_summary, changed_by, changed_by_name, kind, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'published',$11)
       ON CONFLICT (document_id, version) DO NOTHING`,
      [
        `REV-${id}-initial`, id, seed.version, seed.title, seed.description, seed.content,
        JSON.stringify(seed.sections), "Imported during the documentation migration.",
        seed.authorId, null, updatedAt,
      ],
    );
  }

  // Duplicate/canonical links from the audit; conflicts keep their note.
  let relations = 0;
  for (const pair of DUPLICATE_PAIRS) {
    const resourceId = docId("resource", pair.resource);
    const handbookId = docId("handbook", pair.handbook);
    const { rows } = await client.query(
      "SELECT $1::text AS r, $2::text AS h WHERE EXISTS (SELECT 1 FROM documents WHERE id = $1) AND EXISTS (SELECT 1 FROM documents WHERE id = $2)",
      [resourceId, handbookId],
    );
    if (!rows.length) continue;
    const result = await client.query(
      `INSERT INTO document_relations (id, document_id, related_document_id, kind, note, created_by)
       VALUES ($1,$2,$3,$4,$5,'PH-0001')
       ON CONFLICT (document_id, related_document_id, kind) DO NOTHING`,
      [`REL-${pair.resource}-${pair.handbook}`, resourceId, handbookId, pair.kind, pair.conflict ?? null],
    );
    relations += result.rowCount ?? 0;
  }

  console.log(`Documents: ${inserted} inserted, ${skipped} already present (left untouched).`);
  console.log(`Relations: ${relations} duplicate/canonical links recorded.`);
  console.log("Conflicting duplicates were linked, not merged — resolve them in the Article Manager.");
} finally {
  await client.end();
}

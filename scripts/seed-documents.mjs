/**
 * Migrates the existing Handbook and Resources content into PostgreSQL.
 *
 *   node scripts/seed-documents.mjs            # apply
 *   node scripts/seed-documents.mjs --dry-run  # report only, write nothing
 *
 * The script is safe to run more than once:
 *   - documents are matched on (type, slug) and inserted only when missing;
 *   - an existing row is never overwritten, so live edits are never clobbered;
 *   - the first revision is only created alongside a newly inserted document.
 *
 * It also records the handbook/resource duplicate pairs as explicit relations
 * rather than deleting either copy, and prints the unresolved policy
 * contradictions so they are handed to a human instead of being guessed at.
 *
 * Requires DATABASE_URL (read from .env automatically) and the Phase 4F
 * migration (drizzle/0001_phase4f_documentation.sql) to have been applied.
 */
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

if (!process.env.DATABASE_URL && fs.existsSync(".env")) {
  for (const line of fs.readFileSync(".env", "utf8").split("\n")) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const DRY_RUN = process.argv.includes("--dry-run");

/**
 * The seed data lives in TypeScript next to the app so it cannot drift from
 * the types. `tsx` compiles it on the fly; it is already a dev dependency.
 */
async function loadSeed() {
  const href = pathToFileURL(path.resolve("src/data/documents-seed.ts")).href;
  try {
    // Already running under a TypeScript-aware loader (or a Node build that
    // strips types natively).
    return await import(href);
  } catch {
    const { register } = await import("node:module");
    register("tsx/esm", pathToFileURL(path.resolve("./")));
    return import(href);
  }
}

const nowMinusDays = (days) => new Date(Date.now() - days * 86_400_000).toISOString();

export async function main() {
  const seed = await loadSeed();
  const { handbookSeed, resourceSeed, DUPLICATE_PAIRS, CONTENT_REVIEW_NOTES, HANDBOOK_AUTHOR_ID } = seed;

  const documents = [...handbookSeed(), ...resourceSeed()];
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  const summary = { inserted: 0, skipped: 0, relations: 0, revisions: 0 };
  const slugToId = new Map();

  try {
    if (!DRY_RUN) await client.query("BEGIN");

    // Fail loudly if the migration has not been applied, rather than half-seeding.
    const { rows: tableCheck } = await client.query(
      "SELECT to_regclass('public.documents') AS documents, to_regclass('public.document_revisions') AS revisions",
    );
    if (!tableCheck[0].documents || !tableCheck[0].revisions) {
      throw new Error("The documentation tables do not exist. Apply drizzle/0001_phase4f_documentation.sql first.");
    }

    for (const doc of documents) {
      const existing = await client.query("SELECT id FROM documents WHERE type = $1 AND slug = $2", [doc.type, doc.slug]);
      if (existing.rows.length > 0) {
        slugToId.set(`${doc.type}:${doc.slug}`, existing.rows[0].id);
        summary.skipped++;
        continue;
      }

      const id = randomUUID();
      const at = nowMinusDays(doc.daysAgo);
      const isPublished = doc.status === "published";
      slugToId.set(`${doc.type}:${doc.slug}`, id);
      summary.inserted++;

      if (DRY_RUN) continue;

      await client.query(
        `INSERT INTO documents (
           id, type, slug, title, description, content, sections, published_content, published_sections,
           category, tags, author_id, status, hidden, position, version, has_draft,
           published_at, created_by, updated_by, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`,
        [
          id, doc.type, doc.slug, doc.title, doc.description,
          doc.content, JSON.stringify(doc.sections),
          isPublished ? doc.content : null,
          isPublished ? JSON.stringify(doc.sections) : null,
          doc.category, JSON.stringify(doc.tags), doc.authorId, doc.status, doc.hidden, doc.position, doc.version,
          false, isPublished ? at : null, doc.authorId, doc.authorId, at, at,
        ],
      );

      if (isPublished) {
        await client.query(
          `INSERT INTO document_revisions (
             id, document_id, version, title, description, content, sections,
             change_summary, changed_by, kind, created_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            randomUUID(), id, doc.version, doc.title, doc.description,
            doc.content, JSON.stringify(doc.sections),
            "Migrated from the portal's existing content.", doc.authorId, "published", at,
          ],
        );
        summary.revisions++;
      }
    }

    // Duplicates are represented, never deleted. Staff can then see which copy
    // is canonical instead of two independently editable versions of a policy.
    for (const pair of DUPLICATE_PAIRS) {
      const from = slugToId.get(`resource:${pair.resource}`);
      const to = slugToId.get(`handbook:${pair.handbook}`);
      if (!from || !to) continue;

      const already = await client.query(
        "SELECT 1 FROM document_relations WHERE document_id = $1 AND related_document_id = $2 AND kind = $3",
        [from, to, pair.kind],
      );
      if (already.rows.length > 0) continue;

      summary.relations++;
      if (DRY_RUN) continue;
      await client.query(
        "INSERT INTO document_relations (id, document_id, related_document_id, kind, note) VALUES ($1,$2,$3,$4,$5)",
        [randomUUID(), from, to, pair.kind, pair.conflict ?? null],
      );
    }

    if (!DRY_RUN) await client.query("COMMIT");
  } catch (error) {
    if (!DRY_RUN) await client.query("ROLLBACK").catch(() => {});
    console.error("\nMigration failed, nothing was written:", error.message);
    await client.end();
    process.exit(1);
  }

  await client.end();

  console.log(`\n${DRY_RUN ? "Dry run" : "Migration"} complete.`);
  console.log(`  documents inserted : ${summary.inserted}`);
  console.log(`  documents skipped  : ${summary.skipped} (already present, left untouched)`);
  console.log(`  first revisions    : ${summary.revisions}`);
  console.log(`  duplicate relations: ${summary.relations}`);
  console.log(`  handbook author    : ${HANDBOOK_AUTHOR_ID} for every handbook chapter`);

  if (CONTENT_REVIEW_NOTES.length) {
    console.log("\nUnresolved policy contradictions. These were NOT edited or reconciled:");
    for (const note of CONTENT_REVIEW_NOTES) console.log(`  - [${note.scope}] ${note.summary}`);
    console.log("\nA human needs to decide these. No policy was rewritten by this script.");
  }
}

// Only run automatically when invoked as a script, so tests can await main().
const invokedDirectly = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

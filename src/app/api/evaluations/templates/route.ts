import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { evaluationTemplates } from "@/db/schema";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { DEFAULT_CRITERIA } from "@/server/staff-service";

export const dynamic = "force-dynamic";

/** GET /api/evaluations/templates — scoring templates available to evaluators. */
export const GET = protectedEndpoint(async (request) => {
  await authorize(request, "view:evaluations");
  const rows = await getDb().select().from(evaluationTemplates).orderBy(desc(evaluationTemplates.createdAt)).limit(200);
  return NextResponse.json({ templates: rows.map((row) => ({ id: row.id, title: row.title, description: row.description ?? "", criteria: row.criteria ?? DEFAULT_CRITERIA, active: row.active, createdAt: row.createdAt.toISOString() })) });
});

import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { staffHistory } from "@/db/schema";
import { authorize, protectedEndpoint } from "@/server/authorization";
import type { HistoryEventType } from "@/lib/types";

export const dynamic = "force-dynamic";

const TYPES = new Set(["added", "removed", "promotion", "demotion", "standing_change", "leave", "return", "milestone"]);

/** GET /api/staff/history — chronological staff story (promotions, arrivals, departures). */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:staff_history");
  const staffId = new URL(request.url).searchParams.get("staffId");
  const rows = await getDb().select().from(staffHistory)
    .where(staffId ? eq(staffHistory.staffId, staffId.slice(0, 64)) : undefined)
    .orderBy(desc(staffHistory.at)).limit(500);
  return NextResponse.json({
    history: rows.map((row) => ({
      id: row.id, staffId: row.staffId, actorId: row.actorId,
      type: (TYPES.has(row.type) ? row.type : "milestone") as HistoryEventType,
      from: row.fromRank, to: row.toRank, note: row.note, date: row.at.toISOString(),
    })),
  });
});

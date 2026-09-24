import "server-only";
import { randomBytes } from "node:crypto";
import { getDb } from "@/db";
import { auditLogs } from "@/db/schema";
import type { Authorization } from "./authorization";

/**
 * Governance writes must commit their audit record in the SAME transaction.
 * The general-purpose auth audit is best-effort; it is not suitable for restricted
 * staff records, profile history mutations or edits to the development log.
 * Never include restricted notes, descriptions or request bodies in the log.
 */
export async function governanceAudit(
  db: Pick<ReturnType<typeof getDb>, "insert">,
  auth: Authorization,
  action: string,
  summary: string,
  target: { id: string; displayName: string } | null,
  targetType: "staff" | "changelog" = "staff",
  severity = "notice",
): Promise<void> {
  await db.insert(auditLogs).values({
    id: randomBytes(10).toString("hex"),
    actorId: auth.actor.id,
    actorName: auth.actor.displayName,
    impersonating: auth.impersonating ? auth.subject.id : null,
    action, summary, severity,
    targetType, targetId: target?.id ?? null, targetName: target?.displayName ?? null,
  });
}

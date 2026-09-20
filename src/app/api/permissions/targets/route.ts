import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { staffAccounts } from "@/db/schema";
import { authorize, protectedEndpoint } from "@/server/authorization";

export const dynamic = "force-dynamic";
export const GET = protectedEndpoint(async (request) => {
  await authorize(request, "manage:permissions");
  // Minimal authoritative target selector; not a substitute for the future directory.
  const accounts = await getDb().select({ id: staffAccounts.id, displayName: staffAccounts.displayName, role: staffAccounts.rank, modId: staffAccounts.modId }).from(staffAccounts).orderBy(staffAccounts.id);
  return NextResponse.json({ accounts });
});

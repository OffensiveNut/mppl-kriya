import { NextResponse } from "next/server";
import { verifyAuditChain } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";

export async function GET() {
  const db = getSeededDb();
  const userCount = db
    .prepare("SELECT COUNT(*) AS count FROM users")
    .get() as { count: number };
  const versionRow = db.prepare("PRAGMA user_version").get() as
    | { user_version: number }
    | undefined;
  const chain = verifyAuditChain(db);

  return NextResponse.json({
    status: "ok",
    service: "kriyaekspor-indonesia",
    schema_version: versionRow?.user_version ?? 3,
    users_seeded: userCount.count,
    audit_chain_valid: chain.valid,
    timestamp: new Date().toISOString(),
  });
}

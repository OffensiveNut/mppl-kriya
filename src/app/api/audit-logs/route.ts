import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { verifyAuditChain } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["perajin", "koperasi"], req, db);
  if (auth.error) return auth.error;

  const url = new URL(req.url);
  const limitParam = Number(url.searchParams.get("limit") ?? "60");
  const limit = Number.isFinite(limitParam)
    ? Math.max(1, Math.min(200, Math.floor(limitParam)))
    : 60;

  let logs: unknown[];
  if (auth.user.role === "koperasi") {
    logs = db
      .prepare(`SELECT * FROM audit_logs ORDER BY created_at DESC, rowid DESC LIMIT ?`)
      .all(limit);
  } else {
    // CRITICAL SECURITY FIX: Perajin ONLY sees own events or denied HPP probes targeting THEIR OWN workshop (or 'all')!
    const workshopId = auth.user.workshop_id ?? "";
    logs = db
      .prepare(
        `SELECT * FROM audit_logs
         WHERE actor_user_id = ?
            OR (target_table = 'hpp_records' AND (target_id = ? OR target_id = 'all'))
         ORDER BY created_at DESC, rowid DESC
         LIMIT ?`
      )
      .all(auth.user.id, workshopId, limit);
  }

  const chainIntegrity = verifyAuditChain(db);

  return NextResponse.json({
    immutable: true,
    chain_integrity: chainIntegrity,
    logs,
  });
}

function methodNotAllowed() {
  return NextResponse.json(
    {
      error: "Tabel audit_logs bersifat append-only dan tidak dapat diubah atau dihapus.",
    },
    { status: 405 }
  );
}

export async function POST() {
  return methodNotAllowed();
}

export async function PUT() {
  return methodNotAllowed();
}

export async function PATCH() {
  return methodNotAllowed();
}

export async function DELETE() {
  return methodNotAllowed();
}

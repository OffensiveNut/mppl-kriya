import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { getSeededDb } from "@/lib/seed";

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["perajin", "koperasi"], req, db);
  if (auth.error) return auth.error;

  const url = new URL(req.url);
  const limitParam = Number(url.searchParams.get("limit") ?? 50);
  const limit = Number.isFinite(limitParam)
    ? Math.max(1, Math.min(200, Math.floor(limitParam)))
    : 50;

  let logs: unknown[];
  if (auth.user.role === "perajin") {
    // Owner sees own audit events plus any HPP access/denied attempts against their workshop or general HPP endpoint
    logs = db
      .prepare(
        `SELECT * FROM audit_logs
         WHERE actor_user_id = ?
            OR target_id = ?
            OR (target_table = 'hpp_records' AND (target_id = 'all' OR outcome = 'DENIED'))
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .all(auth.user.id, auth.user.workshop_id ?? "", limit);
  } else {
    logs = db
      .prepare("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?")
      .all(limit);
  }

  return NextResponse.json(
    {
      logs,
      immutable: true,
    },
    { status: 200 }
  );
}

function methodNotAllowed() {
  return NextResponse.json(
    {
      error:
        "audit_logs bersifat append-only dan tidak dapat diubah atau dihapus.",
    },
    { status: 405 }
  );
}

export const POST = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;

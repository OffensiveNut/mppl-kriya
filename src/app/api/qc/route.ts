import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { getSeededDb } from "@/lib/seed";
import { qcCreateSchema } from "@/lib/validators";

function getMov1Rate(db: ReturnType<typeof getSeededDb>): {
  total: number;
  passed: number;
  first_pass_rate_pct: number;
} {
  const stats = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN first_pass_result = 'PASS' THEN 1 ELSE 0 END) AS passed
       FROM qc_checklists`
    )
    .get() as { total: number; passed: number | null };

  const passed = stats.passed ?? 0;
  const rate =
    stats.total > 0 ? Math.round((passed / stats.total) * 1000) / 10 : 68;
  return {
    total: stats.total,
    passed,
    first_pass_rate_pct: rate,
  };
}

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(
    ["perajin", "eksportir", "pembeli", "koperasi"],
    req,
    db
  );
  if (auth.error) return auth.error;

  const checklists = db
    .prepare(
      `SELECT q.*, o.order_code, o.workshop_name, o.status AS order_status
       FROM qc_checklists q
       JOIN orders o ON o.id = q.order_id
       ORDER BY q.created_at DESC`
    )
    .all();

  return NextResponse.json(
    {
      checklists,
      mov1: getMov1Rate(db),
    },
    { status: 200 }
  );
}

export async function POST(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(
    ["perajin", "eksportir", "pembeli", "koperasi"],
    req,
    db
  );
  if (auth.error) return auth.error;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Format JSON permintaan tidak valid." },
      { status: 400 }
    );
  }

  const parsed = qcCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data checklist QC tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const order = db
    .prepare(
      `SELECT o.id, o.workshop_id, c.moisture_limit_pct
       FROM orders o
       JOIN catalog_items c ON c.id = o.catalog_item_id
       WHERE o.id = ?`
    )
    .get(parsed.data.order_id) as
    | { id: string; workshop_id: string; moisture_limit_pct: number }
    | undefined;

  if (!order) {
    return NextResponse.json(
      { error: "Pesanan PO terkait tidak ditemukan." },
      { status: 404 }
    );
  }

  if (
    auth.user.role === "perajin" &&
    order.workshop_id !== auth.user.workshop_id
  ) {
    return NextResponse.json(
      { error: "Akses ditolak: Anda hanya dapat mengisi QC bengkel sendiri." },
      { status: 403 }
    );
  }

  const passed =
    parsed.data.moisture_content_pct <= order.moisture_limit_pct &&
    parsed.data.dimension_pass &&
    parsed.data.finishing_pass;
  const result = passed ? "PASS" : "FAIL";
  const now = new Date().toISOString();
  const id = `qc_${crypto.randomUUID().slice(0, 8)}`;

  db.prepare(
    `INSERT INTO qc_checklists (
      id, order_id, inspector_user_id, inspector_name, moisture_content_pct,
      dimension_pass, finishing_pass, evidence_photo_ref, first_pass_result,
      notes, client_uuid, version, lww_ts, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(
    id,
    order.id,
    auth.user.id,
    auth.user.name,
    parsed.data.moisture_content_pct,
    parsed.data.dimension_pass ? 1 : 0,
    parsed.data.finishing_pass ? 1 : 0,
    parsed.data.evidence_photo_ref,
    result,
    parsed.data.notes,
    id,
    now,
    now
  );

  const created = db
    .prepare("SELECT * FROM qc_checklists WHERE id = ?")
    .get(id);

  return NextResponse.json(
    {
      qc: created,
      mov1: getMov1Rate(db),
    },
    { status: 201 }
  );
}

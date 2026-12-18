import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { recordAuditLog, withWriteTransaction } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import { qcCreateSchema } from "@/lib/validators";

function computeMov1Stats(db: ReturnType<typeof getSeededDb>) {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN first_pass_result = 'PASS' THEN 1 ELSE 0 END) AS passed
       FROM qc_checklists
       WHERE is_first_pass = 1`
    )
    .get() as { total: number; passed: number | null };

  const total = row.total;
  const passed = row.passed ?? 0;
  const rate = total > 0 ? Math.round((passed / total) * 1000) / 10 : 68;
  return {
    total_inspections: total,
    passed_first_pass: passed,
    first_pass_rate_pct: rate,
    baseline_t0_pct: 68,
    target_m6_pct: 80,
    target_m12_pct: 88,
  };
}

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(
    ["perajin", "eksportir", "koperasi", "verifikator"],
    req,
    db
  );
  if (auth.error) return auth.error;

  const user = auth.user;
  let rows: Array<Record<string, unknown>>;

  // CRITICAL SECURITY FIX: Scope QC checklists strictly to user's orders/workshop!
  if (user.role === "perajin") {
    rows = db
      .prepare(
        `SELECT q.*, o.order_code, o.workshop_name, o.status AS order_status
         FROM qc_checklists q
         JOIN orders o ON o.id = q.order_id
         WHERE o.workshop_id = ?
            OR EXISTS (SELECT 1 FROM po_suborders ps WHERE ps.order_id = o.id AND ps.workshop_id = ?)
         ORDER BY q.created_at DESC`
      )
      .all(user.workshop_id ?? "", user.workshop_id ?? "") as Array<
      Record<string, unknown>
    >;
  } else if (user.role === "eksportir") {
    rows = db
      .prepare(
        `SELECT q.*, o.order_code, o.workshop_name, o.status AS order_status
         FROM qc_checklists q
         JOIN orders o ON o.id = q.order_id
         WHERE o.buyer_user_id = ?
         ORDER BY q.created_at DESC`
      )
      .all(user.id) as Array<Record<string, unknown>>;
  } else {
    rows = db
      .prepare(
        `SELECT q.*, o.order_code, o.workshop_name, o.status AS order_status
         FROM qc_checklists q
         JOIN orders o ON o.id = q.order_id
         ORDER BY q.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;
  }

  const checklists = rows.map((q) => ({
    ...q,
    first_pass_result: String(q.first_pass_result ?? ""),
    evidence_media_url: q.evidence_media_id
      ? `/api/media/${String(q.evidence_media_id)}`
      : null,
  }));

  const scopedTotal = checklists.length;
  const scopedPassed = checklists.filter(
    (c) => c.first_pass_result === "PASS"
  ).length;

  return NextResponse.json({
    checklists,
    scoped_summary: {
      total: scopedTotal,
      passed: scopedPassed,
    },
    mov1: computeMov1Stats(db),
  });
}

export async function POST(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(
    ["perajin", "eksportir", "koperasi"],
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
      {
        error: "Data checklist inspeksi QC tidak valid.",
        issues: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const order = db
    .prepare(
      `SELECT o.id, o.order_code, o.workshop_id, o.buyer_user_id, o.status, c.moisture_limit_pct
       FROM orders o
       JOIN catalog_items c ON c.id = o.catalog_item_id
       WHERE o.id = ? OR o.order_code = ?`
    )
    .get(parsed.data.order_id, parsed.data.order_id) as
    | {
        id: string;
        order_code: string;
        workshop_id: string;
        buyer_user_id: string;
        status: string;
        moisture_limit_pct: number;
      }
    | undefined;

  if (!order) {
    return NextResponse.json(
      { error: "Pesanan terkait QC tidak ditemukan." },
      { status: 404 }
    );
  }

  if (order.status === "RFQ") {
    return NextResponse.json(
      { error: "Cek mutu hanya dapat dicatat untuk pesanan yang sudah dikonfirmasi." },
      { status: 400 }
    );
  }

  // CRITICAL SECURITY FIX: Check workshop ownership for perajin AND buyer ownership for eksportir/pembeli!
  if (
    auth.user.role === "perajin" &&
    order.workshop_id !== auth.user.workshop_id
  ) {
    return NextResponse.json(
      { error: "Anda tidak dapat mengisi cek mutu untuk pesanan bengkel lain." },
      { status: 403 }
    );
  }
  if (
    auth.user.role === "eksportir" &&
    order.buyer_user_id !== auth.user.id
  ) {
    return NextResponse.json(
      { error: "Anda tidak dapat mengisi cek mutu untuk pesanan milik pembeli lain." },
      { status: 403 }
    );
  }

  let evidenceMediaId: string | null = null;
  let evidencePhotoRef = parsed.data.evidence_photo_ref;
  if (parsed.data.evidence_media_id) {
    const media = db
      .prepare("SELECT id, filename, kind FROM media_files WHERE id = ?")
      .get(parsed.data.evidence_media_id) as
      | { id: string; filename: string; kind: string }
      | undefined;
    if (!media || media.kind !== "qc_photo") {
      return NextResponse.json(
        { error: "Berkas foto bukti cek mutu tidak ditemukan." },
        { status: 400 }
      );
    }
    evidenceMediaId = media.id;
    if (!evidencePhotoRef) {
      evidencePhotoRef = media.filename;
    }
  }

  const now = new Date().toISOString();
  const qcId = `qc_${crypto.randomUUID().slice(0, 8)}`;
  const passed =
    parsed.data.moisture_content_pct <= order.moisture_limit_pct &&
    parsed.data.dimension_pass &&
    parsed.data.finishing_pass;
  const firstPassResult = passed ? "PASS" : "FAIL";

  const created = withWriteTransaction(db, () => {
    const prevCount = db
      .prepare("SELECT COUNT(*) AS count FROM qc_checklists WHERE order_id = ?")
      .get(order.id) as { count: number };
    const isFirstPass = prevCount.count === 0 ? 1 : 0;

    db.prepare(
      `INSERT INTO qc_checklists (
        id, order_id, inspector_user_id, inspector_name, moisture_content_pct,
        dimension_pass, finishing_pass, evidence_photo_ref, evidence_media_id,
        first_pass_result, is_first_pass, notes, client_uuid, version, lww_ts, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(
      qcId,
      order.id,
      auth.user.id,
      auth.user.name,
      parsed.data.moisture_content_pct,
      parsed.data.dimension_pass ? 1 : 0,
      parsed.data.finishing_pass ? 1 : 0,
      evidencePhotoRef,
      evidenceMediaId,
      firstPassResult,
      isFirstPass,
      parsed.data.notes,
      qcId,
      now,
      now
    );

    // Rework loop: FAIL flags rework_required and returns order to Produksi; PASS clears rework flag
    if (!passed) {
      const nextStatus =
        order.status === "QC" || order.status === "Siap Kirim"
          ? "Produksi"
          : order.status;
      db.prepare(
        `UPDATE orders
         SET rework_required = 1, rework_notes = ?, status = ?, version = version + 1, lww_ts = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        parsed.data.notes ||
          `Cek mutu gagal (kadar air ${parsed.data.moisture_content_pct}%, batas ${order.moisture_limit_pct}%). Perlu perbaikan.`,
        nextStatus,
        now,
        now,
        order.id
      );
    } else {
      db.prepare(
        `UPDATE orders
         SET rework_required = 0, rework_notes = '', version = version + 1, lww_ts = ?, updated_at = ?
         WHERE id = ?`
      ).run(now, now, order.id);
    }

    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.user.role,
      actionType: "QC_RECORDED",
      targetTable: "qc_checklists",
      targetId: qcId,
      outcome: "ALLOWED",
      detail: `Cek mutu ${order.order_code}: ${firstPassResult} (kadar air ${parsed.data.moisture_content_pct}%, ${isFirstPass ? "inspeksi pertama" : "inspeksi ulang"}).`,
      createdAt: now,
    });

    return db
      .prepare("SELECT * FROM qc_checklists WHERE id = ?")
      .get(qcId) as Record<string, unknown>;
  });

  return NextResponse.json(
    {
      qc: {
        ...created,
        evidence_media_url: evidenceMediaId ? `/api/media/${evidenceMediaId}` : null,
      },
      moisture_limit_pct: order.moisture_limit_pct,
      rework_required: !passed,
      mov1: computeMov1Stats(db),
    },
    { status: 201 }
  );
}

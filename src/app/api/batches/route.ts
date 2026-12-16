import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth, requireRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import {
  BATCH_QUICK_FIELDS,
  batchQuickInputSchema,
  batchStatusPatchSchema,
  extractQuickPayload,
  LEGAL_DISCLAIMER,
} from "@/lib/validators";

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  const batches = db
    .prepare("SELECT * FROM production_batches ORDER BY updated_at DESC")
    .all();

  return NextResponse.json(
    {
      batches,
      legal_disclaimer: LEGAL_DISCLAIMER,
      max_quick_fields: BATCH_QUICK_FIELDS.length,
    },
    { status: 200 }
  );
}

export async function POST(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["perajin", "pemasok", "koperasi"], req, db);
  if (auth.error) return auth.error;

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Format JSON permintaan tidak valid." },
      { status: 400 }
    );
  }

  const extracted = extractQuickPayload(rawBody);
  if (!extracted) {
    return NextResponse.json(
      { error: "Payload harus berupa objek JSON." },
      { status: 400 }
    );
  }

  const parsed = batchQuickInputSchema.safeParse(extracted.quickPayload);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          "Input batch bahan wajib memenuhi <=5 kolom cepat dan skema legalitas bertingkat.",
        issues: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const id = `bch_${crypto.randomUUID().slice(0, 8)}`;
  const clusterPrefix = auth.user.cluster_city.slice(0, 3).toUpperCase();
  const batchCode = `BCH-${clusterPrefix}-${new Date().getUTCFullYear()}-${crypto
    .randomBytes(2)
    .toString("hex")
    .toUpperCase()}`;

  const supplierTier =
    auth.user.role === "pemasok" ? "kecil_transisi" : "menengah_besar";
  const initialStatus =
    parsed.data.doc_photo_name.trim().length > 0
      ? "Dalam Pendampingan"
      : "Perlu Kelengkapan";

  const workshopId = auth.user.workshop_id ?? `ws-${auth.user.id}`;
  const workshopName = auth.user.workshop_name ?? auth.user.name;

  db.prepare(
    `INSERT INTO production_batches (
      id, batch_code, workshop_id, workshop_name, cluster_city, supplier_name,
      supplier_tier, wood_or_material, volume_m3, legality_scheme, legality_status,
      doc_photo_name, stk04_qr_token, legal_disclaimer, client_uuid, version,
      lww_ts, manual_review, created_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 1, ?, 0, ?, ?, ?)`
  ).run(
    id,
    batchCode,
    workshopId,
    workshopName,
    auth.user.cluster_city,
    parsed.data.supplier_name,
    supplierTier,
    parsed.data.wood_or_material,
    parsed.data.volume_m3,
    parsed.data.legality_scheme,
    initialStatus,
    parsed.data.doc_photo_name,
    LEGAL_DISCLAIMER,
    extracted.clientUuid ?? id,
    now,
    auth.user.id,
    now,
    now
  );

  const created = db
    .prepare("SELECT * FROM production_batches WHERE id = ?")
    .get(id);

  return NextResponse.json(
    {
      batch: created,
      legal_disclaimer: LEGAL_DISCLAIMER,
    },
    { status: 201 }
  );
}

export async function PATCH(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["koperasi", "pemasok", "perajin"], req, db);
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

  const parsed = batchStatusPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data pembaruan status batch tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const existing = db
    .prepare("SELECT * FROM production_batches WHERE id = ?")
    .get(parsed.data.id) as
    | {
        id: string;
        batch_code: string;
        created_by: string;
        stk04_qr_token: string | null;
        version: number;
      }
    | undefined;

  if (!existing) {
    return NextResponse.json(
      { error: "Batch produksi tidak ditemukan." },
      { status: 404 }
    );
  }

  // Only koperasi may mark a batch as Terverifikasi or assign STK-04 token
  if (
    parsed.data.legality_status === "Terverifikasi" &&
    auth.user.role !== "koperasi"
  ) {
    return NextResponse.json(
      {
        error:
          "Hanya operator koperasi yang dapat mencatat status Terverifikasi setelah validasi lembaga resmi.",
      },
      { status: 403 }
    );
  }

  const now = new Date().toISOString();
  const nextToken =
    parsed.data.stk04_qr_token ??
    (parsed.data.legality_status === "Terverifikasi"
      ? existing.stk04_qr_token || `STK04-${existing.batch_code}`
      : existing.stk04_qr_token);

  db.prepare(
    `UPDATE production_batches
     SET legality_status = ?,
         stk04_qr_token = ?,
         version = version + 1,
         lww_ts = ?,
         updated_at = ?
     WHERE id = ?`
  ).run(parsed.data.legality_status, nextToken, now, now, existing.id);

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    actionType: "BATCH_STATUS_UPDATED",
    targetTable: "production_batches",
    targetId: existing.id,
    outcome: "ALLOWED",
    detail: `Status batch ${existing.batch_code} diperbarui menjadi ${parsed.data.legality_status}.`,
    createdAt: now,
  });

  const updated = db
    .prepare("SELECT * FROM production_batches WHERE id = ?")
    .get(existing.id);

  return NextResponse.json(
    {
      batch: updated,
      legal_disclaimer: LEGAL_DISCLAIMER,
    },
    { status: 200 }
  );
}

import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { NextResponse } from "next/server";
import {
  requireAuth,
  requireRole,
  signQrPayload,
  toPublicUser,
  type AuthUser,
} from "@/lib/auth";
import { recordAuditLog, withWriteTransaction, type UserRow } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import {
  addDaysIso,
  batchQuickInputSchema,
  capacityQuickInputSchema,
  generateUniqueCode,
  hppCreateSchema,
  LEGAL_DISCLAIMER,
  mediaUploadSchema,
  qcChecklistInputSchema,
  syncPushSchema,
  syncResolveSchema,
} from "@/lib/validators";

interface SyncQueueRow {
  id: string;
  client_uuid: string;
  user_id: string;
  entity_type: "capacity" | "batch" | "order" | "qc" | "hpp";
  entity_id: string | null;
  operation: string;
  base_version: number | null;
  server_version: number | null;
  payload_json: string;
  client_updated_at: string;
  status: "applied" | "conflict_pending" | "resolved_client" | "resolved_server";
  conflict_reason: string;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
}

const ENTITY_TABLE_MAP: Record<SyncQueueRow["entity_type"], string> = {
  capacity: "capacities",
  batch: "production_batches",
  order: "orders",
  qc: "qc_checklists",
  hpp: "hpp_records",
};

function maybeSaveEmbeddedMedia(
  db: DatabaseSync,
  user: AuthUser,
  payload: Record<string, unknown>,
  expectedKind: "batch_doc" | "qc_photo",
  now: string
): { mediaId: string | null; filename: string | null } {
  const rawMedia = payload.media_upload;
  if (!rawMedia || typeof rawMedia !== "object") {
    return { mediaId: null, filename: null };
  }
  const parsed = mediaUploadSchema.safeParse({
    ...(rawMedia as Record<string, unknown>),
    kind: expectedKind,
  });
  if (!parsed.success) {
    return { mediaId: null, filename: null };
  }
  const cleanedBase64 = parsed.data.content_base64.includes(",")
    ? parsed.data.content_base64.split(",")[1] ?? ""
    : parsed.data.content_base64;
  const buf = Buffer.from(cleanedBase64, "base64");
  if (buf.length === 0 || buf.length > 350 * 1024) {
    return { mediaId: null, filename: null };
  }
  const mediaId = `med_${crypto.randomUUID().slice(0, 10)}`;
  db.prepare(
    `INSERT INTO media_files (
      id, owner_user_id, workshop_id, kind, filename, mime_type, size_bytes, sha256, content_base64, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    mediaId,
    user.id,
    user.workshop_id,
    expectedKind,
    parsed.data.filename.slice(0, 140),
    parsed.data.mime_type,
    buf.length,
    crypto.createHash("sha256").update(buf).digest("hex"),
    buf.toString("base64"),
    now
  );
  return { mediaId, filename: parsed.data.filename };
}

function authorizeSyncItem(
  db: DatabaseSync,
  user: AuthUser,
  entityType: SyncQueueRow["entity_type"],
  entityId: string | undefined,
  payload: Record<string, unknown>
): { ok: true } | { ok: false; reason: string } {
  if (entityType === "capacity") {
    if (user.role !== "perajin" && user.role !== "koperasi") {
      return { ok: false, reason: `Peran '${user.role}' tidak diizinkan menyinkronkan jadwal kapasitas.` };
    }
    if (entityId && user.role === "perajin") {
      const existing = db
        .prepare("SELECT workshop_id FROM capacities WHERE id = ?")
        .get(entityId) as { workshop_id: string } | undefined;
      if (existing && existing.workshop_id !== user.workshop_id) {
        return { ok: false, reason: "Tidak diizinkan mengubah jadwal milik bengkel lain." };
      }
    }
    return { ok: true };
  }

  if (entityType === "batch") {
    if (!["perajin", "pemasok", "koperasi"].includes(user.role)) {
      return { ok: false, reason: `Peran '${user.role}' tidak diizinkan menyinkronkan batch bahan.` };
    }
    if (user.role !== "koperasi") {
      if (payload.legality_status === "Terverifikasi" || payload.stk04_qr_token !== undefined) {
        return { ok: false, reason: "Tidak diizinkan menyetel status Terverifikasi atau token STK-04 melalui sinkronisasi." };
      }
    }
    if (entityId && user.role !== "koperasi") {
      const existing = db
        .prepare("SELECT workshop_id, created_by, legality_status FROM production_batches WHERE id = ?")
        .get(entityId) as
        | { workshop_id: string; created_by: string; legality_status: string }
        | undefined;
      if (existing) {
        const isOwner =
          existing.created_by === user.id ||
          (user.role === "perajin" && existing.workshop_id === user.workshop_id);
        if (!isOwner) {
          return { ok: false, reason: "Tidak diizinkan mengubah batch milik pihak lain." };
        }
        if (existing.legality_status === "Terverifikasi") {
          return { ok: false, reason: "Batch yang sudah Terverifikasi tidak dapat diubah." };
        }
      }
    }
    return { ok: true };
  }

  if (entityType === "order") {
    if (!["perajin", "eksportir", "koperasi"].includes(user.role)) {
      return { ok: false, reason: `Peran '${user.role}' tidak diizinkan mengubah pesanan.` };
    }
    if (!entityId) {
      return { ok: false, reason: "Pembaruan pesanan offline memerlukan entity_id pesanan." };
    }
    const order = db
      .prepare("SELECT id, workshop_id, buyer_user_id, status FROM orders WHERE id = ?")
      .get(entityId) as
      | { id: string; workshop_id: string; buyer_user_id: string; status: string }
      | undefined;
    if (!order) {
      return { ok: false, reason: "Pesanan target tidak ditemukan." };
    }
    if (user.role === "perajin" && order.workshop_id !== user.workshop_id) {
      return { ok: false, reason: "Tidak diizinkan mengubah pesanan bengkel lain." };
    }
    if (
      user.role === "eksportir" &&
      order.buyer_user_id !== user.id
    ) {
      return { ok: false, reason: "Tidak diizinkan mengubah pesanan pembeli lain." };
    }
    if (
      order.status === "RFQ" &&
      payload.status === "Dikonfirmasi" &&
      user.role === "eksportir"
    ) {
      return { ok: false, reason: "Pembeli tidak dapat mengonfirmasi pesanan sendiri." };
    }
    return { ok: true };
  }

  if (entityType === "qc") {
    if (!["perajin", "eksportir", "koperasi"].includes(user.role)) {
      return { ok: false, reason: `Peran '${user.role}' tidak diizinkan mencatat cek mutu.` };
    }
    const orderId = String(payload.order_id ?? entityId ?? "");
    const order = db
      .prepare("SELECT id, workshop_id, buyer_user_id, status FROM orders WHERE id = ?")
      .get(orderId) as
      | { id: string; workshop_id: string; buyer_user_id: string; status: string }
      | undefined;
    if (!order) {
      return { ok: false, reason: "Pesanan terkait cek mutu tidak ditemukan." };
    }
    if (order.status === "RFQ") {
      return { ok: false, reason: "Pesanan RFQ belum dikonfirmasi untuk cek mutu." };
    }
    if (user.role === "perajin" && order.workshop_id !== user.workshop_id) {
      return { ok: false, reason: "Tidak diizinkan mencatat cek mutu pesanan bengkel lain." };
    }
    if (
      user.role === "eksportir" &&
      order.buyer_user_id !== user.id
    ) {
      return { ok: false, reason: "Tidak diizinkan mencatat cek mutu pesanan pembeli lain." };
    }
    return { ok: true };
  }

  if (entityType === "hpp") {
    if (user.role !== "perajin") {
      return { ok: false, reason: "Hanya perajin pemilik bengkel yang dapat menyinkronkan HPP privat." };
    }
    return { ok: true };
  }

  return { ok: false, reason: "Jenis entitas sinkronisasi tidak didukung." };
}

function applyPayloadToEntity(
  db: DatabaseSync,
  user: AuthUser,
  entityType: SyncQueueRow["entity_type"],
  entityId: string | undefined,
  payload: Record<string, unknown>,
  clientUuid: string,
  now: string
): { entityId: string } {
  if (entityType === "capacity") {
    const cleanPayload = { ...payload };
    delete cleanPayload.target_workshop_id;
    const parsed = capacityQuickInputSchema.parse(cleanPayload);
    const dryingEnd = addDaysIso(parsed.drying_start_date, parsed.drying_days);

    if (entityId) {
      const existing = db
        .prepare("SELECT id FROM capacities WHERE id = ?")
        .get(entityId) as { id: string } | undefined;
      if (existing) {
        db.prepare(
          `UPDATE capacities
           SET wood_type = ?, weekly_capacity_units = ?, drying_days = ?,
               drying_start_date = ?, drying_end_date = ?, notes = ?,
               version = version + 1, lww_ts = ?, manual_review = 0, updated_at = ?
           WHERE id = ?`
        ).run(
          parsed.wood_type,
          parsed.weekly_capacity_units,
          parsed.drying_days,
          parsed.drying_start_date,
          dryingEnd,
          parsed.notes,
          now,
          now,
          entityId
        );
        return { entityId };
      }
    }

    const newId = `cap_${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(
      `INSERT INTO capacities (
        id, workshop_id, workshop_name, cluster_city, wood_type, weekly_capacity_units,
        drying_days, drying_start_date, drying_end_date, moisture_target_pct, drying_status,
        notes, client_uuid, version, lww_ts, manual_review, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 12.0, 'Sedang Pengeringan', ?, ?, 1, ?, 0, ?, ?, ?)`
    ).run(
      newId,
      user.workshop_id ?? `ws-${user.id}`,
      user.workshop_name ?? user.name,
      user.cluster_city,
      parsed.wood_type,
      parsed.weekly_capacity_units,
      parsed.drying_days,
      parsed.drying_start_date,
      dryingEnd,
      parsed.notes,
      clientUuid,
      now,
      user.id,
      now,
      now
    );
    return { entityId: newId };
  }

  if (entityType === "batch") {
    const embedded = maybeSaveEmbeddedMedia(db, user, payload, "batch_doc", now);
    const targetWorkshopId =
      typeof payload.target_workshop_id === "string"
        ? payload.target_workshop_id.trim()
        : null;
    const cleanPayload = { ...payload };
    delete cleanPayload.media_upload;
    delete cleanPayload.target_workshop_id;
    delete cleanPayload.doc_media_id;
    if (embedded.filename && !cleanPayload.doc_photo_name) {
      cleanPayload.doc_photo_name = embedded.filename;
    }

    const parsed = batchQuickInputSchema.parse(cleanPayload);
    const docMediaId =
      embedded.mediaId ??
      (typeof payload.doc_media_id === "string" ? payload.doc_media_id : null);

    if (entityId) {
      const existing = db
        .prepare("SELECT id, batch_code, legality_status, stk04_qr_token FROM production_batches WHERE id = ?")
        .get(entityId) as
        | { id: string; batch_code: string; legality_status: string; stk04_qr_token: string | null }
        | undefined;
      if (existing) {
        db.prepare(
          `UPDATE production_batches
           SET wood_or_material = ?, supplier_name = ?, volume_m3 = ?,
               legality_scheme = ?, doc_photo_name = ?, doc_media_id = COALESCE(?, doc_media_id),
               version = version + 1, lww_ts = ?, manual_review = 0, updated_at = ?
           WHERE id = ?`
        ).run(
          parsed.wood_or_material,
          parsed.supplier_name,
          parsed.volume_m3,
          parsed.legality_scheme,
          parsed.doc_photo_name,
          docMediaId,
          now,
          now,
          entityId
        );
        return { entityId };
      }
    }

    let workshopId = user.workshop_id ?? "ws-jepara-01";
    let workshopName = user.workshop_name ?? user.name;
    let clusterCity = user.cluster_city;
    if (user.role === "pemasok" || user.role === "koperasi") {
      const targetWs = targetWorkshopId
        ? (db
            .prepare("SELECT id, name, cluster_city FROM workshops WHERE id = ?")
            .get(targetWorkshopId) as
            | { id: string; name: string; cluster_city: string }
            | undefined)
        : (db
            .prepare(
              `SELECT id, name, cluster_city FROM workshops
               ORDER BY CASE WHEN cluster_city = ? THEN 0 ELSE 1 END LIMIT 1`
            )
            .get(user.cluster_city) as
            | { id: string; name: string; cluster_city: string }
            | undefined);
      if (targetWs) {
        workshopId = targetWs.id;
        workshopName = targetWs.name;
        clusterCity = targetWs.cluster_city;
      }
    }

    const newId = `bth_${crypto.randomUUID().slice(0, 8)}`;
    const code = generateUniqueCode(
      db,
      "production_batches",
      "batch_code",
      `BTH-${clusterCity.slice(0, 3).toUpperCase()}-2027`
    );
    const status =
      docMediaId || parsed.doc_photo_name.length > 0
        ? "Dalam Pendampingan"
        : "Perlu Kelengkapan";
    const sig = signQrPayload({
      batchCode: code,
      stk04Token: null,
      legalityStatus: status,
    });

    db.prepare(
      `INSERT INTO production_batches (
        id, batch_code, workshop_id, workshop_name, cluster_city, supplier_name,
        supplier_tier, wood_or_material, volume_m3, legality_scheme, legality_status,
        doc_photo_name, doc_media_id, stk04_qr_token, verified_by_user_id,
        verified_by_org, verified_at, qr_signature, legal_disclaimer,
        client_uuid, version, lww_ts, manual_review, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, '', NULL, ?, ?, ?, 1, ?, 0, ?, ?, ?)`
    ).run(
      newId,
      code,
      workshopId,
      workshopName,
      clusterCity,
      parsed.supplier_name,
      user.role === "pemasok" ? "kecil_transisi" : "menengah_besar",
      parsed.wood_or_material,
      parsed.volume_m3,
      parsed.legality_scheme,
      status,
      parsed.doc_photo_name,
      docMediaId,
      sig,
      LEGAL_DISCLAIMER,
      clientUuid,
      now,
      user.id,
      now,
      now
    );
    return { entityId: newId };
  }

  if (entityType === "order") {
    if (!entityId) {
      throw new Error("entity_id pesanan wajib diisi untuk sinkronisasi pesanan.");
    }
    const existing = db
      .prepare(
        "SELECT id, status, qty, rework_notes, cad_unlocked, completed_at FROM orders WHERE id = ?"
      )
      .get(entityId) as
      | {
          id: string;
          status: string;
          qty: number;
          rework_notes: string;
          cad_unlocked: number;
          completed_at: string | null;
        }
      | undefined;
    if (!existing) {
      throw new Error("Pesanan target sinkronisasi tidak ditemukan.");
    }

    const validStatuses = [
      "RFQ",
      "Dikonfirmasi",
      "Produksi",
      "QC",
      "Siap Kirim",
      "Selesai",
    ];
    const nextStatus =
      typeof payload.status === "string" && validStatuses.includes(payload.status)
        ? payload.status
        : existing.status;
    const nextQty =
      typeof payload.qty === "number" &&
      Number.isInteger(payload.qty) &&
      payload.qty >= 1 &&
      payload.qty <= 10000 &&
      (existing.status === "RFQ" || user.role === "koperasi")
        ? payload.qty
        : existing.qty;
    const nextNotes =
      typeof payload.rework_notes === "string"
        ? payload.rework_notes.slice(0, 300)
        : typeof payload.notes === "string"
          ? payload.notes.slice(0, 300)
          : existing.rework_notes;
    const nextCadUnlocked = nextStatus !== "RFQ" ? 1 : existing.cad_unlocked;
    const nextCompletedAt =
      nextStatus === "Selesai"
        ? existing.completed_at ?? now
        : existing.completed_at;

    db.prepare(
      `UPDATE orders
       SET status = ?, qty = ?, rework_notes = ?, cad_unlocked = ?, completed_at = ?,
           version = version + 1, lww_ts = ?, manual_review = 0, updated_at = ?
       WHERE id = ?`
    ).run(
      nextStatus,
      nextQty,
      nextNotes,
      nextCadUnlocked,
      nextCompletedAt,
      now,
      now,
      entityId
    );
    return { entityId };
  }

  if (entityType === "hpp") {
    const parsed = hppCreateSchema.parse(payload);
    const ownerWorkshopId = user.workshop_id ?? `ws-${user.id}`;
    const totalHpp =
      parsed.material_cost_idr +
      parsed.labor_cost_idr +
      parsed.overhead_cost_idr +
      parsed.rework_cost_idr;
    const netMarginIdr = parsed.selling_price_idr - totalHpp;
    const netMarginPct =
      Math.round((netMarginIdr / parsed.selling_price_idr) * 10000) / 100;
    const id = `hpp_${crypto.randomUUID().slice(0, 8)}`;

    db.prepare(
      `INSERT INTO hpp_records (
        id, workshop_id, owner_user_id, order_id, product_name,
        material_cost_idr, labor_cost_idr, overhead_cost_idr, rework_cost_idr,
        selling_price_idr, total_hpp_idr, net_margin_idr, net_margin_pct, created_at, updated_at
      ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      ownerWorkshopId,
      user.id,
      parsed.product_name,
      parsed.material_cost_idr,
      parsed.labor_cost_idr,
      parsed.overhead_cost_idr,
      parsed.rework_cost_idr,
      parsed.selling_price_idr,
      totalHpp,
      netMarginIdr,
      netMarginPct,
      now,
      now
    );
    return { entityId: id };
  }

  // qc — read REAL moisture_limit_pct from catalog_items, compute is_first_pass & rework loop!
  const embedded = maybeSaveEmbeddedMedia(db, user, payload, "qc_photo", now);
  const cleanQc = { ...payload };
  delete cleanQc.media_upload;
  if (embedded.filename && !cleanQc.evidence_photo_ref) {
    cleanQc.evidence_photo_ref = embedded.filename;
  }
  const qcPayload = qcChecklistInputSchema.parse(cleanQc);
  const orderId = String(payload.order_id ?? entityId ?? "");
  const orderRow = db
    .prepare(
      `SELECT o.id, o.status, c.moisture_limit_pct
       FROM orders o
       JOIN catalog_items c ON c.id = o.catalog_item_id
       WHERE o.id = ?`
    )
    .get(orderId) as
    | { id: string; status: string; moisture_limit_pct: number }
    | undefined;
  if (!orderRow) {
    throw new Error("order_id tidak ditemukan untuk checklist QC offline.");
  }

  const passed =
    qcPayload.moisture_content_pct <= orderRow.moisture_limit_pct &&
    qcPayload.dimension_pass &&
    qcPayload.finishing_pass;
  const prevCount = db
    .prepare("SELECT COUNT(*) AS count FROM qc_checklists WHERE order_id = ?")
    .get(orderRow.id) as { count: number };
  const isFirstPass = prevCount.count === 0 ? 1 : 0;

  const qcId = `qc_${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(
    `INSERT INTO qc_checklists (
      id, order_id, inspector_user_id, inspector_name, moisture_content_pct,
      dimension_pass, finishing_pass, evidence_photo_ref, evidence_media_id,
      first_pass_result, is_first_pass, notes, client_uuid, version, lww_ts, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(
    qcId,
    orderRow.id,
    user.id,
    user.name,
    qcPayload.moisture_content_pct,
    qcPayload.dimension_pass ? 1 : 0,
    qcPayload.finishing_pass ? 1 : 0,
    qcPayload.evidence_photo_ref,
    embedded.mediaId ?? qcPayload.evidence_media_id ?? null,
    passed ? "PASS" : "FAIL",
    isFirstPass,
    qcPayload.notes,
    clientUuid,
    now,
    now
  );

  if (!passed) {
    db.prepare(
      `UPDATE orders
       SET rework_required = 1, rework_notes = ?,
           status = CASE WHEN status IN ('QC', 'Siap Kirim') THEN 'Produksi' ELSE status END,
           version = version + 1, lww_ts = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      qcPayload.notes ||
        `Cek mutu offline gagal (kadar air ${qcPayload.moisture_content_pct}%, batas ${orderRow.moisture_limit_pct}%).`,
      now,
      now,
      orderRow.id
    );
  } else {
    db.prepare(
      `UPDATE orders SET rework_required = 0, rework_notes = '', version = version + 1, lww_ts = ?, updated_at = ? WHERE id = ?`
    ).run(now, now, orderRow.id);
  }

  return { entityId: qcId };
}

function formatSyncItem(db: DatabaseSync, row: SyncQueueRow) {
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(row.payload_json) as Record<string, unknown>;
  } catch {
    payload = {};
  }

  const actor = db
    .prepare("SELECT name, role, workshop_name FROM users WHERE id = ?")
    .get(row.user_id) as
    | { name: string; role: string; workshop_name: string | null }
    | undefined;

  let serverSnapshot: Record<string, unknown> | null = null;
  let entityLabel = row.entity_id ?? row.entity_type;

  if (row.entity_id) {
    if (row.entity_type === "order") {
      const ord = db
        .prepare(
          "SELECT order_code, workshop_name, status, qty, target_delivery_date, rework_notes, version, updated_at FROM orders WHERE id = ?"
        )
        .get(row.entity_id) as Record<string, unknown> | undefined;
      if (ord) {
        serverSnapshot = { ...ord };
        entityLabel = `${String(ord.order_code)} (${String(ord.workshop_name)})`;
      }
    } else if (row.entity_type === "capacity") {
      const cap = db
        .prepare(
          "SELECT wood_type, workshop_name, weekly_capacity_units, drying_days, drying_status, version, updated_at FROM capacities WHERE id = ?"
        )
        .get(row.entity_id) as Record<string, unknown> | undefined;
      if (cap) {
        serverSnapshot = { ...cap };
        entityLabel = `${String(cap.wood_type)} (${String(cap.workshop_name)})`;
      }
    } else if (row.entity_type === "batch") {
      const b = db
        .prepare(
          "SELECT batch_code, wood_or_material, supplier_name, volume_m3, legality_status, version, updated_at FROM production_batches WHERE id = ?"
        )
        .get(row.entity_id) as Record<string, unknown> | undefined;
      if (b) {
        serverSnapshot = { ...b };
        entityLabel = `${String(b.batch_code)} (${String(b.wood_or_material)})`;
      }
    }
  }

  return {
    ...row,
    clientId: row.client_uuid,
    entityType: row.entity_type,
    entityId: row.entity_id,
    actor_name: actor?.name ?? "Pengguna",
    actor_role: actor?.role ?? "",
    entity_label: entityLabel,
    payload,
    server_snapshot: serverSnapshot,
  };
}

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  let rows: SyncQueueRow[];
  if (auth.user.role === "koperasi") {
    rows = db
      .prepare("SELECT * FROM sync_queue ORDER BY created_at DESC")
      .all() as unknown as SyncQueueRow[];
  } else {
    rows = db
      .prepare("SELECT * FROM sync_queue WHERE user_id = ? ORDER BY created_at DESC")
      .all(auth.user.id) as unknown as SyncQueueRow[];
  }

  const items = rows.map((r) => formatSyncItem(db, r));
  const conflicts = items.filter((r) => r.status === "conflict_pending");

  return NextResponse.json({
    items,
    conflicts,
    conflict_count: conflicts.length,
  });
}

export async function POST(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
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

  const parsed = syncPushSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Payload antrean sinkronisasi tidak valid.",
        issues: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const applied: ReturnType<typeof formatSyncItem>[] = [];
  const conflicts: ReturnType<typeof formatSyncItem>[] = [];
  const rejected: Array<{ client_uuid: string; status: number; error: string }> = [];

  for (const item of parsed.data.items) {
    // Scope idempotency check by user_id to prevent cross-user payload snooping!
    const existingQueue = db
      .prepare("SELECT * FROM sync_queue WHERE client_uuid = ?")
      .get(item.client_uuid) as SyncQueueRow | undefined;

    if (existingQueue) {
      if (existingQueue.user_id !== auth.user.id) {
        rejected.push({
          client_uuid: item.client_uuid,
          status: 409,
          error: "client_uuid sudah dipakai sesi pengguna lain.",
        });
        continue;
      }
      if (existingQueue.status === "conflict_pending") {
        conflicts.push(formatSyncItem(db, existingQueue));
      } else {
        applied.push(formatSyncItem(db, existingQueue));
      }
      continue;
    }

    // STRICT RBAC + OWNERSHIP CHECK PER ITEM
    const authz = authorizeSyncItem(
      db,
      auth.user,
      item.entity_type,
      item.entity_id,
      item.payload
    );
    if (!authz.ok) {
      recordAuditLog(db, {
        id: `aud_${crypto.randomUUID().slice(0, 8)}`,
        actorUserId: auth.user.id,
        actorEmail: auth.user.email,
        actorRole: auth.user.role,
        actionType: "SYNC_ACCESS_DENIED",
        targetTable: ENTITY_TABLE_MAP[item.entity_type],
        targetId: item.entity_id ?? item.client_uuid,
        outcome: "DENIED",
        detail: `Sinkronisasi ${item.entity_type} ditolak: ${authz.reason}`,
        createdAt: now,
      });
      rejected.push({
        client_uuid: item.client_uuid,
        status: 403,
        error: authz.reason,
      });
      continue;
    }

    try {
      const outcome = withWriteTransaction(db, () => {
        const table = ENTITY_TABLE_MAP[item.entity_type];
        const serverRow =
          item.entity_id && table !== "qc_checklists" && table !== "hpp_records"
            ? (db
                .prepare(`SELECT id, version, lww_ts FROM ${table} WHERE id = ?`)
                .get(item.entity_id) as
                | { id: string; version: number; lww_ts: string }
                | undefined)
            : undefined;

        const hasVersionConflict =
          serverRow !== undefined &&
          ((item.base_version !== undefined &&
            item.base_version < serverRow.version) ||
            Date.parse(item.client_updated_at) < Date.parse(serverRow.lww_ts));

        const queueId = `syn_${crypto.randomUUID().slice(0, 8)}`;

        if (hasVersionConflict && serverRow) {
          const reason =
            item.base_version !== undefined &&
            item.base_version < serverRow.version
              ? `Catatan dari HP (versi ${item.base_version}) lebih lama dari catatan server (versi ${serverRow.version}). Menunggu tinjauan koperasi.`
              : `Waktu simpan HP lebih lama dari pembaruan terakhir di server. Menunggu tinjauan koperasi.`;

          db.prepare(`UPDATE ${table} SET manual_review = 1 WHERE id = ?`).run(
            serverRow.id
          );

          db.prepare(
            `INSERT INTO sync_queue (
              id, client_uuid, user_id, entity_type, entity_id, operation, base_version,
              server_version, payload_json, client_updated_at, status, conflict_reason,
              resolved_by, resolved_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'conflict_pending', ?, NULL, NULL, ?)`
          ).run(
            queueId,
            item.client_uuid,
            auth.user.id,
            item.entity_type,
            serverRow.id,
            item.operation,
            item.base_version ?? null,
            serverRow.version,
            JSON.stringify(item.payload),
            item.client_updated_at,
            reason,
            now
          );

          const conflictRow = db
            .prepare("SELECT * FROM sync_queue WHERE id = ?")
            .get(queueId) as unknown as SyncQueueRow;
          return { kind: "conflict" as const, row: conflictRow };
        }

        const result = applyPayloadToEntity(
          db,
          auth.user,
          item.entity_type,
          item.entity_id,
          item.payload,
          item.client_uuid,
          now
        );

        db.prepare(
          `INSERT INTO sync_queue (
            id, client_uuid, user_id, entity_type, entity_id, operation, base_version,
            server_version, payload_json, client_updated_at, status, conflict_reason,
            resolved_by, resolved_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'applied', '', NULL, NULL, ?)`
        ).run(
          queueId,
          item.client_uuid,
          auth.user.id,
          item.entity_type,
          result.entityId,
          item.operation,
          item.base_version ?? null,
          serverRow ? serverRow.version + 1 : 1,
          JSON.stringify(item.payload),
          item.client_updated_at,
          now
        );

        const appliedRow = db
          .prepare("SELECT * FROM sync_queue WHERE id = ?")
          .get(queueId) as unknown as SyncQueueRow;
        return { kind: "applied" as const, row: appliedRow };
      });

      if (outcome.kind === "conflict") {
        conflicts.push(formatSyncItem(db, outcome.row));
      } else {
        applied.push(formatSyncItem(db, outcome.row));
      }
    } catch (err) {
      rejected.push({
        client_uuid: item.client_uuid,
        status: 400,
        error: err instanceof Error ? err.message : "Payload sinkronisasi tidak valid.",
      });
    }
  }

  // If every single item was rejected with 403, surface 403 clearly
  if (
    applied.length === 0 &&
    conflicts.length === 0 &&
    rejected.length > 0 &&
    rejected.every((r) => r.status === 403)
  ) {
    return NextResponse.json(
      {
        error: rejected[0].error,
        applied: [],
        conflicts: [],
        rejected,
      },
      { status: 403 }
    );
  }

  return NextResponse.json(
    {
      applied,
      conflicts,
      rejected,
      appliedCount: applied.length,
      conflictCount: conflicts.length,
      rejectedCount: rejected.length,
      summary: {
        applied_count: applied.length,
        conflict_count: conflicts.length,
        rejected_count: rejected.length,
      },
    },
    { status: 200 }
  );
}

export async function PATCH(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["koperasi"], req, db);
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

  const parsed = syncResolveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Parameter resolusi konflik tidak valid." },
      { status: 400 }
    );
  }

  const conflict = db
    .prepare("SELECT * FROM sync_queue WHERE id = ?")
    .get(parsed.data.id) as SyncQueueRow | undefined;

  if (!conflict) {
    return NextResponse.json(
      { error: "Antrean konflik tidak ditemukan." },
      { status: 404 }
    );
  }

  if (conflict.status !== "conflict_pending") {
    return NextResponse.json(
      { error: "Konflik ini sudah diselesaikan sebelumnya." },
      { status: 409 }
    );
  }

  // Attribute resolved_client changes to the original artisan/submitter (not koperasi)
  const originalUserRow = db
    .prepare("SELECT * FROM users WHERE id = ?")
    .get(conflict.user_id) as UserRow | undefined;
  const effectiveAuthor = originalUserRow
    ? toPublicUser(originalUserRow)
    : auth.user;

  const now = new Date().toISOString();

  try {
    withWriteTransaction(db, () => {
      if (parsed.data.resolution === "resolved_client") {
        let payload: Record<string, unknown>;
        try {
          payload = JSON.parse(conflict.payload_json) as Record<string, unknown>;
        } catch {
          throw new Error("Payload konflik rusak dan tidak dapat diterapkan.");
        }
        applyPayloadToEntity(
          db,
          effectiveAuthor,
          conflict.entity_type,
          conflict.entity_id ?? undefined,
          payload,
          conflict.client_uuid,
          now
        );
      } else if (conflict.entity_id) {
        const table = ENTITY_TABLE_MAP[conflict.entity_type];
        if (table !== "qc_checklists" && table !== "hpp_records") {
          db.prepare(`UPDATE ${table} SET manual_review = 0 WHERE id = ?`).run(
            conflict.entity_id
          );
        }
      }

      db.prepare(
        `UPDATE sync_queue
         SET status = ?, resolved_by = ?, resolved_at = ?
         WHERE id = ?`
      ).run(parsed.data.resolution, auth.user.id, now, conflict.id);

      recordAuditLog(db, {
        id: `aud_${crypto.randomUUID().slice(0, 8)}`,
        actorUserId: auth.user.id,
        actorEmail: auth.user.email,
        actorRole: auth.user.role,
        actionType: "SYNC_CONFLICT_RESOLVED",
        targetTable: "sync_queue",
        targetId: conflict.id,
        outcome: "ALLOWED",
        detail: `Koperasi menyelesaikan konflik ${conflict.entity_type} (${conflict.entity_id ?? "-"}) dengan pilihan '${parsed.data.resolution}'.`,
        createdAt: now,
      });
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Gagal menerapkan data pilihan konflik.",
      },
      { status: 400 }
    );
  }

  const updated = db
    .prepare("SELECT * FROM sync_queue WHERE id = ?")
    .get(conflict.id) as unknown as SyncQueueRow;

  return NextResponse.json({ item: formatSyncItem(db, updated) }, { status: 200 });
}

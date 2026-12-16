import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { NextResponse } from "next/server";
import { type AuthUser, requireAuth, requireRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import {
  addDaysIso,
  batchQuickInputSchema,
  capacityQuickInputSchema,
  LEGAL_DISCLAIMER,
  qcCreateSchema,
  syncPushSchema,
  syncResolveSchema,
} from "@/lib/validators";

interface SyncQueueRow {
  id: string;
  client_uuid: string;
  user_id: string;
  entity_type: "capacity" | "batch" | "order" | "qc";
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
};

function applyPayloadToEntity(
  db: DatabaseSync,
  user: AuthUser,
  entityType: SyncQueueRow["entity_type"],
  entityId: string | undefined,
  payload: Record<string, unknown>,
  clientUuid: string,
  clientUpdatedAt: string
): { entityId: string; version: number } {
  const now = new Date().toISOString();
  const workshopId = user.workshop_id ?? `ws-${user.id}`;
  const workshopName = user.workshop_name ?? user.name;

  if (entityType === "capacity") {
    const parsed = capacityQuickInputSchema.parse(payload);
    const dryingEnd = addDaysIso(parsed.drying_start_date, parsed.drying_days);

    if (entityId) {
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
        clientUpdatedAt,
        now,
        entityId
      );
      const row = db
        .prepare("SELECT version FROM capacities WHERE id = ?")
        .get(entityId) as { version: number };
      return { entityId, version: row.version };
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
      workshopId,
      workshopName,
      user.cluster_city,
      parsed.wood_type,
      parsed.weekly_capacity_units,
      parsed.drying_days,
      parsed.drying_start_date,
      dryingEnd,
      parsed.notes,
      clientUuid,
      clientUpdatedAt,
      user.id,
      now,
      now
    );
    return { entityId: newId, version: 1 };
  }

  if (entityType === "batch") {
    const parsed = batchQuickInputSchema.parse(payload);
    if (entityId) {
      db.prepare(
        `UPDATE production_batches
         SET wood_or_material = ?, supplier_name = ?, volume_m3 = ?,
             legality_scheme = ?, doc_photo_name = ?,
             version = version + 1, lww_ts = ?, manual_review = 0, updated_at = ?
         WHERE id = ?`
      ).run(
        parsed.wood_or_material,
        parsed.supplier_name,
        parsed.volume_m3,
        parsed.legality_scheme,
        parsed.doc_photo_name,
        clientUpdatedAt,
        now,
        entityId
      );
      const row = db
        .prepare("SELECT version FROM production_batches WHERE id = ?")
        .get(entityId) as { version: number };
      return { entityId, version: row.version };
    }

    const newId = `bch_${crypto.randomUUID().slice(0, 8)}`;
    const prefix = user.cluster_city.slice(0, 3).toUpperCase();
    const batchCode = `BCH-${prefix}-${new Date().getUTCFullYear()}-${crypto
      .randomBytes(2)
      .toString("hex")
      .toUpperCase()}`;
    const initialStatus = parsed.doc_photo_name
      ? "Dalam Pendampingan"
      : "Perlu Kelengkapan";

    db.prepare(
      `INSERT INTO production_batches (
        id, batch_code, workshop_id, workshop_name, cluster_city, supplier_name,
        supplier_tier, wood_or_material, volume_m3, legality_scheme, legality_status,
        doc_photo_name, stk04_qr_token, legal_disclaimer, client_uuid, version,
        lww_ts, manual_review, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 1, ?, 0, ?, ?, ?)`
    ).run(
      newId,
      batchCode,
      workshopId,
      workshopName,
      user.cluster_city,
      parsed.supplier_name,
      user.role === "pemasok" ? "kecil_transisi" : "menengah_besar",
      parsed.wood_or_material,
      parsed.volume_m3,
      parsed.legality_scheme,
      initialStatus,
      parsed.doc_photo_name,
      LEGAL_DISCLAIMER,
      clientUuid,
      clientUpdatedAt,
      user.id,
      now,
      now
    );
    return { entityId: newId, version: 1 };
  }

  if (entityType === "order") {
    if (!entityId) {
      throw new Error("Pembaruan luring pesanan wajib menyertakan entity_id.");
    }
    const status =
      typeof payload.status === "string" ? payload.status : undefined;
    const qty =
      typeof payload.qty === "number" && Number.isInteger(payload.qty) && payload.qty > 0
        ? payload.qty
        : undefined;
    const existing = db
      .prepare("SELECT status, qty FROM orders WHERE id = ?")
      .get(entityId) as { status: string; qty: number } | undefined;
    if (!existing) {
      throw new Error("Pesanan PO tidak ditemukan.");
    }
    db.prepare(
      `UPDATE orders
       SET status = ?, qty = ?, version = version + 1, lww_ts = ?, manual_review = 0, updated_at = ?
       WHERE id = ?`
    ).run(
      status ?? existing.status,
      qty ?? existing.qty,
      clientUpdatedAt,
      now,
      entityId
    );
    const row = db
      .prepare("SELECT version FROM orders WHERE id = ?")
      .get(entityId) as { version: number };
    return { entityId, version: row.version };
  }

  // qc
  const parsedQc = qcCreateSchema.parse(payload);
  const newQcId = `qc_${crypto.randomUUID().slice(0, 8)}`;
  const passed =
    parsedQc.moisture_content_pct <= 12 &&
    parsedQc.dimension_pass &&
    parsedQc.finishing_pass;
  db.prepare(
    `INSERT INTO qc_checklists (
      id, order_id, inspector_user_id, inspector_name, moisture_content_pct,
      dimension_pass, finishing_pass, evidence_photo_ref, first_pass_result,
      notes, client_uuid, version, lww_ts, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(
    newQcId,
    parsedQc.order_id,
    user.id,
    user.name,
    parsedQc.moisture_content_pct,
    parsedQc.dimension_pass ? 1 : 0,
    parsedQc.finishing_pass ? 1 : 0,
    parsedQc.evidence_photo_ref,
    passed ? "PASS" : "FAIL",
    parsedQc.notes,
    clientUuid,
    clientUpdatedAt,
    now
  );
  return { entityId: newQcId, version: 1 };
}

function formatSyncRow(row: SyncQueueRow) {
  let parsedPayload: Record<string, unknown> = {};
  try {
    parsedPayload = JSON.parse(row.payload_json) as Record<string, unknown>;
  } catch {
    parsedPayload = {};
  }
  return {
    ...row,
    clientId: row.client_uuid,
    client_id: row.client_uuid,
    entityType: row.entity_type,
    entityId: row.entity_id,
    baseVersion: row.base_version,
    serverVersion: row.server_version,
    clientUpdatedAt: row.client_updated_at,
    reason: row.conflict_reason,
    payload: parsedPayload,
    clientPayload: parsedPayload,
  };
}

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  const isKoperasi = auth.user.role === "koperasi";
  const rows = (
    isKoperasi
      ? db.prepare("SELECT * FROM sync_queue ORDER BY created_at DESC").all()
      : db
          .prepare(
            "SELECT * FROM sync_queue WHERE user_id = ? ORDER BY created_at DESC"
          )
          .all(auth.user.id)
  ) as unknown as SyncQueueRow[];

  const queue = rows.map(formatSyncRow);
  const conflicts = queue.filter((q) => q.status === "conflict_pending");

  return NextResponse.json(
    {
      queue,
      conflicts,
    },
    { status: 200 }
  );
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
      { error: "Payload antrean sinkronisasi tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const applied: SyncQueueRow[] = [];
  const conflicts: SyncQueueRow[] = [];

  for (const item of parsed.data.items) {
    const existingQueue = db
      .prepare("SELECT * FROM sync_queue WHERE client_uuid = ?")
      .get(item.client_uuid) as SyncQueueRow | undefined;

    if (existingQueue) {
      if (existingQueue.status === "conflict_pending") {
        conflicts.push(existingQueue);
      } else {
        applied.push(existingQueue);
      }
      continue;
    }

    const table = ENTITY_TABLE_MAP[item.entity_type];
    const serverRow = item.entity_id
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
        item.client_updated_at < serverRow.lww_ts);

    const queueId = `syn_${crypto.randomUUID().slice(0, 8)}`;

    if (hasVersionConflict && serverRow) {
      const reason =
        item.base_version !== undefined && item.base_version < serverRow.version
          ? `Versi klien (v${item.base_version}) tertinggal dari versi server (v${serverRow.version}). Menunggu tinjauan koperasi.`
          : `Stempel waktu klien (${item.client_updated_at}) lebih lama dari server (${serverRow.lww_ts}). Menunggu tinjauan koperasi.`;

      if (table !== "qc_checklists") {
        db.prepare(`UPDATE ${table} SET manual_review = 1 WHERE id = ?`).run(
          serverRow.id
        );
      }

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

      const saved = db
        .prepare("SELECT * FROM sync_queue WHERE id = ?")
        .get(queueId) as unknown as SyncQueueRow;
      conflicts.push(saved);
      continue;
    }

    try {
      const appliedResult = applyPayloadToEntity(
        db,
        auth.user,
        item.entity_type,
        serverRow?.id,
        item.payload,
        item.client_uuid,
        item.client_updated_at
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
        appliedResult.entityId,
        item.operation,
        item.base_version ?? null,
        appliedResult.version,
        JSON.stringify(item.payload),
        item.client_updated_at,
        now
      );

      const saved = db
        .prepare("SELECT * FROM sync_queue WHERE id = ?")
        .get(queueId) as unknown as SyncQueueRow;
      applied.push(saved);
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Gagal menerapkan item sinkronisasi.",
          client_uuid: item.client_uuid,
        },
        { status: 400 }
      );
    }
  }

  return NextResponse.json(
    {
      applied: applied.map(formatSyncRow),
      conflicts: conflicts.map(formatSyncRow),
      appliedCount: applied.length,
      conflictCount: conflicts.length,
      summary: {
        applied_count: applied.length,
        conflict_count: conflicts.length,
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
      { error: "Parameter resolusi konflik tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const conflict = db
    .prepare("SELECT * FROM sync_queue WHERE id = ?")
    .get(parsed.data.id) as SyncQueueRow | undefined;

  if (!conflict) {
    return NextResponse.json(
      { error: "Item konflik sinkronisasi tidak ditemukan." },
      { status: 404 }
    );
  }

  if (conflict.status !== "conflict_pending") {
    return NextResponse.json(
      { error: "Item konflik ini sudah diselesaikan sebelumnya." },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const table = ENTITY_TABLE_MAP[conflict.entity_type];

  db.exec("BEGIN");
  try {
    if (parsed.data.resolution === "resolved_client") {
      const payload = JSON.parse(conflict.payload_json) as Record<
        string,
        unknown
      >;
      applyPayloadToEntity(
        db,
        auth.user,
        conflict.entity_type,
        conflict.entity_id ?? undefined,
        payload,
        conflict.client_uuid,
        conflict.client_updated_at
      );
    } else if (conflict.entity_id && table !== "qc_checklists") {
      db.prepare(`UPDATE ${table} SET manual_review = 0 WHERE id = ?`).run(
        conflict.entity_id
      );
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
      detail: `Konflik sinkronisasi ${conflict.client_uuid} diselesaikan dengan pilihan ${parsed.data.resolution}.`,
      createdAt: now,
    });

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  const updated = db
    .prepare("SELECT * FROM sync_queue WHERE id = ?")
    .get(conflict.id) as unknown as SyncQueueRow;

  return NextResponse.json({ item: formatSyncRow(updated) }, { status: 200 });
}

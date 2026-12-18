import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth, requireRole } from "@/lib/auth";
import { recordAuditLog, withWriteTransaction } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import {
  addDaysIso,
  CAPACITY_QUICK_FIELDS,
  capacityPatchSchema,
  capacityQuickInputSchema,
  extractQuickPayload,
} from "@/lib/validators";

interface CapacityRow {
  id: string;
  workshop_id: string;
  workshop_name: string;
  cluster_city: string;
  wood_type: string;
  weekly_capacity_units: number;
  drying_days: number;
  drying_start_date: string;
  drying_end_date: string;
  moisture_target_pct: number;
  drying_status: "Siap Produksi" | "Sedang Pengeringan" | "Penuh";
  notes: string;
  client_uuid: string | null;
  version: number;
  lww_ts: string;
  manual_review: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  const url = new URL(req.url);
  const cluster = url.searchParams.get("cluster");
  const mineOnly = url.searchParams.get("mine") === "1";

  let rows: CapacityRow[];
  if (cluster) {
    rows = db
      .prepare(
        `SELECT * FROM capacities WHERE cluster_city = ? ORDER BY updated_at DESC, id DESC`
      )
      .all(cluster) as unknown as CapacityRow[];
  } else {
    rows = db
      .prepare(`SELECT * FROM capacities ORDER BY updated_at DESC, id DESC`)
      .all() as unknown as CapacityRow[];
  }

  const user = auth.user;
  const fullVisibility = user.role === "koperasi";

  const scopedRows = rows
    .filter((row) =>
      mineOnly && user.role === "perajin"
        ? row.workshop_id === user.workshop_id
        : true
    )
    .map((row) => {
      const isOwn = user.role === "perajin" && row.workshop_id === user.workshop_id;
      return {
        ...row,
        // Redact internal workshop notes for other workshops & external roles
        notes: fullVisibility || isOwn ? row.notes : "",
        can_edit: user.role === "koperasi" || isOwn,
      };
    });

  const clusterAggregates = db
    .prepare(
      `SELECT cluster_city,
              COUNT(DISTINCT workshop_id) AS workshop_count,
              SUM(weekly_capacity_units) AS total_weekly_units,
              ROUND(AVG(drying_days), 1) AS avg_drying_days,
              SUM(CASE WHEN drying_status = 'Siap Produksi' THEN weekly_capacity_units ELSE 0 END) AS ready_units
       FROM capacities
       GROUP BY cluster_city
       ORDER BY cluster_city ASC`
    )
    .all();

  const workshops = db
    .prepare(
      `SELECT id, name, cluster_city, craft_specialty FROM workshops ORDER BY cluster_city, name`
    )
    .all();

  return NextResponse.json({
    capacities: scopedRows,
    cluster_aggregates: clusterAggregates,
    workshops,
    max_quick_fields: CAPACITY_QUICK_FIELDS.length,
    quick_fields: CAPACITY_QUICK_FIELDS,
  });
}

export async function POST(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["perajin", "koperasi"], req, db);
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

  const extracted = extractQuickPayload(body);
  if (!extracted) {
    return NextResponse.json(
      { error: "Payload harus berupa objek JSON." },
      { status: 400 }
    );
  }

  const parsed = capacityQuickInputSchema.safeParse(extracted.quickPayload);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          "Input kapasitas harus mengikuti batas <=5 kolom cepat dan durasi pengeringan 14-21 hari.",
        issues: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  if (extracted.clientUuid) {
    const existing = db
      .prepare("SELECT * FROM capacities WHERE client_uuid = ?")
      .get(extracted.clientUuid) as CapacityRow | undefined;
    if (existing) {
      return NextResponse.json(
        { capacity: existing, deduplicated: true },
        { status: 200 }
      );
    }
  }

  let workshopId = auth.user.workshop_id ?? `ws-${auth.user.id}`;
  let workshopName = auth.user.workshop_name ?? auth.user.name;
  let clusterCity = auth.user.cluster_city;

  if (auth.user.role === "koperasi" && extracted.targetWorkshopId) {
    const targetWs = db
      .prepare("SELECT id, name, cluster_city FROM workshops WHERE id = ?")
      .get(extracted.targetWorkshopId) as
      | { id: string; name: string; cluster_city: string }
      | undefined;
    if (targetWs) {
      workshopId = targetWs.id;
      workshopName = targetWs.name;
      clusterCity = targetWs.cluster_city;
    }
  }

  const now = new Date().toISOString();
  const id = `cap_${crypto.randomUUID().slice(0, 8)}`;
  const dryingEnd = addDaysIso(
    parsed.data.drying_start_date,
    parsed.data.drying_days
  );

  db.prepare(
    `INSERT INTO capacities (
      id, workshop_id, workshop_name, cluster_city, wood_type, weekly_capacity_units,
      drying_days, drying_start_date, drying_end_date, moisture_target_pct, drying_status,
      notes, client_uuid, version, lww_ts, manual_review, created_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 12.0, 'Sedang Pengeringan', ?, ?, 1, ?, 0, ?, ?, ?)`
  ).run(
    id,
    workshopId,
    workshopName,
    clusterCity,
    parsed.data.wood_type,
    parsed.data.weekly_capacity_units,
    parsed.data.drying_days,
    parsed.data.drying_start_date,
    dryingEnd,
    parsed.data.notes,
    extracted.clientUuid ?? id,
    now,
    auth.user.id,
    now,
    now
  );

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    actionType: "CAPACITY_CREATED",
    targetTable: "capacities",
    targetId: id,
    outcome: "ALLOWED",
    detail: `Catat jadwal kayu ${parsed.data.wood_type} (${parsed.data.weekly_capacity_units} unit/minggu, ${parsed.data.drying_days} hari).`,
    createdAt: now,
  });

  const created = db
    .prepare("SELECT * FROM capacities WHERE id = ?")
    .get(id) as unknown as CapacityRow;

  return NextResponse.json({ capacity: created }, { status: 201 });
}

export async function PATCH(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["perajin", "koperasi"], req, db);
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

  const parsed = capacityPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data pembaruan jadwal tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();

  const txResult = withWriteTransaction(db, () => {
    const existing = db
      .prepare("SELECT * FROM capacities WHERE id = ?")
      .get(parsed.data.id) as CapacityRow | undefined;

    if (!existing) {
      return { error: "Jadwal kapasitas tidak ditemukan.", status: 404 as const };
    }

    if (
      auth.user.role === "perajin" &&
      existing.workshop_id !== auth.user.workshop_id
    ) {
      return {
        error: "Anda hanya dapat mengubah jadwal milik bengkel sendiri.",
        status: 403 as const,
      };
    }

    if (
      parsed.data.expected_version !== undefined &&
      parsed.data.expected_version !== existing.version
    ) {
      return {
        error: "Jadwal telah diperbarui perangkat lain. Muat ulang data terbaru.",
        status: 409 as const,
        current_version: existing.version,
      };
    }

    const nextWood = parsed.data.wood_type ?? existing.wood_type;
    const nextUnits =
      parsed.data.weekly_capacity_units ?? existing.weekly_capacity_units;
    const nextDays = parsed.data.drying_days ?? existing.drying_days;
    const nextStart = parsed.data.drying_start_date ?? existing.drying_start_date;
    const nextEnd = addDaysIso(nextStart, nextDays);
    const nextStatus = parsed.data.drying_status ?? existing.drying_status;
    const nextNotes = parsed.data.notes ?? existing.notes;

    const res = db
      .prepare(
        `UPDATE capacities
         SET wood_type = ?, weekly_capacity_units = ?, drying_days = ?,
             drying_start_date = ?, drying_end_date = ?, drying_status = ?,
             notes = ?, version = version + 1, lww_ts = ?, updated_at = ?
         WHERE id = ? AND version = ?`
      )
      .run(
        nextWood,
        nextUnits,
        nextDays,
        nextStart,
        nextEnd,
        nextStatus,
        nextNotes,
        now,
        now,
        existing.id,
        existing.version
      );

    if (res.changes === 0) {
      return {
        error: "Terjadi pembaruan bersamaan. Muat ulang jadwal terbaru.",
        status: 409 as const,
        current_version: existing.version,
      };
    }

    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.user.role,
      actionType: "CAPACITY_UPDATED",
      targetTable: "capacities",
      targetId: existing.id,
      outcome: "ALLOWED",
      detail: `Perbarui jadwal ${nextWood} (${nextStatus}, ${nextUnits} unit/minggu).`,
      createdAt: now,
    });

    const updated = db
      .prepare("SELECT * FROM capacities WHERE id = ?")
      .get(existing.id) as unknown as CapacityRow;
    return { status: 200 as const, capacity: updated };
  });

  if (txResult.status !== 200) {
    return NextResponse.json(
      {
        error: txResult.error,
        current_version:
          "current_version" in txResult ? txResult.current_version : undefined,
      },
      { status: txResult.status }
    );
  }

  return NextResponse.json({ capacity: txResult.capacity }, { status: 200 });
}

export async function DELETE(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["perajin", "koperasi"], req, db);
  if (auth.error) return auth.error;

  const url = new URL(req.url);
  const id = url.searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ error: "Parameter id wajib diisi." }, { status: 400 });
  }

  const existing = db
    .prepare("SELECT * FROM capacities WHERE id = ?")
    .get(id) as CapacityRow | undefined;

  if (!existing) {
    return NextResponse.json(
      { error: "Jadwal kapasitas tidak ditemukan." },
      { status: 404 }
    );
  }

  if (
    auth.user.role === "perajin" &&
    existing.workshop_id !== auth.user.workshop_id
  ) {
    return NextResponse.json(
      { error: "Anda tidak dapat menghapus jadwal milik bengkel lain." },
      { status: 403 }
    );
  }

  db.prepare("DELETE FROM capacities WHERE id = ?").run(existing.id);

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    actionType: "CAPACITY_DELETED",
    targetTable: "capacities",
    targetId: existing.id,
    outcome: "ALLOWED",
    detail: `Hapus jadwal kayu ${existing.wood_type} (${existing.workshop_name}).`,
  });

  return NextResponse.json({ ok: true, id: existing.id }, { status: 200 });
}

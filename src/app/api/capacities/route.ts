import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth, requireRole } from "@/lib/auth";
import { getSeededDb } from "@/lib/seed";
import {
  addDaysIso,
  capacityQuickInputSchema,
  CAPACITY_QUICK_FIELDS,
  extractQuickPayload,
} from "@/lib/validators";

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  const capacities = db
    .prepare("SELECT * FROM capacities ORDER BY updated_at DESC")
    .all();

  const clusterAggregates = db
    .prepare(
      `SELECT cluster_city,
              COUNT(DISTINCT workshop_id) AS workshop_count,
              SUM(weekly_capacity_units) AS total_weekly_units,
              ROUND(AVG(drying_days), 1) AS avg_drying_days
       FROM capacities
       GROUP BY cluster_city
       ORDER BY cluster_city`
    )
    .all();

  return NextResponse.json(
    {
      capacities,
      cluster_aggregates: clusterAggregates,
      max_quick_fields: CAPACITY_QUICK_FIELDS.length,
    },
    { status: 200 }
  );
}

export async function POST(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["perajin", "koperasi"], req, db);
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

  const parsed = capacityQuickInputSchema.safeParse(extracted.quickPayload);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          "Input kapasitas harus memenuhi batas <=5 kolom cepat dan jadwal pengeringan 14-21 hari.",
        issues: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const id = `cap_${crypto.randomUUID().slice(0, 8)}`;
  const dryingEnd = addDaysIso(
    parsed.data.drying_start_date,
    parsed.data.drying_days
  );
  const workshopId = auth.user.workshop_id ?? `ws-${auth.user.id}`;
  const workshopName = auth.user.workshop_name ?? auth.user.name;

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
    auth.user.cluster_city,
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

  const created = db
    .prepare("SELECT * FROM capacities WHERE id = ?")
    .get(id);

  return NextResponse.json({ capacity: created }, { status: 201 });
}

import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import { hppCreateSchema } from "@/lib/validators";

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  const user = auth.user;
  const now = new Date().toISOString();
  const url = new URL(req.url);
  const requestedWorkshopId = url.searchParams.get("workshop_id");

  if (user.role !== "perajin") {
    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      actionType: "HPP_ACCESS_DENIED",
      targetTable: "hpp_records",
      targetId: requestedWorkshopId ?? "all",
      outcome: "DENIED",
      detail: `Peran ${user.role} ditolak membaca data HPP privat bengkel.`,
      createdAt: now,
    });
    return NextResponse.json(
      {
        error:
          "Akses HPP ditolak. Rincian bahan baku dan upah bersifat privat milik bengkel.",
        raw_hpp_exposed: false,
      },
      { status: 403 }
    );
  }

  if (requestedWorkshopId && requestedWorkshopId !== user.workshop_id) {
    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      actionType: "HPP_CROSS_WORKSHOP_DENIED",
      targetTable: "hpp_records",
      targetId: requestedWorkshopId,
      outcome: "DENIED",
      detail: `Bengkel ${user.workshop_id} ditolak mengakses HPP milik ${requestedWorkshopId}.`,
      createdAt: now,
    });
    return NextResponse.json(
      {
        error: "Akses ditolak: Anda hanya boleh membaca catatan HPP bengkel sendiri.",
        raw_hpp_exposed: false,
      },
      { status: 403 }
    );
  }

  const workshopId = user.workshop_id ?? "";
  const records = db
    .prepare(
      `SELECT * FROM hpp_records
       WHERE workshop_id = ? AND owner_user_id = ?
       ORDER BY created_at DESC`
    )
    .all(workshopId, user.id);

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: user.id,
    actorEmail: user.email,
    actorRole: user.role,
    actionType: "HPP_READ_OWNER",
    targetTable: "hpp_records",
    targetId: workshopId,
    outcome: "ALLOWED",
    detail: `Pemilik bengkel ${workshopId} membaca ${records.length} catatan HPP privat.`,
    createdAt: now,
  });

  return NextResponse.json(
    {
      workshop_id: workshopId,
      records,
      raw_hpp_isolated: true,
    },
    { status: 200 }
  );
}

export async function POST(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  const user = auth.user;
  const now = new Date().toISOString();

  if (user.role !== "perajin") {
    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      actionType: "HPP_WRITE_DENIED",
      targetTable: "hpp_records",
      targetId: "new",
      outcome: "DENIED",
      detail: `Peran ${user.role} ditolak membuat catatan HPP privat.`,
      createdAt: now,
    });
    return NextResponse.json(
      {
        error: "Hanya pemilik bengkel (perajin) yang dapat mencatat kalkulasi HPP privat.",
      },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Format JSON permintaan tidak valid." },
      { status: 400 }
    );
  }

  const parsed = hppCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data kalkulator HPP tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const totalHpp =
    parsed.data.material_cost_idr +
    parsed.data.labor_cost_idr +
    parsed.data.overhead_cost_idr +
    parsed.data.rework_cost_idr;
  const netMarginIdr = parsed.data.selling_price_idr - totalHpp;
  const netMarginPct =
    Math.round((netMarginIdr / parsed.data.selling_price_idr) * 10000) / 100;

  const id = `hpp_${crypto.randomUUID().slice(0, 8)}`;
  const workshopId = user.workshop_id ?? `ws-${user.id}`;

  db.prepare(
    `INSERT INTO hpp_records (
      id, workshop_id, owner_user_id, order_id, product_name,
      material_cost_idr, labor_cost_idr, overhead_cost_idr, rework_cost_idr,
      selling_price_idr, total_hpp_idr, net_margin_idr, net_margin_pct, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    workshopId,
    user.id,
    parsed.data.order_id || null,
    parsed.data.product_name,
    parsed.data.material_cost_idr,
    parsed.data.labor_cost_idr,
    parsed.data.overhead_cost_idr,
    parsed.data.rework_cost_idr,
    parsed.data.selling_price_idr,
    totalHpp,
    netMarginIdr,
    netMarginPct,
    now
  );

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: user.id,
    actorEmail: user.email,
    actorRole: user.role,
    actionType: "HPP_CREATED_OWNER",
    targetTable: "hpp_records",
    targetId: id,
    outcome: "ALLOWED",
    detail: `Pemilik bengkel ${workshopId} menyimpan kalkulasi HPP privat baru.`,
    createdAt: now,
  });

  const created = db
    .prepare("SELECT * FROM hpp_records WHERE id = ?")
    .get(id);

  return NextResponse.json({ record: created }, { status: 201 });
}

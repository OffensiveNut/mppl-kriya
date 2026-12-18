import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { recordAuditLog, withWriteTransaction } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import {
  generateUniqueCode,
  shipmentCreateSchema,
  shipmentPatchSchema,
} from "@/lib/validators";

interface ShipmentRow {
  id: string;
  container_code: string;
  cluster_origin: string;
  stuffing_loc: string;
  etd_date: string;
  vessel_name: string;
  capacity_cbm: number;
  used_cbm: number;
  status: "Dijadwalkan" | "Muat Barang" | "Berangkat" | "Tiba";
  notes: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(
    ["koperasi", "eksportir", "perajin"],
    req,
    db
  );
  if (auth.error) return auth.error;

  const user = auth.user;
  let rows: ShipmentRow[];
  if (user.role === "perajin") {
    rows = db
      .prepare(
        `SELECT DISTINCT s.* FROM shipments s
         JOIN shipment_orders so ON so.shipment_id = s.id
         JOIN orders o ON o.id = so.order_id
         WHERE o.workshop_id = ?
         ORDER BY s.etd_date ASC`
      )
      .all(user.workshop_id ?? "") as unknown as ShipmentRow[];
  } else {
    rows = db
      .prepare("SELECT * FROM shipments ORDER BY etd_date ASC, created_at DESC")
      .all() as unknown as ShipmentRow[];
  }

  const shipments = rows.map((s) => {
    const orders = db
      .prepare(
        `SELECT o.id, o.order_code, o.workshop_name, o.buyer_name, o.qty, o.status, so.cbm_allocated
         FROM shipment_orders so
         JOIN orders o ON o.id = so.order_id
         WHERE so.shipment_id = ?`
      )
      .all(s.id) as Array<{
      id: string;
      order_code: string;
      workshop_name: string;
      buyer_name: string;
      qty: number;
      status: string;
      cbm_allocated: number;
    }>;

    const batches =
      orders.length > 0
        ? (db
            .prepare(
              `SELECT DISTINCT b.id, b.batch_code, b.wood_or_material, b.legality_scheme,
                      b.legality_status, b.stk04_qr_token, b.qr_signature
               FROM order_batches ob
               JOIN production_batches b ON b.id = ob.batch_id
               WHERE ob.order_id IN (${orders.map(() => "?").join(",")})`
            )
            .all(...orders.map((o) => o.id)) as Array<Record<string, unknown>>)
        : [];

    return {
      ...s,
      orders,
      linked_batches: batches,
      utilization_pct:
        s.capacity_cbm > 0
          ? Math.min(100, Math.round((s.used_cbm / s.capacity_cbm) * 100))
          : 0,
    };
  });

  // Eligible orders for assignment by Koperasi/Eksportir
  const eligibleOrders =
    user.role === "koperasi" || user.role === "eksportir"
      ? db
          .prepare(
            `SELECT id, order_code, workshop_name, buyer_name, qty, status
             FROM orders
             WHERE status IN ('QC', 'Siap Kirim', 'Produksi')
             ${user.role === "eksportir" ? "AND buyer_user_id = ?" : ""}
             ORDER BY updated_at DESC`
          )
          .all(...(user.role === "eksportir" ? [user.id] : []))
      : [];

  return NextResponse.json({ shipments, eligible_orders: eligibleOrders });
}

export async function POST(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["koperasi", "eksportir"], req, db);
  if (auth.error) return auth.error;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = shipmentCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data jadwal kontainer tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const id = `shp_${crypto.randomUUID().slice(0, 8)}`;
  const clusterPrefix = parsed.data.cluster_origin.slice(0, 3).toUpperCase();
  const containerCode =
    parsed.data.container_code?.trim().toUpperCase() ||
    generateUniqueCode(db, "shipments", "container_code", `CONT-${clusterPrefix}`);

  withWriteTransaction(db, () => {
    const usedCbm = parsed.data.order_ids.length * 6;
    db.prepare(
      `INSERT INTO shipments (
        id, container_code, cluster_origin, stuffing_loc, etd_date, vessel_name,
        capacity_cbm, used_cbm, status, notes, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Dijadwalkan', ?, ?, ?, ?)`
    ).run(
      id,
      containerCode,
      parsed.data.cluster_origin,
      parsed.data.stuffing_loc,
      parsed.data.etd_date,
      parsed.data.vessel_name,
      parsed.data.capacity_cbm,
      usedCbm,
      parsed.data.notes,
      auth.user.id,
      now,
      now
    );

    const linkStmt = db.prepare(
      `INSERT OR IGNORE INTO shipment_orders (shipment_id, order_id, cbm_allocated) VALUES (?, ?, 6)`
    );
    for (const orderId of parsed.data.order_ids) {
      const exists = db.prepare("SELECT id FROM orders WHERE id = ?").get(orderId);
      if (exists) {
        linkStmt.run(id, orderId);
      }
    }

    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.user.role,
      actionType: "SHIPMENT_CREATED",
      targetTable: "shipments",
      targetId: id,
      outcome: "ALLOWED",
      detail: `Jadwal kontainer konsolidasi ${containerCode} dibuat (ETD ${parsed.data.etd_date}).`,
      createdAt: now,
    });
  });

  const created = db.prepare("SELECT * FROM shipments WHERE id = ?").get(id);
  return NextResponse.json({ shipment: created }, { status: 201 });
}

export async function PATCH(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["koperasi", "eksportir"], req, db);
  if (auth.error) return auth.error;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = shipmentPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data pembaruan pengiriman tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const existing = db
    .prepare("SELECT * FROM shipments WHERE id = ?")
    .get(parsed.data.id) as ShipmentRow | undefined;
  if (!existing) {
    return NextResponse.json({ error: "Kontainer tidak ditemukan." }, { status: 404 });
  }

  const now = new Date().toISOString();
  withWriteTransaction(db, () => {
    if (parsed.data.add_order_id) {
      const ord = db
        .prepare("SELECT id FROM orders WHERE id = ?")
        .get(parsed.data.add_order_id);
      if (ord) {
        db.prepare(
          `INSERT OR REPLACE INTO shipment_orders (shipment_id, order_id, cbm_allocated) VALUES (?, ?, ?)`
        ).run(existing.id, parsed.data.add_order_id, parsed.data.cbm_allocated ?? 6);
      }
    }
    if (parsed.data.remove_order_id) {
      db.prepare(
        "DELETE FROM shipment_orders WHERE shipment_id = ? AND order_id = ?"
      ).run(existing.id, parsed.data.remove_order_id);
    }

    const totalCbmRow = db
      .prepare(
        "SELECT COALESCE(SUM(cbm_allocated), 0) AS used FROM shipment_orders WHERE shipment_id = ?"
      )
      .get(existing.id) as { used: number };

    db.prepare(
      `UPDATE shipments
       SET status = ?, etd_date = ?, stuffing_loc = ?, vessel_name = ?,
           notes = ?, used_cbm = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      parsed.data.status ?? existing.status,
      parsed.data.etd_date ?? existing.etd_date,
      parsed.data.stuffing_loc ?? existing.stuffing_loc,
      parsed.data.vessel_name ?? existing.vessel_name,
      parsed.data.notes ?? existing.notes,
      totalCbmRow.used,
      now,
      existing.id
    );
  });

  const updated = db.prepare("SELECT * FROM shipments WHERE id = ?").get(existing.id);
  return NextResponse.json({ shipment: updated }, { status: 200 });
}

export async function DELETE(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["koperasi"], req, db);
  if (auth.error) return auth.error;

  const id = new URL(req.url).searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ error: "Parameter id wajib diisi." }, { status: 400 });
  }
  db.prepare("DELETE FROM shipments WHERE id = ?").run(id);
  return NextResponse.json({ ok: true, id }, { status: 200 });
}

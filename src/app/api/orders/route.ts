import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import { orderCreateSchema, orderPatchSchema } from "@/lib/validators";

interface OrderRow {
  id: string;
  order_code: string;
  catalog_item_id: string;
  buyer_user_id: string;
  buyer_name: string;
  workshop_id: string;
  workshop_name: string;
  qty: number;
  agreed_price_idr: number;
  target_delivery_date: string;
  status: string;
  spec_version: number;
  spec_hash: string;
  cad_unlocked: number;
  version: number;
  client_uuid: string | null;
  lww_ts: string;
  manual_review: number;
  created_at: string;
  updated_at: string;
}

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(
    ["perajin", "eksportir", "pembeli", "koperasi"],
    req,
    db
  );
  if (auth.error) return auth.error;

  const user = auth.user;
  let query = `
    SELECT o.*, c.code AS catalog_code, c.title AS design_title,
           c.dimensions AS design_dimensions, c.moisture_limit_pct, c.wood_or_material
    FROM orders o
    JOIN catalog_items c ON c.id = o.catalog_item_id
  `;
  const params: string[] = [];

  if (user.role === "perajin") {
    query += " WHERE o.workshop_id = ?";
    params.push(user.workshop_id ?? "");
  } else if (user.role === "eksportir" || user.role === "pembeli") {
    query += " WHERE o.buyer_user_id = ?";
    params.push(user.id);
  }
  query += " ORDER BY o.updated_at DESC";

  const orders = db.prepare(query).all(...params) as unknown as Array<
    OrderRow & {
      catalog_code: string;
      design_title: string;
      design_dimensions: string;
      moisture_limit_pct: number;
      wood_or_material: string;
    }
  >;

  const qcRows = db
    .prepare("SELECT * FROM qc_checklists ORDER BY created_at DESC")
    .all() as Array<{
    id: string;
    order_id: string;
    inspector_name: string;
    moisture_content_pct: number;
    dimension_pass: number;
    finishing_pass: number;
    evidence_photo_ref: string;
    first_pass_result: string;
    notes: string;
    created_at: string;
  }>;

  const qcByOrder = new Map<string, typeof qcRows>();
  for (const qc of qcRows) {
    const list = qcByOrder.get(qc.order_id) ?? [];
    list.push(qc);
    qcByOrder.set(qc.order_id, list);
  }

  const enriched = orders.map((order) => ({
    ...order,
    cad_unlocked: Boolean(order.cad_unlocked),
    manual_review: Boolean(order.manual_review),
    qc_checklists: qcByOrder.get(order.id) ?? [],
  }));

  return NextResponse.json({ orders: enriched }, { status: 200 });
}

export async function POST(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["eksportir", "pembeli", "koperasi"], req, db);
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

  const parsed = orderCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data pesanan PO tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const item = db
    .prepare("SELECT * FROM catalog_items WHERE id = ?")
    .get(parsed.data.catalog_item_id) as
    | {
        id: string;
        code: string;
        title: string;
        dimensions: string;
        moisture_limit_pct: number;
        spec_version: number;
        owner_workshop_id: string;
        owner_workshop_name: string;
      }
    | undefined;

  if (!item) {
    return NextResponse.json(
      { error: "Desain katalog tidak ditemukan." },
      { status: 404 }
    );
  }

  const now = new Date().toISOString();
  if (auth.user.role === "eksportir" || auth.user.role === "pembeli") {
    const nda = db
      .prepare(
        `SELECT id FROM nda_consents
         WHERE catalog_item_id = ? AND user_id = ? AND accepted = 1 AND revoked = 0 AND expires_at > ?`
      )
      .get(item.id, auth.user.id, now);
    if (!nda) {
      return NextResponse.json(
        {
          error:
            "Anda harus menyetujui NDA digital untuk desain ini sebelum menerbitkan PO.",
        },
        { status: 403 }
      );
    }
  }

  const id = `ord_${crypto.randomUUID().slice(0, 8)}`;
  const orderCode = `PO-2027-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  const specHash = crypto
    .createHash("sha256")
    .update(
      `${item.id}:v${item.spec_version}:${item.dimensions}:${item.moisture_limit_pct}pct`
    )
    .digest("hex");

  db.prepare(
    `INSERT INTO orders (
      id, order_code, catalog_item_id, buyer_user_id, buyer_name, workshop_id, workshop_name,
      qty, agreed_price_idr, target_delivery_date, status, spec_version, spec_hash,
      cad_unlocked, version, client_uuid, lww_ts, manual_review, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Dikonfirmasi', ?, ?, 1, 1, ?, ?, 0, ?, ?)`
  ).run(
    id,
    orderCode,
    item.id,
    auth.user.id,
    auth.user.name,
    item.owner_workshop_id,
    item.owner_workshop_name,
    parsed.data.qty,
    parsed.data.agreed_price_idr,
    parsed.data.target_delivery_date,
    item.spec_version,
    specHash,
    id,
    now,
    now,
    now
  );

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    actionType: "ORDER_CREATED_CAD_UNLOCKED",
    targetTable: "orders",
    targetId: id,
    outcome: "ALLOWED",
    detail: `PO ${orderCode} dibuat dengan spesifikasi terkunci v${item.spec_version} dan membuka kunci CAD untuk pembeli.`,
    createdAt: now,
  });

  const created = db.prepare("SELECT * FROM orders WHERE id = ?").get(id);
  return NextResponse.json({ order: created }, { status: 201 });
}

export async function PATCH(req: Request) {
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

  const parsed = orderPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data pembaruan PO tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const existing = db
    .prepare("SELECT * FROM orders WHERE id = ?")
    .get(parsed.data.id) as OrderRow | undefined;

  if (!existing) {
    return NextResponse.json(
      { error: "Pesanan PO tidak ditemukan." },
      { status: 404 }
    );
  }

  if (
    auth.user.role === "perajin" &&
    existing.workshop_id !== auth.user.workshop_id
  ) {
    return NextResponse.json(
      { error: "Akses ditolak: pesanan ini milik bengkel lain." },
      { status: 403 }
    );
  }

  if (
    (auth.user.role === "eksportir" || auth.user.role === "pembeli") &&
    existing.buyer_user_id !== auth.user.id
  ) {
    return NextResponse.json(
      { error: "Akses ditolak: pesanan ini milik pembeli lain." },
      { status: 403 }
    );
  }

  if (parsed.data.expected_version !== existing.version) {
    return NextResponse.json(
      {
        error: `Konflik versi PO: Anda mengirim versi v${parsed.data.expected_version}, tetapi versi terbaru di server adalah v${existing.version}.`,
        expected_version: parsed.data.expected_version,
        current_version: existing.version,
        current_order: existing,
      },
      { status: 409 }
    );
  }

  const now = new Date().toISOString();
  const nextStatus = parsed.data.status ?? existing.status;
  const nextQty = parsed.data.qty ?? existing.qty;
  const nextDelivery =
    parsed.data.target_delivery_date ?? existing.target_delivery_date;
  const nextCadUnlocked =
    existing.cad_unlocked === 1 || nextStatus !== "RFQ" ? 1 : 0;

  let createdQc: unknown = null;

  db.exec("BEGIN");
  try {
    db.prepare(
      `UPDATE orders
       SET status = ?,
           qty = ?,
           target_delivery_date = ?,
           cad_unlocked = ?,
           version = version + 1,
           lww_ts = ?,
           updated_at = ?
       WHERE id = ? AND version = ?`
    ).run(
      nextStatus,
      nextQty,
      nextDelivery,
      nextCadUnlocked,
      now,
      now,
      existing.id,
      existing.version
    );

    if (parsed.data.qc) {
      const catalog = db
        .prepare("SELECT moisture_limit_pct FROM catalog_items WHERE id = ?")
        .get(existing.catalog_item_id) as
        | { moisture_limit_pct: number }
        | undefined;
      const moistureLimit = catalog?.moisture_limit_pct ?? 12;
      const passed =
        parsed.data.qc.moisture_content_pct <= moistureLimit &&
        parsed.data.qc.dimension_pass &&
        parsed.data.qc.finishing_pass;

      const qcId = `qc_${crypto.randomUUID().slice(0, 8)}`;
      db.prepare(
        `INSERT INTO qc_checklists (
          id, order_id, inspector_user_id, inspector_name, moisture_content_pct,
          dimension_pass, finishing_pass, evidence_photo_ref, first_pass_result,
          notes, client_uuid, version, lww_ts, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      ).run(
        qcId,
        existing.id,
        auth.user.id,
        auth.user.name,
        parsed.data.qc.moisture_content_pct,
        parsed.data.qc.dimension_pass ? 1 : 0,
        parsed.data.qc.finishing_pass ? 1 : 0,
        parsed.data.qc.evidence_photo_ref,
        passed ? "PASS" : "FAIL",
        parsed.data.qc.notes,
        qcId,
        now,
        now
      );
      createdQc = db
        .prepare("SELECT * FROM qc_checklists WHERE id = ?")
        .get(qcId);
    }

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  const updated = db
    .prepare("SELECT * FROM orders WHERE id = ?")
    .get(existing.id);

  return NextResponse.json(
    {
      order: updated,
      qc: createdQc,
    },
    { status: 200 }
  );
}

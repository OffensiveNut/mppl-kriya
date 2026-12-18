import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import { hppCreateSchema, hppPatchSchema } from "@/lib/validators";

interface HppRow {
  id: string;
  workshop_id: string;
  owner_user_id: string;
  order_id: string | null;
  product_name: string;
  material_cost_idr: number;
  labor_cost_idr: number;
  overhead_cost_idr: number;
  rework_cost_idr: number;
  selling_price_idr: number;
  total_hpp_idr: number;
  net_margin_idr: number;
  net_margin_pct: number;
  created_at: string;
  updated_at: string;
}

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  const user = auth.user;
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
      detail: `Peran ${user.role} ditolak membaca data modal dan HPP privat bengkel.`,
    });
    return NextResponse.json(
      {
        error:
          "Akses ditolak: data modal dan HPP hanya boleh dibaca oleh perajin pemilik bengkel.",
        raw_hpp_exposed: false,
      },
      { status: 403 }
    );
  }

  const ownerWorkshopId = user.workshop_id ?? `ws-${user.id}`;
  if (requestedWorkshopId && requestedWorkshopId !== ownerWorkshopId) {
    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      actionType: "HPP_ACCESS_DENIED",
      targetTable: "hpp_records",
      targetId: requestedWorkshopId,
      outcome: "DENIED",
      detail: `Bengkel ${ownerWorkshopId} ditolak membaca HPP milik bengkel ${requestedWorkshopId}.`,
    });
    return NextResponse.json(
      {
        error: "Akses ditolak: Anda tidak dapat mengakses HPP milik bengkel lain.",
        raw_hpp_exposed: false,
      },
      { status: 403 }
    );
  }

  const records = db
    .prepare(
      `SELECT * FROM hpp_records
       WHERE workshop_id = ? AND owner_user_id = ?
       ORDER BY created_at DESC`
    )
    .all(ownerWorkshopId, user.id) as unknown as HppRow[];

  const orders = db
    .prepare(
      `SELECT id, order_code, qty, agreed_price_idr, status
       FROM orders
       WHERE workshop_id = ?
       ORDER BY updated_at DESC`
    )
    .all(ownerWorkshopId);

  return NextResponse.json({
    workshop_id: ownerWorkshopId,
    isolation_policy:
      "Isolasi ketat pemilik bengkel di sisi server dengan log audit berantai SHA-256 (blueprint PostgreSQL RLS tersedia untuk produksi).",
    records,
    orders,
  });
}

export async function POST(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  const user = auth.user;
  if (user.role !== "perajin") {
    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      actionType: "HPP_WRITE_DENIED",
      targetTable: "hpp_records",
      targetId: "write",
      outcome: "DENIED",
      detail: `Peran ${user.role} ditolak menulis catatan HPP privat.`,
    });
    return NextResponse.json(
      { error: "Hanya perajin pemilik bengkel yang dapat mencatat HPP privat." },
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
      { error: "Input kalkulator HPP tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const ownerWorkshopId = user.workshop_id ?? `ws-${user.id}`;

  // Validate order_id belongs to this workshop (fixes FK 500 + cross-workshop IDOR!)
  let linkedOrderId: string | null = null;
  if (parsed.data.order_id && parsed.data.order_id.trim().length > 0) {
    const order = db
      .prepare("SELECT id, workshop_id FROM orders WHERE id = ?")
      .get(parsed.data.order_id.trim()) as
      | { id: string; workshop_id: string }
      | undefined;
    if (!order) {
      return NextResponse.json(
        { error: "Pesanan yang ditautkan tidak ditemukan." },
        { status: 404 }
      );
    }
    if (order.workshop_id !== ownerWorkshopId) {
      return NextResponse.json(
        { error: "Anda tidak dapat menautkan HPP ke pesanan bengkel lain." },
        { status: 403 }
      );
    }
    linkedOrderId = order.id;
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
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO hpp_records (
      id, workshop_id, owner_user_id, order_id, product_name,
      material_cost_idr, labor_cost_idr, overhead_cost_idr, rework_cost_idr,
      selling_price_idr, total_hpp_idr, net_margin_idr, net_margin_pct, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    ownerWorkshopId,
    user.id,
    linkedOrderId,
    parsed.data.product_name,
    parsed.data.material_cost_idr,
    parsed.data.labor_cost_idr,
    parsed.data.overhead_cost_idr,
    parsed.data.rework_cost_idr,
    parsed.data.selling_price_idr,
    totalHpp,
    netMarginIdr,
    netMarginPct,
    now,
    now
  );

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: user.id,
    actorEmail: user.email,
    actorRole: user.role,
    actionType: "HPP_CREATED_OWNER",
    targetTable: "hpp_records",
    targetId: ownerWorkshopId,
    outcome: "ALLOWED",
    detail: "Pemilik bengkel menyimpan perhitungan modal privat.",
    createdAt: now,
  });

  const record = db
    .prepare("SELECT * FROM hpp_records WHERE id = ?")
    .get(id) as unknown as HppRow;

  return NextResponse.json({ record }, { status: 201 });
}

export async function PATCH(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  if (auth.user.role !== "perajin") {
    return NextResponse.json(
      { error: "Hanya perajin pemilik bengkel yang dapat mengubah catatan HPP." },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = hppPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data pembaruan HPP tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const ownerWorkshopId = auth.user.workshop_id ?? `ws-${auth.user.id}`;
  const existing = db
    .prepare("SELECT * FROM hpp_records WHERE id = ?")
    .get(parsed.data.id) as HppRow | undefined;

  if (!existing) {
    return NextResponse.json({ error: "Catatan HPP tidak ditemukan." }, { status: 404 });
  }
  if (existing.workshop_id !== ownerWorkshopId || existing.owner_user_id !== auth.user.id) {
    return NextResponse.json(
      { error: "Anda tidak dapat mengubah catatan HPP bengkel lain." },
      { status: 403 }
    );
  }

  let nextOrderId = existing.order_id;
  if (parsed.data.order_id !== undefined) {
    if (!parsed.data.order_id) {
      nextOrderId = null;
    } else {
      const ord = db
        .prepare("SELECT id, workshop_id FROM orders WHERE id = ?")
        .get(parsed.data.order_id) as { id: string; workshop_id: string } | undefined;
      if (!ord || ord.workshop_id !== ownerWorkshopId) {
        return NextResponse.json(
          { error: "Pesanan tidak ditemukan atau bukan milik bengkel Anda." },
          { status: 403 }
        );
      }
      nextOrderId = ord.id;
    }
  }

  const productName = parsed.data.product_name ?? existing.product_name;
  const material = parsed.data.material_cost_idr ?? existing.material_cost_idr;
  const labor = parsed.data.labor_cost_idr ?? existing.labor_cost_idr;
  const overhead = parsed.data.overhead_cost_idr ?? existing.overhead_cost_idr;
  const rework = parsed.data.rework_cost_idr ?? existing.rework_cost_idr;
  const selling = parsed.data.selling_price_idr ?? existing.selling_price_idr;
  const totalHpp = material + labor + overhead + rework;
  const netMarginIdr = selling - totalHpp;
  const netMarginPct = Math.round((netMarginIdr / selling) * 10000) / 100;
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE hpp_records
     SET order_id = ?, product_name = ?, material_cost_idr = ?, labor_cost_idr = ?,
         overhead_cost_idr = ?, rework_cost_idr = ?, selling_price_idr = ?,
         total_hpp_idr = ?, net_margin_idr = ?, net_margin_pct = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    nextOrderId,
    productName,
    material,
    labor,
    overhead,
    rework,
    selling,
    totalHpp,
    netMarginIdr,
    netMarginPct,
    now,
    existing.id
  );

  const updated = db
    .prepare("SELECT * FROM hpp_records WHERE id = ?")
    .get(existing.id) as unknown as HppRow;
  return NextResponse.json({ record: updated }, { status: 200 });
}

export async function DELETE(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  if (auth.user.role !== "perajin") {
    return NextResponse.json(
      { error: "Hanya perajin pemilik bengkel yang dapat menghapus catatan HPP." },
      { status: 403 }
    );
  }

  const id = new URL(req.url).searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ error: "Parameter id wajib diisi." }, { status: 400 });
  }

  const ownerWorkshopId = auth.user.workshop_id ?? `ws-${auth.user.id}`;
  const existing = db
    .prepare("SELECT id, workshop_id, owner_user_id FROM hpp_records WHERE id = ?")
    .get(id) as
    | { id: string; workshop_id: string; owner_user_id: string }
    | undefined;

  if (!existing) {
    return NextResponse.json({ error: "Catatan HPP tidak ditemukan." }, { status: 404 });
  }
  if (existing.workshop_id !== ownerWorkshopId || existing.owner_user_id !== auth.user.id) {
    return NextResponse.json(
      { error: "Anda tidak dapat menghapus catatan HPP bengkel lain." },
      { status: 403 }
    );
  }

  db.prepare("DELETE FROM hpp_records WHERE id = ?").run(existing.id);
  return NextResponse.json({ ok: true, id: existing.id }, { status: 200 });
}

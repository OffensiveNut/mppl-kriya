import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth, requireRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import { suborderCreateSchema, suborderPatchSchema } from "@/lib/validators";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;
  if (auth.user.role === "pemasok" || auth.user.role === "verifikator") {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
  }

  const { id: orderId } = await context.params;
  const suborders = db
    .prepare("SELECT * FROM po_suborders WHERE order_id = ? ORDER BY created_at ASC")
    .all(orderId);
  return NextResponse.json({ suborders });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const db = getSeededDb();
  const auth = await requireRole(["koperasi"], req, db);
  if (auth.error) return auth.error;

  const { id: orderId } = await context.params;
  const order = db
    .prepare("SELECT id, order_code, qty FROM orders WHERE id = ?")
    .get(orderId) as { id: string; order_code: string; qty: number } | undefined;

  if (!order) {
    return NextResponse.json({ error: "Pesanan tidak ditemukan." }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = suborderCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data pembagian pekerjaan tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const workshop = db
    .prepare("SELECT id, name, cluster_city FROM workshops WHERE id = ?")
    .get(parsed.data.workshop_id) as
    | { id: string; name: string; cluster_city: string }
    | undefined;
  if (!workshop) {
    return NextResponse.json({ error: "Bengkel tujuan tidak ditemukan." }, { status: 404 });
  }

  const now = new Date().toISOString();
  const id = `sub_${crypto.randomUUID().slice(0, 8)}`;

  db.prepare(
    `INSERT INTO po_suborders (
      id, order_id, workshop_id, workshop_name, cluster_city, allocated_qty,
      part_scope, drying_start, drying_end, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Dialokasikan', ?, ?)`
  ).run(
    id,
    order.id,
    workshop.id,
    workshop.name,
    workshop.cluster_city,
    parsed.data.allocated_qty,
    parsed.data.part_scope,
    parsed.data.drying_start,
    parsed.data.drying_end,
    now,
    now
  );

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    actionType: "SUBORDER_ALLOCATED",
    targetTable: "po_suborders",
    targetId: id,
    outcome: "ALLOWED",
    detail: `Bagi pekerjaan ${order.order_code}: ${parsed.data.allocated_qty} unit ke ${workshop.name} (${parsed.data.part_scope}).`,
    createdAt: now,
  });

  const suborder = db.prepare("SELECT * FROM po_suborders WHERE id = ?").get(id);
  return NextResponse.json({ suborder }, { status: 201 });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const db = getSeededDb();
  const auth = await requireRole(["koperasi", "perajin"], req, db);
  if (auth.error) return auth.error;

  const { id: orderId } = await context.params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = suborderPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data pembaruan sub-pekerjaan tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const existing = db
    .prepare("SELECT * FROM po_suborders WHERE id = ? AND order_id = ?")
    .get(parsed.data.suborder_id, orderId) as
    | { id: string; workshop_id: string; allocated_qty: number; part_scope: string; status: string }
    | undefined;

  if (!existing) {
    return NextResponse.json({ error: "Sub-pekerjaan tidak ditemukan." }, { status: 404 });
  }

  if (
    auth.user.role === "perajin" &&
    existing.workshop_id !== auth.user.workshop_id
  ) {
    return NextResponse.json(
      { error: "Anda hanya dapat memperbarui bagian pekerjaan bengkel sendiri." },
      { status: 403 }
    );
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE po_suborders
     SET allocated_qty = ?, part_scope = ?, status = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    auth.user.role === "koperasi"
      ? (parsed.data.allocated_qty ?? existing.allocated_qty)
      : existing.allocated_qty,
    auth.user.role === "koperasi"
      ? (parsed.data.part_scope ?? existing.part_scope)
      : existing.part_scope,
    parsed.data.status ?? existing.status,
    now,
    existing.id
  );

  const updated = db.prepare("SELECT * FROM po_suborders WHERE id = ?").get(existing.id);
  return NextResponse.json({ suborder: updated }, { status: 200 });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const db = getSeededDb();
  const auth = await requireRole(["koperasi"], req, db);
  if (auth.error) return auth.error;

  const { id: orderId } = await context.params;
  const subId = new URL(req.url).searchParams.get("suborder_id")?.trim();
  if (!subId) {
    return NextResponse.json({ error: "suborder_id wajib diisi." }, { status: 400 });
  }

  db.prepare("DELETE FROM po_suborders WHERE id = ? AND order_id = ?").run(subId, orderId);
  return NextResponse.json({ ok: true, id: subId }, { status: 200 });
}

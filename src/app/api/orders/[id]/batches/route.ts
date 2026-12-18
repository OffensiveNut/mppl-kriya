import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const db = getSeededDb();
  const auth = await requireRole(["perajin", "koperasi", "eksportir"], req, db);
  if (auth.error) return auth.error;

  const { id: orderId } = await context.params;
  let body: { batch_id?: string };
  try {
    body = (await req.json()) as { batch_id?: string };
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const batchId = body.batch_id?.trim();
  if (!batchId) {
    return NextResponse.json({ error: "batch_id wajib diisi." }, { status: 400 });
  }

  const order = db
    .prepare("SELECT id, order_code, workshop_id, buyer_user_id FROM orders WHERE id = ?")
    .get(orderId) as
    | { id: string; order_code: string; workshop_id: string; buyer_user_id: string }
    | undefined;
  if (!order) {
    return NextResponse.json({ error: "Pesanan tidak ditemukan." }, { status: 404 });
  }

  if (
    auth.user.role === "perajin" &&
    order.workshop_id !== auth.user.workshop_id
  ) {
    return NextResponse.json({ error: "Bukan pesanan bengkel Anda." }, { status: 403 });
  }
  if (
    auth.user.role === "eksportir" &&
    order.buyer_user_id !== auth.user.id
  ) {
    return NextResponse.json({ error: "Bukan pesanan Anda." }, { status: 403 });
  }

  const batch = db
    .prepare("SELECT id, batch_code, workshop_id FROM production_batches WHERE id = ?")
    .get(batchId) as
    | { id: string; batch_code: string; workshop_id: string }
    | undefined;
  if (!batch) {
    return NextResponse.json({ error: "Batch bahan tidak ditemukan." }, { status: 404 });
  }

  const now = new Date().toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO order_batches (order_id, batch_id, linked_by, linked_at)
     VALUES (?, ?, ?, ?)`
  ).run(order.id, batch.id, auth.user.id, now);

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    actionType: "ORDER_BATCH_LINKED",
    targetTable: "order_batches",
    targetId: `${order.id}:${batch.id}`,
    outcome: "ALLOWED",
    detail: `Menautkan batch ${batch.batch_code} ke pesanan ${order.order_code}.`,
    createdAt: now,
  });

  return NextResponse.json(
    { ok: true, order_id: order.id, batch_id: batch.id },
    { status: 201 }
  );
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const db = getSeededDb();
  const auth = await requireRole(["perajin", "koperasi"], req, db);
  if (auth.error) return auth.error;

  const { id: orderId } = await context.params;
  const batchId = new URL(req.url).searchParams.get("batch_id")?.trim();
  if (!batchId) {
    return NextResponse.json({ error: "batch_id wajib diisi." }, { status: 400 });
  }

  const order = db
    .prepare("SELECT id, workshop_id FROM orders WHERE id = ?")
    .get(orderId) as { id: string; workshop_id: string } | undefined;
  if (!order) {
    return NextResponse.json({ error: "Pesanan tidak ditemukan." }, { status: 404 });
  }
  if (
    auth.user.role === "perajin" &&
    order.workshop_id !== auth.user.workshop_id
  ) {
    return NextResponse.json({ error: "Bukan pesanan bengkel Anda." }, { status: 403 });
  }

  db.prepare("DELETE FROM order_batches WHERE order_id = ? AND batch_id = ?").run(
    order.id,
    batchId
  );
  return NextResponse.json({ ok: true }, { status: 200 });
}

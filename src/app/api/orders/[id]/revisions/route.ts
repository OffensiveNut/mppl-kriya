import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { recordAuditLog, withWriteTransaction } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import {
  specRevisionCreateSchema,
  specRevisionResolveSchema,
} from "@/lib/validators";

interface OrderMinimal {
  id: string;
  order_code: string;
  catalog_item_id: string;
  buyer_user_id: string;
  workshop_id: string;
  qty: number;
  target_delivery_date: string;
  spec_version: number;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const db = getSeededDb();
  const auth = await requireRole(
    ["perajin", "eksportir", "desainer", "koperasi"],
    req,
    db
  );
  if (auth.error) return auth.error;

  const { id: orderId } = await context.params;
  const revisions = db
    .prepare(
      "SELECT * FROM order_spec_revisions WHERE order_id = ? ORDER BY created_at DESC"
    )
    .all(orderId);
  return NextResponse.json({ revisions });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const db = getSeededDb();
  const auth = await requireRole(
    ["perajin", "eksportir", "desainer", "koperasi"],
    req,
    db
  );
  if (auth.error) return auth.error;

  const { id: orderId } = await context.params;
  const order = db
    .prepare(
      `SELECT id, order_code, catalog_item_id, buyer_user_id, workshop_id, qty, target_delivery_date, spec_version
       FROM orders WHERE id = ?`
    )
    .get(orderId) as OrderMinimal | undefined;

  if (!order) {
    return NextResponse.json({ error: "Pesanan tidak ditemukan." }, { status: 404 });
  }

  if (
    auth.user.role === "perajin" &&
    order.workshop_id !== auth.user.workshop_id
  ) {
    return NextResponse.json(
      { error: "Anda tidak dapat mengajukan revisi untuk pesanan bengkel lain." },
      { status: 403 }
    );
  }
  if (
    auth.user.role === "eksportir" &&
    order.buyer_user_id !== auth.user.id
  ) {
    return NextResponse.json(
      { error: "Anda tidak dapat mengajukan revisi untuk pesanan pembeli lain." },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = specRevisionCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data usulan revisi tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const nextSpecVer = order.spec_version + 1;
  const nextQty = parsed.data.proposed_qty ?? order.qty;
  const nextDate = parsed.data.proposed_delivery_date ?? order.target_delivery_date;
  const nextHash = crypto
    .createHash("sha256")
    .update(
      `${order.catalog_item_id}:v${nextSpecVer}:${nextQty}:${nextDate}:${parsed.data.change_summary}`
    )
    .digest("hex");

  const now = new Date().toISOString();
  const revId = `rev_${crypto.randomUUID().slice(0, 8)}`;

  db.prepare(
    `INSERT INTO order_spec_revisions (
      id, order_id, spec_version, spec_hash, change_summary,
      proposed_qty, proposed_delivery_date, proposed_moisture_limit_pct,
      requested_by, requested_by_name, approved_by, status, created_at, resolved_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'Menunggu Persetujuan', ?, NULL)`
  ).run(
    revId,
    order.id,
    nextSpecVer,
    nextHash,
    parsed.data.change_summary,
    parsed.data.proposed_qty ?? null,
    parsed.data.proposed_delivery_date ?? null,
    parsed.data.proposed_moisture_limit_pct ?? null,
    auth.user.id,
    auth.user.name,
    now
  );

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    actionType: "SPEC_REVISION_PROPOSED",
    targetTable: "order_spec_revisions",
    targetId: revId,
    outcome: "ALLOWED",
    detail: `Usulan revisi spesifikasi v${nextSpecVer} pada ${order.order_code}: ${parsed.data.change_summary}`,
    createdAt: now,
  });

  const revision = db
    .prepare("SELECT * FROM order_spec_revisions WHERE id = ?")
    .get(revId);
  return NextResponse.json({ revision }, { status: 201 });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const db = getSeededDb();
  const auth = await requireRole(
    ["perajin", "eksportir", "koperasi"],
    req,
    db
  );
  if (auth.error) return auth.error;

  const { id: orderId } = await context.params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = specRevisionResolveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data keputusan revisi tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();

  const txResult = withWriteTransaction(db, () => {
    const rev = db
      .prepare("SELECT * FROM order_spec_revisions WHERE id = ? AND order_id = ?")
      .get(parsed.data.revision_id, orderId) as
      | {
          id: string;
          order_id: string;
          spec_version: number;
          spec_hash: string;
          change_summary: string;
          proposed_qty: number | null;
          proposed_delivery_date: string | null;
          requested_by: string;
          status: string;
        }
      | undefined;

    if (!rev) {
      return { status: 404 as const, error: "Usulan revisi tidak ditemukan." };
    }
    if (rev.status !== "Menunggu Persetujuan") {
      return { status: 409 as const, error: "Usulan revisi sudah diputuskan sebelumnya." };
    }

    const order = db
      .prepare("SELECT * FROM orders WHERE id = ?")
      .get(orderId) as OrderMinimal | undefined;
    if (!order) {
      return { status: 404 as const, error: "Pesanan tidak ditemukan." };
    }

    // Counterparty check: requester cannot self-approve (except koperasi mediator)
    if (rev.requested_by === auth.user.id && auth.user.role !== "koperasi") {
      return {
        status: 403 as const,
        error: "Pengusul revisi tidak dapat menyetujui usulannya sendiri. Tunggu persetujuan pihak lawan atau koperasi.",
      };
    }

    if (
      auth.user.role === "perajin" &&
      order.workshop_id !== auth.user.workshop_id
    ) {
      return { status: 403 as const, error: "Bukan pesanan bengkel Anda." };
    }
    if (
      auth.user.role === "eksportir" &&
      order.buyer_user_id !== auth.user.id
    ) {
      return { status: 403 as const, error: "Bukan pesanan Anda." };
    }

    db.prepare(
      `UPDATE order_spec_revisions
       SET status = ?, approved_by = ?, resolved_at = ?
       WHERE id = ?`
    ).run(parsed.data.decision, auth.user.id, now, rev.id);

    if (parsed.data.decision === "Disetujui") {
      const nextSpecVer = order.spec_version + 1;
      db.prepare(
        `UPDATE orders
         SET spec_version = ?, spec_hash = ?,
             qty = COALESCE(?, qty),
             target_delivery_date = COALESCE(?, target_delivery_date),
             version = version + 1, lww_ts = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        nextSpecVer,
        rev.spec_hash,
        rev.proposed_qty,
        rev.proposed_delivery_date,
        now,
        now,
        order.id
      );
    }

    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.user.role,
      actionType:
        parsed.data.decision === "Disetujui"
          ? "SPEC_REVISION_APPROVED"
          : "SPEC_REVISION_REJECTED",
      targetTable: "order_spec_revisions",
      targetId: rev.id,
      outcome: "ALLOWED",
      detail: `Revisi spesifikasi ${order.order_code} diputuskan '${parsed.data.decision}'.`,
      createdAt: now,
    });

    const updated = db
      .prepare("SELECT * FROM order_spec_revisions WHERE id = ?")
      .get(rev.id);
    return { status: 200 as const, revision: updated };
  });

  if (txResult.status !== 200) {
    return NextResponse.json({ error: txResult.error }, { status: txResult.status });
  }
  return NextResponse.json({ revision: txResult.revision }, { status: 200 });
}

import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth, requireRole } from "@/lib/auth";
import { recordAuditLog, withWriteTransaction } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import {
  generateUniqueCode,
  orderCreateSchema,
  orderPatchSchema,
} from "@/lib/validators";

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
  status: "RFQ" | "Dikonfirmasi" | "Produksi" | "QC" | "Siap Kirim" | "Selesai";
  spec_version: number;
  spec_hash: string;
  cad_unlocked: number;
  rework_required: number;
  rework_notes: string;
  completed_at: string | null;
  version: number;
  client_uuid: string | null;
  lww_ts: string;
  manual_review: number;
  created_at: string;
  updated_at: string;
}

const ALLOWED_TRANSITIONS: Record<
  OrderRow["status"],
  OrderRow["status"][]
> = {
  RFQ: ["Dikonfirmasi"],
  Dikonfirmasi: ["Produksi", "QC"],
  Produksi: ["QC", "Siap Kirim"],
  QC: ["Produksi", "Siap Kirim"],
  "Siap Kirim": ["Selesai"],
  Selesai: [],
};

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  const user = auth.user;
  if (user.role === "pemasok" || user.role === "verifikator") {
    return NextResponse.json(
      { error: "Peran Anda tidak memiliki akses ke daftar pesanan ekspor." },
      { status: 403 }
    );
  }

  let rows: OrderRow[];
  if (user.role === "perajin") {
    rows = db
      .prepare(
        `SELECT DISTINCT o.* FROM orders o
         LEFT JOIN po_suborders ps ON ps.order_id = o.id
         WHERE o.workshop_id = ? OR ps.workshop_id = ?
         ORDER BY o.updated_at DESC`
      )
      .all(user.workshop_id ?? "", user.workshop_id ?? "") as unknown as OrderRow[];
  } else if (user.role === "eksportir") {
    rows = db
      .prepare(
        "SELECT * FROM orders WHERE buyer_user_id = ? ORDER BY updated_at DESC"
      )
      .all(user.id) as unknown as OrderRow[];
  } else if (user.role === "desainer") {
    rows = db
      .prepare(
        `SELECT o.* FROM orders o
         JOIN catalog_items ci ON ci.id = o.catalog_item_id
         WHERE ci.designer_user_id = ? OR ci.owner_user_id = ?
         ORDER BY o.updated_at DESC`
      )
      .all(user.id, user.id) as unknown as OrderRow[];
  } else {
    // koperasi & dinas
    rows = db
      .prepare("SELECT * FROM orders ORDER BY updated_at DESC")
      .all() as unknown as OrderRow[];
  }

  const orderIds = rows.map((r) => r.id);
  const qcByOrder = new Map<string, Record<string, unknown>[]>();
  const subordersByOrder = new Map<string, Record<string, unknown>[]>();
  const revisionsByOrder = new Map<string, Record<string, unknown>[]>();
  const batchesByOrder = new Map<string, Record<string, unknown>[]>();

  if (orderIds.length > 0) {
    const placeholders = orderIds.map(() => "?").join(",");

    const qcRows = db
      .prepare(
        `SELECT * FROM qc_checklists WHERE order_id IN (${placeholders}) ORDER BY created_at DESC`
      )
      .all(...orderIds) as Array<Record<string, unknown> & { order_id: string }>;
    for (const q of qcRows) {
      const list = qcByOrder.get(q.order_id) ?? [];
      list.push({
        ...q,
        evidence_media_url: q.evidence_media_id
          ? `/api/media/${String(q.evidence_media_id)}`
          : null,
      });
      qcByOrder.set(q.order_id, list);
    }

    const subRows = db
      .prepare(
        `SELECT * FROM po_suborders WHERE order_id IN (${placeholders}) ORDER BY created_at ASC`
      )
      .all(...orderIds) as Array<Record<string, unknown> & { order_id: string }>;
    for (const s of subRows) {
      const list = subordersByOrder.get(s.order_id) ?? [];
      list.push(s);
      subordersByOrder.set(s.order_id, list);
    }

    const revRows = db
      .prepare(
        `SELECT * FROM order_spec_revisions WHERE order_id IN (${placeholders}) ORDER BY created_at DESC`
      )
      .all(...orderIds) as Array<Record<string, unknown> & { order_id: string }>;
    for (const rev of revRows) {
      const list = revisionsByOrder.get(rev.order_id) ?? [];
      list.push(rev);
      revisionsByOrder.set(rev.order_id, list);
    }

    const bRows = db
      .prepare(
        `SELECT ob.order_id, b.id, b.batch_code, b.wood_or_material, b.legality_scheme,
                b.legality_status, b.volume_m3, b.qr_signature
         FROM order_batches ob
         JOIN production_batches b ON b.id = ob.batch_id
         WHERE ob.order_id IN (${placeholders})`
      )
      .all(...orderIds) as Array<Record<string, unknown> & { order_id: string }>;
    for (const b of bRows) {
      const list = batchesByOrder.get(b.order_id) ?? [];
      list.push(b);
      batchesByOrder.set(b.order_id, list);
    }
  }

  const catalogRows = db
    .prepare(
      "SELECT id, code, title, moisture_limit_pct, dimensions, cad_media_id FROM catalog_items"
    )
    .all() as Array<{
    id: string;
    code: string;
    title: string;
    moisture_limit_pct: number;
    dimensions: string;
    cad_media_id: string | null;
  }>;
  const catalogById = new Map(catalogRows.map((c) => [c.id, c]));

  const workshops = db
    .prepare("SELECT id, name, cluster_city FROM workshops ORDER BY cluster_city, name")
    .all();

  const orders = rows.map((o) => {
    const cat = catalogById.get(o.catalog_item_id);
    const isWorkshopOwner =
      user.role === "perajin" && o.workshop_id === user.workshop_id;
    const isBuyer =
      user.role === "eksportir" &&
      o.buyer_user_id === user.id;

    return {
      ...o,
      catalog_code: cat?.code ?? o.catalog_item_id,
      catalog_title: cat?.title ?? "Desain Kriya",
      catalog_dimensions: cat?.dimensions ?? "-",
      moisture_limit_pct: cat?.moisture_limit_pct ?? 12,
      cad_download_url:
        o.cad_unlocked === 1 && cat?.cad_media_id
          ? `/api/media/${cat.cad_media_id}`
          : null,
      can_confirm_rfq:
        o.status === "RFQ" && (isWorkshopOwner || user.role === "koperasi"),
      can_update_production: isWorkshopOwner || user.role === "koperasi",
      can_complete_order:
        o.status === "Siap Kirim" &&
        (isBuyer || isWorkshopOwner || user.role === "koperasi"),
      can_submit_qc:
        o.status !== "RFQ" &&
        (isWorkshopOwner || isBuyer || user.role === "koperasi"),
      qc_history: qcByOrder.get(o.id) ?? [],
      suborders: subordersByOrder.get(o.id) ?? [],
      spec_revisions: revisionsByOrder.get(o.id) ?? [],
      linked_batches: batchesByOrder.get(o.id) ?? [],
    };
  });

  return NextResponse.json({ orders, workshops });
}

export async function POST(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["eksportir", "koperasi"], req, db);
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
      {
        error: "Data pengajuan pesanan tidak valid.",
        issues: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const item = db
    .prepare(
      `SELECT id, code, title, owner_workshop_id, owner_workshop_name, spec_version, dimensions, moisture_limit_pct
       FROM catalog_items WHERE id = ? OR code = ?`
    )
    .get(parsed.data.catalog_item_id, parsed.data.catalog_item_id) as
    | {
        id: string;
        code: string;
        title: string;
        owner_workshop_id: string;
        owner_workshop_name: string;
        spec_version: number;
        dimensions: string;
        moisture_limit_pct: number;
      }
    | undefined;

  if (!item) {
    return NextResponse.json(
      { error: "Desain katalog tidak ditemukan." },
      { status: 404 }
    );
  }

  const now = new Date().toISOString();
  if (auth.user.role === "eksportir") {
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
            "Anda harus menyetujui NDA digital untuk desain ini sebelum mengajukan pesanan.",
        },
        { status: 403 }
      );
    }
  }

  const id = `ord_${crypto.randomUUID().slice(0, 8)}`;
  const orderCode = generateUniqueCode(db, "orders", "order_code", "PO-2027");
  const specHash = crypto
    .createHash("sha256")
    .update(
      `${item.id}:v${item.spec_version}:${item.dimensions}:${item.moisture_limit_pct}pct`
    )
    .digest("hex");

  // CRITICAL SECURITY FIX: Buyer/Exporter PO starts as 'RFQ' with cad_unlocked = 0 until workshop/koperasi confirms!
  const initialStatus: OrderRow["status"] = "RFQ";
  const initialCadUnlocked = 0;

  db.prepare(
    `INSERT INTO orders (
      id, order_code, catalog_item_id, buyer_user_id, buyer_name, workshop_id, workshop_name,
      qty, agreed_price_idr, target_delivery_date, status, spec_version, spec_hash,
      cad_unlocked, rework_required, rework_notes, completed_at, version, client_uuid, lww_ts,
      manual_review, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', NULL, 1, ?, ?, 0, ?, ?)`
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
    initialStatus,
    item.spec_version,
    specHash,
    initialCadUnlocked,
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
    actionType: "ORDER_RFQ_CREATED",
    targetTable: "orders",
    targetId: id,
    outcome: "ALLOWED",
    detail: `Permintaan harga ${orderCode} diajukan untuk ${item.code} (${parsed.data.qty} unit). Menunggu konfirmasi bengkel sebelum CAD terbuka.`,
    createdAt: now,
  });

  const created = db
    .prepare("SELECT * FROM orders WHERE id = ?")
    .get(id) as unknown as OrderRow;

  return NextResponse.json(
    {
      order: created,
      cad_unlocked: false,
      message:
        "Permintaan pesanan tercatat (RFQ). File gambar kerja CAD akan terbuka otomatis setelah bengkel atau koperasi mengonfirmasi pesanan.",
    },
    { status: 201 }
  );
}

export async function PATCH(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(
    ["perajin", "eksportir", "koperasi"],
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
      {
        error: "Payload pembaruan pesanan tidak valid.",
        issues: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const user = auth.user;
  const now = new Date().toISOString();

  // Atomic BEGIN IMMEDIATE optimistic lock + role state machine!
  const txResult = withWriteTransaction(db, () => {
    const existing = db
      .prepare("SELECT * FROM orders WHERE id = ?")
      .get(parsed.data.id) as OrderRow | undefined;

    if (!existing) {
      return { status: 404 as const, error: "Pesanan tidak ditemukan." };
    }

    const isWorkshopOwner =
      user.role === "perajin" && existing.workshop_id === user.workshop_id;
    const isBuyer =
      user.role === "eksportir" &&
      existing.buyer_user_id === user.id;

    if (user.role === "perajin" && !isWorkshopOwner) {
      return {
        status: 403 as const,
        error: "Anda tidak memiliki izin mengubah pesanan bengkel lain.",
      };
    }
    if (user.role === "eksportir" && !isBuyer) {
      return {
        status: 403 as const,
        error: "Anda tidak memiliki izin mengubah pesanan pembeli lain.",
      };
    }

    // Optimistic Concurrency Check inside transaction!
    if (parsed.data.expected_version !== existing.version) {
      return {
        status: 409 as const,
        error:
          "Konflik pembaruan: pesanan telah diubah pihak lain. Muat ulang versi terbaru terlebih dahulu.",
        current_version: existing.version,
        expected_version: parsed.data.expected_version,
        server_order: existing,
      };
    }

    const nextStatus = parsed.data.status ?? existing.status;

    // Validate status transition & role permission
    if (parsed.data.status && parsed.data.status !== existing.status) {
      const allowedNext = ALLOWED_TRANSITIONS[existing.status] ?? [];
      if (!allowedNext.includes(parsed.data.status) && user.role !== "koperasi") {
        return {
          status: 400 as const,
          error: `Status pesanan tidak dapat berpindah langsung dari '${existing.status}' ke '${parsed.data.status}'.`,
        };
      }

      // Only owning workshop or koperasi can confirm RFQ (unlocking CAD!)
      if (existing.status === "RFQ" && parsed.data.status === "Dikonfirmasi") {
        if (!isWorkshopOwner && user.role !== "koperasi") {
          return {
            status: 403 as const,
            error:
              "Hanya bengkel pemilik desain atau pengurus koperasi yang dapat mengonfirmasi pesanan dan membuka file CAD.",
          };
        }
      }

      // Only workshop or koperasi can advance production stages
      if (
        ["Produksi", "QC", "Siap Kirim"].includes(parsed.data.status) &&
        !isWorkshopOwner &&
        user.role !== "koperasi"
      ) {
        return {
          status: 403 as const,
          error:
            "Tahap produksi dan kesiapan kirim hanya diperbarui oleh bengkel atau koperasi.",
        };
      }

      // Block shipping/completion when QC rework is still pending
      if (
        (parsed.data.status === "Siap Kirim" || parsed.data.status === "Selesai") &&
        existing.rework_required === 1
      ) {
        return {
          status: 409 as const,
          error:
            "Pesanan masih berstatus perlu perbaikan mutu (cek mutu gagal). Selesaikan cek mutu ulang hingga lolos terlebih dahulu.",
          current_version: existing.version,
        };
      }
    }

    // Prevent silent qty / delivery date mutation once order is confirmed (must use Spec Revision!)
    const wantsSpecFieldEdit =
      (parsed.data.qty !== undefined && parsed.data.qty !== existing.qty) ||
      (parsed.data.target_delivery_date !== undefined &&
        parsed.data.target_delivery_date !== existing.target_delivery_date);

    let nextSpecVersion = existing.spec_version;
    let nextSpecHash = existing.spec_hash;
    if (wantsSpecFieldEdit && existing.status !== "RFQ") {
      if (user.role !== "koperasi") {
        return {
          status: 403 as const,
          error:
            "Jumlah atau tanggal kirim pesanan yang sudah dikonfirmasi tidak boleh diubah sepihak. Gunakan fitur Ajukan Revisi Spesifikasi agar kedua pihak menyetujui.",
        };
      }
      nextSpecVersion = existing.spec_version + 1;
      nextSpecHash = crypto
        .createHash("sha256")
        .update(
          `${existing.catalog_item_id}:v${nextSpecVersion}:${parsed.data.qty ?? existing.qty}:${parsed.data.target_delivery_date ?? existing.target_delivery_date}`
        )
        .digest("hex");
    }

    const nextQty = parsed.data.qty ?? existing.qty;
    const nextDate =
      parsed.data.target_delivery_date ?? existing.target_delivery_date;
    const nextCadUnlocked =
      nextStatus !== "RFQ" ? 1 : existing.cad_unlocked;
    const nextCompletedAt =
      nextStatus === "Selesai"
        ? existing.completed_at ?? now
        : existing.completed_at;
    let nextReworkRequired = existing.rework_required;
    let nextReworkNotes = parsed.data.rework_notes ?? existing.rework_notes;
    let effectiveStatus = nextStatus;

    let insertedQc: Record<string, unknown> | null = null;
    if (parsed.data.qc) {
      const cat = db
        .prepare("SELECT moisture_limit_pct FROM catalog_items WHERE id = ?")
        .get(existing.catalog_item_id) as { moisture_limit_pct: number } | undefined;
      const moistureLimit = cat?.moisture_limit_pct ?? 12;
      const passed =
        parsed.data.qc.moisture_content_pct <= moistureLimit &&
        parsed.data.qc.dimension_pass &&
        parsed.data.qc.finishing_pass;
      const firstPassResult = passed ? "PASS" : "FAIL";

      const prevQcCount = db
        .prepare("SELECT COUNT(*) AS count FROM qc_checklists WHERE order_id = ?")
        .get(existing.id) as { count: number };
      const isFirstPass = prevQcCount.count === 0 ? 1 : 0;

      const qcId = `qc_${crypto.randomUUID().slice(0, 8)}`;
      db.prepare(
        `INSERT INTO qc_checklists (
          id, order_id, inspector_user_id, inspector_name, moisture_content_pct,
          dimension_pass, finishing_pass, evidence_photo_ref, evidence_media_id,
          first_pass_result, is_first_pass, notes, client_uuid, version, lww_ts, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      ).run(
        qcId,
        existing.id,
        user.id,
        user.name,
        parsed.data.qc.moisture_content_pct,
        parsed.data.qc.dimension_pass ? 1 : 0,
        parsed.data.qc.finishing_pass ? 1 : 0,
        parsed.data.qc.evidence_photo_ref,
        parsed.data.qc.evidence_media_id ?? null,
        firstPassResult,
        isFirstPass,
        parsed.data.qc.notes,
        qcId,
        now,
        now
      );

      if (!passed) {
        nextReworkRequired = 1;
        nextReworkNotes =
          parsed.data.qc.notes || "Perlu perbaikan mutu sesuai hasil cek mutu.";
        if (effectiveStatus === "QC" || effectiveStatus === "Siap Kirim") {
          effectiveStatus = "Produksi";
        }
      } else {
        nextReworkRequired = 0;
      }

      insertedQc = db
        .prepare("SELECT * FROM qc_checklists WHERE id = ?")
        .get(qcId) as Record<string, unknown>;
    }

    const updateRes = db
      .prepare(
        `UPDATE orders
         SET status = ?, qty = ?, target_delivery_date = ?, spec_version = ?, spec_hash = ?,
             cad_unlocked = ?, rework_required = ?, rework_notes = ?, completed_at = ?,
             version = version + 1, lww_ts = ?, updated_at = ?
         WHERE id = ? AND version = ?`
      )
      .run(
        effectiveStatus,
        nextQty,
        nextDate,
        nextSpecVersion,
        nextSpecHash,
        nextCadUnlocked,
        nextReworkRequired,
        nextReworkNotes,
        nextCompletedAt,
        now,
        now,
        existing.id,
        existing.version
      );

    if (updateRes.changes === 0) {
      return {
        status: 409 as const,
        error: "Terjadi pembaruan bersamaan pada pesanan. Muat ulang versi terbaru.",
        current_version: existing.version,
        expected_version: parsed.data.expected_version,
      };
    }

    const actionType =
      existing.status === "RFQ" && effectiveStatus === "Dikonfirmasi"
        ? "ORDER_CONFIRMED_CAD_UNLOCKED"
        : "ORDER_UPDATED";

    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      actionType,
      targetTable: "orders",
      targetId: existing.id,
      outcome: "ALLOWED",
      detail: `Pesanan ${existing.order_code} diperbarui: status '${existing.status}' -> '${effectiveStatus}', versi ${existing.version + 1}.`,
      createdAt: now,
    });

    const updatedOrder = db
      .prepare("SELECT * FROM orders WHERE id = ?")
      .get(existing.id) as unknown as OrderRow;

    return {
      status: 200 as const,
      order: updatedOrder,
      qc: insertedQc,
    };
  });

  if (txResult.status !== 200) {
    return NextResponse.json(
      {
        error: txResult.error,
        current_version:
          "current_version" in txResult ? txResult.current_version : undefined,
        expected_version:
          "expected_version" in txResult ? txResult.expected_version : undefined,
        server_order:
          "server_order" in txResult ? txResult.server_order : undefined,
      },
      { status: txResult.status }
    );
  }

  return NextResponse.json(
    { order: txResult.order, qc: txResult.qc },
    { status: 200 }
  );
}

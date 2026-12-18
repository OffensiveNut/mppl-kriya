import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth, requireRole, signQrPayload } from "@/lib/auth";
import { recordAuditLog, withWriteTransaction } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import {
  BATCH_QUICK_FIELDS,
  batchQuickInputSchema,
  batchStatusPatchSchema,
  extractQuickPayload,
  generateUniqueCode,
  LEGAL_DISCLAIMER,
} from "@/lib/validators";

interface BatchRow {
  id: string;
  batch_code: string;
  workshop_id: string;
  workshop_name: string;
  cluster_city: string;
  supplier_name: string;
  supplier_tier: string;
  wood_or_material: string;
  volume_m3: number;
  legality_scheme: "SVLK" | "V-Legal" | "Non-Kayu/Rotan";
  legality_status: "Terverifikasi" | "Dalam Pendampingan" | "Perlu Kelengkapan";
  doc_photo_name: string;
  doc_media_id: string | null;
  stk04_qr_token: string | null;
  verified_by_user_id: string | null;
  verified_by_org: string;
  verified_at: string | null;
  qr_signature: string;
  legal_disclaimer: string;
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
  const status = url.searchParams.get("status");
  const user = auth.user;

  let rows: BatchRow[];
  if (user.role === "perajin") {
    rows = db
      .prepare(
        `SELECT * FROM production_batches
         WHERE workshop_id = ? OR created_by = ?
         ORDER BY updated_at DESC, id DESC`
      )
      .all(user.workshop_id ?? "", user.id) as unknown as BatchRow[];
  } else if (user.role === "pemasok") {
    rows = db
      .prepare(
        `SELECT * FROM production_batches
         WHERE created_by = ? OR supplier_name = ?
         ORDER BY updated_at DESC, id DESC`
      )
      .all(user.id, user.workshop_name ?? "") as unknown as BatchRow[];
  } else if (user.role === "eksportir") {
    // Exporters & buyers see batches linked to their orders plus verified/assisted traceability entries
    rows = db
      .prepare(
        `SELECT DISTINCT b.* FROM production_batches b
         LEFT JOIN order_batches ob ON ob.batch_id = b.id
         LEFT JOIN orders o ON o.id = ob.order_id
         WHERE o.buyer_user_id = ?
            OR b.legality_status IN ('Terverifikasi', 'Dalam Pendampingan')
         ORDER BY b.updated_at DESC, b.id DESC`
      )
      .all(user.id) as unknown as BatchRow[];
  } else {
    // koperasi, verifikator, dinas, desainer
    rows = db
      .prepare(
        `SELECT * FROM production_batches ORDER BY updated_at DESC, id DESC`
      )
      .all() as unknown as BatchRow[];
  }

  if (status) {
    rows = rows.filter((b) => b.legality_status === status);
  }

  const workshops = db
    .prepare(
      `SELECT id, name, cluster_city FROM workshops ORDER BY cluster_city, name`
    )
    .all();

  const supplierInfo =
    user.role === "pemasok"
      ? db
          .prepare(`SELECT * FROM suppliers WHERE user_id = ? LIMIT 1`)
          .get(user.id) ?? null
      : null;

  const enriched = rows.map((b) => {
    const isOwner =
      b.created_by === user.id ||
      (user.role === "perajin" && b.workshop_id === user.workshop_id);
    const canVerify = user.role === "verifikator" || user.role === "koperasi";
    const canEdit =
      canVerify ||
      ((user.role === "perajin" || user.role === "pemasok") &&
        isOwner &&
        b.legality_status !== "Terverifikasi");
    const canDelete =
      (user.role === "koperasi" || isOwner) &&
      b.legality_status !== "Terverifikasi";
    return {
      ...b,
      doc_media_url: b.doc_media_id ? `/api/media/${b.doc_media_id}` : null,
      verify_path: `/verify/${encodeURIComponent(b.batch_code)}?sig=${encodeURIComponent(b.qr_signature)}`,
      can_verify: canVerify,
      can_edit: canEdit,
      can_delete: canDelete,
    };
  });

  return NextResponse.json({
    batches: enriched,
    workshops,
    supplier_info: supplierInfo,
    legal_disclaimer: LEGAL_DISCLAIMER,
    max_quick_fields: BATCH_QUICK_FIELDS.length,
    quick_fields: BATCH_QUICK_FIELDS,
  });
}

export async function POST(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["perajin", "pemasok", "koperasi"], req, db);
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

  const parsed = batchQuickInputSchema.safeParse(extracted.quickPayload);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Input batch bahan harus mengikuti batas <=5 kolom cepat.",
        issues: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  if (extracted.clientUuid) {
    const existing = db
      .prepare("SELECT * FROM production_batches WHERE client_uuid = ?")
      .get(extracted.clientUuid) as BatchRow | undefined;
    if (existing) {
      return NextResponse.json(
        { batch: existing, legal_disclaimer: LEGAL_DISCLAIMER, deduplicated: true },
        { status: 200 }
      );
    }
  }

  // Validate doc_media_id if provided
  let docMediaId: string | null = null;
  let docPhotoName = parsed.data.doc_photo_name;
  if (extracted.docMediaId) {
    const media = db
      .prepare("SELECT id, filename, kind FROM media_files WHERE id = ?")
      .get(extracted.docMediaId) as
      | { id: string; filename: string; kind: string }
      | undefined;
    if (!media || media.kind !== "batch_doc") {
      return NextResponse.json(
        { error: "Berkas foto nota tidak ditemukan." },
        { status: 400 }
      );
    }
    docMediaId = media.id;
    if (!docPhotoName) {
      docPhotoName = media.filename;
    }
  }

  // Determine target workshop cleanly (never save supplier org as workshop_id!)
  let workshopId = auth.user.workshop_id ?? "ws-jepara-01";
  let workshopName = auth.user.workshop_name ?? auth.user.name;
  let clusterCity = auth.user.cluster_city;

  if (auth.user.role === "pemasok" || auth.user.role === "koperasi") {
    const targetWs = extracted.targetWorkshopId
      ? (db
          .prepare("SELECT id, name, cluster_city FROM workshops WHERE id = ?")
          .get(extracted.targetWorkshopId) as
          | { id: string; name: string; cluster_city: string }
          | undefined)
      : (db
          .prepare(
            `SELECT id, name, cluster_city FROM workshops
             ORDER BY CASE WHEN cluster_city = ? THEN 0 ELSE 1 END, id ASC LIMIT 1`
          )
          .get(auth.user.cluster_city) as
          | { id: string; name: string; cluster_city: string }
          | undefined);
    if (targetWs) {
      workshopId = targetWs.id;
      workshopName = targetWs.name;
      clusterCity = targetWs.cluster_city;
    }
  }

  // Determine supplier tier from suppliers table when available
  const supplierRow = db
    .prepare("SELECT tier FROM suppliers WHERE user_id = ? OR lower(name) = lower(?) LIMIT 1")
    .get(auth.user.id, parsed.data.supplier_name) as { tier: string } | undefined;
  const supplierTier =
    supplierRow?.tier ??
    (auth.user.role === "pemasok" ? "kecil_transisi" : "menengah_besar");

  const now = new Date().toISOString();
  const id = `bth_${crypto.randomUUID().slice(0, 8)}`;
  const clusterPrefix = clusterCity.slice(0, 3).toUpperCase();
  const batchCode = generateUniqueCode(
    db,
    "production_batches",
    "batch_code",
    `BTH-${clusterPrefix}-2027`
  );

  // Small-supplier protection: never auto-reject; route to Dalam Pendampingan or Perlu Kelengkapan
  const initialStatus =
    docMediaId || docPhotoName.length > 0
      ? "Dalam Pendampingan"
      : "Perlu Kelengkapan";

  const qrSig = signQrPayload({
    batchCode,
    stk04Token: null,
    legalityStatus: initialStatus,
  });

  db.prepare(
    `INSERT INTO production_batches (
      id, batch_code, workshop_id, workshop_name, cluster_city, supplier_name,
      supplier_tier, wood_or_material, volume_m3, legality_scheme, legality_status,
      doc_photo_name, doc_media_id, stk04_qr_token, verified_by_user_id,
      verified_by_org, verified_at, qr_signature, legal_disclaimer,
      client_uuid, version, lww_ts, manual_review, created_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, '', NULL, ?, ?, ?, 1, ?, 0, ?, ?, ?)`
  ).run(
    id,
    batchCode,
    workshopId,
    workshopName,
    clusterCity,
    parsed.data.supplier_name,
    supplierTier,
    parsed.data.wood_or_material,
    parsed.data.volume_m3,
    parsed.data.legality_scheme,
    initialStatus,
    docPhotoName,
    docMediaId,
    qrSig,
    LEGAL_DISCLAIMER,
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
    actionType: "BATCH_CREATED",
    targetTable: "production_batches",
    targetId: id,
    outcome: "ALLOWED",
    detail: `Catat batch bahan ${batchCode} (${parsed.data.wood_or_material}, ${parsed.data.volume_m3} m³) untuk ${workshopName}.`,
    createdAt: now,
  });

  const created = db
    .prepare("SELECT * FROM production_batches WHERE id = ?")
    .get(id) as unknown as BatchRow;

  return NextResponse.json(
    {
      batch: {
        ...created,
        doc_media_url: created.doc_media_id
          ? `/api/media/${created.doc_media_id}`
          : null,
      },
      legal_disclaimer: LEGAL_DISCLAIMER,
    },
    { status: 201 }
  );
}

export async function PATCH(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(
    ["verifikator", "koperasi", "pemasok", "perajin"],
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

  const parsed = batchStatusPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data pembaruan batch tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const user = auth.user;
  const now = new Date().toISOString();

  const txResult = withWriteTransaction(db, () => {
    const existing = db
      .prepare("SELECT * FROM production_batches WHERE id = ?")
      .get(parsed.data.id) as BatchRow | undefined;

    if (!existing) {
      return { error: "Batch bahan tidak ditemukan.", status: 404 as const };
    }

    const canVerify = user.role === "verifikator" || user.role === "koperasi";
    const isOwner =
      existing.created_by === user.id ||
      (user.role === "perajin" && existing.workshop_id === user.workshop_id);

    // STRICT OWNERSHIP CHECK (fixes cross-workshop IDOR!)
    if (!canVerify && !isOwner) {
      recordAuditLog(db, {
        id: `aud_${crypto.randomUUID().slice(0, 8)}`,
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        actionType: "BATCH_PATCH_DENIED",
        targetTable: "production_batches",
        targetId: existing.id,
        outcome: "DENIED",
        detail: `Percobaan mengubah batch ${existing.batch_code} milik bengkel/pemasok lain ditolak.`,
        createdAt: now,
      });
      return {
        error: "Anda tidak memiliki izin mengubah batch milik bengkel atau pemasok lain.",
        status: 403 as const,
      };
    }

    // Block non-verifiers from tampering with already-verified batches, setting Terverifikasi, or forging stk04_qr_token!
    if (!canVerify) {
      if (existing.legality_status === "Terverifikasi") {
        return {
          error: "Batch yang sudah Terverifikasi hanya dapat diubah oleh Lembaga Verifikasi atau Koperasi.",
          status: 403 as const,
        };
      }
      if (parsed.data.legality_status === "Terverifikasi") {
        return {
          error:
            "Status Terverifikasi hanya dapat diberikan setelah pengesahan Lembaga Verifikasi resmi (LVLK).",
          status: 403 as const,
        };
      }
      if (parsed.data.stk04_qr_token !== undefined) {
        return {
          error: "Token pengesahan lembaga (STK-04) hanya dapat diisi oleh Lembaga Verifikasi resmi.",
          status: 403 as const,
        };
      }
    }

    if (
      parsed.data.expected_version !== undefined &&
      parsed.data.expected_version !== existing.version
    ) {
      return {
        error: "Batch bahan telah diperbarui pihak lain. Muat ulang data terbaru.",
        status: 409 as const,
        current_version: existing.version,
      };
    }

    let nextDocMediaId = existing.doc_media_id;
    let nextDocPhotoName = parsed.data.doc_photo_name ?? existing.doc_photo_name;
    if (parsed.data.doc_media_id !== undefined) {
      if (parsed.data.doc_media_id === null) {
        nextDocMediaId = null;
      } else {
        const media = db
          .prepare("SELECT id, filename, kind FROM media_files WHERE id = ?")
          .get(parsed.data.doc_media_id) as
          | { id: string; filename: string; kind: string }
          | undefined;
        if (!media || media.kind !== "batch_doc") {
          return { error: "Berkas foto nota tidak ditemukan.", status: 400 as const };
        }
        nextDocMediaId = media.id;
        if (parsed.data.doc_photo_name === undefined) {
          nextDocPhotoName = media.filename;
        }
      }
    }

    let nextStatus = parsed.data.legality_status ?? existing.legality_status;
    // Automatically move from Perlu Kelengkapan to Dalam Pendampingan when real doc photo is attached
    if (
      !parsed.data.legality_status &&
      existing.legality_status === "Perlu Kelengkapan" &&
      (nextDocMediaId || nextDocPhotoName.trim().length > 0)
    ) {
      nextStatus = "Dalam Pendampingan";
    }

    const nextWood = parsed.data.wood_or_material ?? existing.wood_or_material;
    const nextSupplier = parsed.data.supplier_name ?? existing.supplier_name;
    const nextVolume = parsed.data.volume_m3 ?? existing.volume_m3;
    const nextScheme = parsed.data.legality_scheme ?? existing.legality_scheme;

    const nextToken =
      nextStatus === "Terverifikasi"
        ? parsed.data.stk04_qr_token?.trim() ||
          existing.stk04_qr_token ||
          `STK04-${existing.batch_code}`
        : parsed.data.stk04_qr_token?.trim() ?? existing.stk04_qr_token;

    const verifiedByUserId =
      nextStatus === "Terverifikasi"
        ? user.id
        : existing.verified_by_user_id;
    const verifiedByOrg =
      nextStatus === "Terverifikasi"
        ? user.role === "verifikator"
          ? user.workshop_name || "LVLK Independen Indonesia"
          : `${user.workshop_name || "Koperasi"} (dicatat atas rujukan LVLK)`
        : existing.verified_by_org;
    const verifiedAt =
      nextStatus === "Terverifikasi" ? now : existing.verified_at;

    const nextSig = signQrPayload({
      batchCode: existing.batch_code,
      stk04Token: nextToken,
      legalityStatus: nextStatus,
    });

    const updateRes = db
      .prepare(
        `UPDATE production_batches
         SET wood_or_material = ?, supplier_name = ?, volume_m3 = ?, legality_scheme = ?,
             legality_status = ?, doc_photo_name = ?, doc_media_id = ?,
             stk04_qr_token = ?, verified_by_user_id = ?, verified_by_org = ?,
             verified_at = ?, qr_signature = ?, version = version + 1, lww_ts = ?, updated_at = ?
         WHERE id = ? AND version = ?`
      )
      .run(
        nextWood,
        nextSupplier,
        nextVolume,
        nextScheme,
        nextStatus,
        nextDocPhotoName,
        nextDocMediaId,
        nextToken,
        verifiedByUserId,
        verifiedByOrg,
        verifiedAt,
        nextSig,
        now,
        now,
        existing.id,
        existing.version
      );

    if (updateRes.changes === 0) {
      return {
        error: "Terjadi pembaruan bersamaan. Muat ulang data terbaru.",
        status: 409 as const,
        current_version: existing.version,
      };
    }

    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      actionType:
        nextStatus === "Terverifikasi"
          ? "BATCH_VERIFIED"
          : "BATCH_UPDATED",
      targetTable: "production_batches",
      targetId: existing.id,
      outcome: "ALLOWED",
      detail: `Batch ${existing.batch_code} diperbarui menjadi '${nextStatus}' (${verifiedByOrg || user.name}).`,
      watermarkTag: nextToken ?? "",
      createdAt: now,
    });

    const updated = db
      .prepare("SELECT * FROM production_batches WHERE id = ?")
      .get(existing.id) as unknown as BatchRow;

    return { status: 200 as const, batch: updated };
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

  return NextResponse.json(
    {
      batch: {
        ...txResult.batch,
        doc_media_url: txResult.batch.doc_media_id
          ? `/api/media/${txResult.batch.doc_media_id}`
          : null,
      },
      legal_disclaimer: LEGAL_DISCLAIMER,
    },
    { status: 200 }
  );
}

export async function DELETE(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["perajin", "pemasok", "koperasi"], req, db);
  if (auth.error) return auth.error;

  const url = new URL(req.url);
  const id = url.searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ error: "Parameter id wajib diisi." }, { status: 400 });
  }

  const existing = db
    .prepare("SELECT * FROM production_batches WHERE id = ?")
    .get(id) as BatchRow | undefined;

  if (!existing) {
    return NextResponse.json(
      { error: "Batch bahan tidak ditemukan." },
      { status: 404 }
    );
  }

  const isOwner =
    existing.created_by === auth.user.id ||
    (auth.user.role === "perajin" &&
      existing.workshop_id === auth.user.workshop_id);

  if (auth.user.role !== "koperasi" && !isOwner) {
    return NextResponse.json(
      { error: "Anda tidak diizinkan menghapus batch milik pihak lain." },
      { status: 403 }
    );
  }

  if (existing.legality_status === "Terverifikasi") {
    return NextResponse.json(
      { error: "Batch yang sudah Terverifikasi tidak dapat dihapus." },
      { status: 409 }
    );
  }

  const linkedOrder = db
    .prepare("SELECT order_id FROM order_batches WHERE batch_id = ? LIMIT 1")
    .get(existing.id);
  if (linkedOrder) {
    return NextResponse.json(
      { error: "Batch sudah tertaut pada pesanan ekspor dan tidak dapat dihapus." },
      { status: 409 }
    );
  }

  db.prepare("DELETE FROM production_batches WHERE id = ?").run(existing.id);

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    actionType: "BATCH_DELETED",
    targetTable: "production_batches",
    targetId: existing.id,
    outcome: "ALLOWED",
    detail: `Hapus batch bahan ${existing.batch_code}.`,
  });

  return NextResponse.json({ ok: true, id: existing.id }, { status: 200 });
}

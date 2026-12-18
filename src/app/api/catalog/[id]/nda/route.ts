import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import {
  ANALOG_HOLE_NOTICE,
  ndaAcceptSchema,
  ndaRevokeSchema,
} from "@/lib/validators";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const db = getSeededDb();
  const auth = await requireRole(["eksportir", "koperasi"], req, db);
  if (auth.error) return auth.error;

  const { id: catalogItemId } = await context.params;
  const item = db
    .prepare("SELECT id, code, title, preview_media_id FROM catalog_items WHERE id = ? OR code = ?")
    .get(catalogItemId, catalogItemId) as
    | { id: string; code: string; title: string; preview_media_id: string | null }
    | undefined;

  if (!item) {
    return NextResponse.json(
      { error: "Desain katalog tidak ditemukan." },
      { status: 404 }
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

  const parsed = ndaAcceptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Persetujuan NDA digital (accepted: true) wajib diberikan." },
      { status: 400 }
    );
  }

  const now = new Date();
  const signedAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + 180 * 24 * 60 * 60 * 1000).toISOString();
  const watermarkSeed = `WM-${auth.user.id.slice(-4).toUpperCase()}-${item.code}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;

  const existing = db
    .prepare(
      "SELECT id, revoked, revoked_reason FROM nda_consents WHERE catalog_item_id = ? AND user_id = ?"
    )
    .get(item.id, auth.user.id) as
    | { id: string; revoked: number; revoked_reason: string }
    | undefined;

  // CRITICAL SECURITY FIX: Never allow a buyer whose NDA was revoked by Koperasi to self-unrevoke!
  if (existing && existing.revoked === 1) {
    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.user.role,
      actionType: "NDA_REACTIVATION_DENIED",
      targetTable: "nda_consents",
      targetId: existing.id,
      outcome: "DENIED",
      detail: `Pengguna mencoba mengaktifkan ulang NDA yang telah dicabut Koperasi untuk ${item.code}.`,
      createdAt: signedAt,
    });
    return NextResponse.json(
      {
        error: `Akses NDA Anda untuk desain ini telah dicabut oleh Komite Etik Koperasi (${existing.revoked_reason || "pelanggaran kerahasiaan"}). Hubungi pengurus koperasi.`,
      },
      { status: 403 }
    );
  }

  let ndaId: string;
  if (existing) {
    ndaId = existing.id;
    db.prepare(
      `UPDATE nda_consents
       SET nda_version = ?, accepted = 1, watermark_seed = ?, signed_at = ?, expires_at = ?
       WHERE id = ?`
    ).run(parsed.data.nda_version, watermarkSeed, signedAt, expiresAt, ndaId);
  } else {
    ndaId = `nda_${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(
      `INSERT INTO nda_consents (
        id, catalog_item_id, user_id, nda_version, accepted, watermark_seed, signed_at, expires_at, revoked
      ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, 0)`
    ).run(
      ndaId,
      item.id,
      auth.user.id,
      parsed.data.nda_version,
      watermarkSeed,
      signedAt,
      expiresAt
    );
  }

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    actionType: "NDA_SIGNED",
    targetTable: "nda_consents",
    targetId: item.id,
    outcome: "ALLOWED",
    detail: `NDA digital disetujui untuk ${item.code} (${item.title}). File CAD tetap terkunci hingga pesanan dikonfirmasi bengkel.`,
    watermarkTag: watermarkSeed,
    createdAt: signedAt,
  });

  const unlockedOrder = db
    .prepare(
      `SELECT id FROM orders
       WHERE catalog_item_id = ? AND buyer_user_id = ? AND cad_unlocked = 1 AND status != 'RFQ'
       LIMIT 1`
    )
    .get(item.id, auth.user.id);

  return NextResponse.json(
    {
      nda: {
        id: ndaId,
        catalog_item_id: item.id,
        nda_version: parsed.data.nda_version,
        watermark_seed: watermarkSeed,
        signed_at: signedAt,
        expires_at: expiresAt,
      },
      watermark_text: `${auth.user.email} · ${watermarkSeed}`,
      preview_url: item.preview_media_id ? `/api/media/${item.preview_media_id}` : null,
      cad_locked: !unlockedOrder,
      analog_hole_notice: ANALOG_HOLE_NOTICE,
    },
    { status: 201 }
  );
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const db = getSeededDb();
  const auth = await requireRole(["koperasi"], req, db);
  if (auth.error) return auth.error;

  const { id: catalogItemId } = await context.params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Format JSON pencabutan NDA tidak valid." },
      { status: 400 }
    );
  }

  const parsed = ndaRevokeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "user_id dan alasan pencabutan NDA wajib diisi.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const nda = db
    .prepare(
      "SELECT id, catalog_item_id, user_id, watermark_seed FROM nda_consents WHERE catalog_item_id = ? AND user_id = ?"
    )
    .get(catalogItemId, parsed.data.user_id) as
    | { id: string; catalog_item_id: string; user_id: string; watermark_seed: string }
    | undefined;

  if (!nda) {
    return NextResponse.json(
      { error: "Persetujuan NDA pembeli tidak ditemukan." },
      { status: 404 }
    );
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE nda_consents
     SET revoked = 1, revoked_by = ?, revoked_at = ?, revoked_reason = ?
     WHERE id = ?`
  ).run(auth.user.id, now, parsed.data.reason, nda.id);

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    actionType: "NDA_REVOKED",
    targetTable: "nda_consents",
    targetId: nda.id,
    outcome: "ALLOWED",
    detail: `Koperasi mencabut akses NDA pembeli ${parsed.data.user_id} (${parsed.data.reason}).`,
    watermarkTag: nda.watermark_seed,
    createdAt: now,
  });

  return NextResponse.json({ ok: true, revoked: true, nda_id: nda.id }, { status: 200 });
}

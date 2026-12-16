import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import { ANALOG_HOLE_NOTICE, ndaAcceptSchema } from "@/lib/validators";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const db = getSeededDb();
  const auth = await requireRole(["eksportir", "pembeli", "koperasi"], req, db);
  if (auth.error) return auth.error;

  const { id: catalogItemId } = await context.params;
  const item = db
    .prepare("SELECT id, code, title FROM catalog_items WHERE id = ?")
    .get(catalogItemId) as
    | { id: string; code: string; title: string }
    | undefined;

  if (!item) {
    return NextResponse.json(
      { error: "Item katalog tidak ditemukan." },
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
      { error: "Persetujuan NDA digital wajib bernilai true.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const now = new Date();
  const signedAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString();
  const watermarkSeed = `WM-${auth.user.role.slice(0, 3).toUpperCase()}-${crypto
    .randomBytes(3)
    .toString("hex")
    .toUpperCase()}`;

  const existing = db
    .prepare(
      "SELECT id, watermark_seed FROM nda_consents WHERE catalog_item_id = ? AND user_id = ?"
    )
    .get(catalogItemId, auth.user.id) as
    | { id: string; watermark_seed: string }
    | undefined;

  const ndaId = existing?.id ?? `nda_${crypto.randomUUID().slice(0, 8)}`;
  const activeSeed = existing?.watermark_seed ?? watermarkSeed;

  if (existing) {
    db.prepare(
      `UPDATE nda_consents
       SET nda_version = ?, accepted = 1, signed_at = ?, expires_at = ?, revoked = 0
       WHERE id = ?`
    ).run(parsed.data.nda_version, signedAt, expiresAt, existing.id);
  } else {
    db.prepare(
      `INSERT INTO nda_consents (
        id, catalog_item_id, user_id, nda_version, accepted, watermark_seed, signed_at, expires_at, revoked
      ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, 0)`
    ).run(
      ndaId,
      catalogItemId,
      auth.user.id,
      parsed.data.nda_version,
      activeSeed,
      signedAt,
      expiresAt
    );
  }

  const watermarkText = `${auth.user.name} (${auth.user.email}) | ${signedAt} | ${activeSeed}`;

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    actionType: "NDA_SIGNED",
    targetTable: "nda_consents",
    targetId: catalogItemId,
    outcome: "ALLOWED",
    detail: `NDA ${parsed.data.nda_version} disetujui untuk ${item.code} (${item.title}).`,
    watermarkTag: activeSeed,
    createdAt: signedAt,
  });

  const unlockedOrder = db
    .prepare(
      `SELECT id FROM orders WHERE catalog_item_id = ? AND buyer_user_id = ? AND cad_unlocked = 1 LIMIT 1`
    )
    .get(catalogItemId, auth.user.id);

  return NextResponse.json(
    {
      nda: {
        id: ndaId,
        catalog_item_id: catalogItemId,
        user_id: auth.user.id,
        nda_version: parsed.data.nda_version,
        accepted: true,
        watermark_seed: activeSeed,
        signed_at: signedAt,
        expires_at: expiresAt,
      },
      watermark_text: watermarkText,
      cad_locked: !unlockedOrder,
      analog_hole_notice: ANALOG_HOLE_NOTICE,
    },
    { status: 201 }
  );
}

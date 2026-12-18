import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";

interface MediaRow {
  id: string;
  owner_user_id: string;
  workshop_id: string | null;
  kind: "batch_doc" | "qc_photo" | "design_preview" | "design_cad";
  filename: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  content_base64: string;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const media = db
    .prepare("SELECT * FROM media_files WHERE id = ?")
    .get(id) as MediaRow | undefined;

  if (!media) {
    return NextResponse.json(
      { error: "Berkas media tidak ditemukan." },
      { status: 404 }
    );
  }

  const user = auth.user;
  const now = new Date().toISOString();

  if (media.kind === "design_cad" || media.kind === "design_preview") {
    const item = db
      .prepare(
        `SELECT id, code, owner_workshop_id, owner_user_id, designer_user_id
         FROM catalog_items
         WHERE preview_media_id = ? OR cad_media_id = ?`
      )
      .get(media.id, media.id) as
      | {
          id: string;
          code: string;
          owner_workshop_id: string;
          owner_user_id: string;
          designer_user_id: string | null;
        }
      | undefined;

    if (user.role === "pemasok" || user.role === "verifikator") {
      return NextResponse.json(
        { error: "Peran Anda tidak diizinkan membuka berkas katalog desain." },
        { status: 403 }
      );
    }

    const isOwner =
      media.owner_user_id === user.id ||
      (item &&
        (item.owner_user_id === user.id ||
          item.designer_user_id === user.id ||
          (user.role === "perajin" &&
            item.owner_workshop_id === user.workshop_id)));

    if (!isOwner && user.role !== "koperasi" && user.role !== "desainer") {
      if (!item) {
        return NextResponse.json(
          { error: "Akses berkas desain ditolak." },
          { status: 403 }
        );
      }
      if (user.role === "perajin") {
        recordAuditLog(db, {
          id: `aud_${crypto.randomUUID().slice(0, 8)}`,
          actorUserId: user.id,
          actorEmail: user.email,
          actorRole: user.role,
          actionType: "MEDIA_ACCESS_DENIED",
          targetTable: "media_files",
          targetId: media.id,
          outcome: "DENIED",
          detail: `Perajin lintas bengkel ditolak mengakses ${media.kind} milik ${item.code}.`,
          createdAt: now,
        });
        return NextResponse.json(
          { error: "Anda tidak dapat mengakses desain milik bengkel lain." },
          { status: 403 }
        );
      }

      const nda = db
        .prepare(
          `SELECT id, watermark_seed FROM nda_consents
           WHERE catalog_item_id = ? AND user_id = ? AND accepted = 1 AND revoked = 0 AND expires_at > ?`
        )
        .get(item.id, user.id, now) as
        | { id: string; watermark_seed: string }
        | undefined;

      if (!nda) {
        return NextResponse.json(
          { error: "Setujui NDA digital terlebih dahulu untuk membuka pratinjau desain." },
          { status: 403 }
        );
      }

      if (media.kind === "design_cad") {
        const unlockedOrder = db
          .prepare(
            `SELECT id FROM orders
             WHERE catalog_item_id = ? AND buyer_user_id = ? AND cad_unlocked = 1 AND status != 'RFQ'
             LIMIT 1`
          )
          .get(item.id, user.id);
        if (!unlockedOrder) {
          recordAuditLog(db, {
            id: `aud_${crypto.randomUUID().slice(0, 8)}`,
            actorUserId: user.id,
            actorEmail: user.email,
            actorRole: user.role,
            actionType: "CAD_DOWNLOAD_DENIED",
            targetTable: "media_files",
            targetId: media.id,
            outcome: "DENIED",
            detail: `Unduh CAD ${item.code} ditolak karena pesanan belum dikonfirmasi bengkel.`,
            createdAt: now,
          });
          return NextResponse.json(
            {
              error:
                "File CAD masih terkunci. Tunggu bengkel mengonfirmasi pesanan terlebih dahulu.",
            },
            { status: 403 }
          );
        }

        recordAuditLog(db, {
          id: `aud_${crypto.randomUUID().slice(0, 8)}`,
          actorUserId: user.id,
          actorEmail: user.email,
          actorRole: user.role,
          actionType: "CAD_DOWNLOADED",
          targetTable: "media_files",
          targetId: media.id,
          outcome: "ALLOWED",
          detail: `Pembeli/eksportir mengunduh file CAD ${media.filename} (${item.code}).`,
          watermarkTag: nda.watermark_seed,
          createdAt: now,
        });
      }
    }
  } else if (media.kind === "batch_doc") {
    if (
      user.role === "perajin" &&
      media.workshop_id &&
      media.workshop_id !== user.workshop_id &&
      media.owner_user_id !== user.id
    ) {
      return NextResponse.json(
        { error: "Nota bahan milik bengkel lain tidak dapat dibuka." },
        { status: 403 }
      );
    }
  } else if (media.kind === "qc_photo") {
    if (user.role === "pemasok") {
      return NextResponse.json(
        { error: "Pemasok tidak memiliki akses foto cek mutu pesanan." },
        { status: 403 }
      );
    }
    if (user.role === "perajin" && media.workshop_id && media.workshop_id !== user.workshop_id) {
      return NextResponse.json(
        { error: "Foto cek mutu milik bengkel lain tidak dapat dibuka." },
        { status: 403 }
      );
    }
  }

  let binary = Buffer.from(media.content_base64, "base64");
  if (media.mime_type === "image/svg+xml") {
    const svgText = binary.toString("utf8");
    if (svgText.includes("MC <= ")) {
      const repairedText = svgText.replaceAll("MC <= ", "MC &lt;= ");
      binary = Buffer.from(repairedText, "utf8");
      const repairedBase64 = binary.toString("base64");
      const repairedHash = crypto.createHash("sha256").update(binary).digest("hex");
      try {
        db.prepare(
          "UPDATE media_files SET content_base64 = ?, size_bytes = ?, sha256 = ? WHERE id = ?"
        ).run(repairedBase64, binary.length, repairedHash, media.id);
      } catch {
        // Serve repaired SVG even if DB update is skipped.
      }
    }
  }
  const headers: Record<string, string> = {
    "Content-Type": media.mime_type,
    "Content-Length": String(binary.length),
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };

  if (media.kind === "design_cad") {
    headers["Content-Disposition"] = `attachment; filename="${media.filename}"`;
  } else {
    headers["Content-Disposition"] = `inline; filename="${media.filename}"`;
  }

  return new NextResponse(binary, { status: 200, headers });
}

import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth, requireRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import { ANALOG_HOLE_NOTICE, catalogUploadSchema } from "@/lib/validators";

interface CatalogRow {
  id: string;
  code: string;
  title: string;
  category: string;
  cluster_city: string;
  wood_or_material: string;
  dimensions: string;
  lead_days: number;
  moisture_limit_pct: number;
  price_band_public: string;
  owner_workshop_id: string;
  owner_workshop_name: string;
  owner_user_id: string;
  preview_svg_seed: string;
  cad_file_ref: string;
  spec_version: number;
  is_restricted: number;
  created_at: string;
}

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  const user = auth.user;
  const nowIso = new Date().toISOString();
  const url = new URL(req.url);
  const requestedId = url.searchParams.get("id");

  if (user.role === "pemasok") {
    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      actionType: "CATALOG_ACCESS_DENIED",
      targetTable: "catalog_items",
      targetId: requestedId ?? "all",
      outcome: "DENIED",
      detail: "Pemasok bahan baku diblokir dari katalog desain terbatas.",
      createdAt: nowIso,
    });
    return NextResponse.json(
      {
        error:
          "Akses katalog desain ditolak untuk peran pemasok. Katalog hanya untuk pemilik bengkel, eksportir, pembeli, dan koperasi.",
      },
      { status: 403 }
    );
  }

  if (requestedId) {
    const item = db
      .prepare("SELECT * FROM catalog_items WHERE id = ?")
      .get(requestedId) as CatalogRow | undefined;

    if (!item) {
      return NextResponse.json(
        { error: "Item katalog tidak ditemukan." },
        { status: 404 }
      );
    }

    if (
      user.role === "perajin" &&
      item.owner_workshop_id !== user.workshop_id
    ) {
      recordAuditLog(db, {
        id: `aud_${crypto.randomUUID().slice(0, 8)}`,
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        actionType: "CATALOG_CROSS_WORKSHOP_DENIED",
        targetTable: "catalog_items",
        targetId: item.id,
        outcome: "DENIED",
        detail: `Perajin bengkel ${user.workshop_id} mencoba mengakses desain milik ${item.owner_workshop_id}.`,
        createdAt: nowIso,
      });
      return NextResponse.json(
        {
          error:
            "Akses ditolak: desain bengkel lain terisolasi untuk melindungi HKI perajin.",
        },
        { status: 403 }
      );
    }
  }

  let rows: CatalogRow[];
  if (user.role === "perajin") {
    rows = db
      .prepare(
        "SELECT * FROM catalog_items WHERE owner_workshop_id = ? ORDER BY created_at DESC"
      )
      .all(user.workshop_id ?? "") as unknown as CatalogRow[];
  } else {
    rows = db
      .prepare("SELECT * FROM catalog_items ORDER BY created_at DESC")
      .all() as unknown as CatalogRow[];
  }

  if (requestedId) {
    rows = rows.filter((r) => r.id === requestedId);
  }

  const ndaRows = db
    .prepare(
      `SELECT catalog_item_id, watermark_seed, signed_at, expires_at
       FROM nda_consents
       WHERE user_id = ? AND accepted = 1 AND revoked = 0 AND expires_at > ?`
    )
    .all(user.id, nowIso) as Array<{
    catalog_item_id: string;
    watermark_seed: string;
    signed_at: string;
    expires_at: string;
  }>;

  const ndaMap = new Map(ndaRows.map((n) => [n.catalog_item_id, n]));

  const unlockedOrders = db
    .prepare(
      `SELECT DISTINCT catalog_item_id
       FROM orders
       WHERE buyer_user_id = ? AND cad_unlocked = 1`
    )
    .all(user.id) as Array<{ catalog_item_id: string }>;
  const unlockedSet = new Set(unlockedOrders.map((o) => o.catalog_item_id));

  const items = rows.map((item) => {
    const isOwner =
      user.role === "perajin" && item.owner_workshop_id === user.workshop_id;
    const nda = ndaMap.get(item.id);
    const ndaSigned = isOwner || Boolean(nda);
    const cadLocked = isOwner ? false : !unlockedSet.has(item.id);

    const watermarkText = isOwner
      ? `PEMILIK BENGKEL: ${item.owner_workshop_name} | ${nowIso}`
      : nda
        ? `${user.name} (${user.email}) | ${nowIso} | ${nda.watermark_seed}`
        : null;

    return {
      id: item.id,
      code: item.code,
      title: item.title,
      category: item.category,
      cluster_city: item.cluster_city,
      wood_or_material: item.wood_or_material,
      dimensions: item.dimensions,
      lead_days: item.lead_days,
      moisture_limit_pct: item.moisture_limit_pct,
      price_band_public: item.price_band_public,
      owner_workshop_id: item.owner_workshop_id,
      owner_workshop_name: item.owner_workshop_name,
      spec_version: item.spec_version,
      is_restricted: Boolean(item.is_restricted),
      nda_signed: ndaSigned,
      preview_available: ndaSigned || user.role === "koperasi",
      preview_svg_seed: ndaSigned || user.role === "koperasi" ? item.preview_svg_seed : null,
      watermark_text: watermarkText,
      cad_locked: cadLocked,
      cad_file_ref: !cadLocked && ndaSigned ? item.cad_file_ref : null,
      analog_hole_notice: ANALOG_HOLE_NOTICE,
      created_at: item.created_at,
    };
  });

  return NextResponse.json(
    {
      items,
      analog_hole_notice: ANALOG_HOLE_NOTICE,
      competitor_designs_isolated: user.role === "perajin",
    },
    { status: 200 }
  );
}

export async function POST(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["perajin", "eksportir", "koperasi"], req, db);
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

  const parsed = catalogUploadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data desain katalog tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const id = `cat_${crypto.randomUUID().slice(0, 8)}`;
  const clusterCity = parsed.data.cluster_city ?? auth.user.cluster_city;
  const clusterPrefix = clusterCity.slice(0, 3).toUpperCase();
  const code = `DSN-${clusterPrefix}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  const ownerWorkshopId = auth.user.workshop_id ?? `ws-${auth.user.id}`;
  const ownerWorkshopName = auth.user.workshop_name ?? auth.user.name;
  const cadRef =
    parsed.data.cad_file_ref ||
    `s3://cad-vault/${code.toLowerCase()}-v1.step`;

  db.prepare(
    `INSERT INTO catalog_items (
      id, code, title, category, cluster_city, wood_or_material, dimensions,
      lead_days, moisture_limit_pct, price_band_public, owner_workshop_id,
      owner_workshop_name, owner_user_id, preview_svg_seed, cad_file_ref,
      spec_version, is_restricted, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)`
  ).run(
    id,
    code,
    parsed.data.title,
    parsed.data.category,
    clusterCity,
    parsed.data.wood_or_material,
    parsed.data.dimensions,
    parsed.data.lead_days,
    parsed.data.moisture_limit_pct,
    parsed.data.price_band_public,
    ownerWorkshopId,
    ownerWorkshopName,
    auth.user.id,
    code.toLowerCase(),
    cadRef,
    now
  );

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    actionType: "CATALOG_UPLOAD",
    targetTable: "catalog_items",
    targetId: id,
    outcome: "ALLOWED",
    detail: `Desain terbatas ${code} (${parsed.data.title}) diunggah dengan CAD terkunci pra-PO.`,
    createdAt: now,
  });

  const created = db
    .prepare("SELECT * FROM catalog_items WHERE id = ?")
    .get(id) as unknown as CatalogRow;

  return NextResponse.json(
    {
      item: {
        ...created,
        nda_signed: true,
        cad_locked: true,
        cad_file_ref: null,
        analog_hole_notice: ANALOG_HOLE_NOTICE,
      },
    },
    { status: 201 }
  );
}

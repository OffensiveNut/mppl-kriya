import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth, requireRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import {
  generateBlueprintSvg,
  generateStepCadContent,
  inferBlueprintKind,
} from "@/lib/media-templates";
import { getSeededDb } from "@/lib/seed";
import {
  ANALOG_HOLE_NOTICE,
  catalogPatchSchema,
  catalogUploadSchema,
  generateUniqueCode,
} from "@/lib/validators";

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
  designer_user_id: string | null;
  blueprint_kind: "chair" | "table" | "lamp" | "sofa" | "cabinet";
  preview_svg_seed: string;
  preview_media_id: string | null;
  cad_file_ref: string;
  cad_media_id: string | null;
  spec_version: number;
  is_restricted: number;
  created_at: string;
}

interface NdaRow {
  id: string;
  catalog_item_id: string;
  user_id: string;
  nda_version: string;
  accepted: number;
  watermark_seed: string;
  signed_at: string;
  expires_at: string;
  revoked: number;
  revoked_reason: string;
}

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  const user = auth.user;
  if (user.role === "pemasok" || user.role === "verifikator") {
    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      actionType: "CATALOG_ACCESS_DENIED",
      targetTable: "catalog_items",
      targetId: "all",
      outcome: "DENIED",
      detail: `Peran ${user.role} ditolak mengakses katalog desain terbatas.`,
    });
    return NextResponse.json(
      {
        error:
          "Katalog desain terbatas tidak dapat diakses oleh peran Anda.",
      },
      { status: 403 }
    );
  }

  const url = new URL(req.url);
  const itemId = url.searchParams.get("id");
  const now = new Date().toISOString();

  let rows: CatalogRow[];
  if (itemId) {
    const single = db
      .prepare("SELECT * FROM catalog_items WHERE id = ? OR code = ?")
      .get(itemId, itemId) as CatalogRow | undefined;

    if (!single) {
      return NextResponse.json(
        { error: "Desain katalog tidak ditemukan." },
        { status: 404 }
      );
    }

    if (
      user.role === "perajin" &&
      single.owner_workshop_id !== user.workshop_id &&
      single.owner_user_id !== user.id
    ) {
      recordAuditLog(db, {
        id: `aud_${crypto.randomUUID().slice(0, 8)}`,
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        actionType: "DESIGN_CROSS_WORKSHOP_DENIED",
        targetTable: "catalog_items",
        targetId: single.id,
        outcome: "DENIED",
        detail: `Bengkel ${user.workshop_id} ditolak mengakses desain milik ${single.owner_workshop_id}.`,
      });
      return NextResponse.json(
        { error: "Akses ditolak: Anda tidak dapat melihat desain bengkel lain." },
        { status: 403 }
      );
    }
    rows = [single];
  } else if (user.role === "perajin") {
    rows = db
      .prepare(
        `SELECT * FROM catalog_items
         WHERE owner_workshop_id = ? OR owner_user_id = ?
         ORDER BY created_at DESC`
      )
      .all(user.workshop_id ?? "", user.id) as unknown as CatalogRow[];
  } else {
    rows = db
      .prepare("SELECT * FROM catalog_items ORDER BY created_at DESC")
      .all() as unknown as CatalogRow[];
  }

  const ndaRows = db
    .prepare(
      `SELECT * FROM nda_consents
       WHERE user_id = ? AND accepted = 1 AND expires_at > ?`
    )
    .all(user.id, now) as unknown as NdaRow[];
  const ndaByItem = new Map(ndaRows.map((n) => [n.catalog_item_id, n]));

  const unlockedOrders = db
    .prepare(
      `SELECT DISTINCT catalog_item_id FROM orders
       WHERE buyer_user_id = ? AND cad_unlocked = 1 AND status != 'RFQ'`
    )
    .all(user.id) as { catalog_item_id: string }[];
  const unlockedSet = new Set(unlockedOrders.map((o) => o.catalog_item_id));

  // For Koperasi: also attach NDA signers so Komite Etik can revoke access
  const allSignersByItem = new Map<
    string,
    Array<{
      user_id: string;
      user_name: string;
      user_email: string;
      signed_at: string;
      revoked: boolean;
      revoked_reason: string;
    }>
  >();

  if (user.role === "koperasi") {
    const signers = db
      .prepare(
        `SELECT n.catalog_item_id, n.user_id, u.name AS user_name, u.email AS user_email,
                n.signed_at, n.revoked, n.revoked_reason
         FROM nda_consents n
         JOIN users u ON u.id = n.user_id
         ORDER BY n.signed_at DESC`
      )
      .all() as Array<{
      catalog_item_id: string;
      user_id: string;
      user_name: string;
      user_email: string;
      signed_at: string;
      revoked: number;
      revoked_reason: string;
    }>;
    for (const s of signers) {
      const list = allSignersByItem.get(s.catalog_item_id) ?? [];
      list.push({
        user_id: s.user_id,
        user_name: s.user_name,
        user_email: s.user_email,
        signed_at: s.signed_at,
        revoked: Boolean(s.revoked),
        revoked_reason: s.revoked_reason,
      });
      allSignersByItem.set(s.catalog_item_id, list);
    }
  }

  // Preload media metadata (filename & mime_type) for preview & CAD files
  const mediaIds = Array.from(
    new Set(
      rows
        .flatMap((r) => [r.preview_media_id, r.cad_media_id])
        .filter((v): v is string => Boolean(v))
    )
  );
  const mediaMetaMap = new Map<string, { filename: string; mime_type: string }>();
  if (mediaIds.length > 0) {
    const placeholders = mediaIds.map(() => "?").join(", ");
    const mediaRows = db
      .prepare(
        `SELECT id, filename, mime_type FROM media_files WHERE id IN (${placeholders})`
      )
      .all(...mediaIds) as Array<{
      id: string;
      filename: string;
      mime_type: string;
    }>;
    for (const m of mediaRows) {
      mediaMetaMap.set(m.id, { filename: m.filename, mime_type: m.mime_type });
    }
  }

  const items = rows.map((item) => {
    const isOwner =
      item.owner_user_id === user.id ||
      item.designer_user_id === user.id ||
      (user.role === "perajin" && item.owner_workshop_id === user.workshop_id);

    const nda = ndaByItem.get(item.id);
    const ndaRevoked = Boolean(nda && nda.revoked === 1);
    const ndaSigned =
      isOwner ||
      user.role === "koperasi" ||
      user.role === "desainer" ||
      Boolean(nda && nda.revoked === 0);
    const cadLocked =
      !isOwner &&
      user.role !== "koperasi" &&
      user.role !== "desainer" &&
      !(ndaSigned && unlockedSet.has(item.id));

    const watermarkText =
      !isOwner && nda && nda.revoked === 0
        ? `${user.email} · ${nda.watermark_seed}`
        : null;

    // Log explicit preview inspection on single-item view for buyers/exporters (US-07)
    if (
      itemId &&
      !isOwner &&
      user.role === "eksportir" &&
      nda &&
      nda.revoked === 0
    ) {
      recordAuditLog(db, {
        id: `aud_${crypto.randomUUID().slice(0, 8)}`,
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        actionType: "CATALOG_PREVIEW_VIEWED",
        targetTable: "catalog_items",
        targetId: item.id,
        outcome: "ALLOWED",
        detail: `Pratinjau desain ${item.code} dibuka dengan watermark aktif.`,
        watermarkTag: nda.watermark_seed,
        createdAt: now,
      });
    }

    const previewAvailable = ndaSigned;
    const previewUrl =
      previewAvailable && item.preview_media_id
        ? `/api/media/${item.preview_media_id}`
        : null;
    const cadDownloadUrl =
      !cadLocked && ndaSigned && item.cad_media_id
        ? `/api/media/${item.cad_media_id}`
        : null;

    const previewMeta = item.preview_media_id
      ? mediaMetaMap.get(item.preview_media_id) ?? null
      : null;
    const cadMeta = item.cad_media_id
      ? mediaMetaMap.get(item.cad_media_id) ?? null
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
      blueprint_kind: item.blueprint_kind,
      spec_version: item.spec_version,
      nda_signed: ndaSigned,
      nda_revoked: ndaRevoked,
      nda_revoked_reason: ndaRevoked ? nda?.revoked_reason ?? "" : "",
      preview_available: previewAvailable,
      preview_svg_seed: previewAvailable ? item.preview_svg_seed : null,
      preview_url: previewUrl,
      preview_filename: previewAvailable ? previewMeta?.filename ?? null : null,
      preview_mime_type: previewAvailable ? previewMeta?.mime_type ?? null : null,
      watermark_text: watermarkText,
      cad_locked: cadLocked,
      cad_file_ref: !cadLocked && ndaSigned ? item.cad_file_ref : null,
      cad_download_url: cadDownloadUrl,
      cad_filename: !cadLocked && ndaSigned ? cadMeta?.filename ?? null : null,
      can_edit:
        isOwner || user.role === "koperasi" || user.role === "desainer",
      nda_signers:
        user.role === "koperasi" ? allSignersByItem.get(item.id) ?? [] : undefined,
      analog_hole_notice: ANALOG_HOLE_NOTICE,
    };
  });

  return NextResponse.json({
    items,
    analog_hole_notice: ANALOG_HOLE_NOTICE,
  });
}

export async function POST(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(
    ["perajin", "desainer", "koperasi", "eksportir"],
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

  const parsed = catalogUploadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Data desain katalog tidak valid.",
        issues: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const id = `cat_${crypto.randomUUID().slice(0, 8)}`;

  let ownerWorkshopId = auth.user.workshop_id ?? "ws-jepara-01";
  let ownerWorkshopName = auth.user.workshop_name ?? auth.user.name;
  let clusterCity = parsed.data.cluster_city ?? auth.user.cluster_city;

  if (parsed.data.owner_workshop_id && auth.user.role !== "perajin") {
    const ws = db
      .prepare("SELECT id, name, cluster_city FROM workshops WHERE id = ?")
      .get(parsed.data.owner_workshop_id) as
      | { id: string; name: string; cluster_city: string }
      | undefined;
    if (ws) {
      ownerWorkshopId = ws.id;
      ownerWorkshopName = ws.name;
      clusterCity = ws.cluster_city as "Jepara" | "Yogyakarta" | "Bali";
    }
  }

  const prefix = `DSN-${clusterCity.slice(0, 3).toUpperCase()}`;
  const code = generateUniqueCode(db, "catalog_items", "code", prefix);
  const kind =
    parsed.data.blueprint_kind ??
    inferBlueprintKind(parsed.data.category, parsed.data.title);

  // Use uploaded media or generate genuine SVG blueprint + ISO-10303-21 STEP CAD file
  let previewMediaId = parsed.data.preview_media_id ?? null;
  if (!previewMediaId) {
    const svg = generateBlueprintSvg({
      kind,
      code,
      title: parsed.data.title,
      dimensions: parsed.data.dimensions,
      wood: parsed.data.wood_or_material,
      moistureLimitPct: parsed.data.moisture_limit_pct,
      specVersion: 1,
    });
    const buf = Buffer.from(svg, "utf8");
    previewMediaId = `med_prev_${id}`;
    db.prepare(
      `INSERT INTO media_files (
        id, owner_user_id, workshop_id, kind, filename, mime_type, size_bytes, sha256, content_base64, created_at
      ) VALUES (?, ?, ?, 'design_preview', ?, 'image/svg+xml', ?, ?, ?, ?)`
    ).run(
      previewMediaId,
      auth.user.id,
      ownerWorkshopId,
      `${code.toLowerCase()}-blueprint.svg`,
      buf.length,
      crypto.createHash("sha256").update(buf).digest("hex"),
      buf.toString("base64"),
      now
    );
  }

  let cadMediaId = parsed.data.cad_media_id ?? null;
  if (!cadMediaId) {
    const stepText = generateStepCadContent({
      code,
      title: parsed.data.title,
      dimensions: parsed.data.dimensions,
      wood: parsed.data.wood_or_material,
      moistureLimitPct: parsed.data.moisture_limit_pct,
      workshopName: ownerWorkshopName,
      specVersion: 1,
    });
    const buf = Buffer.from(stepText, "utf8");
    cadMediaId = `med_cad_${id}`;
    db.prepare(
      `INSERT INTO media_files (
        id, owner_user_id, workshop_id, kind, filename, mime_type, size_bytes, sha256, content_base64, created_at
      ) VALUES (?, ?, ?, 'design_cad', ?, 'application/step', ?, ?, ?, ?)`
    ).run(
      cadMediaId,
      auth.user.id,
      ownerWorkshopId,
      `${code.toLowerCase()}-v1.step`,
      buf.length,
      crypto.createHash("sha256").update(buf).digest("hex"),
      buf.toString("base64"),
      now
    );
  }

  const cadRef = `/api/media/${cadMediaId}`;
  const svgSeed = `blueprint-${kind}-${code.toLowerCase()}`;

  db.prepare(
    `INSERT INTO catalog_items (
      id, code, title, category, cluster_city, wood_or_material, dimensions,
      lead_days, moisture_limit_pct, price_band_public, owner_workshop_id,
      owner_workshop_name, owner_user_id, designer_user_id, blueprint_kind,
      preview_svg_seed, preview_media_id, cad_file_ref, cad_media_id,
      spec_version, is_restricted, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)`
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
    auth.user.role === "desainer" ? auth.user.id : null,
    kind,
    svgSeed,
    previewMediaId,
    cadRef,
    cadMediaId,
    now
  );

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    actionType: "DESIGN_UPLOADED",
    targetTable: "catalog_items",
    targetId: id,
    outcome: "ALLOWED",
    detail: `Unggah desain terbatas ${code} (${parsed.data.title}) dengan berkas CAD terproteksi.`,
    createdAt: now,
  });

  return NextResponse.json(
    {
      item: {
        id,
        code,
        title: parsed.data.title,
        category: parsed.data.category,
        cluster_city: clusterCity,
        wood_or_material: parsed.data.wood_or_material,
        dimensions: parsed.data.dimensions,
        lead_days: parsed.data.lead_days,
        moisture_limit_pct: parsed.data.moisture_limit_pct,
        price_band_public: parsed.data.price_band_public,
        owner_workshop_id: ownerWorkshopId,
        owner_workshop_name: ownerWorkshopName,
        blueprint_kind: kind,
        spec_version: 1,
        nda_signed: true,
        preview_available: true,
        preview_url: `/api/media/${previewMediaId}`,
        cad_locked: false,
        cad_file_ref: cadRef,
        cad_download_url: cadRef,
        can_edit: true,
      },
      analog_hole_notice: ANALOG_HOLE_NOTICE,
    },
    { status: 201 }
  );
}

export async function PATCH(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["perajin", "desainer", "koperasi"], req, db);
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

  const parsed = catalogPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data pembaruan desain tidak valid.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const existing = db
    .prepare("SELECT * FROM catalog_items WHERE id = ?")
    .get(parsed.data.id) as CatalogRow | undefined;

  if (!existing) {
    return NextResponse.json(
      { error: "Desain tidak ditemukan." },
      { status: 404 }
    );
  }

  const isOwner =
    existing.owner_user_id === auth.user.id ||
    existing.designer_user_id === auth.user.id ||
    (auth.user.role === "perajin" &&
      existing.owner_workshop_id === auth.user.workshop_id);

  if (
    auth.user.role !== "koperasi" &&
    auth.user.role !== "desainer" &&
    !isOwner
  ) {
    return NextResponse.json(
      { error: "Anda tidak memiliki izin mengubah desain ini." },
      { status: 403 }
    );
  }

  // Validate uploaded replacement media IDs if provided
  if (parsed.data.preview_media_id) {
    const prevRow = db
      .prepare("SELECT id, kind FROM media_files WHERE id = ?")
      .get(parsed.data.preview_media_id) as { id: string; kind: string } | undefined;
    if (!prevRow || prevRow.kind !== "design_preview") {
      return NextResponse.json(
        { error: "Berkas pratinjau 2D tidak ditemukan atau tidak valid." },
        { status: 400 }
      );
    }
  }
  if (parsed.data.cad_media_id) {
    const cadRow = db
      .prepare("SELECT id, kind FROM media_files WHERE id = ?")
      .get(parsed.data.cad_media_id) as { id: string; kind: string } | undefined;
    if (!cadRow || cadRow.kind !== "design_cad") {
      return NextResponse.json(
        { error: "Berkas 3D/CAD tidak ditemukan atau tidak valid." },
        { status: 400 }
      );
    }
  }

  const specChanged =
    (parsed.data.dimensions !== undefined &&
      parsed.data.dimensions !== existing.dimensions) ||
    (parsed.data.moisture_limit_pct !== undefined &&
      parsed.data.moisture_limit_pct !== existing.moisture_limit_pct) ||
    (parsed.data.wood_or_material !== undefined &&
      parsed.data.wood_or_material !== existing.wood_or_material) ||
    (parsed.data.blueprint_kind !== undefined &&
      parsed.data.blueprint_kind !== existing.blueprint_kind) ||
    Boolean(parsed.data.preview_media_id) ||
    Boolean(parsed.data.cad_media_id) ||
    Boolean(parsed.data.regenerate_blueprint) ||
    Boolean(parsed.data.regenerate_cad);

  const nextSpecVer = specChanged
    ? existing.spec_version + 1
    : existing.spec_version;

  const nextTitle = parsed.data.title ?? existing.title;
  const nextCategory = parsed.data.category ?? existing.category;
  const nextWood = parsed.data.wood_or_material ?? existing.wood_or_material;
  const nextDims = parsed.data.dimensions ?? existing.dimensions;
  const nextLead = parsed.data.lead_days ?? existing.lead_days;
  const nextMoisture =
    parsed.data.moisture_limit_pct ?? existing.moisture_limit_pct;
  const nextPriceBand =
    parsed.data.price_band_public ?? existing.price_band_public;
  const nextKind = parsed.data.blueprint_kind ?? existing.blueprint_kind;
  let nextPreviewId = parsed.data.preview_media_id ?? existing.preview_media_id;
  let nextCadId = parsed.data.cad_media_id ?? existing.cad_media_id;
  const now = new Date().toISOString();

  // Auto-regenerate 2D blueprint SVG when requested or when spec/kind changed on an auto-generated blueprint
  if (!parsed.data.preview_media_id) {
    const currentPrevMeta = existing.preview_media_id
      ? (db
          .prepare("SELECT id, filename FROM media_files WHERE id = ?")
          .get(existing.preview_media_id) as
          | { id: string; filename: string }
          | undefined)
      : undefined;
    const isAutoBlueprint =
      !currentPrevMeta ||
      currentPrevMeta.id.startsWith("med_prev_") ||
      currentPrevMeta.filename.endsWith("-blueprint.svg");
    const blueprintFieldsChanged =
      nextKind !== existing.blueprint_kind ||
      nextTitle !== existing.title ||
      nextDims !== existing.dimensions ||
      nextWood !== existing.wood_or_material ||
      nextMoisture !== existing.moisture_limit_pct;

    if (
      parsed.data.regenerate_blueprint ||
      (isAutoBlueprint && blueprintFieldsChanged)
    ) {
      const svg = generateBlueprintSvg({
        kind: nextKind,
        code: existing.code,
        title: nextTitle,
        dimensions: nextDims,
        wood: nextWood,
        moistureLimitPct: nextMoisture,
        specVersion: nextSpecVer,
      });
      const buf = Buffer.from(svg, "utf8");
      const regeneratedId = `med_prev_${existing.id}_v${nextSpecVer}_${crypto.randomUUID().slice(0, 6)}`;
      db.prepare(
        `INSERT INTO media_files (
          id, owner_user_id, workshop_id, kind, filename, mime_type, size_bytes, sha256, content_base64, created_at
        ) VALUES (?, ?, ?, 'design_preview', ?, 'image/svg+xml', ?, ?, ?, ?)`
      ).run(
        regeneratedId,
        auth.user.id,
        existing.owner_workshop_id,
        `${existing.code.toLowerCase()}-v${nextSpecVer}-blueprint.svg`,
        buf.length,
        crypto.createHash("sha256").update(buf).digest("hex"),
        buf.toString("base64"),
        now
      );
      nextPreviewId = regeneratedId;
    }
  }

  // Optionally regenerate default STEP CAD when requested
  if (!parsed.data.cad_media_id && parsed.data.regenerate_cad) {
    const stepText = generateStepCadContent({
      code: existing.code,
      title: nextTitle,
      dimensions: nextDims,
      wood: nextWood,
      moistureLimitPct: nextMoisture,
      workshopName: existing.owner_workshop_name,
      specVersion: nextSpecVer,
    });
    const buf = Buffer.from(stepText, "utf8");
    const regeneratedCadId = `med_cad_${existing.id}_v${nextSpecVer}_${crypto.randomUUID().slice(0, 6)}`;
    db.prepare(
      `INSERT INTO media_files (
        id, owner_user_id, workshop_id, kind, filename, mime_type, size_bytes, sha256, content_base64, created_at
      ) VALUES (?, ?, ?, 'design_cad', ?, 'application/step', ?, ?, ?, ?)`
    ).run(
      regeneratedCadId,
      auth.user.id,
      existing.owner_workshop_id,
      `${existing.code.toLowerCase()}-v${nextSpecVer}.step`,
      buf.length,
      crypto.createHash("sha256").update(buf).digest("hex"),
      buf.toString("base64"),
      now
    );
    nextCadId = regeneratedCadId;
  }

  const nextDesignerId =
    auth.user.role === "desainer" && !existing.designer_user_id
      ? auth.user.id
      : existing.designer_user_id;

  db.prepare(
    `UPDATE catalog_items
     SET title = ?, category = ?, wood_or_material = ?, dimensions = ?,
         lead_days = ?, moisture_limit_pct = ?, price_band_public = ?,
         blueprint_kind = ?, preview_media_id = ?, cad_media_id = ?,
         cad_file_ref = ?, spec_version = ?, designer_user_id = ?
     WHERE id = ?`
  ).run(
    nextTitle,
    nextCategory,
    nextWood,
    nextDims,
    nextLead,
    nextMoisture,
    nextPriceBand,
    nextKind,
    nextPreviewId,
    nextCadId,
    nextCadId ? `/api/media/${nextCadId}` : existing.cad_file_ref,
    nextSpecVer,
    nextDesignerId,
    existing.id
  );

  const changeTags: string[] = [];
  if (parsed.data.preview_media_id || nextPreviewId !== existing.preview_media_id) {
    changeTags.push("file 2D diperbarui");
  }
  if (parsed.data.cad_media_id || nextCadId !== existing.cad_media_id) {
    changeTags.push("file 3D/CAD diperbarui");
  }
  if (nextKind !== existing.blueprint_kind) {
    changeTags.push(`model 3D: ${nextKind}`);
  }

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    actionType: "DESIGN_UPDATED",
    targetTable: "catalog_items",
    targetId: existing.id,
    outcome: "ALLOWED",
    detail: `Desain ${existing.code} diperbarui (Spec v${nextSpecVer}${changeTags.length > 0 ? `: ${changeTags.join(", ")}` : ""}).`,
    createdAt: now,
  });

  return NextResponse.json(
    {
      ok: true,
      id: existing.id,
      spec_version: nextSpecVer,
      blueprint_kind: nextKind,
      preview_url: nextPreviewId ? `/api/media/${nextPreviewId}` : null,
      cad_download_url: nextCadId ? `/api/media/${nextCadId}` : null,
    },
    { status: 200 }
  );
}

export async function DELETE(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["perajin", "desainer", "koperasi"], req, db);
  if (auth.error) return auth.error;

  const url = new URL(req.url);
  const id = url.searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ error: "Parameter id wajib diisi." }, { status: 400 });
  }

  const existing = db
    .prepare("SELECT * FROM catalog_items WHERE id = ?")
    .get(id) as CatalogRow | undefined;

  if (!existing) {
    return NextResponse.json({ error: "Desain tidak ditemukan." }, { status: 404 });
  }

  const isOwner =
    existing.owner_user_id === auth.user.id ||
    existing.designer_user_id === auth.user.id ||
    (auth.user.role === "perajin" &&
      existing.owner_workshop_id === auth.user.workshop_id);

  if (auth.user.role !== "koperasi" && !isOwner) {
    return NextResponse.json(
      { error: "Anda tidak diizinkan menghapus desain ini." },
      { status: 403 }
    );
  }

  const usedInOrder = db
    .prepare("SELECT id FROM orders WHERE catalog_item_id = ? LIMIT 1")
    .get(existing.id);
  if (usedInOrder) {
    return NextResponse.json(
      { error: "Desain sudah dipakai pada pesanan aktif dan tidak dapat dihapus." },
      { status: 409 }
    );
  }

  db.prepare("DELETE FROM catalog_items WHERE id = ?").run(existing.id);

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    actionType: "DESIGN_DELETED",
    targetTable: "catalog_items",
    targetId: existing.id,
    outcome: "ALLOWED",
    detail: `Hapus desain ${existing.code} (${existing.title}).`,
  });

  return NextResponse.json({ ok: true, id: existing.id }, { status: 200 });
}

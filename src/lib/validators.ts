import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

export const LEGAL_DISCLAIMER =
  "Verifikasi legalitas tetap kewenangan lembaga resmi.";

export const ANALOG_HOLE_NOTICE =
  "Watermark dinamis dan blokir unduh CAD membantu pelacakan kebocoran, tetapi tidak mencegah pemotretan layar fisik. Perlindungan bertumpu pada seleksi pembeli, NDA digital, dan sanksi pencabutan akses koperasi.";

export const CAPACITY_QUICK_FIELDS = [
  "wood_type",
  "weekly_capacity_units",
  "drying_days",
  "drying_start_date",
  "notes",
] as const;

export const BATCH_QUICK_FIELDS = [
  "wood_or_material",
  "supplier_name",
  "volume_m3",
  "legality_scheme",
  "doc_photo_name",
] as const;

const MAX_IDR_AMOUNT = 10_000_000_000;
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

export function isValidCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) {
    return false;
  }
  return d.toISOString().slice(0, 10) === dateStr;
}

export const strictIsoDateSchema = z
  .string()
  .trim()
  .refine(isValidCalendarDate, "Tanggal tidak valid. Gunakan format kalender YYYY-MM-DD.");

export function isValidIsoTimestamp(ts: string, allowFutureSkew = true): boolean {
  const parsed = Date.parse(ts);
  if (Number.isNaN(parsed)) return false;
  if (!allowFutureSkew && parsed > Date.now() + MAX_FUTURE_SKEW_MS) {
    return false;
  }
  return true;
}

export const strictClientTimestampSchema = z
  .string()
  .trim()
  .min(10)
  .max(40)
  .refine(
    (val) => isValidIsoTimestamp(val, false),
    "Stempel waktu perangkat tidak valid atau melebihi waktu server."
  );

export const loginSchema = z.object({
  email: z.string().trim().email("Format email tidak valid."),
  password: z.string().min(6, "Kata sandi minimal 6 karakter.").max(128),
});

export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Nama lengkap minimal 2 karakter.")
    .max(100, "Nama lengkap maksimal 100 karakter."),
  email: z.string().trim().email("Format email tidak valid.").max(160),
  password: z
    .string()
    .min(8, "Kata sandi minimal 8 karakter.")
    .max(100, "Kata sandi maksimal 100 karakter."),
  role: z.enum(["perajin", "pemasok", "desainer", "eksportir"]),
  organization_name: z.string().trim().max(120).optional().default(""),
  cluster_city: z
    .enum(["Jepara", "Yogyakarta", "Bali", "Global"])
    .optional()
    .default("Jepara"),
  phone: z.string().trim().max(40).optional().default(""),
  craft_specialty: z.string().trim().max(120).optional().default(""),
});

export const capacityQuickInputSchema = z
  .object({
    wood_type: z
      .string()
      .trim()
      .min(2, "Jenis kayu wajib diisi minimal 2 karakter.")
      .max(100),
    weekly_capacity_units: z.coerce
      .number()
      .int("Kapasitas mingguan harus bilangan bulat.")
      .min(1, "Kapasitas mingguan minimal 1 unit.")
      .max(5000, "Kapasitas mingguan maksimal 5000 unit."),
    drying_days: z.coerce
      .number()
      .int("Durasi pengeringan harus bilangan bulat hari.")
      .min(14, "Siklus pengeringan kayu antara 14 sampai 21 hari.")
      .max(21, "Siklus pengeringan kayu antara 14 sampai 21 hari."),
    drying_start_date: strictIsoDateSchema,
    notes: z.string().trim().max(240).optional().default(""),
  })
  .strict();

export const capacityPatchSchema = z
  .object({
    id: z.string().min(1),
    expected_version: z.coerce.number().int().positive().optional(),
    wood_type: z.string().trim().min(2).max(100).optional(),
    weekly_capacity_units: z.coerce.number().int().min(1).max(5000).optional(),
    drying_days: z.coerce.number().int().min(14).max(21).optional(),
    drying_start_date: strictIsoDateSchema.optional(),
    drying_status: z
      .enum(["Siap Produksi", "Sedang Pengeringan", "Penuh"])
      .optional(),
    notes: z.string().trim().max(240).optional(),
  })
  .refine(
    (d) =>
      d.wood_type !== undefined ||
      d.weekly_capacity_units !== undefined ||
      d.drying_days !== undefined ||
      d.drying_start_date !== undefined ||
      d.drying_status !== undefined ||
      d.notes !== undefined,
    "Minimal satu kolom perubahan wajib diisi."
  );

export const batchQuickInputSchema = z
  .object({
    wood_or_material: z
      .string()
      .trim()
      .min(2, "Jenis bahan wajib diisi minimal 2 karakter.")
      .max(100),
    supplier_name: z
      .string()
      .trim()
      .min(2, "Nama pemasok wajib diisi minimal 2 karakter.")
      .max(120),
    volume_m3: z.coerce
      .number()
      .positive("Volume harus lebih besar dari 0.")
      .max(1000, "Volume batch maksimal 1000 m³."),
    legality_scheme: z.enum(["SVLK", "V-Legal", "Non-Kayu/Rotan"]),
    doc_photo_name: z.string().trim().max(200).optional().default(""),
  })
  .strict();

export const batchStatusPatchSchema = z
  .object({
    id: z.string().min(1),
    expected_version: z.coerce.number().int().positive().optional(),
    legality_status: z
      .enum(["Terverifikasi", "Dalam Pendampingan", "Perlu Kelengkapan"])
      .optional(),
    stk04_qr_token: z.string().trim().max(120).optional(),
    wood_or_material: z.string().trim().min(2).max(100).optional(),
    supplier_name: z.string().trim().min(2).max(120).optional(),
    volume_m3: z.coerce.number().positive().max(1000).optional(),
    legality_scheme: z.enum(["SVLK", "V-Legal", "Non-Kayu/Rotan"]).optional(),
    doc_photo_name: z.string().trim().max(200).optional(),
    doc_media_id: z.string().trim().max(120).nullable().optional(),
  })
  .refine(
    (d) =>
      d.legality_status !== undefined ||
      d.stk04_qr_token !== undefined ||
      d.wood_or_material !== undefined ||
      d.supplier_name !== undefined ||
      d.volume_m3 !== undefined ||
      d.legality_scheme !== undefined ||
      d.doc_photo_name !== undefined ||
      d.doc_media_id !== undefined,
    "Minimal satu kolom pembaruan bahan wajib diisi."
  );

export const batchImportRowSchema = z.object({
  wood_or_material: z.string().trim().min(2).max(100),
  supplier_name: z.string().trim().min(2).max(120),
  volume_m3: z.coerce.number().positive().max(1000),
  legality_scheme: z.enum(["SVLK", "V-Legal", "Non-Kayu/Rotan"]),
  doc_photo_name: z.string().trim().max(200).optional().default(""),
  target_workshop_id: z.string().trim().max(80).optional(),
});

export const catalogUploadSchema = z.object({
  title: z.string().trim().min(3).max(140),
  category: z.string().trim().min(2).max(80),
  cluster_city: z.enum(["Jepara", "Yogyakarta", "Bali"]).optional(),
  wood_or_material: z.string().trim().min(2).max(100),
  dimensions: z.string().trim().min(3).max(80),
  lead_days: z.coerce.number().int().min(7).max(90),
  moisture_limit_pct: z.coerce.number().min(6).max(20).optional().default(12),
  price_band_public: z.string().trim().min(3).max(80),
  cad_file_ref: z.string().trim().max(200).optional(),
  blueprint_kind: z
    .enum(["chair", "table", "lamp", "sofa", "cabinet"])
    .optional(),
  preview_media_id: z.string().trim().max(120).optional(),
  cad_media_id: z.string().trim().max(120).optional(),
  owner_workshop_id: z.string().trim().max(80).optional(),
});

export const catalogPatchSchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(3).max(140).optional(),
  category: z.string().trim().min(2).max(80).optional(),
  wood_or_material: z.string().trim().min(2).max(100).optional(),
  dimensions: z.string().trim().min(3).max(80).optional(),
  lead_days: z.coerce.number().int().min(7).max(90).optional(),
  moisture_limit_pct: z.coerce.number().min(6).max(20).optional(),
  price_band_public: z.string().trim().min(3).max(80).optional(),
  blueprint_kind: z
    .enum(["chair", "table", "lamp", "sofa", "cabinet"])
    .optional(),
  preview_media_id: z.string().trim().max(120).optional(),
  cad_media_id: z.string().trim().max(120).optional(),
  regenerate_blueprint: z.boolean().optional(),
  regenerate_cad: z.boolean().optional(),
});

export const ndaAcceptSchema = z.object({
  accepted: z.literal(true),
  nda_version: z.string().trim().min(2).max(40).optional().default("NDA-KRIYA-v1.0"),
});

export const ndaRevokeSchema = z.object({
  user_id: z.string().min(1),
  reason: z.string().trim().min(3).max(240),
});

export const orderCreateSchema = z.object({
  catalog_item_id: z.string().min(1),
  qty: z.coerce.number().int().min(1).max(10000),
  agreed_price_idr: z.coerce
    .number()
    .int("Harga kesepakatan harus bilangan bulat rupiah.")
    .min(10000, "Harga penawaran minimal Rp10.000.")
    .max(MAX_IDR_AMOUNT),
  target_delivery_date: strictIsoDateSchema,
});

export const qcChecklistInputSchema = z.object({
  moisture_content_pct: z.coerce.number().min(4).max(35),
  dimension_pass: z.boolean(),
  finishing_pass: z.boolean(),
  evidence_photo_ref: z.string().trim().max(240).optional().default(""),
  evidence_media_id: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(300).optional().default(""),
});

export const orderPatchSchema = z
  .object({
    id: z.string().min(1),
    expected_version: z.coerce.number().int().positive(),
    status: z
      .enum(["RFQ", "Dikonfirmasi", "Produksi", "QC", "Siap Kirim", "Selesai"])
      .optional(),
    qty: z.coerce.number().int().min(1).max(10000).optional(),
    target_delivery_date: strictIsoDateSchema.optional(),
    rework_notes: z.string().trim().max(300).optional(),
    qc: qcChecklistInputSchema.optional(),
  })
  .refine(
    (d) =>
      d.status !== undefined ||
      d.qty !== undefined ||
      d.target_delivery_date !== undefined ||
      d.rework_notes !== undefined ||
      d.qc !== undefined,
    "Minimal satu perubahan pesanan harus disertakan."
  );

export const qcCreateSchema = qcChecklistInputSchema.extend({
  order_id: z.string().min(1),
});

export const suborderCreateSchema = z.object({
  workshop_id: z.string().min(1),
  allocated_qty: z.coerce.number().int().min(1).max(10000),
  part_scope: z.string().trim().min(2).max(160),
  drying_start: strictIsoDateSchema,
  drying_end: strictIsoDateSchema,
});

export const suborderPatchSchema = z.object({
  suborder_id: z.string().min(1),
  allocated_qty: z.coerce.number().int().min(1).max(10000).optional(),
  part_scope: z.string().trim().min(2).max(160).optional(),
  status: z
    .enum(["Dialokasikan", "Pengeringan", "Produksi", "Selesai"])
    .optional(),
});

export const specRevisionCreateSchema = z.object({
  change_summary: z.string().trim().min(5, "Ringkasan perubahan minimal 5 karakter.").max(300),
  proposed_qty: z.coerce.number().int().min(1).max(10000).optional(),
  proposed_delivery_date: strictIsoDateSchema.optional(),
  proposed_moisture_limit_pct: z.coerce.number().min(6).max(20).optional(),
});

export const specRevisionResolveSchema = z.object({
  revision_id: z.string().min(1),
  decision: z.enum(["Disetujui", "Ditolak"]),
});

export const shipmentCreateSchema = z.object({
  container_code: z.string().trim().min(4).max(40).optional(),
  cluster_origin: z.enum(["Jepara", "Yogyakarta", "Bali"]),
  stuffing_loc: z.string().trim().min(3).max(140),
  etd_date: strictIsoDateSchema,
  vessel_name: z.string().trim().max(120).optional().default(""),
  capacity_cbm: z.coerce.number().min(5).max(100).optional().default(33),
  notes: z.string().trim().max(300).optional().default(""),
  order_ids: z.array(z.string().min(1)).optional().default([]),
});

export const shipmentPatchSchema = z.object({
  id: z.string().min(1),
  status: z
    .enum(["Dijadwalkan", "Muat Barang", "Berangkat", "Tiba"])
    .optional(),
  etd_date: strictIsoDateSchema.optional(),
  stuffing_loc: z.string().trim().min(3).max(140).optional(),
  vessel_name: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(300).optional(),
  add_order_id: z.string().min(1).optional(),
  remove_order_id: z.string().min(1).optional(),
  cbm_allocated: z.coerce.number().positive().max(100).optional(),
});

export const hppCreateSchema = z.object({
  product_name: z.string().trim().min(2).max(140),
  material_cost_idr: z.coerce.number().int().min(0).max(MAX_IDR_AMOUNT),
  labor_cost_idr: z.coerce.number().int().min(0).max(MAX_IDR_AMOUNT),
  overhead_cost_idr: z.coerce.number().int().min(0).max(MAX_IDR_AMOUNT),
  rework_cost_idr: z.coerce
    .number()
    .int()
    .min(0)
    .max(MAX_IDR_AMOUNT)
    .optional()
    .default(0),
  selling_price_idr: z.coerce.number().int().positive().max(MAX_IDR_AMOUNT),
  order_id: z.string().trim().nullable().optional(),
});

export const hppPatchSchema = hppCreateSchema.partial().extend({
  id: z.string().min(1),
});

export const marginSurveySchema = z
  .object({
    period_month: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Periode bulan harus format YYYY-MM yang valid."),
    cluster_city: z.enum(["Jepara", "Yogyakarta", "Bali"]).optional(),
    net_margin_pct: z.coerce
      .number()
      .min(-50, "Margin bersih minimal -50%.")
      .max(90, "Margin bersih maksimal 90%."),
  })
  .strict();

export const profilePatchSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(40).optional(),
  craft_specialty: z.string().trim().max(140).optional(),
  literacy_tier: z.enum(["dasar", "menengah", "mahir"]).optional(),
  workshop_name: z.string().trim().min(2).max(140).optional(),
  workshop_address: z.string().trim().max(240).optional(),
  kiln_count: z.coerce.number().int().min(0).max(50).optional(),
  weekly_capacity_baseline: z.coerce.number().int().min(1).max(5000).optional(),
  current_password: z.string().min(6).max(128).optional(),
  new_password: z.string().min(8, "Kata sandi baru minimal 8 karakter.").max(128).optional(),
});

export const mediaUploadSchema = z.object({
  kind: z.enum(["batch_doc", "qc_photo", "design_preview", "design_cad"]),
  filename: z.string().trim().min(1).max(180),
  mime_type: z.string().trim().min(3).max(100),
  content_base64: z.string().min(4),
});

const ENTITY_TYPE_ALIASES: Record<
  string,
  "capacity" | "batch" | "order" | "qc" | "hpp"
> = {
  capacity: "capacity",
  capacities: "capacity",
  batch: "batch",
  batches: "batch",
  production_batches: "batch",
  order: "order",
  orders: "order",
  qc: "qc",
  qc_checklist: "qc",
  qc_checklists: "qc",
  hpp: "hpp",
  hpp_records: "hpp",
};

export const syncItemSchema = z
  .object({
    client_uuid: z.string().min(4).max(120).optional(),
    clientId: z.string().min(4).max(120).optional(),
    entity_type: z.string().optional(),
    entityType: z.string().optional(),
    entity_id: z.string().nullable().optional(),
    entityId: z.string().nullable().optional(),
    operation: z.string().optional(),
    action: z.string().optional(),
    base_version: z.coerce.number().int().positive().optional(),
    baseVersion: z.coerce.number().int().positive().optional(),
    client_updated_at: z.string().min(10).optional(),
    clientUpdatedAt: z.string().min(10).optional(),
    payload: z.record(z.string(), z.unknown()),
  })
  .transform((raw, ctx) => {
    const client_uuid = raw.client_uuid ?? raw.clientId;
    if (!client_uuid) {
      ctx.addIssue({
        code: "custom",
        message: "client_uuid atau clientId wajib diisi.",
      });
      return z.NEVER;
    }
    const rawEntity = (raw.entity_type ?? raw.entityType ?? "").toLowerCase();
    const entity_type = ENTITY_TYPE_ALIASES[rawEntity];
    if (!entity_type) {
      ctx.addIssue({
        code: "custom",
        message: `entity_type '${rawEntity}' tidak dikenali.`,
      });
      return z.NEVER;
    }
    const client_updated_at =
      raw.client_updated_at ?? raw.clientUpdatedAt ?? new Date().toISOString();
    if (!isValidIsoTimestamp(client_updated_at, false)) {
      ctx.addIssue({
        code: "custom",
        message: "client_updated_at tidak valid atau melebihi waktu server.",
      });
      return z.NEVER;
    }
    return {
      client_uuid,
      entity_type,
      entity_id: raw.entity_id ?? raw.entityId ?? undefined,
      operation: raw.operation ?? raw.action ?? "upsert",
      base_version: raw.base_version ?? raw.baseVersion,
      client_updated_at,
      payload: raw.payload,
    };
  });

export const syncPushSchema = z.object({
  items: z.array(syncItemSchema).min(1).max(100),
});

export const syncResolveSchema = z.object({
  id: z.string().min(1),
  resolution: z.enum(["resolved_client", "resolved_server"]),
});

export function addDaysIso(startDateIso: string, days: number): string {
  if (!isValidCalendarDate(startDateIso)) {
    throw new Error("Tanggal awal tidak valid.");
  }
  const base = new Date(`${startDateIso}T00:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function extractQuickPayload(body: unknown): {
  quickPayload: Record<string, unknown>;
  clientUuid: string | null;
  docMediaId: string | null;
  targetWorkshopId: string | null;
} | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return null;
  }
  const clone = { ...(body as Record<string, unknown>) };
  const clientUuid =
    typeof clone.client_uuid === "string" && clone.client_uuid.trim()
      ? clone.client_uuid.trim()
      : null;
  const docMediaId =
    typeof clone.doc_media_id === "string" && clone.doc_media_id.trim()
      ? clone.doc_media_id.trim()
      : null;
  const targetWorkshopId =
    typeof clone.target_workshop_id === "string" && clone.target_workshop_id.trim()
      ? clone.target_workshop_id.trim()
      : null;
  delete clone.client_uuid;
  delete clone.doc_media_id;
  delete clone.target_workshop_id;
  return { quickPayload: clone, clientUuid, docMediaId, targetWorkshopId };
}

export function generateUniqueCode(
  db: DatabaseSync,
  table: "production_batches" | "catalog_items" | "orders" | "shipments",
  column: "batch_code" | "code" | "order_code" | "container_code",
  prefix: string
): string {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
    const candidate = `${prefix}-${suffix}`;
    const exists = db
      .prepare(`SELECT 1 FROM ${table} WHERE ${column} = ?`)
      .get(candidate);
    if (!exists) {
      return candidate;
    }
  }
  return `${prefix}-${Date.now().toString(36).toUpperCase()}`;
}

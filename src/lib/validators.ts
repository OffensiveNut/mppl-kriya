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

export const loginSchema = z.object({
  email: z.string().trim().email("Format email tidak valid."),
  password: z.string().min(6, "Kata sandi minimal 6 karakter."),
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
      .min(14, "Siklus pengeringan kiln minimal 14 hari.")
      .max(21, "Siklus pengeringan kiln maksimal 21 hari."),
    drying_start_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal mulai harus format YYYY-MM-DD."),
    notes: z.string().trim().max(240).optional().default(""),
  })
  .strict();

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
      .positive("Volume m3 harus lebih besar dari 0.")
      .max(1000, "Volume batch maksimal 1000 m3."),
    legality_scheme: z.enum(["SVLK", "V-Legal", "Non-Kayu/Rotan"]),
    doc_photo_name: z.string().trim().max(200).optional().default(""),
  })
  .strict();

export const batchStatusPatchSchema = z.object({
  id: z.string().min(1),
  legality_status: z.enum([
    "Terverifikasi",
    "Dalam Pendampingan",
    "Perlu Kelengkapan",
  ]),
  stk04_qr_token: z.string().trim().max(120).optional(),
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
});

export const ndaAcceptSchema = z.object({
  accepted: z.literal(true),
  nda_version: z.string().trim().min(2).max(40).optional().default("NDA-KRIYA-v1.0"),
});

export const orderCreateSchema = z.object({
  catalog_item_id: z.string().min(1),
  qty: z.coerce.number().int().min(1).max(10000),
  agreed_price_idr: z.coerce.number().int().positive(),
  target_delivery_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal kirim harus format YYYY-MM-DD."),
});

export const qcChecklistInputSchema = z.object({
  moisture_content_pct: z.coerce.number().min(4).max(35),
  dimension_pass: z.boolean(),
  finishing_pass: z.boolean(),
  evidence_photo_ref: z.string().trim().max(240).optional().default(""),
  notes: z.string().trim().max(300).optional().default(""),
});

export const orderPatchSchema = z.object({
  id: z.string().min(1),
  expected_version: z.coerce.number().int().positive(),
  status: z
    .enum(["RFQ", "Dikonfirmasi", "Produksi", "QC", "Siap Kirim", "Selesai"])
    .optional(),
  qty: z.coerce.number().int().min(1).max(10000).optional(),
  target_delivery_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  qc: qcChecklistInputSchema.optional(),
});

export const qcCreateSchema = qcChecklistInputSchema.extend({
  order_id: z.string().min(1),
});

export const hppCreateSchema = z.object({
  product_name: z.string().trim().min(2).max(140),
  material_cost_idr: z.coerce.number().int().min(0),
  labor_cost_idr: z.coerce.number().int().min(0),
  overhead_cost_idr: z.coerce.number().int().min(0),
  rework_cost_idr: z.coerce.number().int().min(0).optional().default(0),
  selling_price_idr: z.coerce.number().int().positive(),
  order_id: z.string().trim().optional(),
});

export const marginSurveySchema = z
  .object({
    period_month: z
      .string()
      .regex(/^\d{4}-\d{2}$/, "Periode bulan harus format YYYY-MM."),
    cluster_city: z.enum(["Jepara", "Yogyakarta", "Bali"]).optional(),
    net_margin_pct: z.coerce
      .number()
      .min(-50, "Margin bersih minimal -50%.")
      .max(90, "Margin bersih maksimal 90%."),
  })
  .strict();

const ENTITY_TYPE_ALIASES: Record<string, "capacity" | "batch" | "order" | "qc"> = {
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
  const base = new Date(`${startDateIso}T00:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function extractQuickPayload(body: unknown): {
  quickPayload: Record<string, unknown>;
  clientUuid: string | null;
} | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return null;
  }
  const clone = { ...(body as Record<string, unknown>) };
  const clientUuid =
    typeof clone.client_uuid === "string" && clone.client_uuid.trim()
      ? clone.client_uuid.trim()
      : null;
  delete clone.client_uuid;
  return { quickPayload: clone, clientUuid };
}


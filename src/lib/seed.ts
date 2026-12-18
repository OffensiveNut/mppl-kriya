import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  computeSurveyDedupHash,
  hashPassword,
  signQrPayload,
} from "./auth";
import {
  getDb,
  recordAuditLog,
  resolveDbPath,
  withWriteTransaction,
  type LiteracyTier,
  type UserRole,
} from "./db";
import {
  generateBlueprintSvg,
  generateSampleReceiptSvg,
  generateStepCadContent,
} from "./media-templates";

export const DEMO_PASSWORD = "KriyaEkspor2027!";

export interface DemoAccountMeta {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  workshop_id: string | null;
  workshop_name: string | null;
  cluster_city: string;
  phone: string;
  craft_specialty: string;
  literacy_tier: LiteracyTier;
  label: string;
}

export const DEMO_ACCOUNTS: DemoAccountMeta[] = [
  {
    id: "usr_perajin_jepara",
    email: "perajin@kriyaekspor.id",
    name: "Pak Suryo (Bengkel Jati Rahayu)",
    role: "perajin",
    workshop_id: "ws-jepara-01",
    workshop_name: "Bengkel Jati Rahayu Jepara",
    cluster_city: "Jepara",
    phone: "+62-812-2701-0101",
    craft_specialty: "Furnitur Kayu Jati Solid & Ukir",
    literacy_tier: "dasar",
    label: "Perajin Jepara",
  },
  {
    id: "usr_pemasok_yogya",
    email: "pemasok@kriyaekspor.id",
    name: "Ibu Ratna (KTH Gunungkidul)",
    role: "pemasok",
    workshop_id: "sup-gunungkidul-01",
    workshop_name: "Koperasi Tani Hutan Gunungkidul",
    cluster_city: "Yogyakarta",
    phone: "+62-813-2802-0202",
    craft_specialty: "Kayu Rakyat & Bahan Baku Bambu",
    literacy_tier: "dasar",
    label: "Pemasok Kayu Rakyat",
  },
  {
    id: "usr_koperasi_pusat",
    email: "koperasi@kriyaekspor.id",
    name: "Hendra Wijaya (Pengurus Koperasi)",
    role: "koperasi",
    workshop_id: "kop-nusantara-01",
    workshop_name: "Koperasi KriyaEkspor Nusantara",
    cluster_city: "Jepara",
    phone: "+62-811-2903-0303",
    craft_specialty: "Konsolidasi Klaster & Klinik Dokumen",
    literacy_tier: "mahir",
    label: "Pengurus Koperasi",
  },
  {
    id: "usr_eksportir_bali",
    email: "eksportir@kriyaekspor.id",
    name: "PT Samudra Kriya Eksportindo",
    role: "eksportir",
    workshop_id: "exp-bali-01",
    workshop_name: "PT Samudra Kriya Eksportindo",
    cluster_city: "Bali",
    phone: "+62-812-3604-0404",
    craft_specialty: "Ekspor Furnitur Eropa & Australia",
    literacy_tier: "mahir",
    label: "Pembeli / Eksportir",
  },
  {
    id: "usr_pembeli_global",
    email: "pembeli@kriyaekspor.id",
    name: "Nordic Living Atelier GmbH",
    role: "eksportir",
    workshop_id: "buy-eu-01",
    workshop_name: "Nordic Living Atelier GmbH",
    cluster_city: "Global",
    phone: "+49-40-5550-0505",
    craft_specialty: "Ritel Furnitur Skandinavia",
    literacy_tier: "mahir",
    label: "Pembeli / Eksportir (Mitra 2)",
  },
  {
    id: "usr_desainer_kriya",
    email: "desainer@kriyaekspor.id",
    name: "Mbak Ayu Lestari (Desainer Produk)",
    role: "desainer",
    workshop_id: "ws-jepara-01",
    workshop_name: "Studio Desain Kriya Nusantara",
    cluster_city: "Jepara",
    phone: "+62-812-2707-0707",
    craft_specialty: "Desain Furnitur Kayu & Anyaman Ekspor",
    literacy_tier: "mahir",
    label: "Desainer Produk",
  },
  {
    id: "usr_verifikator_lvlk",
    email: "verifikator@kriyaekspor.id",
    name: "Dr. Budi Santoso (LVLK Independen)",
    role: "verifikator",
    workshop_id: "lvlk-id-01",
    workshop_name: "LVLK Independen Indonesia",
    cluster_city: "Yogyakarta",
    phone: "+62-811-2808-0808",
    craft_specialty: "Verifikasi Legalitas SVLK & V-Legal",
    literacy_tier: "mahir",
    label: "Lembaga Verifikasi",
  },
  {
    id: "usr_perajin_yogya",
    email: "perajin2@kriyaekspor.id",
    name: "Mas Bagus (Sanggar Bambu Kasongan)",
    role: "perajin",
    workshop_id: "ws-yogya-01",
    workshop_name: "Sanggar Bambu & Kayu Kasongan",
    cluster_city: "Yogyakarta",
    phone: "+62-812-2706-0606",
    craft_specialty: "Kerajinan Bambu & Kayu Kombinasi",
    literacy_tier: "menengah",
    label: "Perajin Yogyakarta",
  },
  {
    id: "usr_perajin_bali",
    email: "perajin3@kriyaekspor.id",
    name: "Bli Made (Bali Rattan & Teak Studio)",
    role: "perajin",
    workshop_id: "ws-bali-01",
    workshop_name: "Bali Rattan & Teak Studio",
    cluster_city: "Bali",
    phone: "+62-812-3609-0909",
    craft_specialty: "Sofa Rotan & Dekorasi Butik Ekspor",
    literacy_tier: "menengah",
    label: "Perajin Bali",
  },
];

const SEED_NOW = "2027-02-15T08:00:00.000Z";
const seededPaths = new Set<string>();

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function insertSeedMedia(
  db: DatabaseSync,
  params: {
    id: string;
    ownerUserId: string;
    workshopId: string | null;
    kind: "batch_doc" | "qc_photo" | "design_preview" | "design_cad";
    filename: string;
    mimeType: string;
    utf8Content: string;
  }
): string {
  const buf = Buffer.from(params.utf8Content, "utf8");
  const base64 = buf.toString("base64");
  const digest = crypto.createHash("sha256").update(buf).digest("hex");
  db.prepare(
    `INSERT INTO media_files (
      id, owner_user_id, workshop_id, kind, filename, mime_type, size_bytes, sha256, content_base64, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.id,
    params.ownerUserId,
    params.workshopId,
    params.kind,
    params.filename,
    params.mimeType,
    buf.length,
    digest,
    base64,
    SEED_NOW
  );
  return params.id;
}

function repairBrokenSvgPreviews(db: DatabaseSync): void {
  const rows = db
    .prepare(
      `SELECT id, content_base64 FROM media_files
       WHERE mime_type = 'image/svg+xml'`
    )
    .all() as Array<{ id: string; content_base64: string }>;

  for (const row of rows) {
    const text = Buffer.from(row.content_base64, "base64").toString("utf8");
    if (text.includes("MC <= ")) {
      const fixed = text.replaceAll("MC <= ", "MC &lt;= ");
      const buf = Buffer.from(fixed, "utf8");
      const sha = crypto.createHash("sha256").update(buf).digest("hex");
      db.prepare(
        `UPDATE media_files
         SET content_base64 = ?, size_bytes = ?, sha256 = ?
         WHERE id = ?`
      ).run(buf.toString("base64"), buf.length, sha, row.id);
    }
  }
}

export function seedDatabase(db: DatabaseSync): void {
  repairBrokenSvgPreviews(db);

  const existingUsers = db
    .prepare("SELECT COUNT(*) AS count FROM users")
    .get() as { count: number };

  if (existingUsers.count > 0) {
    return;
  }

  withWriteTransaction(db, () => {
    const doubleCheck = db
      .prepare("SELECT COUNT(*) AS count FROM users")
      .get() as { count: number };
    if (doubleCheck.count > 0) {
      return;
    }

    // 1. Seed Users (unique scrypt salt per account!)
    const insertUser = db.prepare(
      `INSERT INTO users (
        id, email, password_hash, name, role, workshop_id, workshop_name,
        cluster_city, phone, craft_specialty, literacy_tier, is_active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    );

    for (const acc of DEMO_ACCOUNTS) {
      const uniqueHash = hashPassword(DEMO_PASSWORD);
      insertUser.run(
        acc.id,
        acc.email,
        uniqueHash,
        acc.name,
        acc.role,
        acc.workshop_id,
        acc.workshop_name,
        acc.cluster_city,
        acc.phone,
        acc.craft_specialty,
        acc.literacy_tier,
        SEED_NOW
      );
    }

    // 2. Seed Workshops (5 pilot workshops so MOV-4 & MOV-5 denominators are authentic)
    const insertWorkshop = db.prepare(
      `INSERT INTO workshops (
        id, name, cluster_city, craft_specialty, address, kiln_count,
        weekly_capacity_baseline, literacy_tier, owner_user_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const workshopsSeed = [
      [
        "ws-jepara-01",
        "Bengkel Jati Rahayu Jepara",
        "Jepara",
        "Furnitur Kayu Jati Solid & Ukir",
        "Desa Tahunan RT 04/RW 02, Jepara, Jawa Tengah",
        2,
        45,
        "dasar",
        "usr_perajin_jepara",
      ],
      [
        "ws-yogya-01",
        "Sanggar Bambu & Kayu Kasongan",
        "Yogyakarta",
        "Kerajinan Bambu & Kayu Kombinasi",
        "Desa Bangunjiwo, Kasihan, Bantul, DI Yogyakarta",
        1,
        40,
        "menengah",
        "usr_perajin_yogya",
      ],
      [
        "ws-bali-01",
        "Bali Rattan & Teak Studio",
        "Bali",
        "Sofa Rotan & Dekorasi Butik Ekspor",
        "Banjar Tegallalang, Gianyar, Bali",
        2,
        30,
        "menengah",
        "usr_perajin_bali",
      ],
      [
        "ws-jepara-02",
        "Bengkel Ukir Mulyo Jepara",
        "Jepara",
        "Kursi & Meja Makan Kayu Mahoni",
        "Desa Ngabul, Jepara, Jawa Tengah",
        1,
        25,
        "dasar",
        null,
      ],
      [
        "ws-bali-02",
        "Sanggar Kriya Ubud Timur",
        "Bali",
        "Lampu & Aksesori Interior Kayu",
        "Desa Mas, Ubud, Gianyar, Bali",
        1,
        20,
        "dasar",
        null,
      ],
    ];

    for (const ws of workshopsSeed) {
      insertWorkshop.run(...ws, SEED_NOW, SEED_NOW);
    }

    // 3. Seed Suppliers (transition 6 months for small suppliers)
    const insertSupplier = db.prepare(
      `INSERT INTO suppliers (
        id, name, cluster_city, tier, doc_clinic_enrolled, transition_deadline, user_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertSupplier.run(
      "sup-gunungkidul-01",
      "Koperasi Tani Hutan Gunungkidul",
      "Yogyakarta",
      "kecil_transisi",
      1,
      "2027-08-15",
      "usr_pemasok_yogya",
      SEED_NOW
    );
    insertSupplier.run(
      "sup-jepara-02",
      "Perhutani KPH Jepara",
      "Jepara",
      "menengah_besar",
      0,
      "2028-02-15",
      null,
      SEED_NOW
    );

    // 4. Seed Capacities (3 active workshops)
    const insertCap = db.prepare(
      `INSERT INTO capacities (
        id, workshop_id, workshop_name, cluster_city, wood_type, weekly_capacity_units,
        drying_days, drying_start_date, drying_end_date, moisture_target_pct, drying_status,
        notes, client_uuid, version, lww_ts, manual_review, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const capSeeds = [
      [
        "cap_01",
        "ws-jepara-01",
        "Bengkel Jati Rahayu Jepara",
        "Jepara",
        "Kayu Jati Perhutani Grade A",
        25,
        18,
        "2027-02-01",
        "2027-02-19",
        11.5,
        "Sedang Pengeringan",
        "Ruang oven 2, kadar air dicek berkala setiap pagi.",
        "seed-cap-01",
        1,
        SEED_NOW,
        0,
        "usr_perajin_jepara",
        SEED_NOW,
        SEED_NOW,
      ],
      [
        "cap_02",
        "ws-jepara-01",
        "Bengkel Jati Rahayu Jepara",
        "Jepara",
        "Kayu Mahoni Kering Oven",
        20,
        15,
        "2027-01-25",
        "2027-02-09",
        12.0,
        "Siap Produksi",
        "Siap dipakai untuk rangka kursi makan pesanan Eropa.",
        "seed-cap-02",
        1,
        SEED_NOW,
        0,
        "usr_perajin_jepara",
        SEED_NOW,
        SEED_NOW,
      ],
      [
        "cap_03",
        "ws-yogya-01",
        "Sanggar Bambu & Kayu Kasongan",
        "Yogyakarta",
        "Bambu Petung & Kayu Sungkai",
        40,
        14,
        "2027-02-03",
        "2027-02-17",
        12.0,
        "Sedang Pengeringan",
        "Pengeringan ruangan surya menjelang pesanan kuartal 2.",
        "seed-cap-03",
        1,
        SEED_NOW,
        0,
        "usr_perajin_yogya",
        SEED_NOW,
        SEED_NOW,
      ],
      [
        "cap_04",
        "ws-bali-01",
        "Bali Rattan & Teak Studio",
        "Bali",
        "Rotan Alami & Jati Reklamasi",
        30,
        16,
        "2027-02-02",
        "2027-02-18",
        11.0,
        "Siap Produksi",
        "Siap untuk pesanan koleksi musim panas butik.",
        "seed-cap-04",
        1,
        SEED_NOW,
        0,
        "usr_perajin_bali",
        SEED_NOW,
        SEED_NOW,
      ],
    ];

    for (const row of capSeeds) {
      insertCap.run(...row);
    }

    // 5. Seed Real Media Files for Batch Docs
    const mediaBatch01 = insertSeedMedia(db, {
      id: "med_batch_01",
      ownerUserId: "usr_perajin_jepara",
      workshopId: "ws-jepara-01",
      kind: "batch_doc",
      filename: "svlk-jati-2027-001.svg",
      mimeType: "image/svg+xml",
      utf8Content: generateSampleReceiptSvg({
        badge: "DOKUMEN SVLK",
        title: "Nota Kayu Jati Gelondong",
        subtitle: "Perhutani KPH Jepara · 12,5 m³",
        detail: "Kode BTH-JPR-2027-001 · Diverifikasi LVLK Independen",
      }),
    });
    const mediaBatch02 = insertSeedMedia(db, {
      id: "med_batch_02",
      ownerUserId: "usr_perajin_jepara",
      workshopId: "ws-jepara-01",
      kind: "batch_doc",
      filename: "vlegal-mahoni-002.svg",
      mimeType: "image/svg+xml",
      utf8Content: generateSampleReceiptSvg({
        badge: "DOKUMEN V-LEGAL",
        title: "Nota Kayu Mahoni Solid",
        subtitle: "CV Rimba Mulia Jepara · 8,2 m³",
        detail: "Kode BTH-JPR-2027-002 · Diverifikasi LVLK Independen",
      }),
    });
    const mediaBatch03 = insertSeedMedia(db, {
      id: "med_batch_03",
      ownerUserId: "usr_pemasok_yogya",
      workshopId: "ws-yogya-01",
      kind: "batch_doc",
      filename: "nota-kayu-rakyat-gunungkidul.svg",
      mimeType: "image/svg+xml",
      utf8Content: generateSampleReceiptSvg({
        badge: "NOTA KAYU RAKYAT",
        title: "Nota Pemasok Kecil · KTH Gunungkidul",
        subtitle: "Kayu Sungkai Rakyat · 5,4 m³",
        detail: "Status: Dalam Pendampingan Klinik Dokumen (Transisi 6 Bulan)",
      }),
    });
    const mediaBatch04 = insertSeedMedia(db, {
      id: "med_batch_04",
      ownerUserId: "usr_perajin_bali",
      workshopId: "ws-bali-01",
      kind: "batch_doc",
      filename: "surat-asal-rotan-kalimantan.svg",
      mimeType: "image/svg+xml",
      utf8Content: generateSampleReceiptSvg({
        badge: "NON-KAYU / ROTAN",
        title: "Surat Asal Rotan Alami",
        subtitle: "UD Rotan Kalimantan Jaya · 6,0 m³",
        detail: "Kode BTH-BLI-2027-004 · Diverifikasi LVLK Independen",
      }),
    });

    // 6. Seed Production Batches with cryptographic QR signatures
    const insertBatch = db.prepare(
      `INSERT INTO production_batches (
        id, batch_code, workshop_id, workshop_name, cluster_city, supplier_name,
        supplier_tier, wood_or_material, volume_m3, legality_scheme, legality_status,
        doc_photo_name, doc_media_id, stk04_qr_token, verified_by_user_id,
        verified_by_org, verified_at, qr_signature, legal_disclaimer,
        client_uuid, version, lww_ts, manual_review, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const disclaimer = "Verifikasi legalitas tetap kewenangan lembaga resmi.";
    const batchSeeds = [
      {
        id: "bth_01",
        code: "BTH-JPR-2027-001",
        workshopId: "ws-jepara-01",
        workshopName: "Bengkel Jati Rahayu Jepara",
        city: "Jepara",
        supplier: "Perhutani KPH Jepara",
        tier: "menengah_besar",
        wood: "Kayu Jati Gelondong Grade A",
        vol: 12.5,
        scheme: "SVLK",
        status: "Terverifikasi",
        photoName: "svlk-jati-2027-001.svg",
        mediaId: mediaBatch01,
        token: "STK04-SVLK-JPR-2027-001",
        verifiedBy: "usr_verifikator_lvlk",
        verifiedOrg: "LVLK Independen Indonesia",
        verifiedAt: SEED_NOW,
        clientUuid: "seed-bth-01",
        createdBy: "usr_perajin_jepara",
      },
      {
        id: "bth_02",
        code: "BTH-JPR-2027-002",
        workshopId: "ws-jepara-01",
        workshopName: "Bengkel Jati Rahayu Jepara",
        city: "Jepara",
        supplier: "CV Rimba Mulia Jepara",
        tier: "menengah_besar",
        wood: "Kayu Mahoni Solid",
        vol: 8.2,
        scheme: "V-Legal",
        status: "Terverifikasi",
        photoName: "vlegal-mahoni-002.svg",
        mediaId: mediaBatch02,
        token: "STK04-VLEGAL-JPR-2027-002",
        verifiedBy: "usr_verifikator_lvlk",
        verifiedOrg: "LVLK Independen Indonesia",
        verifiedAt: SEED_NOW,
        clientUuid: "seed-bth-02",
        createdBy: "usr_perajin_jepara",
      },
      {
        id: "bth_03",
        code: "BTH-YOG-2027-003",
        workshopId: "ws-yogya-01",
        workshopName: "Sanggar Bambu & Kayu Kasongan",
        city: "Yogyakarta",
        supplier: "Koperasi Tani Hutan Gunungkidul",
        tier: "kecil_transisi",
        wood: "Kayu Sungkai Rakyat",
        vol: 5.4,
        scheme: "SVLK",
        status: "Dalam Pendampingan",
        photoName: "nota-kayu-rakyat-gunungkidul.svg",
        mediaId: mediaBatch03,
        token: null,
        verifiedBy: null,
        verifiedOrg: "",
        verifiedAt: null,
        clientUuid: "seed-bth-03",
        createdBy: "usr_pemasok_yogya",
      },
      {
        id: "bth_04",
        code: "BTH-BLI-2027-004",
        workshopId: "ws-bali-01",
        workshopName: "Bali Rattan & Teak Studio",
        city: "Bali",
        supplier: "UD Rotan Kalimantan Jaya",
        tier: "menengah_besar",
        wood: "Rotan Alami Pilihan",
        vol: 6.0,
        scheme: "Non-Kayu/Rotan",
        status: "Terverifikasi",
        photoName: "surat-asal-rotan-kalimantan.svg",
        mediaId: mediaBatch04,
        token: "STK04-ROTAN-BLI-2027-004",
        verifiedBy: "usr_verifikator_lvlk",
        verifiedOrg: "LVLK Independen Indonesia",
        verifiedAt: SEED_NOW,
        clientUuid: "seed-bth-04",
        createdBy: "usr_perajin_bali",
      },
      {
        id: "bth_05",
        code: "BTH-YOG-2027-005",
        workshopId: "ws-yogya-01",
        workshopName: "Sanggar Bambu & Kayu Kasongan",
        city: "Yogyakarta",
        supplier: "Koperasi Tani Hutan Gunungkidul",
        tier: "kecil_transisi",
        wood: "Bambu Petung Kering",
        vol: 3.8,
        scheme: "Non-Kayu/Rotan",
        status: "Perlu Kelengkapan",
        photoName: "",
        mediaId: null,
        token: null,
        verifiedBy: null,
        verifiedOrg: "",
        verifiedAt: null,
        clientUuid: "seed-bth-05",
        createdBy: "usr_pemasok_yogya",
      },
    ];

    for (const b of batchSeeds) {
      const sig = signQrPayload({
        batchCode: b.code,
        stk04Token: b.token,
        legalityStatus: b.status,
      });
      insertBatch.run(
        b.id,
        b.code,
        b.workshopId,
        b.workshopName,
        b.city,
        b.supplier,
        b.tier,
        b.wood,
        b.vol,
        b.scheme,
        b.status,
        b.photoName,
        b.mediaId,
        b.token,
        b.verifiedBy,
        b.verifiedOrg,
        b.verifiedAt,
        sig,
        disclaimer,
        b.clientUuid,
        1,
        SEED_NOW,
        0,
        b.createdBy,
        SEED_NOW,
        SEED_NOW
      );
    }

    // 7. Seed Catalog Items with REAL distinct SVG blueprints & real STEP CAD files in media_files
    const insertCat = db.prepare(
      `INSERT INTO catalog_items (
        id, code, title, category, cluster_city, wood_or_material, dimensions,
        lead_days, moisture_limit_pct, price_band_public, owner_workshop_id,
        owner_workshop_name, owner_user_id, designer_user_id, blueprint_kind,
        preview_svg_seed, preview_media_id, cad_file_ref, cad_media_id,
        spec_version, is_restricted, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)`
    );

    const catalogDefs = [
      {
        id: "cat_01",
        code: "DSN-JPR-001",
        title: "Kursi Makan Jati Ukir Kontemporer",
        category: "Kursi & Meja Makan",
        city: "Jepara",
        wood: "Kayu Jati Grade A",
        dims: "52 x 56 x 84 cm",
        leadDays: 24,
        mc: 12.0,
        priceBand: "Rp2.450.000 - Rp2.900.000",
        wsId: "ws-jepara-01",
        wsName: "Bengkel Jati Rahayu Jepara",
        ownerId: "usr_perajin_jepara",
        designerId: "usr_desainer_kriya",
        kind: "chair" as const,
      },
      {
        id: "cat_02",
        code: "DSN-JPR-002",
        title: "Meja Konsol Jati Lengkung Minimalis",
        category: "Meja & Konsol",
        city: "Jepara",
        wood: "Kayu Jati Oven",
        dims: "140 x 42 x 78 cm",
        leadDays: 28,
        mc: 12.0,
        priceBand: "Rp4.200.000 - Rp4.850.000",
        wsId: "ws-jepara-01",
        wsName: "Bengkel Jati Rahayu Jepara",
        ownerId: "usr_perajin_jepara",
        designerId: "usr_desainer_kriya",
        kind: "table" as const,
      },
      {
        id: "cat_03",
        code: "DSN-YOG-003",
        title: "Lampu Gantung Anyaman Bambu Kasongan",
        category: "Dekorasi & Pencahayaan",
        city: "Yogyakarta",
        wood: "Bambu Petung & Sungkai",
        dims: "45 x 45 x 55 cm",
        leadDays: 18,
        mc: 12.0,
        priceBand: "Rp780.000 - Rp960.000",
        wsId: "ws-yogya-01",
        wsName: "Sanggar Bambu & Kayu Kasongan",
        ownerId: "usr_perajin_yogya",
        designerId: "usr_desainer_kriya",
        kind: "lamp" as const,
      },
      {
        id: "cat_04",
        code: "DSN-BLI-004",
        title: "Sofa Santai Rotan & Rangka Jati Ubud",
        category: "Furnitur Resor",
        city: "Bali",
        wood: "Rotan Alami & Jati",
        dims: "165 x 82 x 76 cm",
        leadDays: 30,
        mc: 11.5,
        priceBand: "Rp6.100.000 - Rp7.200.000",
        wsId: "ws-bali-01",
        wsName: "Bali Rattan & Teak Studio",
        ownerId: "usr_perajin_bali",
        designerId: "usr_desainer_kriya",
        kind: "sofa" as const,
      },
    ];

    for (const c of catalogDefs) {
      const previewMediaId = insertSeedMedia(db, {
        id: `med_prev_${c.id}`,
        ownerUserId: c.ownerId,
        workshopId: c.wsId,
        kind: "design_preview",
        filename: `${c.code.toLowerCase()}-blueprint.svg`,
        mimeType: "image/svg+xml",
        utf8Content: generateBlueprintSvg({
          kind: c.kind,
          code: c.code,
          title: c.title,
          dimensions: c.dims,
          wood: c.wood,
          moistureLimitPct: c.mc,
          specVersion: 1,
        }),
      });
      const cadFilename = `${c.code.toLowerCase()}-v1.step`;
      const cadMediaId = insertSeedMedia(db, {
        id: `med_cad_${c.id}`,
        ownerUserId: c.ownerId,
        workshopId: c.wsId,
        kind: "design_cad",
        filename: cadFilename,
        mimeType: "application/step",
        utf8Content: generateStepCadContent({
          code: c.code,
          title: c.title,
          dimensions: c.dims,
          wood: c.wood,
          moistureLimitPct: c.mc,
          workshopName: c.wsName,
          specVersion: 1,
        }),
      });

      insertCat.run(
        c.id,
        c.code,
        c.title,
        c.category,
        c.city,
        c.wood,
        c.dims,
        c.leadDays,
        c.mc,
        c.priceBand,
        c.wsId,
        c.wsName,
        c.ownerId,
        c.designerId,
        c.kind,
        `blueprint-${c.kind}-${c.code.toLowerCase()}`,
        previewMediaId,
        `/api/media/${cadMediaId}`,
        cadMediaId,
        SEED_NOW
      );
    }

    // 8. Seed NDA Consents
    const insertNda = db.prepare(
      `INSERT INTO nda_consents (
        id, catalog_item_id, user_id, nda_version, accepted, watermark_seed, signed_at, expires_at, revoked
      ) VALUES (?, ?, ?, 'NDA-KRIYA-v1.0', 1, ?, ?, '2027-08-15T08:00:00.000Z', 0)`
    );
    insertNda.run("nda_01", "cat_01", "usr_eksportir_bali", "WM-EXP-CAT01-2027", SEED_NOW);
    insertNda.run("nda_02", "cat_04", "usr_eksportir_bali", "WM-EXP-CAT04-2027", SEED_NOW);
    insertNda.run("nda_03", "cat_01", "usr_pembeli_global", "WM-BUY-CAT01-2027", SEED_NOW);

    // 9. Seed Orders (realistic created_at -> completed_at / target_delivery_date for genuine MOV-2)
    const insertOrder = db.prepare(
      `INSERT INTO orders (
        id, order_code, catalog_item_id, buyer_user_id, buyer_name, workshop_id, workshop_name,
        qty, agreed_price_idr, target_delivery_date, status, spec_version, spec_hash,
        cad_unlocked, rework_required, rework_notes, completed_at, version, client_uuid, lww_ts,
        manual_review, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 0, '', ?, ?, ?, ?, ?, ?, ?)`
    );

    insertOrder.run(
      "ord_01",
      "PO-2027-001",
      "cat_01",
      "usr_eksportir_bali",
      "PT Samudra Kriya Eksportindo",
      "ws-jepara-01",
      "Bengkel Jati Rahayu Jepara",
      30,
      79500000,
      "2027-02-20",
      "QC",
      sha256Hex("cat_01:v1:52x56x84:12pct"),
      1,
      null,
      2,
      "seed-ord-01",
      SEED_NOW,
      0,
      "2027-01-16T08:00:00.000Z",
      SEED_NOW
    );

    insertOrder.run(
      "ord_02",
      "PO-2027-002",
      "cat_01",
      "usr_pembeli_global",
      "Nordic Living Atelier GmbH",
      "ws-jepara-01",
      "Bengkel Jati Rahayu Jepara",
      40,
      108000000,
      "2027-03-04",
      "Produksi",
      sha256Hex("cat_01:v1:52x56x84:12pct"),
      1,
      null,
      1,
      "seed-ord-02",
      SEED_NOW,
      0,
      "2027-01-28T08:00:00.000Z",
      SEED_NOW
    );

    insertOrder.run(
      "ord_03",
      "PO-2027-003",
      "cat_04",
      "usr_eksportir_bali",
      "PT Samudra Kriya Eksportindo",
      "ws-bali-01",
      "Bali Rattan & Teak Studio",
      15,
      97500000,
      "2027-03-22",
      "RFQ",
      sha256Hex("cat_04:v1:165x82x76:11.5pct"),
      0,
      null,
      1,
      "seed-ord-03",
      SEED_NOW,
      0,
      "2027-02-14T08:00:00.000Z",
      SEED_NOW
    );

    insertOrder.run(
      "ord_04",
      "PO-2027-004",
      "cat_03",
      "usr_eksportir_bali",
      "PT Samudra Kriya Eksportindo",
      "ws-yogya-01",
      "Sanggar Bambu & Kayu Kasongan",
      60,
      51000000,
      "2027-02-14",
      "Siap Kirim",
      sha256Hex("cat_03:v1:45x45x55:12pct"),
      1,
      "2027-02-13T10:00:00.000Z",
      2,
      "seed-ord-04",
      SEED_NOW,
      0,
      "2027-01-12T08:00:00.000Z",
      SEED_NOW
    );

    // 10. Seed Multi-Workshop Sub-Orders (FR-07) & Order-Batch Traceability
    db.prepare(
      `INSERT INTO po_suborders (
        id, order_id, workshop_id, workshop_name, cluster_city, allocated_qty,
        part_scope, drying_start, drying_end, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      "sub_01",
      "ord_02",
      "ws-jepara-01",
      "Bengkel Jati Rahayu Jepara",
      "Jepara",
      25,
      "Rangka utama kursi jati dan ukiran sandaran",
      "2027-01-29",
      "2027-02-15",
      "Produksi",
      SEED_NOW,
      SEED_NOW
    );
    db.prepare(
      `INSERT INTO po_suborders (
        id, order_id, workshop_id, workshop_name, cluster_city, allocated_qty,
        part_scope, drying_start, drying_end, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      "sub_02",
      "ord_02",
      "ws-yogya-01",
      "Sanggar Bambu & Kayu Kasongan",
      "Yogyakarta",
      15,
      "Komponen dudukan anyaman dan pengerjaan halus",
      "2027-02-01",
      "2027-02-16",
      "Pengeringan",
      SEED_NOW,
      SEED_NOW
    );

    const insertOrderBatch = db.prepare(
      `INSERT INTO order_batches (order_id, batch_id, linked_by, linked_at) VALUES (?, ?, ?, ?)`
    );
    insertOrderBatch.run("ord_01", "bth_01", "usr_perajin_jepara", SEED_NOW);
    insertOrderBatch.run("ord_02", "bth_02", "usr_perajin_jepara", SEED_NOW);
    insertOrderBatch.run("ord_04", "bth_03", "usr_perajin_yogya", SEED_NOW);

    // 11. Seed Consolidated Shipment (FR-09)
    db.prepare(
      `INSERT INTO shipments (
        id, container_code, cluster_origin, stuffing_loc, etd_date, vessel_name,
        capacity_cbm, used_cbm, status, notes, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      "shp_01",
      "CONT-JPR-2027-01",
      "Jepara",
      "Gudang Konsolidasi Koperasi Tahunan, Jepara",
      "2027-03-01",
      "MV Nusantara Jaya / Tanjung Emas",
      33,
      14.5,
      "Dijadwalkan",
      "Konsolidasi pengiriman klaster Jepara dan Yogyakarta ke pelabuhan Tanjung Emas.",
      "usr_koperasi_pusat",
      SEED_NOW,
      SEED_NOW
    );
    db.prepare(
      `INSERT INTO shipment_orders (shipment_id, order_id, cbm_allocated) VALUES (?, ?, ?)`
    ).run("shp_01", "ord_04", 8.5);
    db.prepare(
      `INSERT INTO shipment_orders (shipment_id, order_id, cbm_allocated) VALUES (?, ?, ?)`
    ).run("shp_01", "ord_01", 6.0);

    // 12. Seed QC Checklists with real evidence media & accurate is_first_pass
    const mediaQc01 = insertSeedMedia(db, {
      id: "med_qc_01",
      ownerUserId: "usr_perajin_jepara",
      workshopId: "ws-jepara-01",
      kind: "qc_photo",
      filename: "qc-ord01-pass.svg",
      mimeType: "image/svg+xml",
      utf8Content: generateSampleReceiptSvg({
        badge: "CEK MUTU LOLOS",
        title: "PO-2027-001 · Kadar Air 11,2%",
        subtitle: "Ukuran sesuai · Permukaan halus merata",
        detail: "Diperiksa oleh Pak Suryo (Bengkel Jati Rahayu)",
      }),
    });
    const mediaQc02 = insertSeedMedia(db, {
      id: "med_qc_02",
      ownerUserId: "usr_perajin_yogya",
      workshopId: "ws-yogya-01",
      kind: "qc_photo",
      filename: "qc-ord04-pass.svg",
      mimeType: "image/svg+xml",
      utf8Content: generateSampleReceiptSvg({
        badge: "CEK MUTU LOLOS",
        title: "PO-2027-004 · Kadar Air 10,8%",
        subtitle: "Anyaman bambu rapi · Siap muat kontainer",
        detail: "Diperiksa oleh Mas Bagus (Sanggar Bambu Kasongan)",
      }),
    });

    const insertQc = db.prepare(
      `INSERT INTO qc_checklists (
        id, order_id, inspector_user_id, inspector_name, moisture_content_pct,
        dimension_pass, finishing_pass, evidence_photo_ref, evidence_media_id,
        first_pass_result, is_first_pass, notes, client_uuid, version, lww_ts, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    );

    insertQc.run(
      "qc_01",
      "ord_01",
      "usr_perajin_jepara",
      "Pak Suryo (Bengkel Jati Rahayu)",
      11.2,
      1,
      1,
      "qc-ord01-pass.svg",
      mediaQc01,
      "PASS",
      1,
      "Kadar air stabil, sambungan kayu rapi dan warna merata.",
      "seed-qc-01",
      SEED_NOW,
      "2027-01-25T08:00:00.000Z"
    );
    insertQc.run(
      "qc_02",
      "ord_02",
      "usr_koperasi_pusat",
      "Hendra Wijaya (Pengurus Koperasi)",
      13.6,
      1,
      0,
      "qc-ord02-rework.jpg",
      null,
      "FAIL",
      1,
      "Kadar air melebihi batas 12% pada dua unit pertama, perlu pengeringan ulang.",
      "seed-qc-02",
      SEED_NOW,
      "2027-02-05T08:00:00.000Z"
    );
    insertQc.run(
      "qc_03",
      "ord_04",
      "usr_perajin_yogya",
      "Mas Bagus (Sanggar Bambu Kasongan)",
      10.8,
      1,
      1,
      "qc-ord04-pass.svg",
      mediaQc02,
      "PASS",
      1,
      "Anyaman bambu sesuai ukuran dan lolos cek mutu tahap pertama.",
      "seed-qc-03",
      SEED_NOW,
      "2027-02-12T08:00:00.000Z"
    );

    // 13. Seed Private HPP Records (strictly owner-isolated)
    const insertHpp = db.prepare(
      `INSERT INTO hpp_records (
        id, workshop_id, owner_user_id, order_id, product_name,
        material_cost_idr, labor_cost_idr, overhead_cost_idr, rework_cost_idr,
        selling_price_idr, total_hpp_idr, net_margin_idr, net_margin_pct, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    insertHpp.run(
      "hpp_01",
      "ws-jepara-01",
      "usr_perajin_jepara",
      "ord_01",
      "Kursi Makan Jati Ukir (per unit)",
      1250000,
      620000,
      280000,
      90000,
      2650000,
      2240000,
      410000,
      15.47,
      SEED_NOW,
      SEED_NOW
    );
    insertHpp.run(
      "hpp_02",
      "ws-jepara-01",
      "usr_perajin_jepara",
      "ord_02",
      "Meja Konsol Jati Lengkung (per unit)",
      2350000,
      1020000,
      410000,
      120000,
      4550000,
      3900000,
      650000,
      14.29,
      SEED_NOW,
      SEED_NOW
    );
    insertHpp.run(
      "hpp_03",
      "ws-yogya-01",
      "usr_perajin_yogya",
      "ord_04",
      "Lampu Gantung Bambu Kasongan (per unit)",
      360000,
      230000,
      95000,
      25000,
      850000,
      710000,
      140000,
      16.47,
      SEED_NOW,
      SEED_NOW
    );

    // 14. Seed Monthly Margin Surveys (>=2 respondents per cluster for k-anonymity!)
    const insertSurvey = db.prepare(
      `INSERT INTO monthly_margin_surveys (
        id, period_month, cluster_city, net_margin_pct, anonymized_token, workshop_period_hash, submitted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    const surveySeeds = [
      ["srv_01", "2027-01", "Jepara", 13.8, "ws-jepara-01"],
      ["srv_02", "2027-02", "Jepara", 14.6, "ws-jepara-02"],
      ["srv_03", "2027-01", "Yogyakarta", 14.2, "ws-yogya-01"],
      ["srv_04", "2027-02", "Yogyakarta", 15.1, "ws-yogya-seed-02"],
      ["srv_05", "2027-01", "Bali", 15.0, "ws-bali-01"],
      ["srv_06", "2027-02", "Bali", 15.4, "ws-bali-02"],
    ] as const;

    for (const [id, month, city, pct, wsKey] of surveySeeds) {
      insertSurvey.run(
        id,
        month,
        city,
        pct,
        sha256Hex(`${id}:${month}:anon`),
        computeSurveyDedupHash(wsKey, month),
        SEED_NOW
      );
    }

    // 15. Seed Sync Queue (1 applied + 1 pending conflict with rich payload for Koperasi review)
    const insertSync = db.prepare(
      `INSERT INTO sync_queue (
        id, client_uuid, user_id, entity_type, entity_id, operation, base_version,
        server_version, payload_json, client_updated_at, status, conflict_reason,
        resolved_by, resolved_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertSync.run(
      "syn_01",
      "client-sync-applied-01",
      "usr_perajin_jepara",
      "capacity",
      "cap_01",
      "upsert",
      1,
      1,
      JSON.stringify({
        wood_type: "Kayu Jati Perhutani Grade A",
        weekly_capacity_units: 25,
        drying_days: 18,
      }),
      "2027-02-15T07:30:00.000Z",
      "applied",
      "",
      null,
      null,
      SEED_NOW
    );
    insertSync.run(
      "syn_02",
      "client-sync-conflict-02",
      "usr_perajin_jepara",
      "order",
      "ord_01",
      "upsert",
      1,
      2,
      JSON.stringify({
        status: "Produksi",
        rework_notes: "Pembaruan dari HP perajin saat sinyal terputus di bengkel.",
      }),
      "2027-02-14T16:20:00.000Z",
      "conflict_pending",
      "Catatan dari HP (versi 1) lebih lama dari catatan di server (versi 2). Perlu dipilih pengurus koperasi.",
      null,
      null,
      SEED_NOW
    );

    // 16. Seed Hash-Chained Audit Logs
    recordAuditLog(db, {
      id: "aud_01",
      actorUserId: "usr_eksportir_bali",
      actorEmail: "eksportir@kriyaekspor.id",
      actorRole: "eksportir",
      actionType: "NDA_SIGNED",
      targetTable: "nda_consents",
      targetId: "cat_01",
      outcome: "ALLOWED",
      detail: "Eksportir menyetujui NDA digital untuk melihat pratinjau desain ber-watermark.",
      watermarkTag: "WM-EXP-CAT01-2027",
      createdAt: "2027-02-14T10:15:00.000Z",
    });
    recordAuditLog(db, {
      id: "aud_02",
      actorUserId: "usr_eksportir_bali",
      actorEmail: "eksportir@kriyaekspor.id",
      actorRole: "eksportir",
      actionType: "HPP_ACCESS_DENIED",
      targetTable: "hpp_records",
      targetId: "ws-jepara-01",
      outcome: "DENIED",
      detail: "Percobaan membaca rincian modal dan HPP bengkel ditolak otomatis.",
      watermarkTag: "",
      createdAt: "2027-02-14T11:30:00.000Z",
    });
    recordAuditLog(db, {
      id: "aud_03",
      actorUserId: "usr_verifikator_lvlk",
      actorEmail: "verifikator@kriyaekspor.id",
      actorRole: "verifikator",
      actionType: "BATCH_VERIFIED",
      targetTable: "production_batches",
      targetId: "bth_01",
      outcome: "ALLOWED",
      detail: "LVLK Independen mengesahkan legalitas SVLK dan menandatangani QR batch BTH-JPR-2027-001.",
      watermarkTag: "STK04-SVLK-JPR-2027-001",
      createdAt: "2027-02-15T07:50:00.000Z",
    });
  });
}

export function getSeededDb(customPath?: string): DatabaseSync {
  const dbPath = customPath ?? resolveDbPath();
  const db = getDb(dbPath);
  if (dbPath === ":memory:" || !seededPaths.has(dbPath)) {
    seedDatabase(db);
    if (dbPath !== ":memory:") {
      seededPaths.add(dbPath);
    }
  } else {
    // Handle DB file deletion/recreation during tests when closeDb wasn't cleared
    const countRow = db
      .prepare("SELECT COUNT(*) AS count FROM users")
      .get() as { count: number };
    if (countRow.count === 0) {
      seedDatabase(db);
    }
  }
  return db;
}

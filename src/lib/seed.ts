import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { hashPassword } from "./auth";
import { getDb, recordAuditLog, type UserRole } from "./db";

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
    label: "Eksportir",
  },
  {
    id: "usr_pembeli_global",
    email: "pembeli@kriyaekspor.id",
    name: "Nordic Living Atelier GmbH",
    role: "pembeli",
    workshop_id: "buy-eu-01",
    workshop_name: "Nordic Living Atelier GmbH",
    cluster_city: "Global",
    phone: "+49-40-5550-0505",
    label: "Pembeli Luar Negeri",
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
    label: "Perajin Yogyakarta (Bengkel Lain)",
  },
];

const SEED_NOW = "2027-02-15T08:00:00.000Z";

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function seedDatabase(db: DatabaseSync): void {
  const existingUsers = db
    .prepare("SELECT COUNT(*) AS count FROM users")
    .get() as { count: number };

  if (existingUsers.count > 0) {
    return;
  }

  const passwordHash = hashPassword(DEMO_PASSWORD);

  db.exec("BEGIN");
  try {
    const insertUser = db.prepare(
      `INSERT INTO users (
        id, email, password_hash, name, role, workshop_id, workshop_name, cluster_city, phone, is_active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    );

    for (const acc of DEMO_ACCOUNTS) {
      insertUser.run(
        acc.id,
        acc.email,
        passwordHash,
        acc.name,
        acc.role,
        acc.workshop_id,
        acc.workshop_name,
        acc.cluster_city,
        acc.phone,
        SEED_NOW
      );
    }

    const insertCapacity = db.prepare(
      `INSERT INTO capacities (
        id, workshop_id, workshop_name, cluster_city, wood_type, weekly_capacity_units,
        drying_days, drying_start_date, drying_end_date, moisture_target_pct, drying_status,
        notes, client_uuid, version, lww_ts, manual_review, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const capacitiesSeed = [
      [
        "cap_jepara_01",
        "ws-jepara-01",
        "Bengkel Jati Rahayu Jepara",
        "Jepara",
        "Kayu Jati Perhutani Grade A",
        28,
        18,
        "2027-02-01",
        "2027-02-19",
        11.5,
        "Sedang Pengeringan",
        "Kiln oven batch 2 untuk kursi makan tenon.",
        "seed-cap-01",
        1,
        SEED_NOW,
        0,
        "usr_perajin_jepara",
      ],
      [
        "cap_jepara_02",
        "ws-jepara-02",
        "Ukir Lestari Tahunan",
        "Jepara",
        "Kayu Jati TPK Cepu",
        22,
        21,
        "2027-01-25",
        "2027-02-15",
        12.0,
        "Siap Produksi",
        "Selesai kiln 21 hari, kadar air 11.4%.",
        "seed-cap-02",
        1,
        SEED_NOW,
        0,
        "usr_koperasi_pusat",
      ],
      [
        "cap_yogya_01",
        "ws-yogya-01",
        "Sanggar Bambu & Kayu Kasongan",
        "Yogyakarta",
        "Kayu Mahoni & Bambu Petung",
        35,
        14,
        "2027-02-05",
        "2027-02-19",
        12.0,
        "Sedang Pengeringan",
        "Pengeringan solar kiln 14 hari.",
        "seed-cap-03",
        1,
        SEED_NOW,
        0,
        "usr_perajin_yogya",
      ],
      [
        "cap_bali_01",
        "ws-bali-01",
        "Bali Rattan & Teak Studio",
        "Bali",
        "Rotan Alam & Kayu Jati",
        30,
        16,
        "2027-01-28",
        "2027-02-13",
        11.0,
        "Siap Produksi",
        "Siap anyaman sofa teras ekspor.",
        "seed-cap-04",
        1,
        SEED_NOW,
        0,
        "usr_koperasi_pusat",
      ],
    ] as const;

    for (const row of capacitiesSeed) {
      insertCapacity.run(...row, SEED_NOW, SEED_NOW);
    }

    const insertBatch = db.prepare(
      `INSERT INTO production_batches (
        id, batch_code, workshop_id, workshop_name, cluster_city, supplier_name,
        supplier_tier, wood_or_material, volume_m3, legality_scheme, legality_status,
        doc_photo_name, stk04_qr_token, legal_disclaimer, client_uuid, version,
        lww_ts, manual_review, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const disclaimer = "Verifikasi legalitas tetap kewenangan lembaga resmi.";
    const batchesSeed = [
      [
        "bch_01",
        "BCH-JPR-2027-001",
        "ws-jepara-01",
        "Bengkel Jati Rahayu Jepara",
        "Jepara",
        "TPK Perhutani Cepu",
        "menengah_besar",
        "Kayu Jati Gelondong Grade A",
        14.5,
        "SVLK",
        "Terverifikasi",
        "nota-svlk-cepu-001.jpg",
        "STK04-SVLK-JPR-2027001",
        disclaimer,
        "seed-bch-01",
        1,
        SEED_NOW,
        0,
        "usr_perajin_jepara",
      ],
      [
        "bch_02",
        "BCH-YOG-2027-002",
        "ws-yogya-01",
        "Sanggar Bambu & Kayu Kasongan",
        "Yogyakarta",
        "Koperasi Tani Hutan Gunungkidul",
        "kecil_transisi",
        "Kayu Mahoni Rakyat",
        8.2,
        "V-Legal",
        "Dalam Pendampingan",
        "skau-gunungkidul-002.jpg",
        "STK04-VLEGAL-YOG-2027002",
        disclaimer,
        "seed-bch-02",
        1,
        SEED_NOW,
        0,
        "usr_pemasok_yogya",
      ],
      [
        "bch_03",
        "BCH-BAL-2027-003",
        "ws-bali-01",
        "Bali Rattan & Teak Studio",
        "Bali",
        "Sentra Rotan Lestari",
        "menengah_besar",
        "Rotan Alam Pitrit & Manau",
        11.0,
        "Non-Kayu/Rotan",
        "Terverifikasi",
        "surat-rotan-bali-003.jpg",
        "STK04-ROTAN-BAL-2027003",
        disclaimer,
        "seed-bch-03",
        1,
        SEED_NOW,
        0,
        "usr_koperasi_pusat",
      ],
      [
        "bch_04",
        "BCH-JPR-2027-004",
        "ws-jepara-01",
        "Bengkel Jati Rahayu Jepara",
        "Jepara",
        "Pemasok Kayu Rakyat Mlonggo",
        "kecil_transisi",
        "Kayu Jati Rakyat",
        6.4,
        "SVLK",
        "Perlu Kelengkapan",
        "nota-mlonggo-004.jpg",
        null,
        disclaimer,
        "seed-bch-04",
        1,
        SEED_NOW,
        0,
        "usr_pemasok_yogya",
      ],
      [
        "bch_05",
        "BCH-YOG-2027-005",
        "ws-yogya-01",
        "Sanggar Bambu & Kayu Kasongan",
        "Yogyakarta",
        "CV Kayu Lestari Bantul",
        "menengah_besar",
        "Bambu Petung & Jati Campuran",
        9.8,
        "V-Legal",
        "Terverifikasi",
        "vlegal-bantul-005.jpg",
        "STK04-VLEGAL-YOG-2027005",
        disclaimer,
        "seed-bch-05",
        1,
        SEED_NOW,
        0,
        "usr_perajin_yogya",
      ],
    ] as const;

    for (const row of batchesSeed) {
      insertBatch.run(...row, SEED_NOW, SEED_NOW);
    }

    const insertCatalog = db.prepare(
      `INSERT INTO catalog_items (
        id, code, title, category, cluster_city, wood_or_material, dimensions,
        lead_days, moisture_limit_pct, price_band_public, owner_workshop_id,
        owner_workshop_name, owner_user_id, preview_svg_seed, cad_file_ref,
        spec_version, is_restricted, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    );

    const catalogSeed = [
      [
        "cat_01",
        "DSN-JPR-001",
        "Kursi Makan Jati Tenon Jepara",
        "Kursi & Bangku",
        "Jepara",
        "Kayu Jati Perhutani",
        "55 x 50 x 85 cm",
        18,
        12.0,
        "Rp1.250.000 - Rp1.550.000",
        "ws-jepara-01",
        "Bengkel Jati Rahayu Jepara",
        "usr_perajin_jepara",
        "chair-tenon-jepara",
        "s3://cad-vault/dsn-jpr-001-v1.step",
        1,
      ],
      [
        "cat_02",
        "DSN-JPR-002",
        "Meja Konsol Anyaman Rotan",
        "Meja & Konsol",
        "Jepara",
        "Kayu Jati & Rotan Alam",
        "120 x 40 x 78 cm",
        21,
        12.0,
        "Rp2.400.000 - Rp2.900.000",
        "ws-jepara-01",
        "Bengkel Jati Rahayu Jepara",
        "usr_perajin_jepara",
        "console-rattan-jepara",
        "s3://cad-vault/dsn-jpr-002-v1.step",
        1,
      ],
      [
        "cat_03",
        "DSN-YOG-003",
        "Lampu Gantung Anyaman Bambu Kasongan",
        "Pencahayaan & Dekor",
        "Yogyakarta",
        "Bambu Petung & Mahoni",
        "45 x 45 x 60 cm",
        14,
        12.0,
        "Rp650.000 - Rp850.000",
        "ws-yogya-01",
        "Sanggar Bambu & Kayu Kasongan",
        "usr_perajin_yogya",
        "pendant-bamboo-yogya",
        "s3://cad-vault/dsn-yog-003-v1.step",
        1,
      ],
      [
        "cat_04",
        "DSN-BAL-004",
        "Sofa Teras Rotan Alami Ubud",
        "Furnitur Teras",
        "Bali",
        "Rotan Alam & Kayu Jati",
        "160 x 75 x 78 cm",
        16,
        11.5,
        "Rp3.800.000 - Rp4.500.000",
        "ws-bali-01",
        "Bali Rattan & Teak Studio",
        "usr_koperasi_pusat",
        "sofa-rattan-bali",
        "s3://cad-vault/dsn-bal-004-v1.step",
        1,
      ],
    ] as const;

    for (const row of catalogSeed) {
      insertCatalog.run(...row, SEED_NOW);
    }

    // Pre-signed NDA for eksportir on cat_02 and pembeli on cat_01 so existing POs have valid NDA
    const insertNda = db.prepare(
      `INSERT INTO nda_consents (
        id, catalog_item_id, user_id, nda_version, accepted, watermark_seed, signed_at, expires_at, revoked
      ) VALUES (?, ?, ?, 'NDA-KRIYA-v1.0', 1, ?, ?, '2028-02-15T08:00:00.000Z', 0)`
    );
    insertNda.run("nda_seed_01", "cat_02", "usr_eksportir_bali", "WM-EXP01-CAT02", SEED_NOW);
    insertNda.run("nda_seed_02", "cat_01", "usr_pembeli_global", "WM-BUY01-CAT01", SEED_NOW);

    const insertOrder = db.prepare(
      `INSERT INTO orders (
        id, order_code, catalog_item_id, buyer_user_id, buyer_name, workshop_id, workshop_name,
        qty, agreed_price_idr, target_delivery_date, status, spec_version, spec_hash,
        cad_unlocked, version, client_uuid, lww_ts, manual_review, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    );

    const ordersSeed = [
      [
        "ord_01",
        "PO-2027-001",
        "cat_02",
        "usr_eksportir_bali",
        "PT Samudra Kriya Eksportindo",
        "ws-jepara-01",
        "Bengkel Jati Rahayu Jepara",
        30,
        2650000,
        "2027-03-18",
        "QC",
        1,
        sha256Hex("cat_02:v1:120x40x78cm:12pct"),
        1,
        2,
        "seed-ord-01",
        SEED_NOW,
      ],
      [
        "ord_02",
        "PO-2027-002",
        "cat_01",
        "usr_pembeli_global",
        "Nordic Living Atelier GmbH",
        "ws-jepara-01",
        "Bengkel Jati Rahayu Jepara",
        40,
        1400000,
        "2027-03-25",
        "Produksi",
        1,
        sha256Hex("cat_01:v1:55x50x85cm:12pct"),
        1,
        1,
        "seed-ord-02",
        SEED_NOW,
      ],
      [
        "ord_03",
        "PO-2027-003",
        "cat_04",
        "usr_eksportir_bali",
        "PT Samudra Kriya Eksportindo",
        "ws-bali-01",
        "Bali Rattan & Teak Studio",
        15,
        4100000,
        "2027-04-02",
        "RFQ",
        1,
        sha256Hex("cat_04:v1:160x75x78cm:11.5pct"),
        0,
        1,
        "seed-ord-03",
        SEED_NOW,
      ],
    ] as const;

    for (const row of ordersSeed) {
      insertOrder.run(...row, SEED_NOW, SEED_NOW);
    }

    const insertQc = db.prepare(
      `INSERT INTO qc_checklists (
        id, order_id, inspector_user_id, inspector_name, moisture_content_pct,
        dimension_pass, finishing_pass, evidence_photo_ref, first_pass_result,
        notes, client_uuid, version, lww_ts, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    );

    const qcSeed = [
      [
        "qc_01",
        "ord_01",
        "usr_perajin_jepara",
        "Pak Suryo (Bengkel Jati Rahayu)",
        11.2,
        1,
        1,
        "qc-po001-pass.jpg",
        "PASS",
        "Kadar air 11.2%, dimensi dan anyaman rotan sesuai spek.",
        "seed-qc-01",
      ],
      [
        "qc_02",
        "ord_02",
        "usr_koperasi_pusat",
        "Hendra Wijaya (Pengurus Koperasi)",
        11.8,
        1,
        1,
        "qc-po002-pass.jpg",
        "PASS",
        "Sambungan tenon presisi, finishing natural matte.",
        "seed-qc-02",
      ],
      [
        "qc_03",
        "ord_01",
        "usr_eksportir_bali",
        "PT Samudra Kriya Eksportindo",
        13.6,
        1,
        0,
        "qc-po001-rework.jpg",
        "FAIL",
        "Batch sample kadar air 13.6% di atas batas 12%, perlu pengeringan ulang.",
        "seed-qc-03",
      ],
      [
        "qc_04",
        "ord_02",
        "usr_perajin_jepara",
        "Pak Suryo (Bengkel Jati Rahayu)",
        10.9,
        1,
        1,
        "qc-po002-final.jpg",
        "PASS",
        "Lolos inspeksi awal lot A.",
        "seed-qc-04",
      ],
    ] as const;

    for (const row of qcSeed) {
      insertQc.run(...row, SEED_NOW, SEED_NOW);
    }

    // Strictly workshop-isolated HPP records
    const insertHpp = db.prepare(
      `INSERT INTO hpp_records (
        id, workshop_id, owner_user_id, order_id, product_name,
        material_cost_idr, labor_cost_idr, overhead_cost_idr, rework_cost_idr,
        selling_price_idr, total_hpp_idr, net_margin_idr, net_margin_pct, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    insertHpp.run(
      "hpp_01",
      "ws-jepara-01",
      "usr_perajin_jepara",
      "ord_01",
      "Meja Konsol Anyaman Rotan (per unit)",
      1280000,
      620000,
      280000,
      90000,
      2650000,
      2270000,
      380000,
      14.34,
      SEED_NOW
    );
    insertHpp.run(
      "hpp_02",
      "ws-jepara-01",
      "usr_perajin_jepara",
      "ord_02",
      "Kursi Makan Jati Tenon Jepara (per unit)",
      640000,
      380000,
      170000,
      0,
      1400000,
      1190000,
      210000,
      15.0,
      SEED_NOW
    );
    insertHpp.run(
      "hpp_03",
      "ws-yogya-01",
      "usr_perajin_yogya",
      null,
      "Lampu Gantung Anyaman Bambu Kasongan (per unit)",
      290000,
      210000,
      120000,
      20000,
      760000,
      640000,
      120000,
      15.79,
      SEED_NOW
    );

    const insertSurvey = db.prepare(
      `INSERT INTO monthly_margin_surveys (
        id, period_month, cluster_city, net_margin_pct, anonymized_token, submitted_at
      ) VALUES (?, ?, ?, ?, ?, ?)`
    );

    const surveysSeed = [
      ["srv_01", "2027-01", "Jepara", 13.8, sha256Hex("ws-jepara-01:2027-01"), "2027-01-31T10:00:00.000Z"],
      ["srv_02", "2027-01", "Yogyakarta", 14.2, sha256Hex("ws-yogya-01:2027-01"), "2027-01-31T11:00:00.000Z"],
      ["srv_03", "2027-02", "Jepara", 14.6, sha256Hex("ws-jepara-01:2027-02"), SEED_NOW],
      ["srv_04", "2027-02", "Bali", 15.0, sha256Hex("ws-bali-01:2027-02"), SEED_NOW],
    ] as const;

    for (const row of surveysSeed) {
      insertSurvey.run(...row);
    }

    const insertSync = db.prepare(
      `INSERT INTO sync_queue (
        id, client_uuid, user_id, entity_type, entity_id, operation, base_version,
        server_version, payload_json, client_updated_at, status, conflict_reason,
        resolved_by, resolved_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    insertSync.run(
      "syn_seed_01",
      "offline-seed-cap-001",
      "usr_perajin_jepara",
      "capacity",
      "cap_jepara_01",
      "upsert",
      1,
      1,
      JSON.stringify({
        wood_type: "Kayu Jati Perhutani Grade A",
        weekly_capacity_units: 28,
        drying_days: 18,
        drying_start_date: "2027-02-01",
        notes: "Sinkronisasi awal lapangan Jepara",
      }),
      SEED_NOW,
      "applied",
      "",
      null,
      null,
      SEED_NOW
    );

    insertSync.run(
      "syn_seed_02",
      "offline-seed-ord-conflict-001",
      "usr_perajin_jepara",
      "order",
      "ord_01",
      "upsert",
      1,
      2,
      JSON.stringify({
        status: "Produksi",
        qty: 32,
        notes: "Pembaruan luring jumlah lot menjadi 32 unit sebelum sinkronisasi",
      }),
      "2027-02-14T16:30:00.000Z",
      "conflict_pending",
      "Versi klien (v1) tertinggal dari versi server (v2). Menunggu tinjauan koperasi.",
      null,
      null,
      SEED_NOW
    );

    recordAuditLog(db, {
      id: "aud_seed_01",
      actorUserId: "usr_koperasi_pusat",
      actorEmail: "koperasi@kriyaekspor.id",
      actorRole: "koperasi",
      actionType: "SYSTEM_SEED",
      targetTable: "users",
      targetId: "all",
      outcome: "ALLOWED",
      detail: "Inisialisasi basis data pilot 3 klaster (Jepara, Yogyakarta, Bali).",
      createdAt: SEED_NOW,
    });

    recordAuditLog(db, {
      id: "aud_seed_02",
      actorUserId: "usr_eksportir_bali",
      actorEmail: "eksportir@kriyaekspor.id",
      actorRole: "eksportir",
      actionType: "NDA_SIGNED",
      targetTable: "nda_consents",
      targetId: "cat_02",
      outcome: "ALLOWED",
      detail: "NDA digital ditandatangani untuk akses pratinjau ber-watermark DSN-JPR-002.",
      watermarkTag: "WM-EXP01-CAT02",
      createdAt: SEED_NOW,
    });

    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function getSeededDb(customPath?: string): DatabaseSync {
  const db = getDb(customPath);
  seedDatabase(db);
  return db;
}

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export type UserRole =
  | "perajin"
  | "pemasok"
  | "koperasi"
  | "eksportir"
  | "pembeli";

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  role: UserRole;
  workshop_id: string | null;
  workshop_name: string | null;
  cluster_city: string;
  phone: string;
  is_active: number;
  created_at: string;
}

const dbInstances = new Map<string, DatabaseSync>();

export function resolveDbPath(): string {
  const envPath = process.env.KRIYAEKSPOR_DB_PATH?.trim();
  if (envPath) {
    return envPath;
  }
  return path.join(process.cwd(), "data", "kriyaekspor.db");
}

function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('perajin', 'pemasok', 'koperasi', 'eksportir', 'pembeli')),
      workshop_id TEXT,
      workshop_name TEXT,
      cluster_city TEXT NOT NULL DEFAULT 'Jepara',
      phone TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS capacities (
      id TEXT PRIMARY KEY,
      workshop_id TEXT NOT NULL,
      workshop_name TEXT NOT NULL,
      cluster_city TEXT NOT NULL,
      wood_type TEXT NOT NULL,
      weekly_capacity_units INTEGER NOT NULL,
      drying_days INTEGER NOT NULL CHECK(drying_days BETWEEN 14 AND 21),
      drying_start_date TEXT NOT NULL,
      drying_end_date TEXT NOT NULL,
      moisture_target_pct REAL NOT NULL DEFAULT 12,
      drying_status TEXT NOT NULL DEFAULT 'Sedang Pengeringan' CHECK(drying_status IN ('Siap Produksi', 'Sedang Pengeringan', 'Penuh')),
      notes TEXT NOT NULL DEFAULT '',
      client_uuid TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      lww_ts TEXT NOT NULL,
      manual_review INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS production_batches (
      id TEXT PRIMARY KEY,
      batch_code TEXT NOT NULL UNIQUE,
      workshop_id TEXT NOT NULL,
      workshop_name TEXT NOT NULL,
      cluster_city TEXT NOT NULL,
      supplier_name TEXT NOT NULL,
      supplier_tier TEXT NOT NULL DEFAULT 'kecil_transisi' CHECK(supplier_tier IN ('kecil_transisi', 'menengah_besar')),
      wood_or_material TEXT NOT NULL,
      volume_m3 REAL NOT NULL,
      legality_scheme TEXT NOT NULL CHECK(legality_scheme IN ('SVLK', 'V-Legal', 'Non-Kayu/Rotan')),
      legality_status TEXT NOT NULL CHECK(legality_status IN ('Terverifikasi', 'Dalam Pendampingan', 'Perlu Kelengkapan')),
      doc_photo_name TEXT NOT NULL DEFAULT '',
      stk04_qr_token TEXT,
      legal_disclaimer TEXT NOT NULL DEFAULT 'Verifikasi legalitas tetap kewenangan lembaga resmi.',
      client_uuid TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      lww_ts TEXT NOT NULL,
      manual_review INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS catalog_items (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      cluster_city TEXT NOT NULL,
      wood_or_material TEXT NOT NULL,
      dimensions TEXT NOT NULL,
      lead_days INTEGER NOT NULL,
      moisture_limit_pct REAL NOT NULL DEFAULT 12,
      price_band_public TEXT NOT NULL,
      owner_workshop_id TEXT NOT NULL,
      owner_workshop_name TEXT NOT NULL,
      owner_user_id TEXT NOT NULL REFERENCES users(id),
      preview_svg_seed TEXT NOT NULL,
      cad_file_ref TEXT NOT NULL,
      spec_version INTEGER NOT NULL DEFAULT 1,
      is_restricted INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS nda_consents (
      id TEXT PRIMARY KEY,
      catalog_item_id TEXT NOT NULL REFERENCES catalog_items(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      nda_version TEXT NOT NULL DEFAULT 'NDA-KRIYA-v1.0',
      accepted INTEGER NOT NULL DEFAULT 1,
      watermark_seed TEXT NOT NULL,
      signed_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0,
      UNIQUE(catalog_item_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      order_code TEXT NOT NULL UNIQUE,
      catalog_item_id TEXT NOT NULL REFERENCES catalog_items(id),
      buyer_user_id TEXT NOT NULL REFERENCES users(id),
      buyer_name TEXT NOT NULL,
      workshop_id TEXT NOT NULL,
      workshop_name TEXT NOT NULL,
      qty INTEGER NOT NULL,
      agreed_price_idr INTEGER NOT NULL,
      target_delivery_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('RFQ', 'Dikonfirmasi', 'Produksi', 'QC', 'Siap Kirim', 'Selesai')),
      spec_version INTEGER NOT NULL DEFAULT 1,
      spec_hash TEXT NOT NULL,
      cad_unlocked INTEGER NOT NULL DEFAULT 0,
      version INTEGER NOT NULL DEFAULT 1,
      client_uuid TEXT,
      lww_ts TEXT NOT NULL,
      manual_review INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS qc_checklists (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      inspector_user_id TEXT NOT NULL REFERENCES users(id),
      inspector_name TEXT NOT NULL,
      moisture_content_pct REAL NOT NULL,
      dimension_pass INTEGER NOT NULL CHECK(dimension_pass IN (0, 1)),
      finishing_pass INTEGER NOT NULL CHECK(finishing_pass IN (0, 1)),
      evidence_photo_ref TEXT NOT NULL DEFAULT '',
      first_pass_result TEXT NOT NULL CHECK(first_pass_result IN ('PASS', 'FAIL')),
      notes TEXT NOT NULL DEFAULT '',
      client_uuid TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      lww_ts TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS hpp_records (
      id TEXT PRIMARY KEY,
      workshop_id TEXT NOT NULL,
      owner_user_id TEXT NOT NULL REFERENCES users(id),
      order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
      product_name TEXT NOT NULL,
      material_cost_idr INTEGER NOT NULL,
      labor_cost_idr INTEGER NOT NULL,
      overhead_cost_idr INTEGER NOT NULL,
      rework_cost_idr INTEGER NOT NULL DEFAULT 0,
      selling_price_idr INTEGER NOT NULL,
      total_hpp_idr INTEGER NOT NULL,
      net_margin_idr INTEGER NOT NULL,
      net_margin_pct REAL NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT,
      actor_email TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action_type TEXT NOT NULL,
      target_table TEXT NOT NULL,
      target_id TEXT NOT NULL,
      outcome TEXT NOT NULL CHECK(outcome IN ('ALLOWED', 'DENIED')),
      detail TEXT NOT NULL,
      watermark_tag TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TRIGGER IF NOT EXISTS audit_logs_no_update
    BEFORE UPDATE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'audit_logs is immutable and append-only');
    END;

    CREATE TRIGGER IF NOT EXISTS audit_logs_no_delete
    BEFORE DELETE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'audit_logs is immutable and append-only');
    END;

    CREATE TABLE IF NOT EXISTS monthly_margin_surveys (
      id TEXT PRIMARY KEY,
      period_month TEXT NOT NULL,
      cluster_city TEXT NOT NULL,
      net_margin_pct REAL NOT NULL,
      anonymized_token TEXT NOT NULL,
      submitted_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_queue (
      id TEXT PRIMARY KEY,
      client_uuid TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id),
      entity_type TEXT NOT NULL CHECK(entity_type IN ('capacity', 'batch', 'order', 'qc')),
      entity_id TEXT,
      operation TEXT NOT NULL DEFAULT 'upsert',
      base_version INTEGER,
      server_version INTEGER,
      payload_json TEXT NOT NULL,
      client_updated_at TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('applied', 'conflict_pending', 'resolved_client', 'resolved_server')),
      conflict_reason TEXT NOT NULL DEFAULT '',
      resolved_by TEXT REFERENCES users(id),
      resolved_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_capacities_workshop ON capacities(workshop_id);
    CREATE INDEX IF NOT EXISTS idx_batches_workshop ON production_batches(workshop_id);
    CREATE INDEX IF NOT EXISTS idx_catalog_owner ON catalog_items(owner_workshop_id);
    CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders(buyer_user_id);
    CREATE INDEX IF NOT EXISTS idx_orders_workshop ON orders(workshop_id);
    CREATE INDEX IF NOT EXISTS idx_hpp_workshop ON hpp_records(workshop_id);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sync_status ON sync_queue(status);
  `);
}

export function getDb(customPath?: string): DatabaseSync {
  const dbPath = customPath ?? resolveDbPath();
  const existing = dbInstances.get(dbPath);
  if (existing) {
    return existing;
  }

  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  initializeSchema(db);
  dbInstances.set(dbPath, db);
  return db;
}

export function closeDb(customPath?: string): void {
  if (customPath) {
    const db = dbInstances.get(customPath);
    if (db) {
      db.close();
      dbInstances.delete(customPath);
    }
    return;
  }

  for (const [key, db] of dbInstances.entries()) {
    db.close();
    dbInstances.delete(key);
  }
}

export function recordAuditLog(
  db: DatabaseSync,
  entry: {
    id: string;
    actorUserId: string | null;
    actorEmail: string;
    actorRole: string;
    actionType: string;
    targetTable: string;
    targetId: string;
    outcome: "ALLOWED" | "DENIED";
    detail: string;
    watermarkTag?: string;
    createdAt?: string;
  }
): void {
  db.prepare(
    `INSERT INTO audit_logs (
      id, actor_user_id, actor_email, actor_role, action_type,
      target_table, target_id, outcome, detail, watermark_tag, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    entry.id,
    entry.actorUserId,
    entry.actorEmail,
    entry.actorRole,
    entry.actionType,
    entry.targetTable,
    entry.targetId,
    entry.outcome,
    entry.detail,
    entry.watermarkTag ?? "",
    entry.createdAt ?? new Date().toISOString()
  );
}

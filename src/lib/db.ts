import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export type UserRole =
  | "perajin"
  | "pemasok"
  | "desainer"
  | "eksportir"
  | "koperasi"
  | "verifikator";

export type LiteracyTier = "dasar" | "menengah" | "mahir";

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
  craft_specialty: string;
  literacy_tier: LiteracyTier;
  is_active: number;
  created_at: string;
}

const SCHEMA_VERSION = 3;
const dbInstances = new Map<string, DatabaseSync>();

export function resolveDbPath(): string {
  const envPath = process.env.KRIYAEKSPOR_DB_PATH?.trim();
  if (envPath) {
    return envPath;
  }
  return path.join(process.cwd(), "data", "kriyaekspor.db");
}

function dropAllUserTables(db: DatabaseSync): void {
  db.exec("PRAGMA foreign_keys = OFF;");
  const triggers = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'trigger' AND name NOT LIKE 'sqlite_%'"
    )
    .all() as { name: string }[];
  for (const t of triggers) {
    db.exec(`DROP TRIGGER IF EXISTS "${t.name.replaceAll('"', '""')}";`);
  }
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
    )
    .all() as { name: string }[];
  for (const t of tables) {
    db.exec(`DROP TABLE IF EXISTS "${t.name.replaceAll('"', '""')}";`);
  }
  db.exec("PRAGMA foreign_keys = ON;");
}

function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
  `);

  const versionRow = db.prepare("PRAGMA user_version").get() as
    | { user_version: number }
    | undefined;
  const currentVersion = versionRow?.user_version ?? 0;

  if (currentVersion > 0 && currentVersion < SCHEMA_VERSION) {
    dropAllUserTables(db);
  } else if (currentVersion === 0) {
    const existingTables = db
      .prepare(
        "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'users'"
      )
      .get() as { count: number };
    if (existingTables.count > 0) {
      // Legacy v1 DB without user_version pragma: cleanly rebuild to v2 schema.
      dropAllUserTables(db);
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('perajin', 'pemasok', 'desainer', 'eksportir', 'koperasi', 'verifikator')),
      workshop_id TEXT,
      workshop_name TEXT,
      cluster_city TEXT NOT NULL DEFAULT 'Jepara',
      phone TEXT NOT NULL DEFAULT '',
      craft_specialty TEXT NOT NULL DEFAULT '',
      literacy_tier TEXT NOT NULL DEFAULT 'menengah' CHECK(literacy_tier IN ('dasar', 'menengah', 'mahir')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workshops (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      cluster_city TEXT NOT NULL CHECK(cluster_city IN ('Jepara', 'Yogyakarta', 'Bali')),
      craft_specialty TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      kiln_count INTEGER NOT NULL DEFAULT 1,
      weekly_capacity_baseline INTEGER NOT NULL DEFAULT 25,
      literacy_tier TEXT NOT NULL DEFAULT 'menengah' CHECK(literacy_tier IN ('dasar', 'menengah', 'mahir')),
      owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      cluster_city TEXT NOT NULL,
      tier TEXT NOT NULL DEFAULT 'kecil_transisi' CHECK(tier IN ('kecil_transisi', 'menengah_besar')),
      doc_clinic_enrolled INTEGER NOT NULL DEFAULT 1,
      transition_deadline TEXT NOT NULL,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS media_files (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL REFERENCES users(id),
      workshop_id TEXT,
      kind TEXT NOT NULL CHECK(kind IN ('batch_doc', 'qc_photo', 'design_preview', 'design_cad')),
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      content_base64 TEXT NOT NULL,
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
      doc_media_id TEXT REFERENCES media_files(id) ON DELETE SET NULL,
      stk04_qr_token TEXT,
      verified_by_user_id TEXT REFERENCES users(id),
      verified_by_org TEXT NOT NULL DEFAULT '',
      verified_at TEXT,
      qr_signature TEXT NOT NULL DEFAULT '',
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
      designer_user_id TEXT REFERENCES users(id),
      blueprint_kind TEXT NOT NULL DEFAULT 'table' CHECK(blueprint_kind IN ('chair', 'table', 'lamp', 'sofa', 'cabinet')),
      preview_svg_seed TEXT NOT NULL,
      preview_media_id TEXT REFERENCES media_files(id) ON DELETE SET NULL,
      cad_file_ref TEXT NOT NULL,
      cad_media_id TEXT REFERENCES media_files(id) ON DELETE SET NULL,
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
      revoked_by TEXT REFERENCES users(id),
      revoked_at TEXT,
      revoked_reason TEXT NOT NULL DEFAULT '',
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
      rework_required INTEGER NOT NULL DEFAULT 0,
      rework_notes TEXT NOT NULL DEFAULT '',
      completed_at TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      client_uuid TEXT,
      lww_ts TEXT NOT NULL,
      manual_review INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS po_suborders (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      workshop_id TEXT NOT NULL,
      workshop_name TEXT NOT NULL,
      cluster_city TEXT NOT NULL,
      allocated_qty INTEGER NOT NULL,
      part_scope TEXT NOT NULL,
      drying_start TEXT NOT NULL,
      drying_end TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Dialokasikan' CHECK(status IN ('Dialokasikan', 'Pengeringan', 'Produksi', 'Selesai')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_batches (
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      batch_id TEXT NOT NULL REFERENCES production_batches(id) ON DELETE CASCADE,
      linked_by TEXT NOT NULL REFERENCES users(id),
      linked_at TEXT NOT NULL,
      PRIMARY KEY (order_id, batch_id)
    );

    CREATE TABLE IF NOT EXISTS order_spec_revisions (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      spec_version INTEGER NOT NULL,
      spec_hash TEXT NOT NULL,
      change_summary TEXT NOT NULL,
      proposed_qty INTEGER,
      proposed_delivery_date TEXT,
      proposed_moisture_limit_pct REAL,
      requested_by TEXT NOT NULL REFERENCES users(id),
      requested_by_name TEXT NOT NULL,
      approved_by TEXT REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'Menunggu Persetujuan' CHECK(status IN ('Menunggu Persetujuan', 'Disetujui', 'Ditolak')),
      created_at TEXT NOT NULL,
      resolved_at TEXT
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
      evidence_media_id TEXT REFERENCES media_files(id) ON DELETE SET NULL,
      first_pass_result TEXT NOT NULL CHECK(first_pass_result IN ('PASS', 'FAIL')),
      is_first_pass INTEGER NOT NULL DEFAULT 1 CHECK(is_first_pass IN (0, 1)),
      notes TEXT NOT NULL DEFAULT '',
      client_uuid TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      lww_ts TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shipments (
      id TEXT PRIMARY KEY,
      container_code TEXT NOT NULL UNIQUE,
      cluster_origin TEXT NOT NULL,
      stuffing_loc TEXT NOT NULL,
      etd_date TEXT NOT NULL,
      vessel_name TEXT NOT NULL DEFAULT '',
      capacity_cbm REAL NOT NULL DEFAULT 33,
      used_cbm REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Dijadwalkan' CHECK(status IN ('Dijadwalkan', 'Muat Barang', 'Berangkat', 'Tiba')),
      notes TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shipment_orders (
      shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      cbm_allocated REAL NOT NULL DEFAULT 6,
      PRIMARY KEY (shipment_id, order_id)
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
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT ''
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
      prev_hash TEXT NOT NULL DEFAULT '',
      row_hash TEXT NOT NULL DEFAULT '',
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
      workshop_period_hash TEXT UNIQUE,
      submitted_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_queue (
      id TEXT PRIMARY KEY,
      client_uuid TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id),
      entity_type TEXT NOT NULL CHECK(entity_type IN ('capacity', 'batch', 'order', 'qc', 'hpp')),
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
    CREATE UNIQUE INDEX IF NOT EXISTS idx_capacities_client_uuid ON capacities(client_uuid) WHERE client_uuid IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_batches_workshop ON production_batches(workshop_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_batches_client_uuid ON production_batches(client_uuid) WHERE client_uuid IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_catalog_owner ON catalog_items(owner_workshop_id);
    CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders(buyer_user_id);
    CREATE INDEX IF NOT EXISTS idx_orders_workshop ON orders(workshop_id);
    CREATE INDEX IF NOT EXISTS idx_suborders_order ON po_suborders(order_id);
    CREATE INDEX IF NOT EXISTS idx_suborders_workshop ON po_suborders(workshop_id);
    CREATE INDEX IF NOT EXISTS idx_revisions_order ON order_spec_revisions(order_id);
    CREATE INDEX IF NOT EXISTS idx_qc_order ON qc_checklists(order_id);
    CREATE INDEX IF NOT EXISTS idx_hpp_workshop ON hpp_records(workshop_id);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sync_status ON sync_queue(status);
    CREATE INDEX IF NOT EXISTS idx_media_kind ON media_files(kind);
    CREATE INDEX IF NOT EXISTS idx_shipments_etd ON shipments(etd_date);

    PRAGMA user_version = ${SCHEMA_VERSION};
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

export function withWriteTransaction<T>(db: DatabaseSync, fn: () => T): T {
  let inTx = false;
  try {
    db.exec("BEGIN IMMEDIATE");
    inTx = true;
    const result = fn();
    db.exec("COMMIT");
    inTx = false;
    return result;
  } catch (err) {
    if (inTx) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // SQLite may have already auto-rolled back on constraint/busy failure.
      }
    }
    throw err;
  }
}

function computeAuditRowHash(params: {
  prevHash: string;
  id: string;
  actorEmail: string;
  actionType: string;
  targetTable: string;
  targetId: string;
  outcome: string;
  createdAt: string;
}): string {
  return crypto
    .createHash("sha256")
    .update(
      [
        params.prevHash,
        params.id,
        params.actorEmail,
        params.actionType,
        params.targetTable,
        params.targetId,
        params.outcome,
        params.createdAt,
      ].join("|")
    )
    .digest("hex");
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
  const createdAt = entry.createdAt ?? new Date().toISOString();
  const prevRow = db
    .prepare("SELECT row_hash FROM audit_logs ORDER BY rowid DESC LIMIT 1")
    .get() as { row_hash: string } | undefined;
  const prevHash = prevRow?.row_hash || "GENESIS";
  const rowHash = computeAuditRowHash({
    prevHash,
    id: entry.id,
    actorEmail: entry.actorEmail,
    actionType: entry.actionType,
    targetTable: entry.targetTable,
    targetId: entry.targetId,
    outcome: entry.outcome,
    createdAt,
  });

  db.prepare(
    `INSERT INTO audit_logs (
      id, actor_user_id, actor_email, actor_role, action_type,
      target_table, target_id, outcome, detail, watermark_tag,
      prev_hash, row_hash, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
    prevHash,
    rowHash,
    createdAt
  );
}

export function verifyAuditChain(db: DatabaseSync): {
  valid: boolean;
  total: number;
  brokenAtId: string | null;
} {
  const rows = db
    .prepare(
      `SELECT id, actor_email, action_type, target_table, target_id, outcome,
              prev_hash, row_hash, created_at
       FROM audit_logs
       ORDER BY rowid ASC`
    )
    .all() as Array<{
    id: string;
    actor_email: string;
    action_type: string;
    target_table: string;
    target_id: string;
    outcome: string;
    prev_hash: string;
    row_hash: string;
    created_at: string;
  }>;

  let expectedPrev = "GENESIS";
  for (const row of rows) {
    if (row.prev_hash !== expectedPrev) {
      return { valid: false, total: rows.length, brokenAtId: row.id };
    }
    const expectedHash = computeAuditRowHash({
      prevHash: row.prev_hash,
      id: row.id,
      actorEmail: row.actor_email,
      actionType: row.action_type,
      targetTable: row.target_table,
      targetId: row.target_id,
      outcome: row.outcome,
      createdAt: row.created_at,
    });
    if (row.row_hash !== expectedHash) {
      return { valid: false, total: rows.length, brokenAtId: row.id };
    }
    expectedPrev = row.row_hash;
  }

  return { valid: true, total: rows.length, brokenAtId: null };
}

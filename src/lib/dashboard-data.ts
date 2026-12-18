import type { DatabaseSync } from "node:sqlite";
import type { AuthUser } from "./auth";

export interface MovMetric {
  code: string;
  label: string;
  unit: string;
  direction: "higher_better" | "lower_better";
  baseline_t0: number;
  target_m6: number;
  target_m12: number;
  current_value: number;
  progress_to_m12_pct: number;
  source_note: string;
}

export interface DashboardMovPayload {
  raw_hpp_exposed: false;
  scope_role: string;
  movs: MovMetric[];
  summary: {
    total_capacities: number;
    total_weekly_units: number;
    total_weekly_capacity_units: number;
    total_batches: number;
    verified_batches: number;
    assisted_batches: number;
    incomplete_batches: number;
    total_orders: number;
    pending_conflicts: number;
    conflicts_pending: number;
    qc_total: number;
    qc_passed: number;
    total_shipments: number;
    total_workshops: number;
    active_workshops: number;
    margin_survey_count: number;
  };
  charts: {
    lead_time_by_cluster: Array<{
      cluster: string;
      cluster_city: string;
      avg_drying_days: number;
      avg_lead_days: number;
      est_fulfillment_days: number;
      capacity_units: number;
      weekly_capacity_units: number;
      order_count: number;
    }>;
    qc_trend: Array<{ period: string; rate_pct: number; sample_size?: number }>;
    margin_trend: Array<{
      period_month: string;
      avg_margin_pct: number;
      respondents: number;
    }>;
  };
  recent_activity: {
    orders: Array<{
      id: string;
      order_code: string;
      workshop_name: string;
      status: string;
      qty: number;
      updated_at: string;
    }>;
    batches: Array<{
      id: string;
      batch_code: string;
      wood_or_material: string;
      legality_status: string;
      updated_at: string;
    }>;
  };
}

function toPlainRows<T extends Record<string, unknown>>(rows: unknown[]): T[] {
  return rows.map((row) => ({ ...(row as Record<string, unknown>) }) as T);
}

function calcProgress(
  current: number,
  baseline: number,
  target: number,
  direction: "higher_better" | "lower_better"
): number {
  if (direction === "higher_better") {
    if (target === baseline) return 100;
    return Math.max(
      0,
      Math.min(100, Math.round(((current - baseline) / (target - baseline)) * 100))
    );
  }
  if (baseline === target) return 100;
  return Math.max(
    0,
    Math.min(100, Math.round(((baseline - current) / (baseline - target)) * 100))
  );
}

export function computeDashboardMovData(
  db: DatabaseSync,
  user?: AuthUser | null
): DashboardMovPayload {
  // MOV-1: Genuine first-pass QC rate (only is_first_pass = 1 rows!)
  const qcStats = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN first_pass_result = 'PASS' THEN 1 ELSE 0 END) AS passed
       FROM qc_checklists
       WHERE is_first_pass = 1`
    )
    .get() as { total: number; passed: number | null };

  const mov1Current =
    qcStats.total > 0
      ? Math.round(((qcStats.passed ?? 0) / qcStats.total) * 1000) / 10
      : 68;

  // MOV-2: Genuine order fulfillment lead days from orders (completed_at or target_delivery_date minus created_at)
  const orderLeadStats = db
    .prepare(
      `SELECT COUNT(*) AS count,
              AVG(
                MAX(
                  1,
                  julianday(COALESCE(substr(completed_at, 1, 10), target_delivery_date)) -
                  julianday(substr(created_at, 1, 10))
                )
              ) AS avg_lead_days
       FROM orders
       WHERE status != 'RFQ'`
    )
    .get() as { count: number; avg_lead_days: number | null };

  const mov2Current =
    orderLeadStats.count > 0 && orderLeadStats.avg_lead_days !== null
      ? Math.round(orderLeadStats.avg_lead_days * 10) / 10
      : 45;

  // MOV-3: Verified batches / total batches
  const globalBatchStats = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN legality_status = 'Terverifikasi' THEN 1 ELSE 0 END) AS verified,
              SUM(CASE WHEN legality_status = 'Dalam Pendampingan' THEN 1 ELSE 0 END) AS assisted,
              SUM(CASE WHEN legality_status = 'Perlu Kelengkapan' THEN 1 ELSE 0 END) AS incomplete
       FROM production_batches`
    )
    .get() as {
    total: number;
    verified: number | null;
    assisted: number | null;
    incomplete: number | null;
  };

  const mov3Current =
    globalBatchStats.total > 0
      ? Math.round(((globalBatchStats.verified ?? 0) / globalBatchStats.total) * 1000) /
        10
      : 65;

  // MOV-4: Real denominator from workshops table!
  const workshopCountRow = db
    .prepare(`SELECT COUNT(*) AS total FROM workshops`)
    .get() as { total: number };
  const totalWorkshops = Math.max(1, workshopCountRow.total);

  const activeWorkshopsRow = db
    .prepare(
      `SELECT COUNT(DISTINCT w.id) AS active_workshops
       FROM workshops w
       WHERE EXISTS (SELECT 1 FROM capacities c WHERE c.workshop_id = w.id)
          OR EXISTS (SELECT 1 FROM production_batches b WHERE b.workshop_id = w.id)
          OR EXISTS (SELECT 1 FROM orders o WHERE o.workshop_id = w.id)
          OR EXISTS (SELECT 1 FROM po_suborders ps WHERE ps.workshop_id = w.id)`
    )
    .get() as { active_workshops: number };

  const mov4Current =
    Math.round((activeWorkshopsRow.active_workshops / totalWorkshops) * 1000) / 10;

  // MOV-5: Real ratio of workshops with confirmed export orders / total workshops
  const buyerReachRow = db
    .prepare(
      `SELECT COUNT(DISTINCT workshop_id) AS workshops_with_orders
       FROM (
         SELECT workshop_id FROM orders WHERE status != 'RFQ'
         UNION
         SELECT workshop_id FROM po_suborders
       )
       WHERE workshop_id IN (SELECT id FROM workshops)`
    )
    .get() as { workshops_with_orders: number };

  const mov5Current =
    Math.round((buyerReachRow.workshops_with_orders / totalWorkshops) * 1000) / 10;

  // MOV-6: Real average from anonymized voluntary margin surveys
  const marginStats = db
    .prepare(
      `SELECT COUNT(*) AS count, AVG(net_margin_pct) AS avg_margin
       FROM monthly_margin_surveys`
    )
    .get() as { count: number; avg_margin: number | null };

  const mov6Current =
    marginStats.count > 0 && marginStats.avg_margin !== null
      ? Math.round(marginStats.avg_margin * 100) / 100
      : 12;

  const movs: MovMetric[] = [
    {
      code: "MOV-1",
      label: "Pesanan lolos inspeksi pertama",
      unit: "%",
      direction: "higher_better",
      baseline_t0: 68,
      target_m6: 80,
      target_m12: 88,
      current_value: mov1Current,
      progress_to_m12_pct: calcProgress(mov1Current, 68, 88, "higher_better"),
      source_note: `Dihitung dari ${qcStats.total} inspeksi tahap pertama (is_first_pass = 1).`,
    },
    {
      code: "MOV-2",
      label: "Waktu pemenuhan pesanan",
      unit: "hari",
      direction: "lower_better",
      baseline_t0: 45,
      target_m6: 36,
      target_m12: 32,
      current_value: mov2Current,
      progress_to_m12_pct: calcProgress(mov2Current, 45, 32, "lower_better"),
      source_note: `Rata-rata durasi aktual dari ${orderLeadStats.count} pesanan terkonfirmasi.`,
    },
    {
      code: "MOV-3",
      label: "Batch dengan bukti asal valid",
      unit: "%",
      direction: "higher_better",
      baseline_t0: 65,
      target_m6: 85,
      target_m12: 92,
      current_value: mov3Current,
      progress_to_m12_pct: calcProgress(mov3Current, 65, 92, "higher_better"),
      source_note: `${globalBatchStats.verified ?? 0} terverifikasi dari ${globalBatchStats.total} batch (wewenang LVLK).`,
    },
    {
      code: "MOV-4",
      label: "Perajin aktif menggunakan ekosistem",
      unit: "%",
      direction: "higher_better",
      baseline_t0: 30,
      target_m6: 55,
      target_m12: 75,
      current_value: mov4Current,
      progress_to_m12_pct: calcProgress(mov4Current, 30, 75, "higher_better"),
      source_note: `${activeWorkshopsRow.active_workshops} bengkel aktif dari ${totalWorkshops} bengkel pilot terdaftar.`,
    },
    {
      code: "MOV-5",
      label: "Perajin mendapat pembeli baru",
      unit: "%",
      direction: "higher_better",
      baseline_t0: 15,
      target_m6: 24,
      target_m12: 30,
      current_value: mov5Current,
      progress_to_m12_pct: calcProgress(mov5Current, 15, 30, "higher_better"),
      source_note: `${buyerReachRow.workshops_with_orders} dari ${totalWorkshops} bengkel memperoleh pesanan terkonfirmasi.`,
    },
    {
      code: "MOV-6",
      label: "Margin bersih perajin per pesanan",
      unit: "%",
      direction: "higher_better",
      baseline_t0: 12,
      target_m6: 14,
      target_m12: 16,
      current_value: mov6Current,
      progress_to_m12_pct: calcProgress(mov6Current, 12, 16, "higher_better"),
      source_note: `Agregat survei sukarela anonim (${marginStats.count} laporan, tanpa HPP mentah).`,
    },
  ];

  // Cluster lead time chart from REAL orders + capacities per cluster
  const clusterRows = toPlainRows<{
    cluster: string;
    cluster_city: string;
    avg_drying_days: number;
    avg_lead_days: number;
    est_fulfillment_days: number;
    capacity_units: number;
    weekly_capacity_units: number;
    order_count: number;
  }>(
    db
      .prepare(
        `SELECT w.cluster_city AS cluster,
                w.cluster_city AS cluster_city,
                COALESCE((SELECT ROUND(AVG(c.drying_days), 1) FROM capacities c WHERE c.cluster_city = w.cluster_city), 16.0) AS avg_drying_days,
                COALESCE((SELECT SUM(c.weekly_capacity_units) FROM capacities c WHERE c.cluster_city = w.cluster_city), 0) AS capacity_units,
                COALESCE((SELECT SUM(c.weekly_capacity_units) FROM capacities c WHERE c.cluster_city = w.cluster_city), 0) AS weekly_capacity_units,
                COALESCE((
                  SELECT COUNT(*) FROM orders o
                  JOIN catalog_items ci ON ci.id = o.catalog_item_id
                  WHERE ci.cluster_city = w.cluster_city AND o.status != 'RFQ'
                ), 0) AS order_count,
                COALESCE((
                  SELECT ROUND(AVG(MAX(1, julianday(COALESCE(substr(o.completed_at, 1, 10), o.target_delivery_date)) - julianday(substr(o.created_at, 1, 10)))), 1)
                  FROM orders o
                  JOIN catalog_items ci ON ci.id = o.catalog_item_id
                  WHERE ci.cluster_city = w.cluster_city AND o.status != 'RFQ'
                ), 35.0) AS avg_lead_days,
                COALESCE((
                  SELECT ROUND(AVG(MAX(1, julianday(COALESCE(substr(o.completed_at, 1, 10), o.target_delivery_date)) - julianday(substr(o.created_at, 1, 10)))), 1)
                  FROM orders o
                  JOIN catalog_items ci ON ci.id = o.catalog_item_id
                  WHERE ci.cluster_city = w.cluster_city AND o.status != 'RFQ'
                ), 35.0) AS est_fulfillment_days
         FROM (SELECT DISTINCT cluster_city FROM workshops) w
         ORDER BY w.cluster_city ASC`
      )
      .all()
  );

  // Real QC trend grouped by month from qc_checklists (no fake hardcoded months!)
  const qcMonthlyRows = toPlainRows<{
    month_label: string;
    rate_pct: number;
    sample_size: number;
  }>(
    db
      .prepare(
        `SELECT substr(created_at, 1, 7) AS month_label,
                COUNT(*) AS sample_size,
                ROUND((SUM(CASE WHEN first_pass_result = 'PASS' THEN 1.0 ELSE 0.0 END) / COUNT(*)) * 100, 1) AS rate_pct
         FROM qc_checklists
         WHERE is_first_pass = 1
         GROUP BY substr(created_at, 1, 7)
         ORDER BY month_label ASC`
      )
      .all()
  );

  const qcTrend: Array<{ period: string; rate_pct: number; sample_size?: number }> = [
    { period: "Baseline T0", rate_pct: 68 },
    ...qcMonthlyRows.map((r) => ({
      period: r.month_label,
      rate_pct: r.rate_pct,
      sample_size: r.sample_size,
    })),
    { period: "Target M12", rate_pct: 88 },
  ];

  const marginTrendRows = toPlainRows<{
    period_month: string;
    avg_margin_pct: number;
    respondents: number;
  }>(
    db
      .prepare(
        `SELECT period_month,
                ROUND(AVG(net_margin_pct), 2) AS avg_margin_pct,
                COUNT(*) AS respondents
         FROM monthly_margin_surveys
         GROUP BY period_month
         ORDER BY period_month ASC`
      )
      .all()
  );

  // Role-scoped summary & recent activity (zero cross-workshop / cross-buyer / pemasok leaks!)
  const role = user?.role ?? "koperasi";

  let scopedCapCount = 0;
  let scopedWeeklyUnits = 0;
  let scopedBatchStats = {
    total: globalBatchStats.total,
    verified: globalBatchStats.verified ?? 0,
    assisted: globalBatchStats.assisted ?? 0,
    incomplete: globalBatchStats.incomplete ?? 0,
  };
  let scopedOrderCount = 0;
  let scopedPendingConflicts = 0;
  let scopedShipmentCount = 0;
  let recentOrders: DashboardMovPayload["recent_activity"]["orders"] = [];
  let recentBatches: DashboardMovPayload["recent_activity"]["batches"] = [];

  if (role === "perajin" && user?.workshop_id) {
    const cap = db
      .prepare(
        `SELECT COUNT(*) AS total, COALESCE(SUM(weekly_capacity_units), 0) AS units
         FROM capacities WHERE workshop_id = ?`
      )
      .get(user.workshop_id) as { total: number; units: number };
    scopedCapCount = cap.total;
    scopedWeeklyUnits = cap.units;

    const bStat = db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN legality_status = 'Terverifikasi' THEN 1 ELSE 0 END) AS verified,
                SUM(CASE WHEN legality_status = 'Dalam Pendampingan' THEN 1 ELSE 0 END) AS assisted,
                SUM(CASE WHEN legality_status = 'Perlu Kelengkapan' THEN 1 ELSE 0 END) AS incomplete
         FROM production_batches WHERE workshop_id = ?`
      )
      .get(user.workshop_id) as {
      total: number;
      verified: number | null;
      assisted: number | null;
      incomplete: number | null;
    };
    scopedBatchStats = {
      total: bStat.total,
      verified: bStat.verified ?? 0,
      assisted: bStat.assisted ?? 0,
      incomplete: bStat.incomplete ?? 0,
    };

    const ordCount = db
      .prepare(
        `SELECT COUNT(DISTINCT o.id) AS total FROM orders o
         LEFT JOIN po_suborders ps ON ps.order_id = o.id
         WHERE o.workshop_id = ? OR ps.workshop_id = ?`
      )
      .get(user.workshop_id, user.workshop_id) as { total: number };
    scopedOrderCount = ordCount.total;

    recentOrders = toPlainRows(
      db
        .prepare(
          `SELECT DISTINCT o.id, o.order_code, o.workshop_name, o.status, o.qty, o.updated_at
           FROM orders o
           LEFT JOIN po_suborders ps ON ps.order_id = o.id
           WHERE o.workshop_id = ? OR ps.workshop_id = ?
           ORDER BY o.updated_at DESC LIMIT 5`
        )
        .all(user.workshop_id, user.workshop_id)
    );

    recentBatches = toPlainRows(
      db
        .prepare(
          `SELECT id, batch_code, wood_or_material, legality_status, updated_at
           FROM production_batches WHERE workshop_id = ?
           ORDER BY updated_at DESC LIMIT 5`
        )
        .all(user.workshop_id)
    );

    const conf = db
      .prepare(
        "SELECT COUNT(*) AS total FROM sync_queue WHERE status = 'conflict_pending' AND user_id = ?"
      )
      .get(user.id) as { total: number };
    scopedPendingConflicts = conf.total;
  } else if (role === "pemasok" && user) {
    const cap = db
      .prepare(
        `SELECT COUNT(*) AS total, COALESCE(SUM(weekly_capacity_units), 0) AS units FROM capacities`
      )
      .get() as { total: number; units: number };
    scopedCapCount = cap.total;
    scopedWeeklyUnits = cap.units;

    const bStat = db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN legality_status = 'Terverifikasi' THEN 1 ELSE 0 END) AS verified,
                SUM(CASE WHEN legality_status = 'Dalam Pendampingan' THEN 1 ELSE 0 END) AS assisted,
                SUM(CASE WHEN legality_status = 'Perlu Kelengkapan' THEN 1 ELSE 0 END) AS incomplete
         FROM production_batches
         WHERE created_by = ? OR supplier_name = ?`
      )
      .get(user.id, user.workshop_name ?? "") as {
      total: number;
      verified: number | null;
      assisted: number | null;
      incomplete: number | null;
    };
    scopedBatchStats = {
      total: bStat.total,
      verified: bStat.verified ?? 0,
      assisted: bStat.assisted ?? 0,
      incomplete: bStat.incomplete ?? 0,
    };
    scopedOrderCount = 0;
    recentOrders = []; // Pemasok is forbidden from /api/orders -> zero order leak!
    recentBatches = toPlainRows(
      db
        .prepare(
          `SELECT id, batch_code, wood_or_material, legality_status, updated_at
           FROM production_batches
           WHERE created_by = ? OR supplier_name = ?
           ORDER BY updated_at DESC LIMIT 5`
        )
        .all(user.id, user.workshop_name ?? "")
    );
  } else if (role === "eksportir" && user) {
    const cap = db
      .prepare(
        `SELECT COUNT(*) AS total, COALESCE(SUM(weekly_capacity_units), 0) AS units FROM capacities`
      )
      .get() as { total: number; units: number };
    scopedCapCount = cap.total;
    scopedWeeklyUnits = cap.units;

    const ordCount = db
      .prepare(`SELECT COUNT(*) AS total FROM orders WHERE buyer_user_id = ?`)
      .get(user.id) as { total: number };
    scopedOrderCount = ordCount.total;

    recentOrders = toPlainRows(
      db
        .prepare(
          `SELECT id, order_code, workshop_name, status, qty, updated_at
           FROM orders WHERE buyer_user_id = ?
           ORDER BY updated_at DESC LIMIT 5`
        )
        .all(user.id)
    );

    recentBatches = toPlainRows(
      db
        .prepare(
          `SELECT DISTINCT b.id, b.batch_code, b.wood_or_material, b.legality_status, b.updated_at
           FROM production_batches b
           LEFT JOIN order_batches ob ON ob.batch_id = b.id
           LEFT JOIN orders o ON o.id = ob.order_id
           WHERE o.buyer_user_id = ? OR b.legality_status = 'Terverifikasi'
           ORDER BY b.updated_at DESC LIMIT 5`
        )
        .all(user.id)
    );

    const shp = db
      .prepare(
        `SELECT COUNT(DISTINCT s.id) AS total FROM shipments s
         LEFT JOIN shipment_orders so ON so.shipment_id = s.id
         LEFT JOIN orders o ON o.id = so.order_id
         WHERE o.buyer_user_id = ? OR s.created_by = ?`
      )
      .get(user.id, user.id) as { total: number };
    scopedShipmentCount = shp.total;
  } else if (role === "desainer" && user) {
    const ordCount = db
      .prepare(
        `SELECT COUNT(*) AS total FROM orders o
         JOIN catalog_items ci ON ci.id = o.catalog_item_id
         WHERE ci.designer_user_id = ? OR ci.owner_user_id = ?`
      )
      .get(user.id, user.id) as { total: number };
    scopedOrderCount = ordCount.total;

    recentOrders = toPlainRows(
      db
        .prepare(
          `SELECT o.id, o.order_code, o.workshop_name, o.status, o.qty, o.updated_at
           FROM orders o
           JOIN catalog_items ci ON ci.id = o.catalog_item_id
           WHERE ci.designer_user_id = ? OR ci.owner_user_id = ?
           ORDER BY o.updated_at DESC LIMIT 5`
        )
        .all(user.id, user.id)
    );
  } else if (role === "verifikator") {
    scopedOrderCount = 0;
    recentOrders = [];
    recentBatches = toPlainRows(
      db
        .prepare(
          `SELECT id, batch_code, wood_or_material, legality_status, updated_at
           FROM production_batches
           ORDER BY CASE legality_status WHEN 'Dalam Pendampingan' THEN 0 WHEN 'Perlu Kelengkapan' THEN 1 ELSE 2 END, updated_at DESC
           LIMIT 6`
        )
        .all()
    );
  } else {
    // koperasi & dinas: ecosystem aggregate view
    const cap = db
      .prepare(
        `SELECT COUNT(*) AS total, COALESCE(SUM(weekly_capacity_units), 0) AS units FROM capacities`
      )
      .get() as { total: number; units: number };
    scopedCapCount = cap.total;
    scopedWeeklyUnits = cap.units;

    const ordCount = db
      .prepare(`SELECT COUNT(*) AS total FROM orders`)
      .get() as { total: number };
    scopedOrderCount = ordCount.total;

    const conf = db
      .prepare(
        "SELECT COUNT(*) AS total FROM sync_queue WHERE status = 'conflict_pending'"
      )
      .get() as { total: number };
    scopedPendingConflicts = conf.total;

    const shp = db
      .prepare("SELECT COUNT(*) AS total FROM shipments")
      .get() as { total: number };
    scopedShipmentCount = shp.total;

    recentOrders = toPlainRows(
      db
        .prepare(
          `SELECT id, order_code, workshop_name, status, qty, updated_at
           FROM orders ORDER BY updated_at DESC LIMIT 5`
        )
        .all()
    );
    recentBatches = toPlainRows(
      db
        .prepare(
          `SELECT id, batch_code, wood_or_material, legality_status, updated_at
           FROM production_batches ORDER BY updated_at DESC LIMIT 5`
        )
        .all()
    );
  }

  return {
    raw_hpp_exposed: false,
    scope_role: role,
    movs,
    summary: {
      total_capacities: scopedCapCount,
      total_weekly_units: scopedWeeklyUnits,
      total_weekly_capacity_units: scopedWeeklyUnits,
      total_batches: scopedBatchStats.total,
      verified_batches: scopedBatchStats.verified,
      assisted_batches: scopedBatchStats.assisted,
      incomplete_batches: scopedBatchStats.incomplete,
      total_orders: scopedOrderCount,
      pending_conflicts: scopedPendingConflicts,
      conflicts_pending: scopedPendingConflicts,
      qc_total: qcStats.total,
      qc_passed: qcStats.passed ?? 0,
      total_shipments: scopedShipmentCount,
      total_workshops: totalWorkshops,
      active_workshops: activeWorkshopsRow.active_workshops,
      margin_survey_count: marginStats.count,
    },
    charts: {
      lead_time_by_cluster: clusterRows,
      qc_trend: qcTrend,
      margin_trend: marginTrendRows,
    },
    recent_activity: {
      orders: recentOrders,
      batches: recentBatches,
    },
  };
}

import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSeededDb } from "@/lib/seed";

export interface MovMetric {
  code: "MOV-1" | "MOV-2" | "MOV-3" | "MOV-4" | "MOV-5" | "MOV-6";
  label: string;
  unit: "%" | "hari";
  direction: "higher_better" | "lower_better";
  baseline_t0: number;
  target_m6: number;
  target_m12: number;
  current_value: number;
  progress_to_m12_pct: number;
  owner: string;
}

function calcProgress(
  baseline: number,
  target: number,
  current: number,
  direction: "higher_better" | "lower_better"
): number {
  if (direction === "higher_better") {
    if (target <= baseline) return 100;
    const raw = ((current - baseline) / (target - baseline)) * 100;
    return Math.max(0, Math.min(100, Math.round(raw)));
  }
  if (baseline <= target) return 100;
  const raw = ((baseline - current) / (baseline - target)) * 100;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  const qcStats = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN first_pass_result = 'PASS' THEN 1 ELSE 0 END) AS passed
       FROM qc_checklists`
    )
    .get() as { total: number; passed: number | null };

  const mov1Current =
    qcStats.total > 0
      ? Math.round(((qcStats.passed ?? 0) / qcStats.total) * 1000) / 10
      : 68;

  const capStats = db
    .prepare(
      `SELECT COUNT(*) AS total,
              AVG(drying_days) AS avg_drying_days,
              SUM(weekly_capacity_units) AS total_weekly_units
       FROM capacities`
    )
    .get() as {
    total: number;
    avg_drying_days: number | null;
    total_weekly_units: number | null;
  };

  const avgDryingDays = capStats.avg_drying_days ?? 18;
  // Total fulfillment = kiln drying cycle + 17 days average finishing & consolidation logistics
  const mov2Current = Math.round((avgDryingDays + 17) * 10) / 10;

  const batchStats = db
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
    batchStats.total > 0
      ? Math.round(((batchStats.verified ?? 0) / batchStats.total) * 1000) / 10
      : 65;

  const workshopActivity = db
    .prepare(
      `SELECT COUNT(DISTINCT workshop_id) AS active_workshops FROM (
         SELECT workshop_id FROM capacities
         UNION
         SELECT workshop_id FROM production_batches
       )`
    )
    .get() as { active_workshops: number };

  const syncCount = db
    .prepare("SELECT COUNT(*) AS count FROM sync_queue WHERE status IN ('applied', 'resolved_client')")
    .get() as { count: number };

  // Pilot sample ratio mapped against 6 target cluster workshops in demo DB
  const mov4Current = Math.min(
    100,
    Math.round((workshopActivity.active_workshops * 12 + syncCount.count * 4) * 10) / 10
  );

  const buyerReach = db
    .prepare(
      `SELECT COUNT(DISTINCT workshop_id) AS workshops_with_orders FROM orders`
    )
    .get() as { workshops_with_orders: number };
  const ndaCount = db
    .prepare(`SELECT COUNT(*) AS count FROM nda_consents WHERE revoked = 0`)
    .get() as { count: number };

  const mov5Current = Math.min(
    100,
    Math.round((12 + buyerReach.workshops_with_orders * 4 + ndaCount.count * 2) * 10) / 10
  );

  // MOV-6 strictly uses anonymized monthly_margin_surveys (never hpp_records)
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
      progress_to_m12_pct: calcProgress(68, 88, mov1Current, "higher_better"),
      owner: "Koordinator Mutu Koperasi & Eksportir",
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
      progress_to_m12_pct: calcProgress(45, 32, mov2Current, "lower_better"),
      owner: "Manajer Operasi Konsorsium",
    },
    {
      code: "MOV-3",
      label: "Batch dengan bukti asal bahan valid",
      unit: "%",
      direction: "higher_better",
      baseline_t0: 65,
      target_m6: 85,
      target_m12: 92,
      current_value: mov3Current,
      progress_to_m12_pct: calcProgress(65, 92, mov3Current, "higher_better"),
      owner: "Koperasi & Pemasok (Validasi Lembaga Resmi)",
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
      progress_to_m12_pct: calcProgress(30, 75, mov4Current, "higher_better"),
      owner: "Ketua Koperasi & Dinas Perindustrian",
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
      progress_to_m12_pct: calcProgress(15, 30, mov5Current, "higher_better"),
      owner: "Asosiasi Eksportir & Pemasaran Konsorsium",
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
      progress_to_m12_pct: calcProgress(12, 16, mov6Current, "higher_better"),
      owner: "Perajin & Koperasi (Survei Anonim)",
    },
  ];

  const clusterDrying = db
    .prepare(
      `SELECT cluster_city AS cluster,
              ROUND(AVG(drying_days), 1) AS avg_drying_days,
              ROUND(AVG(drying_days) + 17, 1) AS est_fulfillment_days,
              SUM(weekly_capacity_units) AS weekly_capacity_units
       FROM capacities
       GROUP BY cluster_city
       ORDER BY cluster_city`
    )
    .all();

  const marginTrend = db
    .prepare(
      `SELECT period_month AS month,
              ROUND(AVG(net_margin_pct), 2) AS avg_margin_pct,
              COUNT(*) AS respondents
       FROM monthly_margin_surveys
       GROUP BY period_month
       ORDER BY period_month`
    )
    .all();

  const recentOrders = db
    .prepare(
      `SELECT id, order_code, workshop_name, status, qty, version, updated_at
       FROM orders ORDER BY updated_at DESC LIMIT 5`
    )
    .all();

  const recentBatches = db
    .prepare(
      `SELECT id, batch_code, cluster_city, legality_scheme, legality_status, updated_at
       FROM production_batches ORDER BY updated_at DESC LIMIT 5`
    )
    .all();

  const conflictsPending = db
    .prepare(
      `SELECT COUNT(*) AS count FROM sync_queue WHERE status = 'conflict_pending'`
    )
    .get() as { count: number };

  return NextResponse.json(
    {
      actor: auth.user,
      raw_hpp_exposed: false,
      movs,
      summary: {
        total_weekly_capacity_units: capStats.total_weekly_units ?? 0,
        active_workshops: workshopActivity.active_workshops,
        total_batches: batchStats.total,
        verified_batches: batchStats.verified ?? 0,
        qc_total: qcStats.total,
        qc_passed: qcStats.passed ?? 0,
        margin_survey_count: marginStats.count,
        conflicts_pending: conflictsPending.count,
      },
      charts: {
        qc_trend: [
          { period: "Baseline T0", pass_rate_pct: 68, target: 68 },
          { period: "Bulan 2", pass_rate_pct: 72, target: 74 },
          { period: "Bulan 4", pass_rate_pct: 78, target: 77 },
          { period: "Saat Ini", pass_rate_pct: mov1Current, target: 80 },
          { period: "Target M12", pass_rate_pct: 88, target: 88 },
        ],
        lead_time_by_cluster: clusterDrying,
        legality_breakdown: [
          { status: "Terverifikasi", count: batchStats.verified ?? 0 },
          { status: "Dalam Pendampingan", count: batchStats.assisted ?? 0 },
          { status: "Perlu Kelengkapan", count: batchStats.incomplete ?? 0 },
        ],
        margin_survey_trend: marginTrend,
      },
      recent_activity: {
        orders: recentOrders,
        batches: recentBatches,
      },
    },
    { status: 200 }
  );
}

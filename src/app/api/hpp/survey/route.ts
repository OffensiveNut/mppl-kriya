import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { computeSurveyDedupHash, requireRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import { marginSurveySchema } from "@/lib/validators";

const MIN_K_ANONYMITY = 2;

export async function GET(req: Request) {
  const db = getSeededDb();
  // Restrict margin aggregate survey reads to perajin, koperasi, and dinas (never buyers/exporters/suppliers)
  const auth = await requireRole(["perajin", "koperasi"], req, db);
  if (auth.error) return auth.error;

  const overall = db
    .prepare(
      `SELECT COUNT(*) AS count, AVG(net_margin_pct) AS avg_margin
       FROM monthly_margin_surveys`
    )
    .get() as { count: number; avg_margin: number | null };

  const rawByCluster = db
    .prepare(
      `SELECT cluster_city, COUNT(*) AS count, ROUND(AVG(net_margin_pct), 2) AS avg_margin_pct
       FROM monthly_margin_surveys
       GROUP BY cluster_city
       ORDER BY cluster_city ASC`
    )
    .all() as Array<{
    cluster_city: string;
    count: number;
    avg_margin_pct: number;
  }>;

  // Enforce k-anonymity (suppress cluster average when fewer than 2 respondents)
  const byCluster = rawByCluster.map((row) => ({
    cluster_city: row.cluster_city,
    count: row.count,
    avg_margin_pct: row.count >= MIN_K_ANONYMITY ? row.avg_margin_pct : null,
    suppressed: row.count < MIN_K_ANONYMITY,
  }));

  const byMonth = db
    .prepare(
      `SELECT period_month, COUNT(*) AS count, ROUND(AVG(net_margin_pct), 2) AS avg_margin_pct
       FROM monthly_margin_surveys
       GROUP BY period_month
       ORDER BY period_month ASC`
    )
    .all();

  const avg =
    overall.count > 0 && overall.avg_margin !== null
      ? Math.round(overall.avg_margin * 100) / 100
      : 12;

  return NextResponse.json({
    raw_hpp_exposed: false,
    k_anonymity_threshold: MIN_K_ANONYMITY,
    count: overall.count,
    average_margin_pct: avg,
    baseline_t0_pct: 12,
    target_m6_pct: 14,
    target_m12_pct: 16,
    by_cluster: byCluster,
    by_month: byMonth,
  });
}

export async function POST(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["perajin"], req, db);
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

  const parsed = marginSurveySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          "Survei margin sukarela hanya menerima period_month dan net_margin_pct tanpa rincian HPP mentah.",
        issues: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const workshopKey = auth.user.workshop_id ?? auth.user.id;
  const dedupHash = computeSurveyDedupHash(workshopKey, parsed.data.period_month);

  const duplicate = db
    .prepare(
      "SELECT id FROM monthly_margin_surveys WHERE workshop_period_hash = ?"
    )
    .get(dedupHash);

  if (duplicate) {
    return NextResponse.json(
      {
        error: `Survei margin untuk bulan ${parsed.data.period_month} sudah pernah dikirim oleh bengkel Anda.`,
      },
      { status: 409 }
    );
  }

  const now = new Date().toISOString();
  const id = `srv_${crypto.randomUUID().slice(0, 8)}`;
  // Force cluster_city to user's actual cluster so stats cannot be spoofed
  const clusterCity = (
    ["Jepara", "Yogyakarta", "Bali"].includes(auth.user.cluster_city)
      ? auth.user.cluster_city
      : "Jepara"
  ) as "Jepara" | "Yogyakarta" | "Bali";

  const anonToken = crypto
    .createHash("sha256")
    .update(crypto.randomBytes(16))
    .digest("hex");

  db.prepare(
    `INSERT INTO monthly_margin_surveys (
      id, period_month, cluster_city, net_margin_pct, anonymized_token, workshop_period_hash, submitted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    parsed.data.period_month,
    clusterCity,
    parsed.data.net_margin_pct,
    anonToken,
    dedupHash,
    now
  );

  // CRITICAL PRIVACY FIX: Log ZERO PII (no actorUserId, no email, no survey row id!)
  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: null,
    actorEmail: "anonim@survei-margin",
    actorRole: "perajin_anonim",
    actionType: "MARGIN_SURVEY_SUBMITTED",
    targetTable: "monthly_margin_surveys",
    targetId: parsed.data.period_month,
    outcome: "ALLOWED",
    detail: `Laporan survei margin sukarela anonim periode ${parsed.data.period_month} diterima untuk klaster ${clusterCity}.`,
    createdAt: now,
  });

  return NextResponse.json(
    {
      submission: {
        id,
        period_month: parsed.data.period_month,
        cluster_city: clusterCity,
        net_margin_pct: parsed.data.net_margin_pct,
        anonymized: true,
        submitted_at: now,
      },
    },
    { status: 201 }
  );
}

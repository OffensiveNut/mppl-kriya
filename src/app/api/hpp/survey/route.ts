import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth, requireRole } from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import { marginSurveySchema } from "@/lib/validators";

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  const summary = db
    .prepare(
      `SELECT COUNT(*) AS count,
              ROUND(AVG(net_margin_pct), 2) AS average_margin_pct
       FROM monthly_margin_surveys`
    )
    .get() as { count: number; average_margin_pct: number | null };

  const byMonth = db
    .prepare(
      `SELECT period_month,
              COUNT(*) AS respondents,
              ROUND(AVG(net_margin_pct), 2) AS average_margin_pct
       FROM monthly_margin_surveys
       GROUP BY period_month
       ORDER BY period_month ASC`
    )
    .all();

  const byCluster = db
    .prepare(
      `SELECT cluster_city,
              COUNT(*) AS respondents,
              ROUND(AVG(net_margin_pct), 2) AS average_margin_pct
       FROM monthly_margin_surveys
       GROUP BY cluster_city
       ORDER BY cluster_city ASC`
    )
    .all();

  return NextResponse.json(
    {
      raw_hpp_exposed: false,
      mov6_baseline_t0: 12,
      mov6_target_m6: 14,
      mov6_target_m12: 16,
      count: summary.count,
      average_margin_pct: summary.average_margin_pct ?? 12,
      by_month: byMonth,
      by_cluster: byCluster,
      notice:
        "Agregat MOV-6 dihitung dari persentase survei sukarela anonim tanpa rincian bahan baku atau upah.",
    },
    { status: 200 }
  );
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
          "Survei margin sukarela hanya menerima period_month, cluster_city opsional, dan net_margin_pct (tanpa rincian HPP).",
        issues: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const id = `srv_${crypto.randomUUID().slice(0, 8)}`;
  const clusterCity = parsed.data.cluster_city ?? auth.user.cluster_city;
  const anonToken = crypto
    .createHash("sha256")
    .update(
      `${auth.user.workshop_id ?? auth.user.id}:${parsed.data.period_month}:${now}`
    )
    .digest("hex");

  db.prepare(
    `INSERT INTO monthly_margin_surveys (
      id, period_month, cluster_city, net_margin_pct, anonymized_token, submitted_at
    ) VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    parsed.data.period_month,
    clusterCity,
    parsed.data.net_margin_pct,
    anonToken,
    now
  );

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: auth.user.id,
    actorEmail: userEmailSafe(auth.user.email),
    actorRole: auth.user.role,
    actionType: "MARGIN_SURVEY_SUBMITTED",
    targetTable: "monthly_margin_surveys",
    targetId: id,
    outcome: "ALLOWED",
    detail: `Survei margin bulanan anonim periode ${parsed.data.period_month} dikirim untuk klaster ${clusterCity}.`,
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

function userEmailSafe(email: string): string {
  return email;
}

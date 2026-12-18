import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { computeDashboardMovData } from "@/lib/dashboard-data";
import { getSeededDb } from "@/lib/seed";

function toCsv(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const esc = (v: string | number | null | undefined) => {
    const s = String(v ?? "");
    return s.includes(",") || s.includes('"') || s.includes("\n")
      ? `"${s.replaceAll('"', '""')}"`
      : s;
  };
  return [
    headers.join(","),
    ...rows.map((r) => r.map(esc).join(",")),
  ].join("\n") + "\n";
}

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(
    ["koperasi", "verifikator", "eksportir"],
    req,
    db
  );
  if (auth.error) return auth.error;

  const url = new URL(req.url);
  const type = url.searchParams.get("type") ?? "mov";
  const format = (url.searchParams.get("format") ?? "json").toLowerCase();

  if (type === "batches") {
    const rows = db
      .prepare(
        `SELECT batch_code, workshop_name, cluster_city, supplier_name, wood_or_material,
                volume_m3, legality_scheme, legality_status, stk04_qr_token, verified_by_org, updated_at
         FROM production_batches ORDER BY updated_at DESC`
      )
      .all() as Array<Record<string, string | number | null>>;

    if (format === "csv") {
      const headers = [
        "batch_code",
        "workshop_name",
        "cluster_city",
        "supplier_name",
        "wood_or_material",
        "volume_m3",
        "legality_scheme",
        "legality_status",
        "stk04_qr_token",
        "verified_by_org",
        "updated_at",
      ];
      const csv = toCsv(
        headers,
        rows.map((r) => headers.map((h) => r[h]))
      );
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="kriyaekspor-batches.csv"',
        },
      });
    }
    return NextResponse.json({ exported_at: new Date().toISOString(), batches: rows });
  }

  if (type === "shipments") {
    const rows = db
      .prepare(
        `SELECT container_code, cluster_origin, stuffing_loc, etd_date, vessel_name,
                capacity_cbm, used_cbm, status, updated_at
         FROM shipments ORDER BY etd_date ASC`
      )
      .all() as Array<Record<string, string | number | null>>;

    if (format === "csv") {
      const headers = [
        "container_code",
        "cluster_origin",
        "stuffing_loc",
        "etd_date",
        "vessel_name",
        "capacity_cbm",
        "used_cbm",
        "status",
        "updated_at",
      ];
      const csv = toCsv(
        headers,
        rows.map((r) => headers.map((h) => r[h]))
      );
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="kriyaekspor-shipments.csv"',
        },
      });
    }
    return NextResponse.json({ exported_at: new Date().toISOString(), shipments: rows });
  }

  // Default: MOV & cluster performance report (zero raw HPP!)
  const movData = computeDashboardMovData(db, auth.user);
  if (format === "csv") {
    const headers = [
      "code",
      "label",
      "unit",
      "baseline_t0",
      "target_m6",
      "target_m12",
      "current_value",
      "progress_to_m12_pct",
      "source_note",
    ];
    const csv = toCsv(
      headers,
      movData.movs.map((m) => [
        m.code,
        m.label,
        m.unit,
        m.baseline_t0,
        m.target_m6,
        m.target_m12,
        m.current_value,
        m.progress_to_m12_pct,
        m.source_note,
      ])
    );
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="kriyaekspor-mov-report.csv"',
      },
    });
  }

  return NextResponse.json({
    exported_at: new Date().toISOString(),
    ...movData,
  });
}

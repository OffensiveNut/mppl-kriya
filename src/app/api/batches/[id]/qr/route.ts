import { NextResponse } from "next/server";
import { requireAuth, signQrPayload } from "@/lib/auth";
import { buildBatchBundleCsv, generateBatchQr } from "@/lib/qr";
import { getSeededDb } from "@/lib/seed";
import { LEGAL_DISCLAIMER } from "@/lib/validators";

interface BatchQrRow {
  id: string;
  batch_code: string;
  workshop_id: string;
  workshop_name: string;
  cluster_city: string;
  supplier_name: string;
  wood_or_material: string;
  volume_m3: number;
  legality_scheme: string;
  legality_status: string;
  doc_photo_name: string;
  doc_media_id: string | null;
  stk04_qr_token: string | null;
  verified_by_org: string;
  verified_at: string | null;
  qr_signature: string;
  legal_disclaimer: string;
  created_by: string;
  updated_at: string;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const batch = db
    .prepare("SELECT * FROM production_batches WHERE id = ? OR batch_code = ?")
    .get(id, id) as BatchQrRow | undefined;

  if (!batch) {
    return NextResponse.json(
      { error: "Batch produksi tidak ditemukan." },
      { status: 404 }
    );
  }

  // Scope enforcement matching GET /api/batches
  const user = auth.user;
  if (
    user.role === "perajin" &&
    batch.workshop_id !== user.workshop_id &&
    batch.created_by !== user.id
  ) {
    return NextResponse.json(
      { error: "Anda tidak diizinkan mengakses QR batch bengkel lain." },
      { status: 403 }
    );
  }
  if (
    user.role === "pemasok" &&
    batch.created_by !== user.id &&
    batch.supplier_name !== user.workshop_name
  ) {
    return NextResponse.json(
      { error: "Anda tidak diizinkan mengakses QR batch pemasok lain." },
      { status: 403 }
    );
  }

  const reqUrl = new URL(req.url);
  const sig =
    batch.qr_signature ||
    signQrPayload({
      batchCode: batch.batch_code,
      stk04Token: batch.stk04_qr_token,
      legalityStatus: batch.legality_status,
    });
  const verifyPath = `/verify/${encodeURIComponent(batch.batch_code)}?sig=${encodeURIComponent(sig)}`;
  const verifyUrl = `${reqUrl.origin}${verifyPath}`;

  const qr = await generateBatchQr({
    batch_id: batch.id,
    batch_code: batch.batch_code,
    legality_scheme: batch.legality_scheme,
    legality_status: batch.legality_status,
    workshop_name: batch.workshop_name,
    cluster_city: batch.cluster_city,
    stk04_qr_token: batch.stk04_qr_token,
    verified_by_org: batch.verified_by_org,
    qr_signature: sig,
    verify_url: verifyUrl,
    disclaimer: batch.legal_disclaimer || LEGAL_DISCLAIMER,
  });

  const bundleCsv = buildBatchBundleCsv({
    batch_code: batch.batch_code,
    workshop_name: batch.workshop_name,
    cluster_city: batch.cluster_city,
    supplier_name: batch.supplier_name,
    wood_or_material: batch.wood_or_material,
    volume_m3: batch.volume_m3,
    legality_scheme: batch.legality_scheme,
    legality_status: batch.legality_status,
    stk04_qr_token: batch.stk04_qr_token,
    verified_by_org: batch.verified_by_org,
    verify_url: verifyUrl,
    legal_disclaimer: batch.legal_disclaimer || LEGAL_DISCLAIMER,
  });

  return NextResponse.json({
    batch_id: batch.id,
    batch_code: batch.batch_code,
    legality_scheme: batch.legality_scheme,
    legality_status: batch.legality_status,
    verified_by_org: batch.verified_by_org,
    verified_at: batch.verified_at,
    verify_url: verifyUrl,
    verify_path: verifyPath,
    qr_signature: sig,
    legal_disclaimer: batch.legal_disclaimer || LEGAL_DISCLAIMER,
    qr_png_data_url: qr.qr_png_data_url,
    qr_svg: qr.qr_svg,
    bundle_csv: bundleCsv,
    bundle: {
      batch_code: batch.batch_code,
      workshop_name: batch.workshop_name,
      cluster_city: batch.cluster_city,
      supplier_name: batch.supplier_name,
      wood_or_material: batch.wood_or_material,
      volume_m3: batch.volume_m3,
      legality_scheme: batch.legality_scheme,
      legality_status: batch.legality_status,
      doc_photo_name: batch.doc_photo_name,
      stk04_qr_token: batch.stk04_qr_token,
      verified_by_org: batch.verified_by_org,
      verified_at: batch.verified_at,
      qr_signature: sig,
      verify_url: verifyUrl,
      legal_disclaimer: batch.legal_disclaimer || LEGAL_DISCLAIMER,
      updated_at: batch.updated_at,
    },
  });
}

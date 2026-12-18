import { NextResponse } from "next/server";
import { verifyQrSignature } from "@/lib/auth";
import { getSeededDb } from "@/lib/seed";
import { LEGAL_DISCLAIMER } from "@/lib/validators";

interface PublicBatchRow {
  batch_code: string;
  workshop_name: string;
  cluster_city: string;
  supplier_name: string;
  wood_or_material: string;
  volume_m3: number;
  legality_scheme: string;
  legality_status: string;
  stk04_qr_token: string | null;
  verified_by_org: string;
  verified_at: string | null;
  qr_signature: string;
  legal_disclaimer: string;
  updated_at: string;
}

export async function GET(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  const db = getSeededDb();
  const { code } = await context.params;
  const decodedCode = decodeURIComponent(code).trim();
  const url = new URL(req.url);
  const sigParam = url.searchParams.get("sig");

  const batch = db
    .prepare(
      `SELECT batch_code, workshop_name, cluster_city, supplier_name,
              wood_or_material, volume_m3, legality_scheme, legality_status,
              stk04_qr_token, verified_by_org, verified_at, qr_signature,
              legal_disclaimer, updated_at
       FROM production_batches
       WHERE batch_code = ? OR id = ?`
    )
    .get(decodedCode, decodedCode) as PublicBatchRow | undefined;

  if (!batch) {
    return NextResponse.json(
      { error: "Kode batch tidak ditemukan di registri KriyaEkspor." },
      { status: 404 }
    );
  }

  const signatureToCheck = sigParam ?? batch.qr_signature;
  const signatureValid = verifyQrSignature({
    batchCode: batch.batch_code,
    stk04Token: batch.stk04_qr_token,
    legalityStatus: batch.legality_status,
    signature: signatureToCheck,
  });

  // Intentionally omit private workshop costs, phone numbers, and internal notes
  return NextResponse.json({
    verified_registry_record: {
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
      verified_at: batch.verified_at,
      updated_at: batch.updated_at,
    },
    signature_checked: Boolean(sigParam),
    signature_valid: signatureValid,
    legal_disclaimer: batch.legal_disclaimer || LEGAL_DISCLAIMER,
  });
}

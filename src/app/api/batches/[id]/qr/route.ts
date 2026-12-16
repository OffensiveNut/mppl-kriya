import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { generateBatchQr } from "@/lib/qr";
import { getSeededDb } from "@/lib/seed";
import { LEGAL_DISCLAIMER } from "@/lib/validators";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const batch = db
    .prepare("SELECT * FROM production_batches WHERE id = ?")
    .get(id) as
    | {
        id: string;
        batch_code: string;
        workshop_id: string;
        workshop_name: string;
        cluster_city: string;
        supplier_name: string;
        supplier_tier: string;
        wood_or_material: string;
        volume_m3: number;
        legality_scheme: string;
        legality_status: string;
        stk04_qr_token: string | null;
        legal_disclaimer: string;
      }
    | undefined;

  if (!batch) {
    return NextResponse.json(
      { error: "Batch produksi tidak ditemukan." },
      { status: 404 }
    );
  }

  const qr = await generateBatchQr({
    batch_id: batch.id,
    batch_code: batch.batch_code,
    legality_scheme: batch.legality_scheme,
    legality_status: batch.legality_status,
    workshop_name: batch.workshop_name,
    cluster_city: batch.cluster_city,
    stk04_qr_token: batch.stk04_qr_token,
    disclaimer: LEGAL_DISCLAIMER,
  });

  return NextResponse.json(
    {
      batch_id: batch.id,
      batch_code: batch.batch_code,
      legality_scheme: batch.legality_scheme,
      legality_status: batch.legality_status,
      legal_disclaimer: LEGAL_DISCLAIMER,
      qr_png_data_url: qr.qr_png_data_url,
      qr_svg: qr.qr_svg,
      bundle: {
        schema: "KriyaEkspor-STK04-Bundle/1.0",
        generated_at: new Date().toISOString(),
        batch,
        disclaimer: LEGAL_DISCLAIMER,
      },
    },
    { status: 200 }
  );
}

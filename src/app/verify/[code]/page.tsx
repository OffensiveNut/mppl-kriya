import Link from "next/link";
import { CheckCircle2, ShieldAlert, ShieldCheck, XCircle } from "lucide-react";
import { verifyQrSignature } from "@/lib/auth";
import { getSeededDb } from "@/lib/seed";
import { LEGAL_DISCLAIMER } from "@/lib/validators";
import { BrandMark } from "@/components/landing/brand-mark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";

export const dynamic = "force-dynamic";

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

export default async function PublicBatchVerifyPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ sig?: string }>;
}) {
  const { code } = await params;
  const { sig } = await searchParams;
  const decodedCode = decodeURIComponent(code).trim();

  const db = getSeededDb();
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

  const signatureValid = batch
    ? verifyQrSignature({
        batchCode: batch.batch_code,
        stk04Token: batch.stk04_qr_token,
        legalityStatus: batch.legality_status,
        signature: sig ?? batch.qr_signature,
      })
    : false;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-5">
          <BrandMark href="/" />
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <Link
              href="/login"
              className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
            >
              Masuk Portal
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-5 py-10">
        {!batch ? (
          <div className="rounded-2xl border border-danger-border bg-danger-bg p-6 text-center">
            <XCircle className="mx-auto h-10 w-10 text-danger-fg" aria-hidden="true" />
            <h1 className="mt-3 text-xl font-bold text-ink">
              Kode Bahan Tidak Ditemukan
            </h1>
            <p className="mt-2 text-sm text-ink-secondary">
              Kode <span className="font-semibold">{decodedCode}</span> tidak terdaftar pada registri asal bahan KriyaEkspor Indonesia.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div
              className={`rounded-2xl border p-6 ${
                signatureValid && batch.legality_status === "Terverifikasi"
                  ? "border-success-border bg-success-bg"
                  : signatureValid
                    ? "border-warning-border bg-warning-bg"
                    : "border-danger-border bg-danger-bg"
              }`}
            >
              <div className="flex items-start gap-3">
                {signatureValid && batch.legality_status === "Terverifikasi" ? (
                  <ShieldCheck className="mt-0.5 h-7 w-7 shrink-0 text-success-fg" aria-hidden="true" />
                ) : signatureValid ? (
                  <CheckCircle2 className="mt-0.5 h-7 w-7 shrink-0 text-warning-fg" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="mt-0.5 h-7 w-7 shrink-0 text-danger-fg" aria-hidden="true" />
                )}
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                    Verifikasi Publik Kode QR Asal Bahan
                  </p>
                  <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">
                    {batch.batch_code}
                  </h1>
                  <p className="mt-1 text-sm font-medium text-ink">
                    Status Legalitas: {batch.legality_status} · Tanda Tangan QR:{" "}
                    {signatureValid ? "SAH" : "TIDAK COCOK"}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-surface p-6 shadow-ledger">
              <h2 className="text-base font-semibold text-ink">
                Rincian Catatan Bahan Baku
              </h2>
              <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium text-ink-muted">Jenis Bahan</dt>
                  <dd className="mt-1 text-sm font-semibold text-ink">
                    {batch.wood_or_material}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-ink-muted">Volume</dt>
                  <dd className="mt-1 text-sm font-semibold tabular-nums text-ink">
                    {batch.volume_m3} m³
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-ink-muted">Skema Legalitas</dt>
                  <dd className="mt-1 text-sm font-semibold text-ink">
                    {batch.legality_scheme}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-ink-muted">Klaster &amp; Bengkel</dt>
                  <dd className="mt-1 text-sm font-semibold text-ink">
                    {batch.workshop_name} ({batch.cluster_city})
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-ink-muted">Pemasok Bahan</dt>
                  <dd className="mt-1 text-sm font-semibold text-ink">
                    {batch.supplier_name}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-ink-muted">
                    Pengesahan Lembaga (STK-04)
                  </dt>
                  <dd className="mt-1 text-sm font-semibold text-ink">
                    {batch.stk04_qr_token
                      ? `${batch.stk04_qr_token} (${batch.verified_by_org || "Lembaga Verifikasi"})`
                      : "Belum terbit nomor pengesahan lembaga"}
                  </dd>
                </div>
              </dl>

              <p className="mt-6 rounded-xl border border-border bg-canvas px-4 py-3 text-xs text-ink-secondary">
                <strong>Penafian Kewenangan Hukum:</strong>{" "}
                {batch.legal_disclaimer || LEGAL_DISCLAIMER} Sistem KriyaEkspor mencatat rantai pasok administratif dan bukan penerbit sertifikat legalitas resmi.
              </p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

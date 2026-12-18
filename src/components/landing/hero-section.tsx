import Link from "next/link";
import { ArrowRight, CheckCircle2, Lock, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";

const FEATURES = [
  {
    icon: Smartphone,
    title: "Catat dalam 1 Menit",
    desc: "Cukup isi paling banyak 5 kolom singkat untuk jadwal pengeringan kayu atau nota bahan. Tetap bisa dipakai meski sinyal bengkel hilang.",
  },
  {
    icon: Lock,
    title: "Biaya Bengkel Tetap Rahasia",
    desc: "Catatan modal, bahan, dan untung bersih hanya bisa dibuka pemilik bengkel sendiri. Koperasi dan pembeli tidak dapat melihatnya.",
  },
  {
    icon: CheckCircle2,
    title: "Siap Cek Mutu Ekspor",
    desc: "Pembeli melihat jadwal kayu kering 14-21 hari, bukti asal bahan berkode QR, dan hasil pemeriksaan mutu sebelum barang dikirim.",
  },
] as const;

const STEPS = [
  {
    step: "1",
    title: "Pemasok & Perajin Catat di Bengkel",
    desc: "Masukkan asal bahan dan jadwal pengeringan oven lewat HP dengan cepat.",
  },
  {
    step: "2",
    title: "Koperasi & Lembaga Periksa Berkas",
    desc: "Dokumen bahan disahkan lembaga verifikasi dan mutu diperiksa sebelum jadwal kirim disetujui.",
  },
  {
    step: "3",
    title: "Eksportir & Pembeli Pantau Pesanan",
    desc: "Status pesanan, bukti cek mutu, dan jadwal kontainer langsung terlihat jelas hingga pengiriman.",
  },
] as const;

export function HeroSection() {
  return (
    <>
      <section className="mx-auto max-w-4xl px-5 pb-16 pt-16 text-center sm:px-8 sm:pb-24 sm:pt-24">
        <p className="inline-flex items-center rounded-full border border-border bg-surface px-3.5 py-1 text-xs font-medium text-ink-secondary">
          Klaster Jepara · Yogyakarta · Bali
        </p>

        <h1 className="mt-6 text-4xl font-bold leading-[1.15] tracking-tight text-ink sm:text-5xl">
          Catat produksi bengkel, siap ekspor tanpa ribet.
        </h1>

        <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-ink-secondary sm:text-lg">
          Bantu perajin kayu dan rotan mencatat pengeringan kayu, bukti asal
          bahan, dan pesanan ekspor dari HP secara jelas, aman, dan tetap jalan
          saat sinyal bengkel lemah.
        </p>

        <div className="mt-8 flex justify-center">
          <Button asChild size="lg">
            <Link href="/login">
              Masuk ke Aplikasi
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>

        <dl className="mx-auto mt-14 grid max-w-2xl grid-cols-3 gap-6 border-t border-border pt-8 text-center">
          <div>
            <dt className="text-xs font-medium text-ink-muted">Bengkel Ekosistem</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-ink">
              1.200
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-ink-muted">Bengkel Tahap Awal</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-ink">
              300
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-ink-muted">Pengeringan Kayu</dt>
            <dd className="mt-1 whitespace-nowrap text-xl font-bold tabular-nums text-ink sm:text-2xl">
              14-21 hari
            </dd>
          </div>
        </dl>
      </section>

      <section
        id="keamanan"
        className="border-t border-border bg-surface py-16 sm:py-20"
      >
        <div className="mx-auto max-w-5xl px-5 sm:px-8">
          <div className="grid gap-6 md:grid-cols-3">
            {FEATURES.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-xl border border-border bg-canvas p-6"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent-soft text-accent-fg">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h2 className="mt-4 text-lg font-semibold text-ink">
                    {item.title}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
                    {item.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section id="cara-kerja" className="border-t border-border py-16 sm:py-20">
        <div className="mx-auto max-w-5xl px-5 sm:px-8">
          <h2 className="text-center text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Cara Kerja Sederhana
          </h2>
          <p className="mt-2 text-center text-sm text-ink-secondary sm:text-base">
            Setiap peran cukup mengisi dan melihat bagian pekerjaannya saja.
          </p>

          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {STEPS.map((item) => (
              <div
                key={item.step}
                className="rounded-xl border border-border bg-surface p-6 shadow-ledger"
              >
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-accent-bg text-sm font-bold text-white">
                  {item.step}
                </span>
                <h3 className="mt-4 text-base font-semibold text-ink">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}

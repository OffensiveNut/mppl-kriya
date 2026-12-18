"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  ClipboardCheck,
  Download,
  Flame,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Ship,
  Wallet,
} from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
} from "@/components/ui";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import { loadClusterLeadTimeChart } from "@/components/dashboard/lazy-loaders";
import { formatDateId } from "@/components/dashboard/types";
import type { DashboardMovPayload } from "@/lib/dashboard-data";
import {
  isOfflineApiResponse,
  loadCachedResource,
  saveCachedResource,
} from "@/lib/offline-cache";
import {
  reportNetworkOffline,
  reportNetworkOnline,
  subscribeSyncComplete,
} from "@/lib/offline-queue";

const ClusterLeadTimeChart = dynamic(loadClusterLeadTimeChart, {
  ssr: false,
  loading: () => <Skeleton className="h-[220px] w-full rounded-lg" />,
});

interface QuickTask {
  href: string;
  title: string;
  desc: string;
  icon: LucideIcon;
}

function getQuickTasksForRole(role?: string | null): QuickTask[] {
  switch (role) {
    case "pemasok":
      return [
        {
          href: "/dashboard/batch",
          title: "Catat Asal Bahan & Foto Nota",
          desc: "Masukkan nota kayu atau rotan maksimal 5 kolom, atau impor daftar CSV.",
          icon: QrCode,
        },
        {
          href: "/dashboard/kapasitas",
          title: "Lihat Kebutuhan Bengkel",
          desc: "Pantau jadwal pengeringan bengkel aktif untuk menawarkan pasokan bahan.",
          icon: Flame,
        },
      ];
    case "eksportir":
      return [
        {
          href: "/dashboard/katalog",
          title: "Buka Katalog Desain",
          desc: "Setujui NDA, tinjau gambar kerja, dan ajukan permintaan harga ke bengkel.",
          icon: BookOpen,
        },
        {
          href: "/dashboard/pesanan",
          title: "Pantau Pesanan & Cek Mutu",
          desc: "Cek status konfirmasi bengkel, revisi spesifikasi, dan hasil cek mutu.",
          icon: ClipboardCheck,
        },
        {
          href: "/dashboard/batch",
          title: "Periksa Asal Bahan & QR",
          desc: "Verifikasi legalitas kayu SVLK/V-Legal dan unduh paket dokumen ekspor.",
          icon: QrCode,
        },
        {
          href: "/dashboard/pengiriman",
          title: "Konsolidasi Pengiriman",
          desc: "Susun jadwal kontainer gabungan beserta tautan QR asal bahan.",
          icon: Ship,
        },
      ];
    case "desainer":
      return [
        {
          href: "/dashboard/katalog",
          title: "Kelola Katalog & Gambar Kerja",
          desc: "Unggah desain baru, pratinjau gambar, dan file CAD terkunci NDA.",
          icon: BookOpen,
        },
        {
          href: "/dashboard/pesanan",
          title: "Tinjau Pesanan & Revisi Spek",
          desc: "Ajukan atau pantau persetujuan revisi spesifikasi versi terbaru.",
          icon: ClipboardCheck,
        },
      ];
    case "verifikator":
      return [
        {
          href: "/dashboard/batch",
          title: "Antrean Verifikasi Legalitas (LVLK)",
          desc: "Periksa foto nota bahan, sahkan status Terverifikasi, dan tanda tangani kode QR.",
          icon: ShieldCheck,
        },
      ];
    case "perajin":
    default:
      return [
        {
          href: "/dashboard/kapasitas",
          title: "Catat Pengeringan Kayu",
          desc: "Isi stok mingguan dan jadwal kering 14-21 hari.",
          icon: Flame,
        },
        {
          href: "/dashboard/batch",
          title: "Catat Asal Bahan & QR",
          desc: "Simpan asal kayu atau rotan dengan foto nota terkompresi.",
          icon: QrCode,
        },
        {
          href: "/dashboard/pesanan",
          title: "Cek Pesanan & Mutu",
          desc: "Konfirmasi permintaan masuk, foto cek mutu, dan revisi spesifikasi.",
          icon: ClipboardCheck,
        },
        {
          href: "/dashboard/margin",
          title: "Hitung Modal & Untung",
          desc: "Catatan biaya pribadi bengkel, orang lain tidak bisa melihat.",
          icon: Wallet,
        },
      ];
  }
}

function getOrderStatusVariant(status: string) {
  if (status === "Selesai" || status === "Siap Kirim") return "sage" as const;
  if (status === "QC" || status === "RFQ") return "amber" as const;
  return "outline" as const;
}

function getOrderStatusLabel(status: string) {
  if (status === "RFQ") return "Permintaan Harga";
  if (status === "QC") return "Cek Mutu";
  return status;
}

export function DashboardHomeClient({
  initialData,
}: {
  initialData: DashboardMovPayload;
}) {
  const { user } = useDashboard();
  const [data, setData] = React.useState<DashboardMovPayload>(initialData);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [showTargets, setShowTargets] = React.useState(false);

  React.useEffect(() => {
    if (user?.id && initialData) {
      void saveCachedResource(user.id, "dashboard_mov", initialData);
    }
  }, [initialData, user?.id]);

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch("/api/dashboard/mov", {
        credentials: "include",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as DashboardMovPayload & {
        error?: string;
        offline?: boolean;
      };
      if (isOfflineApiResponse(res, json as unknown as Record<string, unknown>)) {
        reportNetworkOffline();
        const cached = await loadCachedResource<DashboardMovPayload>(
          user?.id,
          "dashboard_mov"
        );
        if (cached) {
          setData(cached.data);
        }
        return;
      }
      if (!res.ok) {
        setError(json.error ?? "Gagal memuat ringkasan beranda.");
        return;
      }
      reportNetworkOnline();
      setData(json);
      if (user?.id) {
        void saveCachedResource(user.id, "dashboard_mov", json);
      }
    } catch {
      reportNetworkOffline();
      const cached = await loadCachedResource<DashboardMovPayload>(
        user?.id,
        "dashboard_mov"
      );
      if (cached) {
        setData(cached.data);
      } else {
        setError("Koneksi terputus. Menampilkan data terakhir yang tersimpan.");
      }
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  React.useEffect(() => {
    return subscribeSyncComplete((res) => {
      if (res.appliedCount > 0) {
        void loadData();
      }
    });
  }, [loadData]);

  const isExecutive = user?.role === "koperasi";
  const isPemasok = user?.role === "pemasok";
  const isVerifikator = user?.role === "verifikator";
  const tasks = getQuickTasksForRole(user?.role);

  const qcPassPct = React.useMemo(() => {
    if (data.summary.qc_total === 0) return 0;
    return Math.round((data.summary.qc_passed / data.summary.qc_total) * 100);
  }, [data]);

  const avgFulfillment = React.useMemo(() => {
    const mov2 = data.movs.find((m) => m.code === "MOV-2");
    return mov2 ? mov2.current_value : 0;
  }, [data]);

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Halo, {user?.name ?? "Pengguna"}
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            {user?.workshopName ?? "KriyaEkspor Indonesia"}
            {user?.clusterCity ? ` · ${user.clusterCity}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isExecutive ? (
            <>
              <Button asChild variant="outline" size="sm">
                <a href="/api/reports/export?type=mov&format=csv" download>
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ekspor CSV</span>
                </a>
              </Button>
              <Button asChild variant="outline" size="sm">
                <a href="/api/reports/export?type=mov&format=json" download>
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ekspor JSON</span>
                </a>
              </Button>
            </>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void loadData()}
            disabled={loading}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Segarkan</span>
          </Button>
        </div>
      </div>

      {error ? (
        <Alert variant="warning">
          <AlertTitle>Perhatian</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {isExecutive ? (
        /* KOPERASI: Ringkasan Klaster, Capaian Ekosistem & Ekspor Laporan Dinas */
        <>
          <section
            aria-label="Ringkasan klaster"
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <Card>
              <CardContent className="p-5">
                <p className="text-xs font-medium text-ink-muted">
                  Lolos Cek Mutu Pertama
                </p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-ink">
                  {qcPassPct}%
                </p>
                <p className="mt-1 text-xs text-ink-muted">
                  {data.summary.qc_passed} dari {data.summary.qc_total} cek pertama
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <p className="text-xs font-medium text-ink-muted">
                  Rata-rata Waktu Kirim
                </p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-ink">
                  {avgFulfillment} hari
                </p>
                <p className="mt-1 text-xs text-ink-muted">
                  Dari pesanan terkonfirmasi aktual
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <p className="text-xs font-medium text-ink-muted">
                  Bahan Terverifikasi LVLK
                </p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-success-fg">
                  {data.summary.verified_batches}/{data.summary.total_batches}
                </p>
                <p className="mt-1 text-xs text-ink-muted">
                  {data.summary.assisted_batches} dalam pendampingan
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <p className="text-xs font-medium text-ink-muted">
                  {user?.role === "koperasi"
                    ? "Konflik Data Menunggu"
                    : "Bengkel Aktif Pilot"}
                </p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-warning-fg">
                  {user?.role === "koperasi"
                    ? data.summary.conflicts_pending
                    : `${data.summary.active_workshops}/${data.summary.total_workshops}`}
                </p>
                <p className="mt-1 text-xs text-ink-muted">
                  {user?.role === "koperasi"
                    ? "Perlu dipilih pengurus koperasi"
                    : `${data.summary.total_shipments} kontainer konsolidasi`}
                </p>
              </CardContent>
            </Card>
          </section>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Waktu Pemenuhan Pesanan per Klaster
              </CardTitle>
              <CardDescription>
                Rata-rata hari aktual pesanan terkonfirmasi pada klaster Jepara, Yogyakarta, dan Bali.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ClusterLeadTimeChart data={data.charts.lead_time_by_cluster} />
            </CardContent>
          </Card>

          <section>
            <button
              type="button"
              onClick={() => setShowTargets((v) => !v)}
              aria-expanded={showTargets}
              className="flex w-full items-center justify-between rounded-xl border border-border bg-surface px-5 py-3.5 text-left text-sm font-semibold text-ink transition-colors hover:bg-subtle cursor-pointer"
            >
              <span>Lihat rincian 6 indikator capaian ekosistem (MOV-1 s.d. MOV-6)</span>
              <ChevronDown
                className={`h-4 w-4 text-ink-muted transition-transform ${showTargets ? "rotate-180" : ""}`}
                aria-hidden="true"
              />
            </button>
            {showTargets ? (
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.movs.map((m) => (
                  <Card key={m.code}>
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant="outline">{m.code}</Badge>
                        <span className="text-xs font-medium text-ink-muted">
                          Progres {m.progress_to_m12_pct}%
                        </span>
                      </div>
                      <p className="mt-2 text-xs font-medium text-ink-muted">
                        {m.label}
                      </p>
                      <p className="mt-1 text-xl font-bold tabular-nums text-ink">
                        {m.current_value}
                        {m.unit === "%" ? "%" : ` ${m.unit}`}
                      </p>
                      <p className="mt-1 text-xs tabular-nums text-ink-muted">
                        Awal {m.baseline_t0} · Target 6 bln {m.target_m6} · Target 12 bln{" "}
                        {m.target_m12}
                        {m.unit === "%" ? "%" : ` ${m.unit}`}
                      </p>
                      <p className="mt-1.5 text-[11px] text-ink-secondary">
                        {m.source_note}
                      </p>
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : null}
          </section>
        </>
      ) : (
        /* PERAJIN, PEMASOK, EKSPORTIR, PEMBELI, DESAINER, VERIFIKATOR: Fokus Tugas Harian */
        <>
          <section aria-label="Tugas utama hari ini">
            <h3 className="text-sm font-semibold text-ink-muted">
              Mau kerja apa hari ini?
            </h3>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {tasks.map((task) => {
                const Icon = task.icon;
                return (
                  <Link
                    key={task.href}
                    href={task.href}
                    className="group flex items-start gap-4 rounded-2xl border border-border bg-surface p-5 shadow-ledger transition-colors hover:border-accent-border hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-fg">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-base font-semibold text-ink group-hover:text-accent-fg">
                        {task.title}
                      </p>
                      <p className="mt-1 text-sm text-ink-secondary">
                        {task.desc}
                      </p>
                    </div>
                    <ArrowRight
                      className="mt-1 h-4 w-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent-fg"
                      aria-hidden="true"
                    />
                  </Link>
                );
              })}
            </div>
          </section>

          <section
            aria-label="Ringkasan singkat"
            className="grid gap-4 sm:grid-cols-3"
          >
            {isVerifikator ? (
              <>
                <Card>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-ink-muted">
                      Menunggu Verifikasi
                    </p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-warning-fg">
                      {data.summary.assisted_batches + data.summary.incomplete_batches} catatan
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-ink-muted">
                      Sudah Terverifikasi
                    </p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-success-fg">
                      {data.summary.verified_batches} catatan
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-ink-muted">
                      Total Catatan Bahan
                    </p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-ink">
                      {data.summary.total_batches} catatan
                    </p>
                  </CardContent>
                </Card>
              </>
            ) : isPemasok ? (
              <>
                <Card>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-ink-muted">
                      Catatan Bahan Anda
                    </p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-ink">
                      {data.summary.total_batches} catatan
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-ink-muted">
                      Dalam Pendampingan
                    </p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-warning-fg">
                      {data.summary.assisted_batches} catatan
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-ink-muted">
                      Kapasitas Bengkel Klaster
                    </p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-success-fg">
                      {data.summary.total_weekly_capacity_units} unit/minggu
                    </p>
                  </CardContent>
                </Card>
              </>
            ) : (
              <>
                <Card>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-ink-muted">
                      {user?.role === "perajin"
                        ? "Kapasitas Bengkel Anda"
                        : "Kapasitas Ekosistem"}
                    </p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-ink">
                      {data.summary.total_weekly_capacity_units} unit
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-ink-muted">
                      Pesanan Anda
                    </p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-ink">
                      {data.summary.total_orders} pesanan
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-5">
                    <p className="text-xs font-medium text-ink-muted">
                      Bahan Tercatat
                    </p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-success-fg">
                      {data.summary.total_batches} catatan
                    </p>
                  </CardContent>
                </Card>
              </>
            )}
          </section>
        </>
      )}

      {/* Role-scoped recent activity: Orders for roles with order access; Batches for Pemasok/Verifikator */}
      {!isPemasok && !isVerifikator && data.recent_activity.orders.length > 0 ? (
        <section aria-label="Pesanan terbaru">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-ink-muted">
              Pesanan Terbaru
            </h3>
            <Link
              href="/dashboard/pesanan"
              className="text-xs font-semibold text-accent-fg hover:underline"
            >
              Lihat semua
            </Link>
          </div>
          <Card className="mt-3">
            <CardContent className="divide-y divide-border p-0">
              {data.recent_activity.orders.slice(0, 4).map((ord) => (
                <Link
                  key={ord.id}
                  href="/dashboard/pesanan"
                  className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 transition-colors hover:bg-subtle"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">
                      {ord.order_code} · {ord.workshop_name}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {ord.qty} unit · Diperbarui {formatDateId(ord.updated_at)}
                    </p>
                  </div>
                  <Badge variant={getOrderStatusVariant(ord.status)}>
                    {getOrderStatusLabel(ord.status)}
                  </Badge>
                </Link>
              ))}
            </CardContent>
          </Card>
        </section>
      ) : null}

      {(isPemasok || isVerifikator) && data.recent_activity.batches.length > 0 ? (
        <section aria-label="Catatan asal bahan terbaru">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-ink-muted">
              {isVerifikator ? "Antrean Verifikasi Terbaru" : "Catatan Bahan Anda"}
            </h3>
            <Link
              href="/dashboard/batch"
              className="text-xs font-semibold text-accent-fg hover:underline"
            >
              Lihat semua
            </Link>
          </div>
          <Card className="mt-3">
            <CardContent className="divide-y divide-border p-0">
              {data.recent_activity.batches.slice(0, 5).map((b) => (
                <Link
                  key={b.id}
                  href="/dashboard/batch"
                  className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 transition-colors hover:bg-subtle"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">
                      {b.batch_code} · {b.wood_or_material}
                    </p>
                    <p className="text-xs text-ink-muted">
                      Diperbarui {formatDateId(b.updated_at)}
                    </p>
                  </div>
                  <Badge
                    variant={
                      b.legality_status === "Terverifikasi"
                        ? "sage"
                        : b.legality_status === "Dalam Pendampingan"
                          ? "amber"
                          : "crimson"
                    }
                  >
                    {b.legality_status}
                  </Badge>
                </Link>
              ))}
            </CardContent>
          </Card>
        </section>
      ) : null}
    </div>
  );
}

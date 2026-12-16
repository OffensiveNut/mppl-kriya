"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  ClipboardCheck,
  Flame,
  QrCode,
  RefreshCw,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Skeleton,
} from "@/components/ui";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import { formatDateId } from "@/components/dashboard/types";

interface TargetMetric {
  code: string;
  label: string;
  unit: "%" | "hari";
  baseline_t0: number;
  target_m6: number;
  target_m12: number;
  current_value: number;
}

interface DashboardPayload {
  movs: TargetMetric[];
  summary: {
    total_weekly_capacity_units: number;
    active_workshops: number;
    total_batches: number;
    verified_batches: number;
    qc_total: number;
    qc_passed: number;
    margin_survey_count: number;
    conflicts_pending: number;
  };
  charts: {
    lead_time_by_cluster: Array<{
      cluster: string;
      avg_drying_days: number;
      est_fulfillment_days: number;
      weekly_capacity_units: number;
    }>;
  };
  recent_activity: {
    orders: Array<{
      id: string;
      order_code: string;
      workshop_name: string;
      status: string;
      qty: number;
      updated_at: string;
    }>;
  };
}

function getActionsForRole(role?: string) {
  switch (role) {
    case "pemasok":
      return [
        {
          href: "/dashboard/batch",
          title: "Catat Asal Bahan",
          desc: "Isi 5 kolom singkat kayu atau rotan dan cetak QR",
          icon: QrCode,
        },
        {
          href: "/dashboard/kapasitas",
          title: "Jadwal Kayu Bengkel",
          desc: "Lihat kesiapan pengeringan 14 sampai 21 hari",
          icon: Flame,
        },
      ];
    case "eksportir":
      return [
        {
          href: "/dashboard/katalog",
          title: "Buka Katalog Desain",
          desc: "Lihat model siap ekspor dan buat pesanan baru",
          icon: BookOpen,
        },
        {
          href: "/dashboard/pesanan",
          title: "Cek Pesanan & Mutu",
          desc: "Pantau status produksi hingga siap kirim",
          icon: ClipboardCheck,
        },
        {
          href: "/dashboard/kapasitas",
          title: "Cek Jadwal Kayu",
          desc: "Lihat ketersediaan pengeringan tiap klaster",
          icon: Flame,
        },
      ];
    case "pembeli":
      return [
        {
          href: "/dashboard/katalog",
          title: "Lihat Katalog Desain",
          desc: "Pilih model kayu atau rotan sesuai kebutuhan",
          icon: BookOpen,
        },
        {
          href: "/dashboard/pesanan",
          title: "Pantau Pesanan",
          desc: "Cek status pengerjaan dan hasil pemeriksaan mutu",
          icon: ClipboardCheck,
        },
      ];
    case "koperasi":
      return [
        {
          href: "/dashboard/batch",
          title: "Periksa Asal Bahan",
          desc: "Bantu kelengkapan dokumen nota rakyat dan legalitas",
          icon: QrCode,
        },
        {
          href: "/dashboard/pesanan",
          title: "Pantau Pesanan & Mutu",
          desc: "Cek status pengiriman dan hasil pemeriksaan QC",
          icon: ClipboardCheck,
        },
        {
          href: "/dashboard/sinkronisasi",
          title: "Tinjau Data Offline",
          desc: "Selesaikan catatan lapangan yang perlu dicocokkan",
          icon: RefreshCw,
        },
      ];
    case "perajin":
    default:
      return [
        {
          href: "/dashboard/kapasitas",
          title: "Catat Pengeringan Kayu",
          desc: "Isi stok mingguan dan jadwal kering 14-21 hari",
          icon: Flame,
        },
        {
          href: "/dashboard/batch",
          title: "Catat Asal Bahan & QR",
          desc: "Simpan asal kayu atau rotan cukup dengan 5 kolom",
          icon: QrCode,
        },
        {
          href: "/dashboard/pesanan",
          title: "Cek Pesanan & Mutu",
          desc: "Lihat pesanan masuk dan isi cek mutu sebelum kirim",
          icon: ClipboardCheck,
        },
        {
          href: "/dashboard/margin",
          title: "Hitung Modal & Untung",
          desc: "Catatan biaya pribadi bengkel, orang lain tidak bisa melihat",
          icon: Wallet,
        },
      ];
  }
}

function getOrderBadgeVariant(status: string) {
  switch (status) {
    case "Selesai":
    case "Siap Kirim":
      return "sage" as const;
    case "QC":
      return "amber" as const;
    default:
      return "neutral" as const;
  }
}

export default function DashboardHomePage() {
  const { user } = useDashboard();
  const [data, setData] = React.useState<DashboardPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/dashboard/mov", {
        cache: "no-store",
        credentials: "include",
      });
      if (!res.ok) {
        throw new Error("Belum dapat memuat ringkasan hari ini.");
      }
      const json = (await res.json()) as DashboardPayload;
      setData(json);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memuat data ringkasan."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const actions = getActionsForRole(user?.role);
  const isKoperasi = user?.role === "koperasi";

  const firstPassPct = React.useMemo(() => {
    if (!data || data.summary.qc_total === 0) return 0;
    return Math.round((data.summary.qc_passed / data.summary.qc_total) * 100);
  }, [data]);

  const avgDeliveryDays = React.useMemo(() => {
    const rows = data?.charts.lead_time_by_cluster ?? [];
    if (rows.length === 0) return 0;
    const sum = rows.reduce((acc, r) => acc + r.est_fulfillment_days, 0);
    return Number((sum / rows.length).toFixed(1));
  }, [data]);

  return (
    <div className="space-y-8">
      <section className="space-y-1">
        <h2 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          Halo, {user?.name ?? "Selamat datang"}
        </h2>
        <p className="text-sm text-ink-secondary sm:text-base">
          {user?.workshopName
            ? `${user.workshopName}${user.clusterCity ? ` · ${user.clusterCity}` : ""}`
            : user?.clusterCity || "Pilih menu di bawah untuk mulai mencatat."}
        </p>
      </section>

      {error ? (
        <Alert variant="warning">
          <AlertTitle>Koneksi sedang terganggu</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            <Button variant="outline" size="sm" onClick={() => void loadData()}>
              Coba Lagi
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      <section aria-labelledby="heading-actions" className="space-y-4">
        <h3 id="heading-actions" className="text-base font-semibold text-ink">
          Mau kerja apa hari ini?
        </h3>
        <div className="grid gap-4 sm:grid-cols-2">
          {actions.map((action) => {
            const Icon = action.icon;
            return (
              <Link
                key={action.href}
                href={action.href}
                className="group flex items-center justify-between gap-4 rounded-xl border border-border bg-surface p-5 shadow-ledger transition-colors hover:border-accent-border hover:bg-accent-soft/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg"
              >
                <div className="flex min-w-0 items-start gap-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-fg">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-base font-semibold text-ink">
                      {action.title}
                    </p>
                    <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
                      {action.desc}
                    </p>
                  </div>
                </div>
                <ArrowRight
                  className="h-5 w-5 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent-fg"
                  aria-hidden="true"
                />
              </Link>
            );
          })}
        </div>
      </section>

      {loading && !data ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
        </div>
      ) : data ? (
        isKoperasi ? (
          <section aria-labelledby="heading-cluster" className="space-y-6">
            <h3 id="heading-cluster" className="text-base font-semibold text-ink">
              Ringkasan Klaster
            </h3>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardContent className="p-5">
                  <p className="text-xs font-medium text-ink-muted">
                    Lolos Cek Mutu
                  </p>
                  <p className="mt-2 text-2xl font-bold tabular-nums text-ink">
                    {firstPassPct}%
                  </p>
                  <p className="mt-1 text-xs text-ink-muted">
                    {data.summary.qc_passed} dari {data.summary.qc_total} pemeriksaan
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-5">
                  <p className="text-xs font-medium text-ink-muted">
                    Rata-rata Kirim
                  </p>
                  <p className="mt-2 text-2xl font-bold tabular-nums text-ink">
                    {avgDeliveryDays} hari
                  </p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Dari jadwal kayu hingga siap kirim
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-5">
                  <p className="text-xs font-medium text-ink-muted">
                    Bahan Terverifikasi
                  </p>
                  <p className="mt-2 text-2xl font-bold tabular-nums text-success-fg">
                    {data.summary.verified_batches} / {data.summary.total_batches}
                  </p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Catatan asal bahan tercatat
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-5">
                  <p className="text-xs font-medium text-ink-muted">
                    Konflik Data Offline
                  </p>
                  <p className="mt-2 text-2xl font-bold tabular-nums text-warning-fg">
                    {data.summary.conflicts_pending}
                  </p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Perlu pemeriksaan pengurus
                  </p>
                </CardContent>
              </Card>
            </div>

            {data.charts.lead_time_by_cluster.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    Perkiraan Lama Pengerjaan per Daerah
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="h-[220px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={data.charts.lead_time_by_cluster}
                        margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis
                          dataKey="cluster"
                          tick={{ fill: "var(--ink-muted)", fontSize: 12 }}
                        />
                        <YAxis
                          unit=" hr"
                          tick={{ fill: "var(--ink-muted)", fontSize: 12 }}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "var(--surface)",
                            borderColor: "var(--border)",
                            color: "var(--ink)",
                            borderRadius: "10px",
                            fontSize: "12px",
                          }}
                        />
                        <Bar
                          dataKey="est_fulfillment_days"
                          name="Perkiraan selesai (hari)"
                          fill="var(--accent-fg)"
                          radius={[6, 6, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>
            ) : null}

            <details className="rounded-xl border border-border bg-surface p-5 shadow-ledger">
              <summary className="cursor-pointer text-sm font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg">
                Lihat Perbandingan Target Tahunan
              </summary>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.movs.map((item) => (
                  <div
                    key={item.code}
                    className="rounded-lg border border-border bg-canvas p-3.5"
                  >
                    <p className="text-xs font-medium text-ink-secondary">
                      {item.label}
                    </p>
                    <p className="mt-1.5 text-xl font-bold tabular-nums text-ink">
                      {item.current_value}
                      {item.unit === "%" ? "%" : " hari"}
                    </p>
                    <p className="mt-1 text-xs tabular-nums text-ink-muted">
                      Awal {item.baseline_t0} · Target 1 tahun {item.target_m12}
                      {item.unit === "%" ? "%" : " hr"}
                    </p>
                  </div>
                ))}
              </div>
            </details>
          </section>
        ) : (
          <section aria-labelledby="heading-summary" className="grid gap-4 sm:grid-cols-3">
            <h3 id="heading-summary" className="sr-only">
              Ringkasan Singkat
            </h3>
            <Card>
              <CardContent className="p-5">
                <p className="text-xs font-medium text-ink-muted">
                  Kapasitas Mingguan
                </p>
                <p className="mt-1.5 text-2xl font-bold tabular-nums text-ink">
                  {data.summary.total_weekly_capacity_units} unit
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <p className="text-xs font-medium text-ink-muted">
                  Pesanan Terbaru
                </p>
                <p className="mt-1.5 text-2xl font-bold tabular-nums text-ink">
                  {data.recent_activity.orders.length} pesanan
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5">
                <p className="text-xs font-medium text-ink-muted">
                  Bahan Tercatat
                </p>
                <p className="mt-1.5 text-2xl font-bold tabular-nums text-success-fg">
                  {data.summary.total_batches} batch
                </p>
              </CardContent>
            </Card>
          </section>
        )
      ) : null}

      {data && data.recent_activity.orders.length > 0 ? (
        <section aria-labelledby="heading-orders" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 id="heading-orders" className="text-base font-semibold text-ink">
              Pesanan Terbaru
            </h3>
            <Link
              href="/dashboard/pesanan"
              className="text-sm font-semibold text-accent-fg hover:underline"
            >
              Lihat semua
            </Link>
          </div>
          <div className="divide-y divide-border rounded-xl border border-border bg-surface shadow-ledger">
            {data.recent_activity.orders.slice(0, 4).map((order) => (
              <Link
                key={order.id}
                href="/dashboard/pesanan"
                className="flex items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-subtle/60"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">
                    {order.order_code} · {order.workshop_name}
                  </p>
                  <p className="mt-0.5 text-xs tabular-nums text-ink-muted">
                    {order.qty} unit · Diperbarui {formatDateId(order.updated_at)}
                  </p>
                </div>
                <Badge variant={getOrderBadgeVariant(order.status)}>
                  {order.status}
                </Badge>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

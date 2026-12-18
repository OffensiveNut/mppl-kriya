"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import {
  Calculator,
  CheckCircle2,
  Download,
  Edit2,
  Lock,
  Send,
  ShieldCheck,
  Trash2,
  WifiOff,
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast,
} from "@/components/ui";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import { loadMarginTrendChart } from "@/components/dashboard/lazy-loaders";
import { formatDateTimeId, formatIdr } from "@/components/dashboard/types";
import type { MarginTrendRow } from "@/components/dashboard/MarginTrendChart";
import {
  isOfflineApiResponse,
  loadCachedResource,
  saveCachedResource,
} from "@/lib/offline-cache";
import {
  enqueueMutation,
  reportNetworkOffline,
  reportNetworkOnline,
  subscribeSyncComplete,
} from "@/lib/offline-queue";

const MarginTrendChart = dynamic(loadMarginTrendChart, {
  ssr: false,
  loading: () => <Skeleton className="h-[240px] w-full rounded-lg" />,
});

interface HppRecord {
  id: string;
  order_id: string | null;
  product_name: string;
  material_cost_idr: number;
  labor_cost_idr: number;
  overhead_cost_idr: number;
  rework_cost_idr: number;
  selling_price_idr: number;
  total_hpp_idr: number;
  net_margin_idr: number;
  net_margin_pct: number;
  created_at: string;
  is_offline_pending?: boolean;
}

interface WorkshopOrderOption {
  id: string;
  order_code: string;
  qty: number;
  status: string;
}

interface AuditLogEntry {
  id: string;
  actor_email: string;
  actor_role: string;
  action_type: string;
  outcome: "ALLOWED" | "DENIED";
  detail: string;
  created_at: string;
}

interface SurveyAggregate {
  count: number;
  average_margin_pct: number;
  k_anonymity_threshold: number;
  by_cluster: Array<{
    cluster_city: string;
    count: number;
    avg_margin_pct: number | null;
    suppressed: boolean;
  }>;
  by_month: MarginTrendRow[];
}

const MONTHS_ID = [
  { value: "01", label: "Januari" },
  { value: "02", label: "Februari" },
  { value: "03", label: "Maret" },
  { value: "04", label: "April" },
  { value: "05", label: "Mei" },
  { value: "06", label: "Juni" },
  { value: "07", label: "Juli" },
  { value: "08", label: "Agustus" },
  { value: "09", label: "September" },
  { value: "10", label: "Oktober" },
  { value: "11", label: "November" },
  { value: "12", label: "Desember" },
];

export default function MarginPage() {
  const { user, queue } = useDashboard();
  const { toast } = useToast();

  const [records, setRecords] = React.useState<HppRecord[]>([]);
  const [orders, setOrders] = React.useState<WorkshopOrderOption[]>([]);
  const [auditLogs, setAuditLogs] = React.useState<AuditLogEntry[]>([]);
  const [chainValid, setChainValid] = React.useState<{
    valid: boolean;
    total: number;
  } | null>(null);
  const [survey, setSurvey] = React.useState<SurveyAggregate | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [offlineCached, setOfflineCached] = React.useState(false);

  // HPP form
  const [productName, setProductName] = React.useState("Kursi Jati Minimalis");
  const [linkedOrderId, setLinkedOrderId] = React.useState("none");
  const [materialCost, setMaterialCost] = React.useState("1200000");
  const [laborCost, setLaborCost] = React.useState("600000");
  const [overheadCost, setOverheadCost] = React.useState("250000");
  const [reworkCost, setReworkCost] = React.useState("50000");
  const [sellingPrice, setSellingPrice] = React.useState("2500000");
  const [savingHpp, setSavingHpp] = React.useState(false);

  // Edit HPP dialog
  const [editRow, setEditRow] = React.useState<HppRecord | null>(null);
  const [editName, setEditName] = React.useState("");
  const [editMaterial, setEditMaterial] = React.useState("0");
  const [editLabor, setEditLabor] = React.useState("0");
  const [editOverhead, setEditOverhead] = React.useState("0");
  const [editRework, setEditRework] = React.useState("0");
  const [editSelling, setEditSelling] = React.useState("1");

  // Voluntary anonymous margin survey (Month + Year dropdowns!)
  const [surveyMonth, setSurveyMonth] = React.useState("06");
  const [surveyYear, setSurveyYear] = React.useState("2027");
  const [surveyMargin, setSurveyMargin] = React.useState("15.5");
  const [sendingSurvey, setSendingSurvey] = React.useState(false);

  const isPerajin = user?.role === "perajin";
  const isExecutive = user?.role === "koperasi";

  const previewModal =
    (Number(materialCost) || 0) +
    (Number(laborCost) || 0) +
    (Number(overheadCost) || 0) +
    (Number(reworkCost) || 0);
  const previewJual = Number(sellingPrice) || 0;
  const previewUntungIdr = previewJual - previewModal;
  const previewUntungPct =
    previewJual > 0
      ? Math.round((previewUntungIdr / previewJual) * 10000) / 100
      : 0;
  const isPreviewLoss = previewUntungIdr < 0;

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true);
      setOfflineCached(false);
      const tasks: Promise<void>[] = [];

      if (isPerajin) {
        tasks.push(
          fetch("/api/hpp", { credentials: "include", cache: "no-store" })
            .then(async (res) => {
              const json = (await res.json().catch(() => ({}))) as {
                records?: HppRecord[];
                orders?: WorkshopOrderOption[];
                offline?: boolean;
              };
              if (isOfflineApiResponse(res, json as Record<string, unknown>)) {
                reportNetworkOffline();
                const cached = await loadCachedResource<HppRecord[]>(
                  user?.id,
                  "hpp"
                );
                if (cached) {
                  setRecords(cached.data);
                  setOfflineCached(true);
                }
                return;
              }
              if (!res.ok) return;
              reportNetworkOnline();
              const list = json.records ?? [];
              setRecords(list);
              setOrders(json.orders ?? []);
              if (user?.id) {
                void saveCachedResource(user.id, "hpp", list);
              }
            })
            .catch(async () => {
              reportNetworkOffline();
              const cached = await loadCachedResource<HppRecord[]>(
                user?.id,
                "hpp"
              );
              if (cached) {
                setRecords(cached.data);
                setOfflineCached(true);
              }
            })
        );
      }

      if (isPerajin || isExecutive) {
        tasks.push(
          fetch("/api/audit-logs?limit=25", {
            credentials: "include",
            cache: "no-store",
          })
            .then(async (res) => {
              const json = (await res.json().catch(() => ({}))) as {
                logs?: AuditLogEntry[];
                chain_integrity?: { valid: boolean; total: number };
                offline?: boolean;
              };
              if (isOfflineApiResponse(res, json as Record<string, unknown>)) {
                const cached = await loadCachedResource<{
                  logs?: AuditLogEntry[];
                  chain_integrity?: { valid: boolean; total: number };
                }>(user?.id, "audit_logs");
                if (cached?.data) {
                  setAuditLogs(cached.data.logs ?? []);
                  if (cached.data.chain_integrity) {
                    setChainValid(cached.data.chain_integrity);
                  }
                }
                return;
              }
              if (!res.ok) return;
              setAuditLogs(json.logs ?? []);
              if (json.chain_integrity) {
                setChainValid({
                  valid: json.chain_integrity.valid,
                  total: json.chain_integrity.total,
                });
              }
              if (user?.id) {
                void saveCachedResource(user.id, "audit_logs", json);
              }
            })
            .catch(async () => {
              const cached = await loadCachedResource<{
                logs?: AuditLogEntry[];
                chain_integrity?: { valid: boolean; total: number };
              }>(user?.id, "audit_logs");
              if (cached?.data) {
                setAuditLogs(cached.data.logs ?? []);
                if (cached.data.chain_integrity) {
                  setChainValid(cached.data.chain_integrity);
                }
              }
            })
        );

        tasks.push(
          fetch("/api/hpp/survey", {
            credentials: "include",
            cache: "no-store",
          })
            .then(async (res) => {
              const json = (await res.json().catch(() => ({}))) as {
                count?: number;
                average_margin_pct?: number;
                k_anonymity_threshold?: number;
                by_cluster?: SurveyAggregate["by_cluster"];
                by_month?: Array<{
                  period_month: string;
                  count?: number;
                  respondents?: number;
                  avg_margin_pct?: number;
                  average_margin_pct?: number;
                }>;
                offline?: boolean;
              };
              const applySurvey = (src: typeof json) => {
                setSurvey({
                  count: src.count ?? 0,
                  average_margin_pct: src.average_margin_pct ?? 0,
                  k_anonymity_threshold: src.k_anonymity_threshold ?? 2,
                  by_cluster: src.by_cluster ?? [],
                  by_month: (src.by_month ?? []).map((m) => ({
                    period_month: m.period_month,
                    respondents: m.respondents ?? m.count ?? 0,
                    average_margin_pct:
                      m.average_margin_pct ?? m.avg_margin_pct ?? 0,
                  })),
                });
              };
              if (isOfflineApiResponse(res, json as Record<string, unknown>)) {
                const cached = await loadCachedResource<typeof json>(
                  user?.id,
                  "hpp_survey"
                );
                if (cached?.data) applySurvey(cached.data);
                return;
              }
              if (!res.ok) return;
              applySurvey(json);
              if (user?.id) {
                void saveCachedResource(user.id, "hpp_survey", json);
              }
            })
            .catch(async () => {
              const cached = await loadCachedResource<Record<string, unknown>>(
                user?.id,
                "hpp_survey"
              );
              if (cached?.data) {
                const src = cached.data as {
                  count?: number;
                  average_margin_pct?: number;
                  k_anonymity_threshold?: number;
                  by_cluster?: SurveyAggregate["by_cluster"];
                  by_month?: Array<{
                    period_month: string;
                    count?: number;
                    respondents?: number;
                    avg_margin_pct?: number;
                    average_margin_pct?: number;
                  }>;
                };
                setSurvey({
                  count: src.count ?? 0,
                  average_margin_pct: src.average_margin_pct ?? 0,
                  k_anonymity_threshold: src.k_anonymity_threshold ?? 2,
                  by_cluster: src.by_cluster ?? [],
                  by_month: (src.by_month ?? []).map((m) => ({
                    period_month: m.period_month,
                    respondents: m.respondents ?? m.count ?? 0,
                    average_margin_pct:
                      m.average_margin_pct ?? m.avg_margin_pct ?? 0,
                  })),
                });
              }
            })
        );
      }

      await Promise.all(tasks);
    } finally {
      setLoading(false);
    }
  }, [isExecutive, isPerajin, user?.id]);

  React.useEffect(() => {
    if (!user?.id) return;
    void loadData();
  }, [loadData, user?.id]);

  React.useEffect(() => {
    return subscribeSyncComplete((res) => {
      if (res.appliedCount > 0) {
        void loadData();
      }
    });
  }, [loadData]);

  const pendingHppRows = React.useMemo<HppRecord[]>(() => {
    return queue.pending
      .filter((p) => p.entityType === "hpp")
      .map((p) => {
        const pay = p.payload;
        const mat = Number(pay.material_cost_idr ?? 0);
        const lab = Number(pay.labor_cost_idr ?? 0);
        const ovh = Number(pay.overhead_cost_idr ?? 0);
        const rew = Number(pay.rework_cost_idr ?? 0);
        const sell = Number(pay.selling_price_idr ?? 1);
        const tot = mat + lab + ovh + rew;
        const net = sell - tot;
        const pct = Math.round((net / sell) * 10000) / 100;
        return {
          id: `pending-${p.clientId}`,
          order_id: null,
          product_name: String(pay.product_name ?? "Produk"),
          material_cost_idr: mat,
          labor_cost_idr: lab,
          overhead_cost_idr: ovh,
          rework_cost_idr: rew,
          selling_price_idr: sell,
          total_hpp_idr: tot,
          net_margin_idr: net,
          net_margin_pct: pct,
          created_at: p.clientUpdatedAt,
          is_offline_pending: true,
        };
      });
  }, [queue.pending]);

  const allHppRows = React.useMemo(
    () => [...pendingHppRows, ...records],
    [pendingHppRows, records]
  );

  const handleSaveHpp = async (event: React.FormEvent) => {
    event.preventDefault();
    const payload = {
      product_name: productName.trim(),
      material_cost_idr: Number(materialCost) || 0,
      labor_cost_idr: Number(laborCost) || 0,
      overhead_cost_idr: Number(overheadCost) || 0,
      rework_cost_idr: Number(reworkCost) || 0,
      selling_price_idr: Number(sellingPrice) || 1,
      ...(linkedOrderId !== "none" ? { order_id: linkedOrderId } : {}),
    };

    try {
      setSavingHpp(true);
      if (!queue.effectiveOnline) {
        await enqueueMutation({
          entityType: "hpp",
          action: "create",
          payload,
          label: `Catatan Modal ${payload.product_name}`,
        });
        toast({
          title: "Catatan modal disimpan lokal (Tanpa Sinyal)",
          description: "Akan otomatis disinkronkan saat terhubung.",
          tone: "warning",
        });
        return;
      }

      const res = await fetch("/api/hpp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        offline?: boolean;
      };
      if (isOfflineApiResponse(res, json as Record<string, unknown>)) {
        reportNetworkOffline();
        await enqueueMutation({
          entityType: "hpp",
          action: "create",
          payload,
          label: `Catatan Modal ${payload.product_name}`,
        });
        toast({
          title: "Sinyal putus, catatan modal disimpan lokal",
          description: "Akan otomatis disinkronkan saat terhubung.",
          tone: "warning",
        });
        return;
      }
      if (!res.ok) {
        toast({
          title: "Gagal menyimpan catatan modal",
          description: json.error ?? "Periksa angka yang dimasukkan.",
          tone: "error",
        });
        return;
      }
      reportNetworkOnline();
      toast({
        title: "Catatan modal tersimpan",
        description: "Data ini hanya bisa dibuka oleh bengkel Anda sendiri.",
        tone: "success",
      });
      await loadData();
    } catch {
      reportNetworkOffline();
      await enqueueMutation({
        entityType: "hpp",
        action: "create",
        payload,
        label: `Catatan Modal ${payload.product_name}`,
      });
      toast({
        title: "Sinyal putus, catatan modal disimpan lokal",
        description: "Akan otomatis disinkronkan saat terhubung.",
        tone: "warning",
      });
    } finally {
      setSavingHpp(false);
    }
  };

  const handleSaveEditHpp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editRow) return;
    const res = await fetch("/api/hpp", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        id: editRow.id,
        product_name: editName.trim(),
        material_cost_idr: Number(editMaterial) || 0,
        labor_cost_idr: Number(editLabor) || 0,
        overhead_cost_idr: Number(editOverhead) || 0,
        rework_cost_idr: Number(editRework) || 0,
        selling_price_idr: Number(editSelling) || 1,
      }),
    });
    if (res.ok) {
      toast({ title: "Catatan modal diperbarui", tone: "success" });
      setEditRow(null);
      await loadData();
    }
  };

  const handleDeleteHpp = async (id: string) => {
    const res = await fetch(`/api/hpp?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (res.ok) {
      toast({ title: "Catatan modal dihapus", tone: "info" });
      await loadData();
    }
  };

  const handleSubmitSurvey = async (event: React.FormEvent) => {
    event.preventDefault();
    const periodMonth = `${surveyYear}-${surveyMonth}`;
    try {
      setSendingSurvey(true);
      const res = await fetch("/api/hpp/survey", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          period_month: periodMonth,
          net_margin_pct: Number(surveyMargin),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({
          title: "Gagal mengirim laporan bulanan",
          description: json.error ?? "Periksa isian persentase untung.",
          tone: "error",
        });
        return;
      }
      toast({
        title: "Laporan persentase untung terkirim secara anonim",
        description: "Nama bengkel dan rincian biaya Anda tidak disimpan pada laporan.",
        tone: "success",
      });
      await loadData();
    } finally {
      setSendingSurvey(false);
    }
  };

  const fillAverageFromRecords = () => {
    if (allHppRows.length === 0) return;
    const avg =
      allHppRows.reduce((acc, r) => acc + r.net_margin_pct, 0) /
      allHppRows.length;
    setSurveyMargin(String(Math.round(avg * 10) / 10));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ink">
            {isPerajin ? "Modal & Untung Bengkel" : "Ringkasan Untung & Audit Keamanan"}
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            {isPerajin
              ? "Hitung modal produksi dan untung bersih. Catatan ini rahasia milik bengkel Anda sendiri."
              : "Rata-rata persentase untung dari laporan sukarela anonim (dilindungi k-anonimitas >= 2 responden) tanpa rincian biaya bengkel."}
          </p>
        </div>

        {isExecutive ? (
          <Button asChild variant="outline" size="sm" className="self-start">
            <a href="/api/reports/export?type=mov&format=csv" download>
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Ekspor Laporan CSV</span>
            </a>
          </Button>
        ) : null}
      </div>

      {offlineCached ? (
        <Alert variant="info">
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <AlertDescription>
            Kalkulator berjalan lokal di perangkat (mode tanpa sinyal).
          </AlertDescription>
        </Alert>
      ) : null}

      {isPerajin ? (
        <>
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Calculator className="h-5 w-5 text-accent-fg" aria-hidden="true" />
                  <span>Hitung Modal &amp; Untung</span>
                </CardTitle>
                <CardDescription>
                  Data biaya kayu, upah, listrik, dan perbaikan tidak dibagikan ke siapa pun.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e) => void handleSaveHpp(e)}
                  className="space-y-4"
                >
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="hpp-name">Nama Barang</Label>
                      <Input
                        id="hpp-name"
                        value={productName}
                        onChange={(e) => setProductName(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="hpp-order">Tautkan Pesanan (Opsional)</Label>
                      <Select value={linkedOrderId} onValueChange={setLinkedOrderId}>
                        <SelectTrigger id="hpp-order">
                          <SelectValue placeholder="Tanpa tautan pesanan" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Tanpa tautan pesanan</SelectItem>
                          {orders.map((o) => (
                            <SelectItem key={o.id} value={o.id}>
                              {o.order_code} ({o.qty} unit)
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="hpp-material">Biaya Kayu &amp; Bahan (Rp)</Label>
                      <Input
                        id="hpp-material"
                        type="number"
                        min={0}
                        step={1}
                        value={materialCost}
                        onChange={(e) => setMaterialCost(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="hpp-labor">Upah Tukang (Rp)</Label>
                      <Input
                        id="hpp-labor"
                        type="number"
                        min={0}
                        step={1}
                        value={laborCost}
                        onChange={(e) => setLaborCost(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="hpp-overhead">Listrik, Oven &amp; Lainnya (Rp)</Label>
                      <Input
                        id="hpp-overhead"
                        type="number"
                        min={0}
                        step={1}
                        value={overheadCost}
                        onChange={(e) => setOverheadCost(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="hpp-rework">Biaya Perbaikan (Rp)</Label>
                      <Input
                        id="hpp-rework"
                        type="number"
                        min={0}
                        step={1}
                        value={reworkCost}
                        onChange={(e) => setReworkCost(e.target.value)}
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="hpp-selling">Harga Jual (Rp)</Label>
                    <Input
                      id="hpp-selling"
                      type="number"
                      min={1}
                      step={1}
                      value={sellingPrice}
                      onChange={(e) => setSellingPrice(e.target.value)}
                      required
                    />
                  </div>

                  <div
                    className={`grid gap-3 rounded-xl border p-4 sm:grid-cols-3 ${
                      isPreviewLoss
                        ? "border-danger-border bg-danger-bg"
                        : "border-border bg-canvas"
                    }`}
                  >
                    <div>
                      <p className="text-xs text-ink-muted">Total Modal</p>
                      <p className="mt-0.5 text-base font-bold tabular-nums text-ink">
                        {formatIdr(previewModal)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-ink-muted">
                        {isPreviewLoss ? "Rugi Bersih" : "Untung Bersih"}
                      </p>
                      <p
                        className={`mt-0.5 text-base font-bold tabular-nums ${
                          isPreviewLoss ? "text-danger-fg" : "text-success-fg"
                        }`}
                      >
                        {formatIdr(previewUntungIdr)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-ink-muted">Persen Untung</p>
                      <p
                        className={`mt-0.5 text-base font-bold tabular-nums ${
                          isPreviewLoss ? "text-danger-fg" : "text-accent-fg"
                        }`}
                      >
                        {previewUntungPct}%
                      </p>
                    </div>
                  </div>

                  <Button type="submit" disabled={savingHpp} className="w-full sm:w-auto">
                    {savingHpp ? "Menyimpan…" : "Simpan Catatan Pribadi"}
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card className="lg:col-span-5">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Send className="h-5 w-5 text-accent-fg" aria-hidden="true" />
                  <span>Laporan Untung Bulanan (Sukarela)</span>
                </CardTitle>
                <CardDescription>
                  Kirim persen untung saja secara anonim agar koperasi tahu perkembangan bengkel tanpa tahu nama atau rincian biaya Anda.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e) => void handleSubmitSurvey(e)}
                  className="space-y-4"
                >
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="survey-month-select">Bulan</Label>
                      <Select value={surveyMonth} onValueChange={setSurveyMonth}>
                        <SelectTrigger id="survey-month-select">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {MONTHS_ID.map((m) => (
                            <SelectItem key={m.value} value={m.value}>
                              {m.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="survey-year-select">Tahun</Label>
                      <Select value={surveyYear} onValueChange={setSurveyYear}>
                        <SelectTrigger id="survey-year-select">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="2027">2027</SelectItem>
                          <SelectItem value="2028">2028</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="survey-pct">Rata-rata Untung Bersih (%)</Label>
                      {allHppRows.length > 0 ? (
                        <button
                          type="button"
                          onClick={fillAverageFromRecords}
                          className="text-xs font-semibold text-accent-fg hover:underline cursor-pointer"
                        >
                          Pakai Rata-rata Catatan
                        </button>
                      ) : null}
                    </div>
                    <Input
                      id="survey-pct"
                      type="number"
                      step="0.1"
                      min={-50}
                      max={90}
                      value={surveyMargin}
                      onChange={(e) => setSurveyMargin(e.target.value)}
                      required
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="outline"
                    disabled={sendingSurvey}
                    className="w-full"
                  >
                    {sendingSurvey ? "Mengirim…" : "Kirim Persentase Anonim"}
                  </Button>
                </form>

                <div className="mt-6 rounded-xl border border-border bg-canvas p-4 text-xs text-ink-secondary">
                  <div className="flex items-center gap-2 font-semibold text-ink">
                    <Lock className="h-4 w-4 text-accent-fg" aria-hidden="true" />
                    <span>Jaminan Kerahasiaan Anonim</span>
                  </div>
                  <p className="mt-1.5">
                    Identitas bengkel Anda tidak dicatat di tabel survei maupun log audit. Koperasi hanya melihat angka rata-rata klaster bila responden minimal 2 bengkel.
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Catatan Modal Tersimpan ({allHppRows.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {loading ? (
                <Skeleton className="h-32 w-full" />
              ) : allHppRows.length === 0 ? (
                <p className="py-6 text-center text-sm text-ink-muted">
                  Belum ada catatan modal tersimpan.
                </p>
              ) : (
                <>
                  <div className="hidden md:block">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Barang</TableHead>
                          <TableHead>Total Modal</TableHead>
                          <TableHead>Harga Jual</TableHead>
                          <TableHead>Untung / Rugi</TableHead>
                          <TableHead className="text-right">Aksi</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {allHppRows.map((row) => {
                          const isLoss = row.net_margin_idr < 0;
                          return (
                            <TableRow key={row.id}>
                              <TableCell>
                                <p className="font-medium text-ink">
                                  {row.product_name}
                                </p>
                                <p className="text-xs text-ink-muted">
                                  Bahan {formatIdr(row.material_cost_idr)} · Upah{" "}
                                  {formatIdr(row.labor_cost_idr)}
                                </p>
                              </TableCell>
                              <TableCell className="tabular-nums">
                                {formatIdr(row.total_hpp_idr)}
                              </TableCell>
                              <TableCell className="tabular-nums">
                                {formatIdr(row.selling_price_idr)}
                              </TableCell>
                              <TableCell>
                                <div className="flex items-center gap-2">
                                  <Badge variant={isLoss ? "crimson" : "sage"}>
                                    {row.net_margin_pct}%
                                  </Badge>
                                  <span
                                    className={`text-xs font-semibold tabular-nums ${
                                      isLoss ? "text-danger-fg" : "text-success-fg"
                                    }`}
                                  >
                                    {formatIdr(row.net_margin_idr)}
                                  </span>
                                </div>
                              </TableCell>
                              <TableCell className="text-right">
                                {row.is_offline_pending ? (
                                  <Badge variant="amber">Menunggu Sinyal</Badge>
                                ) : (
                                  <div className="flex justify-end gap-1">
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      aria-label={`Ubah ${row.product_name}`}
                                      onClick={() => {
                                        setEditRow(row);
                                        setEditName(row.product_name);
                                        setEditMaterial(String(row.material_cost_idr));
                                        setEditLabor(String(row.labor_cost_idr));
                                        setEditOverhead(String(row.overhead_cost_idr));
                                        setEditRework(String(row.rework_cost_idr));
                                        setEditSelling(String(row.selling_price_idr));
                                      }}
                                    >
                                      <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      aria-label={`Hapus ${row.product_name}`}
                                      onClick={() => void handleDeleteHpp(row.id)}
                                    >
                                      <Trash2 className="h-3.5 w-3.5 text-danger-fg" aria-hidden="true" />
                                    </Button>
                                  </div>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  {/* Mobile cards for HPP */}
                  <div className="grid gap-3 md:hidden">
                    {allHppRows.map((row) => {
                      const isLoss = row.net_margin_idr < 0;
                      return (
                        <div
                          key={row.id}
                          className="space-y-2 rounded-xl border border-border bg-canvas p-4 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-semibold text-ink">{row.product_name}</p>
                            <Badge variant={isLoss ? "crimson" : "sage"}>
                              {row.net_margin_pct}%
                            </Badge>
                          </div>
                          <div className="flex justify-between text-ink-secondary">
                            <span>Modal: {formatIdr(row.total_hpp_idr)}</span>
                            <span>Jual: {formatIdr(row.selling_price_idr)}</span>
                          </div>
                          <p
                            className={`font-semibold ${
                              isLoss ? "text-danger-fg" : "text-success-fg"
                            }`}
                          >
                            {isLoss ? "Rugi" : "Untung"}: {formatIdr(row.net_margin_idr)}
                          </p>
                          {!row.is_offline_pending ? (
                            <div className="flex gap-2 pt-1">
                              <Button
                                variant="outline"
                                size="sm"
                                className="flex-1"
                                onClick={() => {
                                  setEditRow(row);
                                  setEditName(row.product_name);
                                  setEditMaterial(String(row.material_cost_idr));
                                  setEditLabor(String(row.labor_cost_idr));
                                  setEditOverhead(String(row.overhead_cost_idr));
                                  setEditRework(String(row.rework_cost_idr));
                                  setEditSelling(String(row.selling_price_idr));
                                }}
                              >
                                Ubah
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void handleDeleteHpp(row.id)}
                              >
                                Hapus
                              </Button>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </>
      ) : (
        /* KOPERASI & DINAS: Ringkasan Anonim + Perbandingan Klaster */
        <>
          <Alert variant="info">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <AlertTitle>Rincian Biaya Bengkel Dilindungi</AlertTitle>
              <AlertDescription>
                Halaman ini hanya menampilkan rata-rata persentase untung dari laporan sukarela anonim (ambang k-anonimitas minimal {survey?.k_anonymity_threshold ?? 2} bengkel per klaster).
              </AlertDescription>
            </div>
          </Alert>

          {loading ? (
            <Skeleton className="h-64 w-full" />
          ) : survey ? (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <Card>
                  <CardContent className="p-5">
                    <p className="text-xs text-ink-muted">Rata-rata Untung Ekosistem</p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-success-fg">
                      {survey.average_margin_pct}%
                    </p>
                    <p className="mt-1 text-xs text-ink-muted">
                      Dari {survey.count} laporan sukarela anonim
                    </p>
                  </CardContent>
                </Card>
                {survey.by_cluster.slice(0, 2).map((cl) => (
                  <Card key={cl.cluster_city}>
                    <CardContent className="p-5">
                      <p className="text-xs text-ink-muted">
                        Klaster {cl.cluster_city}
                      </p>
                      <p className="mt-1 text-2xl font-bold tabular-nums text-ink">
                        {cl.suppressed || cl.avg_margin_pct === null
                          ? "Dilindungi (<2)"
                          : `${cl.avg_margin_pct}%`}
                      </p>
                      <p className="mt-1 text-xs text-ink-muted">
                        {cl.count} laporan anonim
                      </p>
                    </CardContent>
                  </Card>
                ))}
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    Tren Rata-rata Untung Bulanan
                  </CardTitle>
                  <CardDescription>
                    Hasil rata-rata persentase untung per bulan lintas klaster.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <MarginTrendChart data={survey.by_month} />
                </CardContent>
              </Card>
            </>
          ) : null}
        </>
      )}

      {/* Audit Logs + Cryptographic Chain Verification (for Perajin, Koperasi & Dinas) */}
      {(isPerajin || isExecutive) && (
        <Card>
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-5 w-5 text-accent-fg" aria-hidden="true" />
                <span>Riwayat Akses &amp; Audit Keamanan</span>
              </CardTitle>
              <CardDescription>
                {isPerajin
                  ? "Catatan percobaan akses terhadap data modal bengkel Anda (append-only)."
                  : "Jejak audit ekosistem (tanpa identitas pengirim survei margin anonim)."}
              </CardDescription>
            </div>
            {chainValid ? (
              <Badge variant={chainValid.valid ? "sage" : "crimson"}>
                <CheckCircle2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                {chainValid.valid
                  ? `Rantai Audit SHA-256 Utuh (${chainValid.total})`
                  : "Peringatan Integritas Audit"}
              </Badge>
            ) : null}
          </CardHeader>
          <CardContent>
            {auditLogs.length === 0 ? (
              <p className="text-sm text-ink-muted">Belum ada catatan akses.</p>
            ) : (
              <>
                <div className="hidden md:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Waktu</TableHead>
                        <TableHead>Pengguna</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Keterangan</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {auditLogs.map((log) => (
                        <TableRow key={log.id}>
                          <TableCell className="whitespace-nowrap text-xs tabular-nums text-ink-muted">
                            {formatDateTimeId(log.created_at)}
                          </TableCell>
                          <TableCell className="text-xs font-medium">
                            {log.actor_email}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={log.outcome === "DENIED" ? "crimson" : "sage"}
                            >
                              {log.outcome === "DENIED" ? "Ditolak" : "Diizinkan"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-ink-secondary">
                            {log.detail}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                {/* Mobile cards for Audit Logs */}
                <div className="space-y-2 md:hidden">
                  {auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="space-y-1 rounded-xl border border-border bg-canvas p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-ink">
                          {log.actor_email}
                        </span>
                        <Badge
                          variant={log.outcome === "DENIED" ? "crimson" : "sage"}
                        >
                          {log.outcome === "DENIED" ? "Ditolak" : "Diizinkan"}
                        </Badge>
                      </div>
                      <p className="text-ink-secondary">{log.detail}</p>
                      <p className="text-[11px] text-ink-muted">
                        {formatDateTimeId(log.created_at)}
                      </p>
                    </div>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Edit HPP Dialog */}
      <Dialog
        open={editRow !== null}
        onOpenChange={(open) => {
          if (!open) setEditRow(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Ubah Catatan Modal</DialogTitle>
            <DialogDescription>
              Perbarui rincian biaya atau harga jual produk bengkel Anda.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleSaveEditHpp(e)} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="ehpp-name">Nama Barang</Label>
              <Input
                id="ehpp-name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="ehpp-mat">Bahan (Rp)</Label>
                <Input
                  id="ehpp-mat"
                  type="number"
                  min={0}
                  value={editMaterial}
                  onChange={(e) => setEditMaterial(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ehpp-lab">Upah (Rp)</Label>
                <Input
                  id="ehpp-lab"
                  type="number"
                  min={0}
                  value={editLabor}
                  onChange={(e) => setEditLabor(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ehpp-ovh">Listrik &amp; Oven (Rp)</Label>
                <Input
                  id="ehpp-ovh"
                  type="number"
                  min={0}
                  value={editOverhead}
                  onChange={(e) => setEditOverhead(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ehpp-rew">Perbaikan (Rp)</Label>
                <Input
                  id="ehpp-rew"
                  type="number"
                  min={0}
                  value={editRework}
                  onChange={(e) => setEditRework(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="ehpp-sell">Harga Jual (Rp)</Label>
              <Input
                id="ehpp-sell"
                type="number"
                min={1}
                value={editSelling}
                onChange={(e) => setEditSelling(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditRow(null)}
              >
                Batal
              </Button>
              <Button type="submit">Simpan Perubahan</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

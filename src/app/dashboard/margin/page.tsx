"use client";

import * as React from "react";
import { Calculator, Lock, RefreshCw, Send } from "lucide-react";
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
  CardDescription,
  CardHeader,
  CardTitle,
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
} from "@/components/ui";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import {
  formatDateTimeId,
  formatIdr,
  getRoleLabel,
} from "@/components/dashboard/types";

interface HppRecord {
  id: string;
  workshop_id: string;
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

interface SurveyAggregateResponse {
  count: number;
  average_margin_pct: number;
  by_month: Array<{
    period_month: string;
    respondents: number;
    average_margin_pct: number;
  }>;
}

export default function MarginPage() {
  const { user } = useDashboard();
  const { toast } = useToast();

  const isPerajin = user?.role === "perajin";
  const canReadAudit = user?.role === "perajin" || user?.role === "koperasi";

  const [survey, setSurvey] = React.useState<SurveyAggregateResponse | null>(null);
  const [hppRecords, setHppRecords] = React.useState<HppRecord[]>([]);
  const [auditLogs, setAuditLogs] = React.useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [chartMounted, setChartMounted] = React.useState(false);

  const [productName, setProductName] = React.useState("Meja Konsol Jati 120cm");
  const [materialCost, setMaterialCost] = React.useState("950000");
  const [laborCost, setLaborCost] = React.useState("480000");
  const [overheadCost, setOverheadCost] = React.useState("180000");
  const [reworkCost, setReworkCost] = React.useState("40000");
  const [sellingPrice, setSellingPrice] = React.useState("2050000");
  const [savingHpp, setSavingHpp] = React.useState(false);

  const [surveyMonth, setSurveyMonth] = React.useState("2027-06");
  const [surveyCluster, setSurveyCluster] = React.useState<
    "Jepara" | "Yogyakarta" | "Bali"
  >("Jepara");
  const [surveyMarginPct, setSurveyMarginPct] = React.useState("15.2");
  const [savingSurvey, setSavingSurvey] = React.useState(false);

  React.useEffect(() => {
    setChartMounted(true);
  }, []);

  React.useEffect(() => {
    if (
      user?.clusterCity === "Jepara" ||
      user?.clusterCity === "Yogyakarta" ||
      user?.clusterCity === "Bali"
    ) {
      setSurveyCluster(user.clusterCity);
    }
  }, [user?.clusterCity]);

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true);
      const requests: Promise<Response>[] = [
        fetch("/api/hpp/survey", { credentials: "include", cache: "no-store" }),
      ];

      if (isPerajin) {
        requests.push(
          fetch("/api/hpp", { credentials: "include", cache: "no-store" })
        );
      }
      if (canReadAudit) {
        requests.push(
          fetch("/api/audit-logs?limit=20", {
            credentials: "include",
            cache: "no-store",
          })
        );
      }

      const responses = await Promise.all(requests);
      if (responses[0]?.ok) {
        const sJson = (await responses[0]
          .json()
          .catch(() => null)) as SurveyAggregateResponse | null;
        if (sJson) setSurvey(sJson);
      }

      let idx = 1;
      if (isPerajin) {
        const hppRes = responses[idx++];
        if (hppRes?.ok) {
          const hJson = (await hppRes.json().catch(() => ({}))) as {
            records?: HppRecord[];
          };
          setHppRecords(hJson.records ?? []);
        }
      } else {
        setHppRecords([]);
      }

      if (canReadAudit) {
        const audRes = responses[idx++];
        if (audRes?.ok) {
          const aJson = (await audRes.json().catch(() => ({}))) as {
            logs?: AuditLogEntry[];
          };
          setAuditLogs(aJson.logs ?? []);
        }
      }
    } catch {
      toast({
        title: "Gagal memuat catatan",
        description: "Periksa koneksi internet Anda.",
        tone: "error",
      });
    } finally {
      setLoading(false);
    }
  }, [isPerajin, canReadAudit, toast]);

  React.useEffect(() => {
    if (user) {
      void loadData();
    }
  }, [user, loadData]);

  const matNum = Number(materialCost) || 0;
  const labNum = Number(laborCost) || 0;
  const ovhNum = Number(overheadCost) || 0;
  const rewNum = Number(reworkCost) || 0;
  const sellNum = Number(sellingPrice) || 0;
  const previewTotalModal = matNum + labNum + ovhNum + rewNum;
  const previewUntungIdr = sellNum - previewTotalModal;
  const previewUntungPct =
    sellNum > 0 ? Math.round((previewUntungIdr / sellNum) * 10000) / 100 : 0;

  const handleSaveHpp = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      setSavingHpp(true);
      const res = await fetch("/api/hpp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          product_name: productName,
          material_cost_idr: matNum,
          labor_cost_idr: labNum,
          overhead_cost_idr: ovhNum,
          rework_cost_idr: rewNum,
          selling_price_idr: sellNum,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({
          title: "Gagal menyimpan",
          description: json.error ?? "Periksa angka yang dimasukkan.",
          tone: "error",
        });
        return;
      }
      toast({
        title: "Catatan modal tersimpan",
        description: `Untung bersih ${previewUntungPct}% hanya dapat dibuka oleh Anda.`,
        tone: "success",
      });
      await loadData();
    } catch {
      toast({
        title: "Gagal menyimpan",
        description: "Periksa koneksi internet Anda.",
        tone: "error",
      });
    } finally {
      setSavingHpp(false);
    }
  };

  const handleSubmitSurvey = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      setSavingSurvey(true);
      const res = await fetch("/api/hpp/survey", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          period_month: surveyMonth,
          cluster_city: surveyCluster,
          net_margin_pct: Number(surveyMarginPct),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({
          title: "Gagal mengirim",
          description: json.error ?? "Periksa bulan dan angka persentase.",
          tone: "error",
        });
        return;
      }
      toast({
        title: "Persentase bulanan terkirim",
        description: "Terima kasih. Rincian biaya bengkel Anda tetap dirahasiakan.",
        tone: "success",
      });
      await loadData();
    } catch {
      toast({
        title: "Gagal mengirim",
        description: "Periksa koneksi internet Anda.",
        tone: "error",
      });
    } finally {
      setSavingSurvey(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ink">
            {isPerajin ? "Modal & Untung Bengkel" : "Ringkasan Margin Klaster"}
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            {isPerajin
              ? "Hitung biaya bahan, upah, dan untung bersih. Orang lain tidak dapat melihat catatan ini."
              : "Hanya menampilkan rata-rata persentase untung bulanan secara anonim."}
          </p>
        </div>

        <Button
          variant="outline"
          size="md"
          onClick={() => void loadData()}
          disabled={loading}
          className="self-start sm:self-auto"
        >
          <RefreshCw
            className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>Muat Ulang</span>
        </Button>
      </div>

      {!isPerajin ? (
        <Alert variant="info">
          <Lock
            className="mt-0.5 h-4 w-4 shrink-0 text-accent-fg"
            aria-hidden="true"
          />
          <div>
            <AlertTitle>Catatan Biaya Bengkel Bersifat Pribadi</AlertTitle>
            <AlertDescription>
              Catatan modal bahan, upah tukang, dan rincian biaya hanya bisa
              dibuka oleh perajin pemilik bengkel.
            </AlertDescription>
          </div>
        </Alert>
      ) : null}

      {isPerajin ? (
        <Tabs defaultValue="kalkulator">
          <TabsList>
            <TabsTrigger value="kalkulator">Hitung Modal</TabsTrigger>
            <TabsTrigger value="catatan">
              Catatan Tersimpan ({hppRecords.length})
            </TabsTrigger>
            <TabsTrigger value="survei">Survei Bulanan</TabsTrigger>
            <TabsTrigger value="riwayat">Riwayat Akses</TabsTrigger>
          </TabsList>

          <TabsContent value="kalkulator">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Calculator
                    className="h-5 w-5 text-accent-fg"
                    aria-hidden="true"
                  />
                  <span>Kalkulator Modal &amp; Untung Bersih</span>
                </CardTitle>
                <CardDescription>
                  Disimpan pribadi hanya untuk akun bengkel Anda.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e) => void handleSaveHpp(e)}
                  className="space-y-4"
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="hpp-product">Nama Barang</Label>
                    <Input
                      id="hpp-product"
                      value={productName}
                      onChange={(e) => setProductName(e.target.value)}
                      required
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="hpp-mat">Biaya Bahan (Rp)</Label>
                      <Input
                        id="hpp-mat"
                        type="number"
                        min={0}
                        value={materialCost}
                        onChange={(e) => setMaterialCost(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="hpp-lab">Upah Tukang (Rp)</Label>
                      <Input
                        id="hpp-lab"
                        type="number"
                        min={0}
                        value={laborCost}
                        onChange={(e) => setLaborCost(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="hpp-ovh">Biaya Oven &amp; Listrik (Rp)</Label>
                      <Input
                        id="hpp-ovh"
                        type="number"
                        min={0}
                        value={overheadCost}
                        onChange={(e) => setOverheadCost(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="hpp-rew">Biaya Perbaikan (Rp)</Label>
                      <Input
                        id="hpp-rew"
                        type="number"
                        min={0}
                        value={reworkCost}
                        onChange={(e) => setReworkCost(e.target.value)}
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="hpp-sell">Harga Jual (Rp)</Label>
                    <Input
                      id="hpp-sell"
                      type="number"
                      min={1}
                      value={sellingPrice}
                      onChange={(e) => setSellingPrice(e.target.value)}
                      required
                    />
                  </div>

                  <div className="grid gap-4 rounded-xl border border-border bg-canvas p-4 tabular-nums sm:grid-cols-3">
                    <div>
                      <span className="block text-xs text-ink-muted">
                        Total Modal
                      </span>
                      <span className="mt-1 block text-base font-bold text-ink">
                        {formatIdr(previewTotalModal)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-xs text-ink-muted">
                        Untung Bersih
                      </span>
                      <span className="mt-1 block text-base font-bold text-success-fg">
                        {formatIdr(previewUntungIdr)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-xs text-ink-muted">
                        Persentase Untung
                      </span>
                      <span className="mt-1 block text-lg font-bold text-accent-fg">
                        {previewUntungPct}%
                      </span>
                    </div>
                  </div>

                  <Button type="submit" disabled={savingHpp}>
                    {savingHpp ? "Menyimpan…" : "Simpan Catatan Pribadi"}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="catatan">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Catatan Modal Anda</CardTitle>
              </CardHeader>
              <CardContent>
                {loading ? (
                  <Skeleton className="h-40 w-full" />
                ) : hppRecords.length === 0 ? (
                  <p className="text-sm text-ink-muted">
                    Belum ada catatan modal tersimpan.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Barang</TableHead>
                        <TableHead className="text-right">Total Modal</TableHead>
                        <TableHead className="text-right">Harga Jual</TableHead>
                        <TableHead className="text-right">Untung</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {hppRecords.map((rec) => (
                        <TableRow key={rec.id}>
                          <TableCell>
                            <p className="font-semibold text-ink">
                              {rec.product_name}
                            </p>
                            <p className="text-xs text-ink-muted">
                              {formatDateTimeId(rec.created_at)}
                            </p>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatIdr(rec.total_hpp_idr)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatIdr(rec.selling_price_idr)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            <Badge variant="sage">{rec.net_margin_pct}%</Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="survei">
            <Card className="max-w-lg">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Send className="h-5 w-5 text-accent-fg" aria-hidden="true" />
                  <span>Kirim Persentase Untung Bulanan (Sukarela)</span>
                </CardTitle>
                <CardDescription>
                  Hanya angka persentase untung yang dikirim tanpa nama atau rincian biaya.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e) => void handleSubmitSurvey(e)}
                  className="space-y-4"
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="srv-month">Bulan (YYYY-MM)</Label>
                    <Input
                      id="srv-month"
                      value={surveyMonth}
                      onChange={(e) => setSurveyMonth(e.target.value)}
                      pattern="\d{4}-\d{2}"
                      placeholder="2027-06"
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="srv-cluster">Kota Klaster</Label>
                    <Select
                      value={surveyCluster}
                      onValueChange={(v) =>
                        setSurveyCluster(v as "Jepara" | "Yogyakarta" | "Bali")
                      }
                    >
                      <SelectTrigger id="srv-cluster">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Jepara">Jepara</SelectItem>
                        <SelectItem value="Yogyakarta">Yogyakarta</SelectItem>
                        <SelectItem value="Bali">Bali</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="srv-pct">Untung Bersih (%)</Label>
                    <Input
                      id="srv-pct"
                      type="number"
                      step="0.1"
                      min="-50"
                      max="90"
                      value={surveyMarginPct}
                      onChange={(e) => setSurveyMarginPct(e.target.value)}
                      required
                    />
                  </div>

                  <Button type="submit" disabled={savingSurvey}>
                    {savingSurvey ? "Mengirim…" : "Kirim Persentase"}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="riwayat">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Riwayat Pembukaan Catatan Pribadi
                </CardTitle>
                <CardDescription>
                  Memastikan tidak ada pihak lain yang bisa membuka rincian modal Anda.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {auditLogs.length === 0 ? (
                  <p className="text-sm text-ink-muted">
                    Belum ada riwayat akses.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Waktu</TableHead>
                        <TableHead>Akun</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Keterangan</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {auditLogs.map((log) => (
                        <TableRow key={log.id}>
                          <TableCell className="whitespace-nowrap text-xs tabular-nums">
                            {formatDateTimeId(log.created_at)}
                          </TableCell>
                          <TableCell className="text-xs">
                            <p className="font-medium text-ink">
                              {log.actor_email}
                            </p>
                            <p className="text-ink-muted">
                              {getRoleLabel(log.actor_role)}
                            </p>
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                log.outcome === "ALLOWED" ? "sage" : "crimson"
                              }
                            >
                              {log.outcome === "ALLOWED" ? "Diizinkan" : "Ditolak"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-ink-secondary">
                            {log.detail}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      ) : (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">
                  Rata-rata Untung Bersih Bulanan (Anonim)
                </CardTitle>
                <CardDescription>
                  Gabungan laporan sukarela tanpa rincian biaya bengkel.
                </CardDescription>
              </div>
              {survey ? (
                <Badge variant="terracotta">
                  Rata-rata: {survey.average_margin_pct}% ({survey.count} bengkel)
                </Badge>
              ) : null}
            </div>
          </CardHeader>
          <CardContent>
            {!chartMounted || !survey ? (
              <Skeleton className="h-[240px] w-full" />
            ) : (
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={survey.by_month}
                    margin={{ top: 10, right: 16, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis
                      dataKey="period_month"
                      tick={{ fontSize: 12, fill: "var(--ink-muted)" }}
                    />
                    <YAxis
                      domain={[0, 22]}
                      tickFormatter={(v) => `${v}%`}
                      tick={{ fontSize: 12, fill: "var(--ink-muted)" }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "var(--surface)",
                        borderColor: "var(--border)",
                        color: "var(--ink)",
                        borderRadius: "10px",
                        fontSize: "12px",
                      }}
                      formatter={(val: number) => [`${val}%`, "Rata-rata Untung"]}
                    />
                    <Bar
                      dataKey="average_margin_pct"
                      fill="var(--accent-fg)"
                      radius={[6, 6, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

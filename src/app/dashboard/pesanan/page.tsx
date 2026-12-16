"use client";

import * as React from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  Lock,
  RefreshCw,
  ShieldAlert,
  WifiOff,
  XCircle,
} from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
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
  Switch,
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
  Textarea,
  useToast,
} from "@/components/ui";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import {
  formatDateId,
  formatDateTimeId,
  formatIdr,
} from "@/components/dashboard/types";
import { enqueueMutation } from "@/lib/offline-queue";

interface QcEntry {
  id: string;
  order_id: string;
  inspector_name: string;
  moisture_content_pct: number;
  dimension_pass: number;
  finishing_pass: number;
  evidence_photo_ref: string;
  first_pass_result: "PASS" | "FAIL";
  notes: string;
  created_at: string;
}

interface OrderItem {
  id: string;
  order_code: string;
  catalog_item_id: string;
  catalog_code: string;
  design_title: string;
  design_dimensions: string;
  moisture_limit_pct: number;
  wood_or_material: string;
  buyer_user_id: string;
  buyer_name: string;
  workshop_id: string;
  workshop_name: string;
  qty: number;
  agreed_price_idr: number;
  target_delivery_date: string;
  status: "RFQ" | "Dikonfirmasi" | "Produksi" | "QC" | "Siap Kirim" | "Selesai";
  spec_version: number;
  spec_hash: string;
  cad_unlocked: boolean;
  version: number;
  manual_review: boolean;
  updated_at: string;
  qc_checklists: QcEntry[];
}

interface QcSummary {
  total: number;
  passed: number;
  first_pass_rate_pct: number;
}

interface ConflictDetail {
  message: string;
  expected_version: number;
  current_version: number;
  current_order: {
    status: OrderItem["status"];
    qty: number;
    target_delivery_date: string;
    version: number;
    updated_at: string;
  };
}

const ORDER_STATUSES: OrderItem["status"][] = [
  "RFQ",
  "Dikonfirmasi",
  "Produksi",
  "QC",
  "Siap Kirim",
  "Selesai",
];

function getOrderStatusVariant(status: OrderItem["status"]) {
  if (status === "Selesai" || status === "Siap Kirim") return "sage" as const;
  if (status === "QC" || status === "Produksi") return "amber" as const;
  if (status === "RFQ") return "neutral" as const;
  return "terracotta" as const;
}

export default function PesananPage() {
  const { queue } = useDashboard();
  const { toast } = useToast();

  const [orders, setOrders] = React.useState<OrderItem[]>([]);
  const [qcSummary, setQcSummary] = React.useState<QcSummary | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [forbiddenError, setForbiddenError] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const [selectedOrder, setSelectedOrder] = React.useState<OrderItem | null>(null);
  const [activeTab, setActiveTab] = React.useState<"po" | "qc">("po");

  const [editStatus, setEditStatus] =
    React.useState<OrderItem["status"]>("Produksi");
  const [editQty, setEditQty] = React.useState("10");
  const [editDeliveryDate, setEditDeliveryDate] = React.useState("2027-07-15");
  const [simulateStaleVersion, setSimulateStaleVersion] = React.useState(false);
  const [savingOrder, setSavingOrder] = React.useState(false);
  const [conflict409, setConflict409] = React.useState<ConflictDetail | null>(null);

  const [qcMoisture, setQcMoisture] = React.useState("11.2");
  const [qcDimensionPass, setQcDimensionPass] = React.useState(true);
  const [qcFinishingPass, setQcFinishingPass] = React.useState(true);
  const [qcPhotoRef, setQcPhotoRef] = React.useState("");
  const [qcNotes, setQcNotes] = React.useState("");
  const [savingQc, setSavingQc] = React.useState(false);

  const loadOrdersAndQc = React.useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      setForbiddenError(null);

      const [ordersRes, qcRes] = await Promise.all([
        fetch("/api/orders", { credentials: "include", cache: "no-store" }),
        fetch("/api/qc", { credentials: "include", cache: "no-store" }),
      ]);

      const ordersJson = (await ordersRes.json().catch(() => ({}))) as {
        orders?: OrderItem[];
        error?: string;
      };
      if (ordersRes.status === 403) {
        setForbiddenError(
          ordersJson.error ?? "Menu pesanan tidak tersedia untuk akun Anda."
        );
        setOrders([]);
        return;
      }
      if (!ordersRes.ok) {
        setError(ordersJson.error ?? "Gagal memuat daftar pesanan.");
        return;
      }

      const nextOrders = ordersJson.orders ?? [];
      setOrders(nextOrders);
      setSelectedOrder((prev) =>
        prev ? nextOrders.find((o) => o.id === prev.id) ?? null : null
      );

      if (qcRes.ok) {
        const qcJson = (await qcRes.json().catch(() => ({}))) as {
          mov1?: QcSummary;
        };
        if (qcJson.mov1) setQcSummary(qcJson.mov1);
      }
    } catch {
      setError("Koneksi terputus saat memuat daftar pesanan.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadOrdersAndQc();
  }, [loadOrdersAndQc]);

  const openOrderDrawer = (order: OrderItem, tab: "po" | "qc" = "po") => {
    setSelectedOrder(order);
    setActiveTab(tab);
    setEditStatus(order.status);
    setEditQty(String(order.qty));
    setEditDeliveryDate(order.target_delivery_date);
    setSimulateStaleVersion(false);
    setConflict409(null);
    setQcMoisture(String(Math.max(8, order.moisture_limit_pct - 0.8)));
    setQcDimensionPass(true);
    setQcFinishingPass(true);
    setQcPhotoRef("");
    setQcNotes("");
  };

  const handleSaveOrder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedOrder) return;
    setConflict409(null);

    const versionToSend = simulateStaleVersion
      ? selectedOrder.version > 1
        ? selectedOrder.version - 1
        : 99
      : selectedOrder.version;

    try {
      setSavingOrder(true);
      const res = await fetch("/api/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          id: selectedOrder.id,
          expected_version: versionToSend,
          status: editStatus,
          qty: Number(editQty),
          target_delivery_date: editDeliveryDate,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        expected_version?: number;
        current_version?: number;
        current_order?: ConflictDetail["current_order"];
      };

      if (res.status === 409) {
        setConflict409({
          message:
            "Data pesanan sudah berubah. Muat ulang untuk melihat versi terbaru.",
          expected_version: json.expected_version ?? versionToSend,
          current_version: json.current_version ?? selectedOrder.version,
          current_order: json.current_order ?? {
            status: selectedOrder.status,
            qty: selectedOrder.qty,
            target_delivery_date: selectedOrder.target_delivery_date,
            version: selectedOrder.version,
            updated_at: selectedOrder.updated_at,
          },
        });
        toast({
          title: "Data pesanan sudah berubah",
          description:
            "Muat ulang terlebih dahulu agar tidak menimpa perubahan lain.",
          tone: "warning",
        });
        return;
      }

      if (!res.ok) {
        toast({
          title: "Gagal menyimpan pesanan",
          description: json.error ?? "Periksa isian Anda.",
          tone: "error",
        });
        return;
      }

      toast({
        title: "Pesanan diperbarui",
        description: `Status pesanan sekarang ${editStatus}.`,
        tone: "success",
      });
      setSimulateStaleVersion(false);
      await loadOrdersAndQc();
    } catch {
      toast({
        title: "Gagal terhubung ke server",
        description: "Periksa koneksi internet Anda.",
        tone: "error",
      });
    } finally {
      setSavingOrder(false);
    }
  };

  const handleReloadAfterConflict = async () => {
    await loadOrdersAndQc();
    if (conflict409?.current_order) {
      setEditStatus(conflict409.current_order.status);
      setEditQty(String(conflict409.current_order.qty));
      setEditDeliveryDate(conflict409.current_order.target_delivery_date);
    }
    setSimulateStaleVersion(false);
    setConflict409(null);
    toast({
      title: "Data terbaru dimuat",
      description: "Pesanan sudah sesuai versi terbaru.",
      tone: "info",
    });
  };

  const handleSubmitQc = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedOrder) return;

    const moistureVal = Number(qcMoisture);
    if (!Number.isFinite(moistureVal) || moistureVal < 4 || moistureVal > 35) {
      toast({
        title: "Angka kadar air belum tepat",
        description: "Masukkan angka kadar air antara 4 sampai 35.",
        tone: "error",
      });
      return;
    }

    const payload = {
      order_id: selectedOrder.id,
      moisture_content_pct: moistureVal,
      dimension_pass: qcDimensionPass,
      finishing_pass: qcFinishingPass,
      evidence_photo_ref: qcPhotoRef.trim(),
      notes: qcNotes.trim(),
    };

    try {
      setSavingQc(true);
      if (!queue.effectiveOnline) {
        await enqueueMutation({
          entityType: "qc",
          entityId: selectedOrder.id,
          action: "create",
          payload,
          label: `Cek mutu ${selectedOrder.order_code} (${moistureVal}%)`,
        });
        toast({
          title: "Disimpan di perangkat",
          description:
            "Hasil cek mutu akan otomatis terkirim saat sinyal kembali.",
          tone: "warning",
        });
        setQcNotes("");
        return;
      }

      const res = await fetch("/api/qc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as {
        qc?: QcEntry;
        mov1?: QcSummary;
        error?: string;
      };
      if (!res.ok) {
        toast({
          title: "Gagal menyimpan cek mutu",
          description: json.error ?? "Periksa isian Anda.",
          tone: "error",
        });
        return;
      }
      if (json.mov1) setQcSummary(json.mov1);
      const passed = json.qc?.first_pass_result === "PASS";
      toast({
        title: passed ? "Hasil cek mutu: Lolos" : "Hasil cek mutu: Perlu Perbaikan",
        description: passed
          ? "Barang memenuhi syarat kadar air, ukuran, dan finishing."
          : "Catat perbaikan yang diperlukan pada bengkel.",
        tone: passed ? "success" : "warning",
      });
      setQcNotes("");
      setQcPhotoRef("");
      await loadOrdersAndQc();
    } catch {
      await enqueueMutation({
        entityType: "qc",
        entityId: selectedOrder.id,
        action: "create",
        payload,
        label: `Cek mutu ${selectedOrder.order_code} (${moistureVal}%)`,
      });
      toast({
        title: "Sinyal putus, tersimpan offline",
        description: "Hasil cek mutu aman di HP Anda.",
        tone: "warning",
      });
    } finally {
      setSavingQc(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ink">
            Pesanan &amp; Cek Mutu
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Pantau status pengerjaan pesanan dan isi pemeriksaan mutu barang.
            {qcSummary
              ? ` (${qcSummary.passed} dari ${qcSummary.total} cek mutu lolos)`
              : ""}
          </p>
        </div>

        <Button
          variant="outline"
          size="md"
          onClick={() => void loadOrdersAndQc()}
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

      {forbiddenError ? (
        <Alert variant="error">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <AlertTitle>Akses Terbatas</AlertTitle>
            <AlertDescription>{forbiddenError}</AlertDescription>
          </div>
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="warning">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : !forbiddenError && orders.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-ink-muted">
            Belum ada pesanan untuk akun Anda.
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="hidden lg:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Kode Pesanan</TableHead>
                  <TableHead>Produk &amp; Bengkel</TableHead>
                  <TableHead className="text-right">Jumlah &amp; Nilai</TableHead>
                  <TableHead>Target Kirim</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Tindakan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orders.map((order) => {
                  const latestQc = order.qc_checklists?.[0];
                  return (
                    <TableRow key={order.id}>
                      <TableCell>
                        <p className="font-semibold tabular-nums text-ink">
                          {order.order_code}
                        </p>
                      </TableCell>
                      <TableCell>
                        <p className="font-medium text-ink">
                          {order.design_title}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {order.workshop_name} · {order.buyer_name}
                        </p>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <p className="font-semibold text-ink">{order.qty} unit</p>
                        <p className="text-xs text-ink-muted">
                          {formatIdr(order.agreed_price_idr)}
                        </p>
                      </TableCell>
                      <TableCell className="text-xs tabular-nums text-ink-secondary">
                        {formatDateId(order.target_delivery_date)}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant={getOrderStatusVariant(order.status)}>
                            {order.status}
                          </Badge>
                          {latestQc ? (
                            <Badge
                              variant={
                                latestQc.first_pass_result === "PASS"
                                  ? "sage"
                                  : "crimson"
                              }
                            >
                              {latestQc.first_pass_result === "PASS"
                                ? "Mutu Lolos"
                                : "Perlu Perbaikan"}
                            </Badge>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openOrderDrawer(order, "po")}
                          >
                            Rincian
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => openOrderDrawer(order, "qc")}
                          >
                            <ClipboardCheck
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            <span>Cek Mutu</span>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <div className="grid gap-3 lg:hidden">
            {orders.map((order) => {
              const latestQc = order.qc_checklists?.[0];
              return (
                <Card key={order.id} className="min-w-0 overflow-hidden">
                  <CardContent className="min-w-0 space-y-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold tabular-nums text-ink-muted">
                          {order.order_code}
                        </p>
                        <p className="mt-0.5 break-words font-semibold text-ink">
                          {order.design_title}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {order.workshop_name}
                        </p>
                      </div>
                      <Badge variant={getOrderStatusVariant(order.status)}>
                        {order.status}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums text-ink-secondary">
                      <span>
                        {order.qty} unit · {formatIdr(order.agreed_price_idr)}
                      </span>
                      {latestQc ? (
                        <Badge
                          variant={
                            latestQc.first_pass_result === "PASS"
                              ? "sage"
                              : "crimson"
                          }
                        >
                          {latestQc.first_pass_result === "PASS"
                            ? "Mutu Lolos"
                            : "Perlu Perbaikan"}
                        </Badge>
                      ) : null}
                    </div>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="md"
                        className="flex-1"
                        onClick={() => openOrderDrawer(order, "po")}
                      >
                        Rincian
                      </Button>
                      <Button
                        variant="primary"
                        size="md"
                        className="flex-1"
                        onClick={() => openOrderDrawer(order, "qc")}
                      >
                        Cek Mutu
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </>
      )}

      <Dialog
        open={Boolean(selectedOrder)}
        onOpenChange={(open) => {
          if (!open) setSelectedOrder(null);
        }}
      >
        <DialogContent className="max-w-2xl">
          {selectedOrder ? (
            <>
              <DialogHeader>
                <DialogTitle>
                  {selectedOrder.order_code} · {selectedOrder.design_title}
                </DialogTitle>
                <DialogDescription>
                  {selectedOrder.workshop_name} · Ukuran{" "}
                  {selectedOrder.design_dimensions} · Batas air{" "}
                  {selectedOrder.moisture_limit_pct}%
                </DialogDescription>
              </DialogHeader>

              <Tabs
                value={activeTab}
                onValueChange={(v) => setActiveTab(v as "po" | "qc")}
              >
                <TabsList>
                  <TabsTrigger value="po">Status Pesanan</TabsTrigger>
                  <TabsTrigger value="qc">
                    Cek Mutu ({selectedOrder.qc_checklists.length})
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="po" className="space-y-4">
                  {conflict409 ? (
                    <Alert variant="error">
                      <ShieldAlert
                        className="mt-0.5 h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                      <div className="w-full space-y-3">
                        <div>
                          <AlertTitle>Data Pesanan Sudah Berubah</AlertTitle>
                          <AlertDescription className="text-xs">
                            {conflict409.message} (Terbaru:{" "}
                            {conflict409.current_order.status},{" "}
                            {conflict409.current_order.qty} unit)
                          </AlertDescription>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleReloadAfterConflict()}
                        >
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Muat Ulang Data Terbaru</span>
                        </Button>
                      </div>
                    </Alert>
                  ) : null}

                  <form
                    onSubmit={(e) => void handleSaveOrder(e)}
                    className="space-y-4"
                  >
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="ord-status">Status</Label>
                        <Select
                          value={editStatus}
                          onValueChange={(v) =>
                            setEditStatus(v as OrderItem["status"])
                          }
                        >
                          <SelectTrigger id="ord-status">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {ORDER_STATUSES.map((st) => (
                              <SelectItem key={st} value={st}>
                                {st}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="ord-qty">Jumlah (unit)</Label>
                        <Input
                          id="ord-qty"
                          type="number"
                          min={1}
                          value={editQty}
                          onChange={(e) => setEditQty(e.target.value)}
                          required
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="ord-date">Target Kirim</Label>
                        <Input
                          id="ord-date"
                          type="date"
                          value={editDeliveryDate}
                          onChange={(e) => setEditDeliveryDate(e.target.value)}
                          required
                        />
                      </div>
                    </div>

                    <details className="rounded-lg border border-border bg-canvas px-3.5 py-2.5 text-xs">
                      <summary className="cursor-pointer font-medium text-ink-muted">
                        Pengujian bentrok pembaruan (opsional)
                      </summary>
                      <div className="mt-2.5 flex items-center justify-between gap-3">
                        <label
                          htmlFor="sim-stale-version"
                          className="cursor-pointer text-ink-secondary"
                        >
                          Simulasi data usang saat menyimpan
                        </label>
                        <Switch
                          id="sim-stale-version"
                          checked={simulateStaleVersion}
                          onCheckedChange={setSimulateStaleVersion}
                        />
                      </div>
                    </details>

                    <DialogFooter>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setSelectedOrder(null)}
                      >
                        Tutup
                      </Button>
                      <Button type="submit" disabled={savingOrder}>
                        {savingOrder ? "Menyimpan…" : "Simpan Perubahan"}
                      </Button>
                    </DialogFooter>
                  </form>
                </TabsContent>

                <TabsContent value="qc" className="space-y-4">
                  {!queue.effectiveOnline ? (
                    <Alert variant="warning">
                      <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <AlertDescription>
                        Sedang offline. Hasil cek mutu disimpan di HP Anda.
                      </AlertDescription>
                    </Alert>
                  ) : null}

                  <form
                    onSubmit={(e) => void handleSubmitQc(e)}
                    className="space-y-4 rounded-xl border border-border bg-canvas p-4"
                  >
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="qc-moisture">Kadar Air (%)</Label>
                        <Input
                          id="qc-moisture"
                          type="number"
                          step="0.1"
                          min="4"
                          max="35"
                          value={qcMoisture}
                          onChange={(e) => setQcMoisture(e.target.value)}
                          required
                        />
                        <p className="text-xs tabular-nums text-ink-muted">
                          Batas lolos: maksimal {selectedOrder.moisture_limit_pct}%
                        </p>
                      </div>

                      <div className="space-y-1">
                        <Label htmlFor="qc-photo">Nama Foto (Opsional)</Label>
                        <Input
                          id="qc-photo"
                          value={qcPhotoRef}
                          onChange={(e) => setQcPhotoRef(e.target.value)}
                          placeholder="Contoh: foto-kursi-1.jpg"
                        />
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="flex items-center justify-between rounded-lg border border-border bg-surface px-3.5 py-3">
                        <label
                          htmlFor="qc-dim"
                          className="cursor-pointer text-sm font-medium text-ink"
                        >
                          Ukuran Sudah Pas
                        </label>
                        <Switch
                          id="qc-dim"
                          checked={qcDimensionPass}
                          onCheckedChange={setQcDimensionPass}
                        />
                      </div>

                      <div className="flex items-center justify-between rounded-lg border border-border bg-surface px-3.5 py-3">
                        <label
                          htmlFor="qc-fin"
                          className="cursor-pointer text-sm font-medium text-ink"
                        >
                          Halus &amp; Finishing Bagus
                        </label>
                        <Switch
                          id="qc-fin"
                          checked={qcFinishingPass}
                          onCheckedChange={setQcFinishingPass}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label htmlFor="qc-notes">Catatan (Opsional)</Label>
                      <Textarea
                        id="qc-notes"
                        value={qcNotes}
                        onChange={(e) => setQcNotes(e.target.value)}
                        placeholder="Catatan hasil pengecekan kayu atau sambungan"
                        className="min-h-[68px]"
                      />
                    </div>

                    <Button type="submit" variant="primary" disabled={savingQc}>
                      {savingQc ? "Menyimpan…" : "Simpan Hasil Cek Mutu"}
                    </Button>
                  </form>

                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold text-ink">
                      Riwayat Cek Mutu
                    </h3>
                    {selectedOrder.qc_checklists.length === 0 ? (
                      <p className="text-xs text-ink-muted">
                        Belum ada pemeriksaan mutu untuk pesanan ini.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {selectedOrder.qc_checklists.map((qc) => (
                          <div
                            key={qc.id}
                            className="flex items-start justify-between gap-3 rounded-xl border border-border bg-surface p-3.5 text-xs"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                {qc.first_pass_result === "PASS" ? (
                                  <CheckCircle2
                                    className="h-4 w-4 text-success-fg"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <XCircle
                                    className="h-4 w-4 text-danger-fg"
                                    aria-hidden="true"
                                  />
                                )}
                                <span className="font-semibold text-ink">
                                  {qc.first_pass_result === "PASS"
                                    ? "Lolos"
                                    : "Perlu Perbaikan"}{" "}
                                  · Kadar Air {qc.moisture_content_pct}%
                                </span>
                              </div>
                              <p className="text-ink-secondary">
                                Ukuran: {qc.dimension_pass ? "Pas" : "Belum"} ·
                                Finishing: {qc.finishing_pass ? "Bagus" : "Perbaiki"}
                              </p>
                              {qc.notes ? (
                                <p className="text-ink-muted">{qc.notes}</p>
                              ) : null}
                            </div>
                            <div className="shrink-0 text-right text-ink-muted">
                              <p>{qc.inspector_name}</p>
                              <p className="tabular-nums">
                                {formatDateTimeId(qc.created_at)}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </TabsContent>
              </Tabs>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

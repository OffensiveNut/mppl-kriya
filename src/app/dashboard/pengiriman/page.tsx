"use client";

import * as React from "react";
import Link from "next/link";
import { Download, Plus, QrCode, RefreshCw, Ship, Trash2 } from "lucide-react";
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
  Textarea,
  useToast,
} from "@/components/ui";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import { formatDateId } from "@/components/dashboard/types";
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

interface ShipmentOrderItem {
  id: string;
  order_code: string;
  workshop_name: string;
  buyer_name: string;
  qty: number;
  status: string;
  cbm_allocated: number;
}

interface LinkedBatchItem {
  id: string;
  batch_code: string;
  wood_or_material: string;
  legality_scheme: string;
  legality_status: string;
  qr_signature: string;
}

interface ShipmentItem {
  id: string;
  container_code: string;
  cluster_origin: "Jepara" | "Yogyakarta" | "Bali";
  stuffing_loc: string;
  etd_date: string;
  vessel_name: string;
  capacity_cbm: number;
  used_cbm: number;
  utilization_pct: number;
  status: "Dijadwalkan" | "Muat Barang" | "Berangkat" | "Tiba";
  notes: string;
  orders: ShipmentOrderItem[];
  linked_batches: LinkedBatchItem[];
}

interface EligibleOrder {
  id: string;
  order_code: string;
  workshop_name: string;
  buyer_name: string;
  qty: number;
  status: string;
}

function getStatusVariant(status: ShipmentItem["status"]) {
  if (status === "Tiba" || status === "Berangkat") return "sage" as const;
  if (status === "Muat Barang") return "amber" as const;
  return "outline" as const;
}

export default function PengirimanPage() {
  const { user } = useDashboard();
  const { toast } = useToast();

  const [shipments, setShipments] = React.useState<ShipmentItem[]>([]);
  const [eligibleOrders, setEligibleOrders] = React.useState<EligibleOrder[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [clusterOrigin, setClusterOrigin] = React.useState<"Jepara" | "Yogyakarta" | "Bali">("Jepara");
  const [stuffingLoc, setStuffingLoc] = React.useState("Gudang Konsolidasi Koperasi Tahunan, Jepara");
  const [etdDate, setEtdDate] = React.useState("2027-04-10");
  const [vesselName, setVesselName] = React.useState("MV Samudra Ekspor / Tanjung Emas");
  const [capacityCbm, setCapacityCbm] = React.useState("33");
  const [notes, setNotes] = React.useState("");

  const [assignOrderMap, setAssignOrderMap] = React.useState<Record<string, string>>({});

  const canManage = user?.role === "koperasi" || user?.role === "eksportir";
  const canDelete = user?.role === "koperasi";

  const loadShipments = React.useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch("/api/shipments", {
        credentials: "include",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        shipments?: ShipmentItem[];
        eligible_orders?: EligibleOrder[];
        error?: string;
        offline?: boolean;
      };
      if (isOfflineApiResponse(res, json as Record<string, unknown>)) {
        reportNetworkOffline();
        const cached = await loadCachedResource<{
          shipments?: ShipmentItem[];
          eligible_orders?: EligibleOrder[];
        }>(user?.id, "shipments");
        if (cached?.data) {
          setShipments(cached.data.shipments ?? []);
          setEligibleOrders(cached.data.eligible_orders ?? []);
        } else {
          setError("Sinyal terputus dan belum ada jadwal kontainer tersimpan di perangkat.");
        }
        return;
      }
      if (!res.ok) {
        setError(json.error ?? "Gagal memuat jadwal pengiriman.");
        return;
      }
      reportNetworkOnline();
      setShipments(json.shipments ?? []);
      setEligibleOrders(json.eligible_orders ?? []);
      if (user?.id) {
        void saveCachedResource(user.id, "shipments", {
          shipments: json.shipments ?? [],
          eligible_orders: json.eligible_orders ?? [],
        });
      }
    } catch {
      reportNetworkOffline();
      const cached = await loadCachedResource<{
        shipments?: ShipmentItem[];
        eligible_orders?: EligibleOrder[];
      }>(user?.id, "shipments");
      if (cached?.data) {
        setShipments(cached.data.shipments ?? []);
        setEligibleOrders(cached.data.eligible_orders ?? []);
      } else {
        setError("Koneksi terputus saat memuat jadwal kontainer.");
      }
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  React.useEffect(() => {
    if (!user?.id) return;
    void loadShipments();
  }, [loadShipments, user?.id]);

  React.useEffect(() => {
    return subscribeSyncComplete((res) => {
      if (res.appliedCount > 0) {
        void loadShipments();
      }
    });
  }, [loadShipments]);

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/shipments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          cluster_origin: clusterOrigin,
          stuffing_loc: stuffingLoc.trim(),
          etd_date: etdDate,
          vessel_name: vesselName.trim(),
          capacity_cbm: Number(capacityCbm) || 33,
          notes: notes.trim(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({
          title: "Gagal membuat jadwal kontainer",
          description: json.error ?? "Periksa isian formulir.",
          tone: "error",
        });
        return;
      }
      toast({
        title: "Kontainer konsolidasi dibuat",
        description: "Tambahkan pesanan yang siap kirim ke jadwal kontainer ini.",
        tone: "success",
      });
      setCreateOpen(false);
      setNotes("");
      await loadShipments();
    } catch {
      toast({ title: "Koneksi terputus", tone: "error" });
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (id: string, status: ShipmentItem["status"]) => {
    const res = await fetch("/api/shipments", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ id, status }),
    });
    if (res.ok) {
      toast({ title: `Status kontainer: ${status}`, tone: "success" });
      await loadShipments();
    }
  };

  const handleAddOrder = async (shipmentId: string) => {
    const orderId = assignOrderMap[shipmentId];
    if (!orderId) return;
    const res = await fetch("/api/shipments", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ id: shipmentId, add_order_id: orderId, cbm_allocated: 7 }),
    });
    if (res.ok) {
      toast({ title: "Pesanan dimasukkan ke kontainer", tone: "success" });
      setAssignOrderMap((prev) => ({ ...prev, [shipmentId]: "" }));
      await loadShipments();
    }
  };

  const handleRemoveOrder = async (shipmentId: string, orderId: string) => {
    const res = await fetch("/api/shipments", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ id: shipmentId, remove_order_id: orderId }),
    });
    if (res.ok) {
      toast({ title: "Pesanan dilepas dari kontainer", tone: "info" });
      await loadShipments();
    }
  };

  const handleDeleteShipment = async (id: string) => {
    const res = await fetch(`/api/shipments?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (res.ok) {
      toast({ title: "Jadwal kontainer dihapus", tone: "info" });
      await loadShipments();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ink">
            Konsolidasi Pengiriman Kontainer
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Gabungkan pesanan dari beberapa bengkel dalam satu kontainer ekspor beserta paket QR legalitas bahan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <a href="/api/reports/export?type=shipments&format=csv" download>
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Unduh Manifest CSV</span>
            </a>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadShipments()}
            disabled={loading}
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Muat Ulang</span>
          </Button>
          {canManage ? (
            <Button variant="primary" size="md" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Jadwal Kontainer Baru</span>
            </Button>
          ) : null}
        </div>
      </div>

      {error ? (
        <Alert variant="warning">
          <AlertTitle>Perhatian</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {loading ? (
        <Skeleton className="h-56 w-full" />
      ) : shipments.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-ink-muted">
            Belum ada jadwal kontainer konsolidasi untuk akun Anda.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {shipments.map((s) => (
            <Card key={s.id}>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Ship className="h-4 w-4 text-accent-fg" aria-hidden="true" />
                    <CardTitle className="text-base tabular-nums">
                      {s.container_code}
                    </CardTitle>
                    <Badge variant={getStatusVariant(s.status)}>{s.status}</Badge>
                    <Badge variant="outline">Klaster {s.cluster_origin}</Badge>
                  </div>
                  <CardDescription>
                    Muat di {s.stuffing_loc} · Berangkat {formatDateId(s.etd_date)}
                    {s.vessel_name ? ` · ${s.vessel_name}` : ""}
                  </CardDescription>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {canManage ? (
                    <Select
                      value={s.status}
                      onValueChange={(val) =>
                        void handleStatusChange(s.id, val as ShipmentItem["status"])
                      }
                    >
                      <SelectTrigger
                        aria-label={`Ubah status ${s.container_code}`}
                        className="h-9 w-[150px] text-xs"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Dijadwalkan">Dijadwalkan</SelectItem>
                        <SelectItem value="Muat Barang">Muat Barang</SelectItem>
                        <SelectItem value="Berangkat">Berangkat</SelectItem>
                        <SelectItem value="Tiba">Tiba</SelectItem>
                      </SelectContent>
                    </Select>
                  ) : null}
                  {canDelete ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Hapus kontainer ${s.container_code}`}
                      onClick={() => void handleDeleteShipment(s.id)}
                    >
                      <Trash2 className="h-4 w-4 text-danger-fg" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                <div>
                  <div className="flex items-center justify-between text-xs text-ink-secondary">
                    <span>Pengisian Ruang Kontainer</span>
                    <span className="font-semibold tabular-nums text-ink">
                      {s.used_cbm} / {s.capacity_cbm} m³ ({s.utilization_pct}%)
                    </span>
                  </div>
                  <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-subtle">
                    <div
                      className="h-full rounded-full bg-accent-bg transition-all"
                      style={{ width: `${s.utilization_pct}%` }}
                    />
                  </div>
                </div>

                {s.notes ? (
                  <p className="text-xs text-ink-secondary">{s.notes}</p>
                ) : null}

                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="space-y-2 rounded-xl border border-border bg-canvas p-4">
                    <p className="text-xs font-semibold text-ink">
                      Pesanan dalam Kontainer ({s.orders.length})
                    </p>
                    {s.orders.length === 0 ? (
                      <p className="text-xs text-ink-muted">
                        Belum ada pesanan yang dimasukkan.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {s.orders.map((ord) => (
                          <div
                            key={ord.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-ink">
                                {ord.order_code} · {ord.workshop_name}
                              </p>
                              <p className="text-ink-muted">
                                {ord.qty} unit · {ord.cbm_allocated} m³ · {ord.status}
                              </p>
                            </div>
                            {canManage ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => void handleRemoveOrder(s.id, ord.id)}
                              >
                                Lepas
                              </Button>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    )}

                    {canManage && eligibleOrders.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-2 pt-2">
                        <Select
                          value={assignOrderMap[s.id] ?? ""}
                          onValueChange={(val) =>
                            setAssignOrderMap((prev) => ({ ...prev, [s.id]: val }))
                          }
                        >
                          <SelectTrigger className="h-9 flex-1 text-xs">
                            <SelectValue placeholder="Pilih pesanan untuk dimuat…" />
                          </SelectTrigger>
                          <SelectContent>
                            {eligibleOrders.map((eo) => (
                              <SelectItem key={eo.id} value={eo.id}>
                                {eo.order_code} · {eo.workshop_name} ({eo.status})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!assignOrderMap[s.id]}
                          onClick={() => void handleAddOrder(s.id)}
                        >
                          Muat Pesanan
                        </Button>
                      </div>
                    ) : null}
                  </div>

                  <div className="space-y-2 rounded-xl border border-border bg-canvas p-4">
                    <p className="text-xs font-semibold text-ink">
                      Bukti Legalitas Bahan Terhubung ({s.linked_batches.length})
                    </p>
                    {s.linked_batches.length === 0 ? (
                      <p className="text-xs text-ink-muted">
                        Tautkan catatan asal bahan di halaman Pesanan agar muncul di paket kontainer ini.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {s.linked_batches.map((b) => (
                          <div
                            key={b.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs"
                          >
                            <div>
                              <p className="font-semibold text-ink">
                                {b.batch_code} · {b.wood_or_material}
                              </p>
                              <p className="text-ink-muted">
                                {b.legality_scheme} · {b.legality_status}
                              </p>
                            </div>
                            <Link
                              href={`/verify/${encodeURIComponent(b.batch_code)}?sig=${encodeURIComponent(b.qr_signature)}`}
                              className="inline-flex items-center gap-1 font-semibold text-accent-fg hover:underline"
                            >
                              <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Cek QR</span>
                            </Link>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Buat Jadwal Kontainer Konsolidasi</DialogTitle>
            <DialogDescription>
              Atur jadwal muat kontainer gabungan untuk pesanan ekspor klaster.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="shp-cluster">Klaster Asal</Label>
                <Select
                  value={clusterOrigin}
                  onValueChange={(v) =>
                    setClusterOrigin(v as "Jepara" | "Yogyakarta" | "Bali")
                  }
                >
                  <SelectTrigger id="shp-cluster">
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
                <Label htmlFor="shp-etd">Tanggal Berangkat (ETD)</Label>
                <Input
                  id="shp-etd"
                  type="date"
                  value={etdDate}
                  onChange={(e) => setEtdDate(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="shp-loc">Lokasi Muat Barang</Label>
              <Input
                id="shp-loc"
                value={stuffingLoc}
                onChange={(e) => setStuffingLoc(e.target.value)}
                required
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="shp-vessel">Kapal / Pelabuhan</Label>
                <Input
                  id="shp-vessel"
                  value={vesselName}
                  onChange={(e) => setVesselName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="shp-cbm">Kapasitas Kontainer (m³)</Label>
                <Input
                  id="shp-cbm"
                  type="number"
                  min={5}
                  max={100}
                  value={capacityCbm}
                  onChange={(e) => setCapacityCbm(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="shp-notes">Catatan Konsolidasi</Label>
              <Textarea
                id="shp-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: Prioritas pesanan pembeli Eropa"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Menyimpan…" : "Simpan Jadwal"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

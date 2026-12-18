"use client";

import * as React from "react";
import Link from "next/link";
import { Edit2, Flame, Plus, RefreshCw, Trash2, WifiOff } from "lucide-react";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsList,
  TabsTrigger,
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
  enqueueMutation,
  reportNetworkOffline,
  reportNetworkOnline,
  subscribeSyncComplete,
} from "@/lib/offline-queue";

interface CapacityRecord {
  id: string;
  workshop_id: string;
  workshop_name: string;
  cluster_city: string;
  wood_type: string;
  weekly_capacity_units: number;
  drying_days: number;
  drying_start_date: string;
  drying_end_date: string;
  moisture_target_pct: number;
  drying_status: "Siap Produksi" | "Sedang Pengeringan" | "Penuh";
  notes: string;
  version: number;
  updated_at: string;
  can_edit?: boolean;
  is_offline_pending?: boolean;
}

function getStatusVariant(status: CapacityRecord["drying_status"]) {
  if (status === "Siap Produksi") return "sage" as const;
  if (status === "Sedang Pengeringan") return "amber" as const;
  return "crimson" as const;
}

function computeEndDate(startIso: string, days: number): string {
  const base = new Date(`${startIso}T00:00:00.000Z`);
  if (Number.isNaN(base.getTime())) return startIso;
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export default function KapasitasPage() {
  const { user, queue } = useDashboard();
  const { toast } = useToast();

  const [capacities, setCapacities] = React.useState<CapacityRecord[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [offlineCachedAt, setOfflineCachedAt] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [scopeTab, setScopeTab] = React.useState<"semua" | "saya">("semua");

  // Create modal state
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [woodType, setWoodType] = React.useState("Kayu Jati Perhutani Grade A");
  const [weeklyUnits, setWeeklyUnits] = React.useState("30");
  const [dryingDays, setDryingDays] = React.useState("16");
  const [dryingStart, setDryingStart] = React.useState("2027-02-20");
  const [notes, setNotes] = React.useState("");
  const [formError, setFormError] = React.useState<string | null>(null);

  // Edit modal state
  const [editItem, setEditItem] = React.useState<CapacityRecord | null>(null);
  const [editWood, setEditWood] = React.useState("");
  const [editUnits, setEditUnits] = React.useState("");
  const [editDays, setEditDays] = React.useState("");
  const [editStart, setEditStart] = React.useState("");
  const [editStatus, setEditStatus] = React.useState<CapacityRecord["drying_status"]>("Sedang Pengeringan");
  const [editNotes, setEditNotes] = React.useState("");

  const canCreate = user?.role === "perajin" || user?.role === "koperasi";
  const isPemasok = user?.role === "pemasok";

  const loadCapacities = React.useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      setOfflineCachedAt(null);
      const res = await fetch("/api/capacities", {
        credentials: "include",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        capacities?: CapacityRecord[];
        error?: string;
        offline?: boolean;
      };
      if (isOfflineApiResponse(res, json as Record<string, unknown>)) {
        reportNetworkOffline();
        const cached = await loadCachedResource<CapacityRecord[]>(
          user?.id,
          "capacities"
        );
        if (cached) {
          setCapacities(cached.data);
          setOfflineCachedAt(cached.savedAt);
        } else {
          setError("Sinyal terputus. Belum ada data jadwal tersimpan di perangkat.");
        }
        return;
      }
      if (!res.ok) {
        setError(json.error ?? "Gagal memuat jadwal kayu.");
        return;
      }
      reportNetworkOnline();
      const list = json.capacities ?? [];
      setCapacities(list);
      if (user?.id) {
        void saveCachedResource(user.id, "capacities", list);
      }
    } catch {
      reportNetworkOffline();
      const cached = await loadCachedResource<CapacityRecord[]>(
        user?.id,
        "capacities"
      );
      if (cached) {
        setCapacities(cached.data);
        setOfflineCachedAt(cached.savedAt);
      } else {
        setError("Sinyal terputus. Belum ada data jadwal tersimpan di perangkat.");
      }
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  React.useEffect(() => {
    if (!user?.id) return;
    void loadCapacities();
  }, [loadCapacities, user?.id]);

  React.useEffect(() => {
    return subscribeSyncComplete((res) => {
      if (res.appliedCount > 0) {
        void loadCapacities();
      }
    });
  }, [loadCapacities]);

  // Combine server rows + optimistic offline pending rows
  const optimisticPendingRows = React.useMemo<CapacityRecord[]>(() => {
    return queue.pending
      .filter((p) => p.entityType === "capacity" && p.action !== "update")
      .map((p) => {
        const pay = p.payload;
        const start = String(pay.drying_start_date ?? "2027-02-20");
        const days = Number(pay.drying_days ?? 16);
        return {
          id: `pending-${p.clientId}`,
          workshop_id: user?.workshopId ?? "",
          workshop_name: user?.workshopName ?? user?.name ?? "Bengkel Anda",
          cluster_city: user?.clusterCity ?? "Jepara",
          wood_type: String(pay.wood_type ?? "Kayu"),
          weekly_capacity_units: Number(pay.weekly_capacity_units ?? 0),
          drying_days: days,
          drying_start_date: start,
          drying_end_date: computeEndDate(start, days),
          moisture_target_pct: 12,
          drying_status: "Sedang Pengeringan",
          notes: String(pay.notes ?? ""),
          version: 1,
          updated_at: p.clientUpdatedAt,
          can_edit: false,
          is_offline_pending: true,
        };
      });
  }, [queue.pending, user]);

  const displayedRows = React.useMemo(() => {
    const merged = [...optimisticPendingRows, ...capacities];
    if (scopeTab === "saya" && user?.workshopId) {
      return merged.filter((r) => r.workshop_id === user.workshopId);
    }
    return merged;
  }, [optimisticPendingRows, capacities, scopeTab, user?.workshopId]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const units = Number(weeklyUnits);
    const days = Number(dryingDays);

    if (woodType.trim().length < 2) {
      setFormError("Jenis kayu wajib diisi.");
      return;
    }
    if (!Number.isInteger(units) || units < 1 || units > 5000) {
      setFormError("Kapasitas mingguan harus angka 1 sampai 5000 unit.");
      return;
    }
    if (!Number.isInteger(days) || days < 14 || days > 21) {
      setFormError("Lama pengeringan kayu antara 14 sampai 21 hari.");
      return;
    }

    const payload = {
      wood_type: woodType.trim(),
      weekly_capacity_units: units,
      drying_days: days,
      drying_start_date: dryingStart,
      notes: notes.trim(),
    };

    try {
      setSubmitting(true);

      if (!queue.effectiveOnline) {
        await enqueueMutation({
          entityType: "capacity",
          action: "create",
          payload,
          label: `Jadwal ${payload.wood_type} (${payload.weekly_capacity_units} unit)`,
        });
        toast({
          title: "Disimpan di perangkat (Tanpa Sinyal)",
          description: "Jadwal muncul di daftar dan dikirim otomatis saat terhubung.",
          tone: "warning",
        });
        setDialogOpen(false);
        setNotes("");
        return;
      }

      const res = await fetch("/api/capacities", {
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
          entityType: "capacity",
          action: "create",
          payload,
          label: `Jadwal ${payload.wood_type} (${payload.weekly_capacity_units} unit)`,
        });
        toast({
          title: "Sinyal putus, tersimpan di perangkat",
          description: "Data aman di HP dan akan otomatis dikirim saat terhubung.",
          tone: "warning",
        });
        setDialogOpen(false);
        setNotes("");
        return;
      }
      if (!res.ok) {
        setFormError(json.error ?? "Gagal menyimpan jadwal.");
        return;
      }

      reportNetworkOnline();
      toast({
        title: "Jadwal kayu tersimpan",
        description: `${payload.wood_type} (${payload.drying_days} hari pengeringan).`,
        tone: "success",
      });
      setDialogOpen(false);
      setNotes("");
      await loadCapacities();
    } catch {
      reportNetworkOffline();
      await enqueueMutation({
        entityType: "capacity",
        action: "create",
        payload,
        label: `Jadwal ${payload.wood_type} (${payload.weekly_capacity_units} unit)`,
      });
      toast({
        title: "Sinyal putus, tersimpan di perangkat",
        description: "Data aman di HP dan akan otomatis dikirim saat terhubung.",
        tone: "warning",
      });
      setDialogOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const openEditDialog = (cap: CapacityRecord) => {
    setEditItem(cap);
    setEditWood(cap.wood_type);
    setEditUnits(String(cap.weekly_capacity_units));
    setEditDays(String(cap.drying_days));
    setEditStart(cap.drying_start_date);
    setEditStatus(cap.drying_status);
    setEditNotes(cap.notes);
  };

  const handleSaveEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editItem) return;
    const updatePayload = {
      wood_type: editWood.trim(),
      weekly_capacity_units: Number(editUnits),
      drying_days: Number(editDays),
      drying_start_date: editStart,
      drying_status: editStatus,
      notes: editNotes.trim(),
    };
    const queueEditOffline = async () => {
      await enqueueMutation({
        entityType: "capacity",
        entityId: editItem.id,
        action: "update",
        baseVersion: editItem.version,
        payload: updatePayload,
        label: `Ubah Jadwal ${updatePayload.wood_type} (${updatePayload.weekly_capacity_units} unit)`,
      });
      setCapacities((prev) =>
        prev.map((row) =>
          row.id === editItem.id
            ? {
                ...row,
                ...updatePayload,
                drying_end_date: computeEndDate(
                  updatePayload.drying_start_date,
                  updatePayload.drying_days
                ),
                is_offline_pending: true,
              }
            : row
        )
      );
      toast({
        title: "Perubahan disimpan di perangkat (Tanpa Sinyal)",
        description: "Pembaruan jadwal akan otomatis dikirim saat terhubung.",
        tone: "warning",
      });
      setEditItem(null);
    };

    try {
      setSubmitting(true);
      if (!queue.effectiveOnline) {
        await queueEditOffline();
        return;
      }
      const res = await fetch("/api/capacities", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          id: editItem.id,
          expected_version: editItem.version,
          ...updatePayload,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        offline?: boolean;
      };
      if (isOfflineApiResponse(res, json as Record<string, unknown>)) {
        reportNetworkOffline();
        await queueEditOffline();
        return;
      }
      if (!res.ok) {
        toast({
          title: "Gagal memperbarui jadwal",
          description: json.error ?? "Periksa isian Anda.",
          tone: "error",
        });
        return;
      }
      reportNetworkOnline();
      toast({ title: "Jadwal kayu diperbarui", tone: "success" });
      setEditItem(null);
      await loadCapacities();
    } catch {
      reportNetworkOffline();
      await queueEditOffline();
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickStatus = async (
    cap: CapacityRecord,
    nextStatus: CapacityRecord["drying_status"]
  ) => {
    const res = await fetch("/api/capacities", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        id: cap.id,
        expected_version: cap.version,
        drying_status: nextStatus,
      }),
    });
    if (res.ok) {
      toast({ title: `Status diubah ke ${nextStatus}`, tone: "success" });
      await loadCapacities();
    }
  };

  const handleDelete = async (cap: CapacityRecord) => {
    const res = await fetch(`/api/capacities?id=${encodeURIComponent(cap.id)}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (res.ok) {
      toast({ title: "Jadwal dihapus", tone: "info" });
      await loadCapacities();
    } else {
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      toast({
        title: "Gagal menghapus",
        description: json.error ?? "Tidak diizinkan.",
        tone: "error",
      });
    }
  };

  const totalUnits = displayedRows.reduce(
    (sum, item) => sum + Number(item.weekly_capacity_units || 0),
    0
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ink">
            {isPemasok ? "Kebutuhan Bahan Bengkel" : "Jadwal Pengeringan Kayu"}
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            {isPemasok
              ? "Lihat jadwal produksi bengkel aktif dan tawarkan pasokan kayu atau rotan."
              : `Total kapasitas terpantau: ${totalUnits} unit/minggu dari ${displayedRows.length} jadwal.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="md"
            onClick={() => void loadCapacities()}
            disabled={loading}
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Muat Ulang</span>
          </Button>
          {canCreate ? (
            <Button
              variant="primary"
              size="md"
              onClick={() => setDialogOpen(true)}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Catat Jadwal</span>
            </Button>
          ) : null}
        </div>
      </div>

      {offlineCachedAt ? (
        <Alert variant="info">
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <AlertDescription>
            Menampilkan data tersimpan di perangkat (mode tanpa sinyal). Anda tetap dapat menambah jadwal baru.
          </AlertDescription>
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="warning">
          <AlertTitle>Perhatian</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {user?.role === "perajin" ? (
        <Tabs
          value={scopeTab}
          onValueChange={(v) => setScopeTab(v as "semua" | "saya")}
        >
          <TabsList>
            <TabsTrigger value="semua">Semua Klaster</TabsTrigger>
            <TabsTrigger value="saya">Bengkel Saya Saja</TabsTrigger>
          </TabsList>
        </Tabs>
      ) : null}

      {loading ? (
        <Skeleton className="h-60 w-full" />
      ) : displayedRows.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <Flame className="h-8 w-8 text-ink-muted" aria-hidden="true" />
            <p className="text-sm font-medium text-ink">
              Belum ada jadwal pengeringan kayu.
            </p>
            {canCreate ? (
              <Button variant="primary" onClick={() => setDialogOpen(true)}>
                Catat Jadwal Pertama
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Bengkel</TableHead>
                  <TableHead>Jenis Kayu</TableHead>
                  <TableHead>Kapasitas</TableHead>
                  <TableHead>Jadwal Kering</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {displayedRows.map((cap) => (
                  <TableRow key={cap.id}>
                    <TableCell>
                      <p className="font-semibold text-ink">{cap.workshop_name}</p>
                      <p className="text-xs text-ink-muted">{cap.cluster_city}</p>
                    </TableCell>
                    <TableCell>
                      <p className="font-medium text-ink">{cap.wood_type}</p>
                      {cap.notes ? (
                        <p className="text-xs text-ink-muted">{cap.notes}</p>
                      ) : null}
                    </TableCell>
                    <TableCell className="font-semibold tabular-nums">
                      {cap.weekly_capacity_units} unit/mg
                    </TableCell>
                    <TableCell className="tabular-nums">
                      <p className="text-sm font-medium text-ink">
                        {cap.drying_days} hari
                      </p>
                      <p className="text-xs text-ink-muted">
                        {formatDateId(cap.drying_start_date)} s.d.{" "}
                        {formatDateId(cap.drying_end_date)}
                      </p>
                    </TableCell>
                    <TableCell>
                      {cap.is_offline_pending ? (
                        <Badge variant="amber">Belum Terkirim (Offline)</Badge>
                      ) : cap.can_edit ? (
                        <Select
                          value={cap.drying_status}
                          onValueChange={(val) =>
                            void handleQuickStatus(
                              cap,
                              val as CapacityRecord["drying_status"]
                            )
                          }
                        >
                          <SelectTrigger
                            aria-label={`Ubah status ${cap.wood_type}`}
                            className="h-8 w-[160px] text-xs"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Sedang Pengeringan">
                              Sedang Pengeringan
                            </SelectItem>
                            <SelectItem value="Siap Produksi">
                              Siap Produksi
                            </SelectItem>
                            <SelectItem value="Penuh">Penuh</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : (
                        <Badge variant={getStatusVariant(cap.drying_status)}>
                          {cap.drying_status}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {cap.can_edit && !cap.is_offline_pending ? (
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Ubah jadwal ${cap.wood_type}`}
                            onClick={() => openEditDialog(cap)}
                          >
                            <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Ubah</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Hapus jadwal ${cap.wood_type}`}
                            onClick={() => void handleDelete(cap)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-danger-fg" aria-hidden="true" />
                          </Button>
                        </div>
                      ) : isPemasok ? (
                        <Button asChild variant="outline" size="sm">
                          <Link
                            href={`/dashboard/batch?workshop=${encodeURIComponent(cap.workshop_id)}`}
                          >
                            Tawarkan Bahan
                          </Link>
                        </Button>
                      ) : (
                        <span className="text-xs text-ink-muted">-</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="grid gap-3 md:hidden">
            {displayedRows.map((cap) => (
              <Card key={cap.id}>
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-ink">{cap.wood_type}</p>
                      <p className="text-xs text-ink-muted">
                        {cap.workshop_name} · {cap.cluster_city}
                      </p>
                    </div>
                    {cap.is_offline_pending ? (
                      <Badge variant="amber">Belum Terkirim</Badge>
                    ) : (
                      <Badge variant={getStatusVariant(cap.drying_status)}>
                        {cap.drying_status}
                      </Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 text-xs">
                    <span className="font-semibold tabular-nums text-ink">
                      {cap.weekly_capacity_units} unit/minggu
                    </span>
                    <span className="tabular-nums text-ink-secondary">
                      {cap.drying_days} hari ({formatDateId(cap.drying_start_date)} s.d.{" "}
                      {formatDateId(cap.drying_end_date)})
                    </span>
                  </div>
                  {cap.can_edit && !cap.is_offline_pending ? (
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1"
                        onClick={() => openEditDialog(cap)}
                      >
                        Ubah
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleDelete(cap)}
                      >
                        Hapus
                      </Button>
                    </div>
                  ) : isPemasok ? (
                    <Button asChild variant="outline" size="sm" className="w-full">
                      <Link
                        href={`/dashboard/batch?workshop=${encodeURIComponent(cap.workshop_id)}`}
                      >
                        Tawarkan Bahan ke Bengkel Ini
                      </Link>
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* Create Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Catat Jadwal Pengeringan Kayu</DialogTitle>
            <DialogDescription>
              Isi 5 kolom singkat berikut. Lama pengeringan kayu standar 14 sampai 21 hari.
            </DialogDescription>
          </DialogHeader>

          {!queue.effectiveOnline ? (
            <Alert variant="warning">
              <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <AlertTitle>Sedang Tanpa Sinyal</AlertTitle>
                <AlertDescription>
                  Jadwal disimpan di perangkat dan otomatis dikirim saat sinyal kembali.
                </AlertDescription>
              </div>
            </Alert>
          ) : null}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {formError ? (
              <Alert variant="error">
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="cap-wood">1. Jenis Kayu</Label>
              <Input
                id="cap-wood"
                name="wood_type"
                autoComplete="off"
                value={woodType}
                onChange={(e) => setWoodType(e.target.value)}
                placeholder="Contoh: Kayu Jati Perhutani Grade A"
                required
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="cap-units">2. Kapasitas per Minggu (unit)</Label>
                <Input
                  id="cap-units"
                  name="weekly_capacity_units"
                  type="number"
                  min={1}
                  max={5000}
                  inputMode="numeric"
                  value={weeklyUnits}
                  onChange={(e) => setWeeklyUnits(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cap-days">3. Lama Pengeringan (14-21 hari)</Label>
                <Input
                  id="cap-days"
                  name="drying_days"
                  type="number"
                  min={14}
                  max={21}
                  inputMode="numeric"
                  value={dryingDays}
                  onChange={(e) => setDryingDays(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cap-start">4. Tanggal Mulai Masuk Oven</Label>
              <Input
                id="cap-start"
                name="drying_start_date"
                type="date"
                value={dryingStart}
                onChange={(e) => setDryingStart(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cap-notes">5. Catatan Tambahan (Opsional)</Label>
              <Textarea
                id="cap-notes"
                name="notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: Ruang oven 2 siap dipakai minggu depan"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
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

      {/* Edit Dialog */}
      <Dialog
        open={editItem !== null}
        onOpenChange={(open) => {
          if (!open) setEditItem(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Ubah Jadwal Kayu</DialogTitle>
            <DialogDescription>
              Perbarui kapasitas, lama pengeringan, atau status kesiapan kayu.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="edit-wood">Jenis Kayu</Label>
              <Input
                id="edit-wood"
                value={editWood}
                onChange={(e) => setEditWood(e.target.value)}
                required
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="edit-units">Kapasitas per Minggu</Label>
                <Input
                  id="edit-units"
                  type="number"
                  min={1}
                  max={5000}
                  value={editUnits}
                  onChange={(e) => setEditUnits(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-days">Lama Pengeringan (14-21 hari)</Label>
                <Input
                  id="edit-days"
                  type="number"
                  min={14}
                  max={21}
                  value={editDays}
                  onChange={(e) => setEditDays(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="edit-start">Tanggal Mulai</Label>
                <Input
                  id="edit-start"
                  type="date"
                  value={editStart}
                  onChange={(e) => setEditStart(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-status">Status Oven</Label>
                <Select
                  value={editStatus}
                  onValueChange={(v) =>
                    setEditStatus(v as CapacityRecord["drying_status"])
                  }
                >
                  <SelectTrigger id="edit-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Sedang Pengeringan">Sedang Pengeringan</SelectItem>
                    <SelectItem value="Siap Produksi">Siap Produksi</SelectItem>
                    <SelectItem value="Penuh">Penuh</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-notes">Catatan</Label>
              <Textarea
                id="edit-notes"
                rows={2}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditItem(null)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Menyimpan…" : "Simpan Perubahan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

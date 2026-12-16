"use client";

import * as React from "react";
import { Flame, Plus, RefreshCw, WifiOff } from "lucide-react";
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
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  useToast,
} from "@/components/ui";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import { formatDateId } from "@/components/dashboard/types";
import { enqueueMutation } from "@/lib/offline-queue";

interface CapacityItem {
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
  drying_status: string;
  notes: string;
  version: number;
  updated_at: string;
}

interface ClusterAggregate {
  cluster_city: string;
  workshop_count: number;
  total_weekly_units: number;
  avg_drying_days: number;
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysPreview(startDate: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return "-";
  const d = new Date(`${startDate}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return "-";
  d.setUTCDate(d.getUTCDate() + days);
  return formatDateId(d.toISOString());
}

function getDryingBadgeTone(status: string) {
  if (status === "Siap Produksi") return "sage" as const;
  if (status === "Penuh") return "crimson" as const;
  return "amber" as const;
}

export default function KapasitasPage() {
  const { user, queue } = useDashboard();
  const { toast } = useToast();

  const [capacities, setCapacities] = React.useState<CapacityItem[]>([]);
  const [aggregates, setAggregates] = React.useState<ClusterAggregate[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  const [woodType, setWoodType] = React.useState("Jati Perhutani Grade A");
  const [weeklyUnits, setWeeklyUnits] = React.useState("30");
  const [dryingDays, setDryingDays] = React.useState("16");
  const [dryingStartDate, setDryingStartDate] = React.useState(getTodayIso);
  const [notes, setNotes] = React.useState("");
  const [formError, setFormError] = React.useState<string | null>(null);

  const canCreate = user?.role === "perajin" || user?.role === "koperasi";

  const loadCapacities = React.useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch("/api/capacities", {
        credentials: "include",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        capacities?: CapacityItem[];
        cluster_aggregates?: ClusterAggregate[];
        error?: string;
      };
      if (!res.ok) {
        setError(json.error ?? "Gagal memuat jadwal kayu.");
        return;
      }
      setCapacities(json.capacities ?? []);
      setAggregates(json.cluster_aggregates ?? []);
    } catch {
      setError("Gagal terhubung ke server.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadCapacities();
  }, [loadCapacities]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const parsedUnits = Number(weeklyUnits);
    const parsedDays = Number(dryingDays);

    if (woodType.trim().length < 2) {
      setFormError("Nama jenis kayu minimal 2 huruf.");
      return;
    }
    if (!Number.isInteger(parsedUnits) || parsedUnits < 1 || parsedUnits > 5000) {
      setFormError("Jumlah kapasitas harus 1 sampai 5000 unit.");
      return;
    }
    if (!Number.isInteger(parsedDays) || parsedDays < 14 || parsedDays > 21) {
      setFormError("Lama pengeringan kayu antara 14 sampai 21 hari.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dryingStartDate)) {
      setFormError("Pilih tanggal mulai yang benar.");
      return;
    }

    const payload = {
      wood_type: woodType.trim(),
      weekly_capacity_units: parsedUnits,
      drying_days: parsedDays,
      drying_start_date: dryingStartDate,
      notes: notes.trim(),
    };

    try {
      setSubmitting(true);

      if (!queue.effectiveOnline) {
        await enqueueMutation({
          entityType: "capacity",
          action: "create",
          payload,
          label: `Jadwal kayu ${payload.wood_type} (${payload.drying_days} hari)`,
        });
        toast({
          title: "Disimpan di perangkat",
          description: "Jadwal kayu akan otomatis terkirim saat sinyal kembali.",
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
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFormError(json.error ?? "Gagal menyimpan jadwal.");
        return;
      }
      toast({
        title: "Jadwal pengeringan tersimpan",
        description: `Pengeringan ${parsedDays} hari berhasil dicatat.`,
        tone: "success",
      });
      setDialogOpen(false);
      setNotes("");
      await loadCapacities();
    } catch {
      await enqueueMutation({
        entityType: "capacity",
        action: "create",
        payload,
        label: `Jadwal kayu ${payload.wood_type} (${payload.drying_days} hari)`,
      });
      toast({
        title: "Sinyal putus, tersimpan offline",
        description: "Data aman di HP dan siap dikirim nanti.",
        tone: "warning",
      });
      setDialogOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ink">
            Jadwal Pengeringan Kayu
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Catat stok mingguan dan jadwal pengeringan 14 sampai 21 hari.
          </p>
        </div>

        <div className="flex items-center gap-2">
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

      {error ? (
        <Alert variant="warning">
          <AlertTitle>Perhatian</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {aggregates.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-3">
          {aggregates.map((agg) => (
            <Card key={agg.cluster_city} className="min-w-0 overflow-hidden">
              <CardContent className="p-5">
                <p className="text-xs font-medium text-ink-muted">
                  {agg.cluster_city} · {agg.workshop_count} bengkel
                </p>
                <p className="mt-1.5 text-2xl font-bold tabular-nums text-ink">
                  {agg.total_weekly_units} unit/minggu
                </p>
                <p className="mt-1 text-xs tabular-nums text-accent-fg">
                  Rata-rata pengeringan {agg.avg_drying_days} hari
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}

      {loading ? (
        <Skeleton className="h-56 w-full" />
      ) : capacities.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-ink-muted">
            Belum ada jadwal pengeringan kayu tercatat.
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
                  <TableHead className="text-right">Kapasitas</TableHead>
                  <TableHead>Lama &amp; Tanggal</TableHead>
                  <TableHead className="text-right">Target Air</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {capacities.map((cap) => (
                  <TableRow key={cap.id}>
                    <TableCell>
                      <p className="font-semibold text-ink">{cap.workshop_name}</p>
                      <p className="text-xs text-ink-muted">{cap.cluster_city}</p>
                    </TableCell>
                    <TableCell>
                      <p className="font-medium text-ink">{cap.wood_type}</p>
                      {cap.notes ? (
                        <p className="max-w-xs truncate text-xs text-ink-muted">
                          {cap.notes}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {cap.weekly_capacity_units} unit
                    </TableCell>
                    <TableCell className="text-xs tabular-nums">
                      <span className="font-semibold text-ink">
                        {cap.drying_days} hari
                      </span>
                      <span className="block text-ink-muted">
                        {formatDateId(cap.drying_start_date)} s.d.{" "}
                        {formatDateId(cap.drying_end_date)}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {cap.moisture_target_pct}%
                    </TableCell>
                    <TableCell>
                      <Badge variant={getDryingBadgeTone(cap.drying_status)}>
                        {cap.drying_status}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="grid min-w-0 gap-3 md:hidden">
            {capacities.map((cap) => (
              <Card key={cap.id} className="min-w-0 overflow-hidden">
                <CardContent className="min-w-0 space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="break-words font-semibold text-ink">
                        {cap.wood_type}
                      </p>
                      <p className="break-words text-xs text-ink-muted">
                        {cap.workshop_name} · {cap.cluster_city}
                      </p>
                    </div>
                    <Badge variant={getDryingBadgeTone(cap.drying_status)}>
                      {cap.drying_status}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-3 gap-2 rounded-lg bg-canvas p-3 text-xs tabular-nums">
                    <div>
                      <span className="block text-ink-muted">Stok/Minggu</span>
                      <span className="font-semibold text-ink">
                        {cap.weekly_capacity_units} unit
                      </span>
                    </div>
                    <div>
                      <span className="block text-ink-muted">Pengeringan</span>
                      <span className="font-semibold text-accent-fg">
                        {cap.drying_days} hari
                      </span>
                    </div>
                    <div>
                      <span className="block text-ink-muted">Target Air</span>
                      <span className="font-semibold text-ink">
                        {cap.moisture_target_pct}%
                      </span>
                    </div>
                  </div>
                  <p className="text-xs tabular-nums text-ink-secondary">
                    Perkiraan selesai: {formatDateId(cap.drying_end_date)}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Flame className="h-5 w-5 text-accent-fg" aria-hidden="true" />
              <span>Catat Jadwal Pengeringan</span>
            </DialogTitle>
            <DialogDescription>
              Isi 5 kolom singkat di bawah ini. Data tetap tersimpan bila sinyal
              hilang.
            </DialogDescription>
          </DialogHeader>

          {!queue.effectiveOnline ? (
            <Alert variant="warning">
              <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <AlertTitle>Sedang Offline</AlertTitle>
                <AlertDescription>
                  Catatan akan disimpan di HP dan dikirim saat terhubung lagi.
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
              <Label htmlFor="cap-wood-type">1. Jenis Kayu</Label>
              <Input
                id="cap-wood-type"
                name="wood_type"
                autoComplete="off"
                value={woodType}
                onChange={(e) => setWoodType(e.target.value)}
                placeholder="Contoh: Jati Grade A"
                required
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="cap-weekly-units">
                  2. Kapasitas per Minggu (unit)
                </Label>
                <Input
                  id="cap-weekly-units"
                  name="weekly_capacity_units"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={5000}
                  value={weeklyUnits}
                  onChange={(e) => setWeeklyUnits(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cap-drying-days">
                  3. Lama Pengeringan (14-21 hari)
                </Label>
                <Input
                  id="cap-drying-days"
                  name="drying_days"
                  type="number"
                  inputMode="numeric"
                  min={14}
                  max={21}
                  value={dryingDays}
                  onChange={(e) => setDryingDays(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cap-start-date">4. Tanggal Mulai Masuk Oven</Label>
              <Input
                id="cap-start-date"
                name="drying_start_date"
                type="date"
                value={dryingStartDate}
                onChange={(e) => setDryingStartDate(e.target.value)}
                required
              />
              <p className="text-xs tabular-nums text-ink-muted">
                Perkiraan siap dipakai:{" "}
                {addDaysPreview(dryingStartDate, Number(dryingDays) || 14)}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cap-notes">5. Catatan Tambahan (Opsional)</Label>
              <Textarea
                id="cap-notes"
                name="notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: Ruang oven 2, kadar air awal sekitar 22%"
                className="min-h-[76px]"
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
    </div>
  );
}

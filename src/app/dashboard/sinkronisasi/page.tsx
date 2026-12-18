"use client";

import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Trash2,
  UploadCloud,
} from "lucide-react";
import {
  Alert,
  AlertDescription,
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
  Skeleton,
  Switch,
  useToast,
} from "@/components/ui";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import { formatDateTimeId } from "@/components/dashboard/types";
import {
  isOfflineApiResponse,
  loadCachedResource,
  saveCachedResource,
} from "@/lib/offline-cache";
import {
  clearPendingMutations,
  removePendingMutation,
  reportNetworkOffline,
  reportNetworkOnline,
  subscribeSyncComplete,
} from "@/lib/offline-queue";

interface ServerSyncItem {
  id: string;
  client_uuid: string;
  entity_type: string;
  entity_label?: string;
  actor_name?: string;
  actor_role?: string;
  base_version?: number | null;
  server_version?: number | null;
  client_updated_at?: string;
  conflict_reason: string;
  payload: Record<string, unknown>;
  server_snapshot?: Record<string, unknown> | null;
  status: "applied" | "conflict_pending" | "resolved_client" | "resolved_server";
}

const ENTITY_LABELS_ID: Record<string, string> = {
  order: "Pesanan",
  capacity: "Jadwal Kayu",
  batch: "Asal Bahan",
  qc: "Cek Mutu",
  hpp: "Catatan Modal",
};

const FIELD_LABELS_ID: Record<string, string> = {
  status: "Status",
  qty: "Jumlah (unit)",
  rework_notes: "Catatan Perbaikan",
  notes: "Catatan",
  wood_type: "Jenis Kayu",
  weekly_capacity_units: "Kapasitas / Minggu",
  drying_days: "Lama Kering (hari)",
  drying_status: "Status Oven",
  wood_or_material: "Jenis Bahan",
  supplier_name: "Pemasok",
  volume_m3: "Volume (m³)",
  legality_status: "Status Legalitas",
  order_code: "Kode Pesanan",
  workshop_name: "Bengkel",
  target_delivery_date: "Target Kirim",
  version: "Versi",
};

function renderPayloadEntries(obj: Record<string, unknown> | null | undefined) {
  if (!obj) return null;
  const entries = Object.entries(obj).filter(
    ([k, v]) =>
      v !== null &&
      v !== undefined &&
      v !== "" &&
      k !== "media_upload" &&
      k !== "updated_at"
  );
  if (entries.length === 0) {
    return <p className="text-xs text-ink-muted">Tidak ada rincian kolom.</p>;
  }
  return (
    <dl className="space-y-1 text-xs">
      {entries.map(([key, val]) => (
        <div key={key} className="flex justify-between gap-3">
          <dt className="text-ink-muted">{FIELD_LABELS_ID[key] ?? key}</dt>
          <dd className="text-right font-medium text-ink">
            {typeof val === "object" ? JSON.stringify(val) : String(val)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export default function SinkronisasiPage() {
  const {
    user,
    queue,
    offlineReadyAt,
    isWarmingOffline,
    warmOfflineNow,
    toggleSimulatedOffline,
    triggerSync,
  } = useDashboard();
  const { toast } = useToast();

  const [serverConflicts, setServerConflicts] = React.useState<ServerSyncItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [resolvingId, setResolvingId] = React.useState<string | null>(null);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = React.useState<
    { type: "all" } | { type: "one"; clientId: string; label: string } | null
  >(null);

  const isKoperasi = user?.role === "koperasi";

  const loadServerSync = React.useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/sync", {
        credentials: "include",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        conflicts?: ServerSyncItem[];
        offline?: boolean;
      };
      if (isOfflineApiResponse(res, json as Record<string, unknown>)) {
        reportNetworkOffline();
        const cached = await loadCachedResource<ServerSyncItem[]>(
          user?.id,
          "sync_conflicts"
        );
        if (cached) setServerConflicts(cached.data);
        return;
      }
      if (!res.ok) return;
      reportNetworkOnline();
      const conflicts = json.conflicts ?? [];
      setServerConflicts(conflicts);
      if (user?.id) {
        void saveCachedResource(user.id, "sync_conflicts", conflicts);
      }
    } catch {
      reportNetworkOffline();
      const cached = await loadCachedResource<ServerSyncItem[]>(
        user?.id,
        "sync_conflicts"
      );
      if (cached) setServerConflicts(cached.data);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  React.useEffect(() => {
    if (!user?.id) return;
    void loadServerSync();
  }, [loadServerSync, user?.id]);

  React.useEffect(() => {
    return subscribeSyncComplete((res) => {
      if (res.appliedCount > 0 || res.conflictCount > 0) {
        void loadServerSync();
      }
    });
  }, [loadServerSync]);

  const handleFlushSync = async () => {
    const result = await triggerSync(false);
    if (!result.errorMessage && !result.skippedOffline) {
      await loadServerSync();
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteTarget) return;
    if (confirmDeleteTarget.type === "all") {
      await clearPendingMutations();
      toast({ title: "Antrean perangkat dibersihkan", tone: "info" });
    } else {
      await removePendingMutation(confirmDeleteTarget.clientId);
      toast({ title: "Catatan tertunda dihapus", tone: "info" });
    }
    setConfirmDeleteTarget(null);
  };

  const handleResolveConflict = async (
    id: string,
    resolution: "resolved_client" | "resolved_server"
  ) => {
    try {
      setResolvingId(id);
      const res = await fetch("/api/sync", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id, resolution }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({
          title: "Gagal memilih versi",
          description: json.error ?? "Hanya pengurus koperasi yang dapat memilih.",
          tone: "error",
        });
        return;
      }
      toast({
        title: "Konflik diselesaikan",
        description:
          resolution === "resolved_client"
            ? "Catatan dari HP perajin dipakai."
            : "Catatan di server tetap dipertahankan.",
        tone: "success",
      });
      await loadServerSync();
    } catch {
      toast({
        title: "Gagal terhubung",
        description: "Periksa koneksi internet Anda.",
        tone: "error",
      });
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ink">
            Data Tanpa Sinyal
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            {queue.effectiveOnline
              ? "Perangkat terhubung ke server."
              : queue.simulatedOffline
                ? "Mode uji tanpa sinyal aktif. Catatan disimpan di perangkat sampai dimatikan."
                : !queue.navigatorOnline
                  ? "Perangkat sedang tanpa internet. Semua catatan aman di HP dan dikirim otomatis saat terhubung."
                  : "Server belum terjangkau. Aplikasi tetap bisa dipakai offline dan akan menyinkronkan otomatis saat terhubung kembali."}
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          onClick={() => void handleFlushSync()}
          disabled={
            queue.isSyncing ||
            queue.pendingCount === 0 ||
            !queue.effectiveOnline
          }
          className="self-start sm:self-auto"
        >
          <UploadCloud className="h-4 w-4" aria-hidden="true" />
          <span>
            {queue.isSyncing
              ? "Mengirim…"
              : `Kirim Data Sekarang (${queue.pendingCount})`}
          </span>
        </Button>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <p className="text-sm font-semibold text-ink">
                Kesiapan Mode Offline
              </p>
              <Badge variant={offlineReadyAt ? "sage" : "outline"}>
                {offlineReadyAt ? "Siap Offline" : "Menyiapkan"}
              </Badge>
            </div>
            <p className="text-xs text-ink-muted">
              {offlineReadyAt
                ? `Halaman & data terakhir disimpan lokal: ${formatDateTimeId(offlineReadyAt)} (${queue.storageMode === "indexeddb" ? "IndexedDB" : queue.storageMode}).`
                : "Aplikasi menyimpan halaman dan data kerja ke perangkat agar tetap bisa dipakai tanpa internet."}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isWarmingOffline || !queue.effectiveOnline}
            onClick={async () => {
              await warmOfflineNow();
              toast({
                title: "Cache offline diperbarui",
                description:
                  "Seluruh halaman dan data peran Anda siap digunakan tanpa internet.",
                tone: "success",
              });
            }}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isWarmingOffline ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>
              {isWarmingOffline ? "Menyimpan…" : "Perbarui Cache Offline"}
            </span>
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <label
              htmlFor="sync-sim-offline"
              className="cursor-pointer text-sm font-semibold text-ink"
            >
              Mode Uji Tanpa Sinyal
            </label>
            <p className="text-xs text-ink-muted">
              Aktifkan bila ingin mencoba mencatat data tanpa internet. Matikan kembali untuk mengirim otomatis.
            </p>
          </div>
          <Switch
            id="sync-sim-offline"
            checked={queue.simulatedOffline}
            onCheckedChange={(checked) => void toggleSimulatedOffline(checked)}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">
              Menunggu Dikirim ({queue.pendingCount})
            </CardTitle>
            <CardDescription>
              {queue.lastSyncAt
                ? `Terakhir dikirim: ${formatDateTimeId(queue.lastSyncAt)}`
                : "Data yang dibuat saat tanpa sinyal akan muncul di sini."}
            </CardDescription>
          </div>
          {queue.pendingCount > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setConfirmDeleteTarget({ type: "all" })}
            >
              <Trash2 className="h-4 w-4 text-danger-fg" aria-hidden="true" />
              <span>Hapus Semua</span>
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          {queue.pending.length === 0 ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-success-border bg-success-bg px-4 py-4 text-sm text-success-fg">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Semua catatan di perangkat sudah terkirim.</span>
            </div>
          ) : (
            <div className="space-y-3">
              {queue.pending.map((item) => (
                <div
                  key={item.clientId}
                  className="flex flex-col gap-3 rounded-xl border border-border bg-canvas p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="amber">
                        {ENTITY_LABELS_ID[item.entityType] ?? item.entityType}
                      </Badge>
                      <p className="text-sm font-semibold text-ink">
                        {item.label ?? item.entityType}
                      </p>
                    </div>
                    <p className="text-xs tabular-nums text-ink-muted">
                      Dicatat: {formatDateTimeId(item.clientUpdatedAt)}
                    </p>
                    {item.lastError ? (
                      <p className="text-xs font-medium text-danger-fg">
                        {item.lastError}
                      </p>
                    ) : null}
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setConfirmDeleteTarget({
                        type: "one",
                        clientId: item.clientId,
                        label: item.label ?? item.entityType,
                      })
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Hapus</span>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {isKoperasi || serverConflicts.length > 0 ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <AlertTriangle
                  className="h-5 w-5 text-warning-fg"
                  aria-hidden="true"
                />
                <span>Perlu Dicocokkan ({serverConflicts.length})</span>
              </CardTitle>
              <CardDescription>
                Bandingkan catatan dari HP perajin dan data server sebelum menentukan mana yang dipakai.
              </CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadServerSync()}
              disabled={loading}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>Muat Ulang</span>
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {!isKoperasi && serverConflicts.length > 0 ? (
              <Alert variant="info">
                <AlertDescription>
                  Hanya pengurus koperasi yang dapat memilih penyelesaian perbedaan data.
                </AlertDescription>
              </Alert>
            ) : null}

            {loading ? (
              <Skeleton className="h-28 w-full" />
            ) : serverConflicts.length === 0 ? (
              <p className="text-sm text-ink-muted">
                Tidak ada perbedaan data yang perlu ditinjau.
              </p>
            ) : (
              serverConflicts.map((conflict) => (
                <div
                  key={conflict.id}
                  className="space-y-4 rounded-xl border border-danger-border bg-danger-bg p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="crimson">Perbedaan Data</Badge>
                      <Badge variant="outline">
                        {ENTITY_LABELS_ID[conflict.entity_type] ?? conflict.entity_type}
                      </Badge>
                      <span className="text-sm font-semibold text-ink">
                        {conflict.entity_label ?? conflict.entity_type}
                      </span>
                    </div>
                    <span className="text-xs text-ink-muted">
                      Dikirim oleh {conflict.actor_name ?? "Pengguna"}
                    </span>
                  </div>

                  <p className="text-xs font-medium text-ink">
                    {conflict.conflict_reason}
                  </p>

                  {/* Side-by-side comparison so Koperasi never resolves blind! */}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-lg border border-border bg-surface p-3">
                      <p className="mb-2 text-xs font-semibold text-warning-fg">
                        Catatan dari HP Perajin (Versi {conflict.base_version ?? "?"})
                      </p>
                      {renderPayloadEntries(conflict.payload)}
                    </div>
                    <div className="rounded-lg border border-border bg-surface p-3">
                      <p className="mb-2 text-xs font-semibold text-accent-fg">
                        Data Server Saat Ini (Versi {conflict.server_version ?? "?"})
                      </p>
                      {conflict.server_snapshot ? (
                        renderPayloadEntries(conflict.server_snapshot)
                      ) : (
                        <p className="text-xs text-ink-muted">
                          Data server tidak tersedia.
                        </p>
                      )}
                    </div>
                  </div>

                  {isKoperasi ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={resolvingId === conflict.id}
                        onClick={() =>
                          void handleResolveConflict(
                            conflict.id,
                            "resolved_client"
                          )
                        }
                      >
                        Pakai Catatan HP
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={resolvingId === conflict.id}
                        onClick={() =>
                          void handleResolveConflict(
                            conflict.id,
                            "resolved_server"
                          )
                        }
                      >
                        Pertahankan Data Server
                      </Button>
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Confirmation dialog before wiping offline pending data */}
      <Dialog
        open={confirmDeleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDeleteTarget(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Hapus Catatan Belum Terkirim?</DialogTitle>
            <DialogDescription>
              {confirmDeleteTarget?.type === "all"
                ? "Semua catatan di antrean perangkat yang belum dikirim ke server akan dihapus permanen."
                : `Catatan "${confirmDeleteTarget?.label ?? ""}" akan dihapus permanen sebelum dikirim ke server.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmDeleteTarget(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => void handleConfirmDelete()}
            >
              Ya, Hapus
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

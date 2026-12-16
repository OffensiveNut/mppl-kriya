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
  Skeleton,
  Switch,
  useToast,
} from "@/components/ui";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import { formatDateTimeId } from "@/components/dashboard/types";
import {
  clearPendingMutations,
  removePendingMutation,
} from "@/lib/offline-queue";

interface ServerSyncItem {
  id: string;
  client_uuid: string;
  entity_type: string;
  conflict_reason: string;
  payload: Record<string, unknown>;
  status: "applied" | "conflict_pending" | "resolved_client" | "resolved_server";
}

export default function SinkronisasiPage() {
  const { user, queue, toggleSimulatedOffline, triggerSync } = useDashboard();
  const { toast } = useToast();

  const [serverConflicts, setServerConflicts] = React.useState<ServerSyncItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [resolvingId, setResolvingId] = React.useState<string | null>(null);

  const isKoperasi = user?.role === "koperasi";

  const loadServerSync = React.useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/sync", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = (await res.json().catch(() => ({}))) as {
        conflicts?: ServerSyncItem[];
      };
      setServerConflicts(json.conflicts ?? []);
    } catch {
      // Tetap tampilkan antrean di perangkat saat offline.
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadServerSync();
  }, [loadServerSync]);

  const handleFlushSync = async () => {
    const result = await triggerSync(true);
    if (!result.errorMessage) {
      await loadServerSync();
    }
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
            Data Offline
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            {queue.effectiveOnline
              ? "Perangkat terhubung ke server."
              : "Sedang offline. Catatan Anda tetap aman di perangkat ini."}
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          onClick={() => void handleFlushSync()}
          disabled={queue.isSyncing || queue.pendingCount === 0}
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
          <div>
            <label
              htmlFor="sync-sim-offline"
              className="cursor-pointer text-sm font-semibold text-ink"
            >
              Mode Uji Offline
            </label>
            <p className="text-xs text-ink-muted">
              Aktifkan bila ingin mencoba mencatat data tanpa internet terlebih dahulu.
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
                : "Data yang dibuat saat offline akan muncul di sini."}
            </CardDescription>
          </div>
          {queue.pendingCount > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void clearPendingMutations()}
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
                    <p className="text-sm font-semibold text-ink">
                      {item.label ?? item.entityType}
                    </p>
                    <p className="text-xs tabular-nums text-ink-muted">
                      Dicatat: {formatDateTimeId(item.clientUpdatedAt)}
                    </p>
                    {item.lastError ? (
                      <p className="text-xs text-danger-fg">{item.lastError}</p>
                    ) : null}
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void removePendingMutation(item.clientId)}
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

      {(isKoperasi || serverConflicts.length > 0) ? (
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
                Pengurus koperasi memilih data mana yang dipakai bila terjadi perbedaan.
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
          <CardContent className="space-y-3">
            {!isKoperasi && serverConflicts.length > 0 ? (
              <Alert variant="info">
                <AlertDescription>
                  Hanya pengurus koperasi yang dapat memilih penyelesaian konflik data.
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
                  className="space-y-3 rounded-xl border border-danger-border bg-danger-bg p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant="crimson">Perbedaan Data</Badge>
                    <span className="text-xs text-ink-muted">
                      {conflict.entity_type}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-ink">
                    {conflict.conflict_reason}
                  </p>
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
    </div>
  );
}

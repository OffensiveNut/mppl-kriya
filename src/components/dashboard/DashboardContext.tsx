"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui";
import {
  clearUserReadCache,
  isOfflineApiResponse,
  loadCachedResource,
  saveCachedResource,
} from "@/lib/offline-cache";
import {
  flushQueue,
  getQueueSnapshot,
  reportNetworkOffline,
  reportNetworkOnline,
  setActiveQueueUser,
  setSimulatedOffline,
  subscribeQueueState,
  subscribeSyncComplete,
  type FlushQueueResult,
  type OfflineQueueSnapshot,
} from "@/lib/offline-queue";
import {
  warmOfflineAppForUser,
  type OfflineWarmupMeta,
} from "@/lib/offline-warmup";
import type { SessionUser } from "./types";

interface KriyaAndroidWindow extends Window {
  KriyaAndroid?: {
    clearOfflineMirror?: () => void;
    getServerConfig?: () => string;
    changeServer?: () => void;
    retry?: () => void;
  };
}

interface DashboardContextValue {
  user: SessionUser | null;
  userLoading: boolean;
  userError: string | null;
  refreshUser: () => Promise<boolean>;
  logout: () => Promise<void>;
  queue: OfflineQueueSnapshot;
  offlineReadyAt: string | null;
  isWarmingOffline: boolean;
  warmOfflineNow: () => Promise<void>;
  toggleSimulatedOffline: (offline: boolean) => Promise<void>;
  triggerSync: (force?: boolean) => Promise<FlushQueueResult>;
}

const DEFAULT_QUEUE_SNAPSHOT: OfflineQueueSnapshot = {
  pending: [],
  pendingCount: 0,
  conflicts: [],
  navigatorOnline: true,
  serverReachable: true,
  simulatedOffline: false,
  effectiveOnline: true,
  isSyncing: false,
  lastSyncAt: null,
  storageMode: "memory",
};

const DashboardContext = React.createContext<DashboardContextValue | null>(null);

function normalizeSessionUser(raw: unknown): SessionUser | null {
  if (!raw || typeof raw !== "object") return null;
  const root = raw as Record<string, unknown>;
  const candidate =
    root.user && typeof root.user === "object"
      ? (root.user as Record<string, unknown>)
      : root;
  if (!candidate.id && !candidate.email) return null;
  return {
    id: String(candidate.id ?? candidate.email ?? "usr"),
    email: String(candidate.email ?? ""),
    name: String(candidate.name ?? candidate.full_name ?? "Pengguna KriyaEkspor"),
    role: String(candidate.role ?? "perajin"),
    workshopId: (candidate.workshop_id ?? candidate.workshopId ?? null) as string | null,
    workshopName: (candidate.workshop_name ?? candidate.workshopName ?? null) as string | null,
    clusterCity: (candidate.cluster_city ?? candidate.clusterCity ?? null) as string | null,
    phone: (candidate.phone ?? null) as string | null,
    craftSpecialty: (candidate.craft_specialty ?? candidate.craftSpecialty ?? null) as string | null,
    literacyTier: (candidate.literacy_tier ?? candidate.literacyTier ?? null) as string | null,
  };
}

export function DashboardProvider({
  initialUser = null,
  children,
}: {
  initialUser?: SessionUser | null;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { toast } = useToast();

  const [user, setUser] = React.useState<SessionUser | null>(initialUser);
  const [userLoading, setUserLoading] = React.useState(!initialUser);
  const [userError, setUserError] = React.useState<string | null>(null);
  const [queue, setQueue] = React.useState<OfflineQueueSnapshot>(
    DEFAULT_QUEUE_SNAPSHOT
  );
  const [offlineReadyAt, setOfflineReadyAt] = React.useState<string | null>(null);
  const [isWarmingOffline, setIsWarmingOffline] = React.useState(false);
  const warmupAbortRef = React.useRef<AbortController | null>(null);
  const warmupTimerRef = React.useRef<number | null>(null);

  const warmOfflineNow = React.useCallback(async () => {
    if (!user?.id) return;
    if (warmupTimerRef.current !== null) {
      window.clearTimeout(warmupTimerRef.current);
      warmupTimerRef.current = null;
    }
    warmupAbortRef.current?.abort();
    const controller = new AbortController();
    warmupAbortRef.current = controller;
    setIsWarmingOffline(true);
    try {
      const meta = await warmOfflineAppForUser(user, {
        force: true,
        signal: controller.signal,
      });
      if (!controller.signal.aborted && meta?.warmedAt) {
        setOfflineReadyAt(meta.warmedAt);
      }
    } finally {
      if (warmupAbortRef.current === controller) {
        setIsWarmingOffline(false);
      }
    }
  }, [user]);

  React.useEffect(() => {
    setActiveQueueUser(user?.id ?? null);
    if (!user?.id) return;

    void saveCachedResource(user.id, "profile", user);
    let cancelled = false;

    void loadCachedResource<OfflineWarmupMeta>(user.id, "offline_meta").then(
      (cached) => {
        if (!cancelled && cached?.data?.warmedAt) {
          setOfflineReadyAt(cached.data.warmedAt);
        }
      }
    );

    // Schedule idle background offline warmup after initial paint (zero Lighthouse impact)
    warmupTimerRef.current = window.setTimeout(() => {
      warmupTimerRef.current = null;
      if (cancelled || warmupAbortRef.current) return;
      const run = () => {
        if (cancelled || warmupAbortRef.current) return;
        const controller = new AbortController();
        warmupAbortRef.current = controller;
        setIsWarmingOffline(true);
        void warmOfflineAppForUser(user, { signal: controller.signal })
          .then((meta) => {
            if (!cancelled && !controller.signal.aborted && meta?.warmedAt) {
              setOfflineReadyAt(meta.warmedAt);
            }
          })
          .finally(() => {
            if (!cancelled && warmupAbortRef.current === controller) {
              warmupAbortRef.current = null;
              setIsWarmingOffline(false);
            }
          });
      };
      if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(run, { timeout: 2500 });
      } else {
        run();
      }
    }, 5000);

    return () => {
      cancelled = true;
      if (warmupTimerRef.current !== null) {
        window.clearTimeout(warmupTimerRef.current);
        warmupTimerRef.current = null;
      }
      warmupAbortRef.current?.abort();
      warmupAbortRef.current = null;
    };
  }, [user]);

  const refreshUser = React.useCallback(async (): Promise<boolean> => {
    try {
      setUserLoading(true);
      setUserError(null);
      const res = await fetch("/api/auth/me", {
        credentials: "include",
        cache: "no-store",
      });
      if (res.status === 401) {
        setUser(null);
        router.replace("/login");
        return false;
      }
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (isOfflineApiResponse(res, data)) {
        reportNetworkOffline();
        if (user?.id) {
          const cached = await loadCachedResource<SessionUser>(user.id, "profile");
          if (cached) {
            setUser(cached.data);
          }
        }
        setUserError(
          "Sedang tanpa sinyal. Data tersimpan di perangkat tetap dapat digunakan."
        );
        return false;
      }
      if (!res.ok) {
        setUserError("Gagal memuat data akun dari server.");
        return false;
      }
      reportNetworkOnline();
      const parsed = normalizeSessionUser(data);
      if (!parsed) {
        router.replace("/login");
        return false;
      }
      setUser(parsed);
      return true;
    } catch {
      reportNetworkOffline();
      if (user?.id) {
        const cached = await loadCachedResource<SessionUser>(user.id, "profile");
        if (cached) {
          setUser(cached.data);
        }
      }
      setUserError(
        "Koneksi terputus saat memuat profil. Data tersimpan di perangkat tetap dapat digunakan."
      );
      return false;
    } finally {
      setUserLoading(false);
    }
  }, [router, user?.id]);

  React.useEffect(() => {
    if (!initialUser) {
      void refreshUser();
    }
  }, [initialUser, refreshUser]);

  React.useEffect(() => {
    let active = true;
    void getQueueSnapshot().then((snap) => {
      if (active) setQueue(snap);
    });
    const unsubscribe = subscribeQueueState((snap) => {
      if (active) setQueue(snap);
    });
    const unsubscribeSync = subscribeSyncComplete((res) => {
      if (!active) return;
      if (res.appliedCount > 0) {
        toast({
          title: "Sinkronisasi otomatis selesai",
          description: `${res.appliedCount} catatan offline berhasil dikirim ke server.${
            res.conflictCount > 0
              ? ` ${res.conflictCount} perbedaan menunggu pilihan koperasi.`
              : ""
          }`,
          tone: res.conflictCount > 0 ? "warning" : "success",
        });
      }
    });
    return () => {
      active = false;
      unsubscribe();
      unsubscribeSync();
    };
  }, [toast]);

  const logout = React.useCallback(async () => {
    // Abort any in-flight background warmup & cancel SW WARM_ROUTES BEFORE invalidating session cookie
    warmupAbortRef.current?.abort();
    warmupAbortRef.current = null;
    if (
      typeof navigator !== "undefined" &&
      "serviceWorker" in navigator &&
      navigator.serviceWorker.controller
    ) {
      navigator.serviceWorker.controller.postMessage({
        type: "CLEAR_USER_CACHES",
      });
    }
    const currentId = user?.id;
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });
    } catch {
      // Tetap arahkan ke halaman masuk meski jaringan terputus.
    }
    if (currentId) {
      await clearUserReadCache(currentId);
    }
    if (typeof window !== "undefined") {
      (window as KriyaAndroidWindow).KriyaAndroid?.clearOfflineMirror?.();
    }
    setActiveQueueUser(null);
    router.replace("/login");
    router.refresh();
  }, [router, user?.id]);

  const toggleSimulatedOffline = React.useCallback(
    async (offline: boolean) => {
      await setSimulatedOffline(offline);
      toast({
        title: offline
          ? "Mode Tanpa Sinyal aktif"
          : "Kembali terhubung ke server",
        description: offline
          ? "Catatan baru disimpan di perangkat dan dikirim otomatis saat terhubung."
          : "Antrean catatan perangkat siap dikirim otomatis.",
        tone: offline ? "warning" : "success",
      });
    },
    [toast]
  );

  const triggerSync = React.useCallback(
    async (force = false) => {
      const result = await flushQueue({ force });
      if (result.skippedOffline) {
        toast({
          title: "Masih dalam mode Tanpa Sinyal",
          description:
            result.errorMessage ??
            `${result.pendingCount} catatan tetap tersimpan aman di perangkat.`,
          tone: "warning",
        });
      } else if (result.errorMessage) {
        toast({
          title: "Sebagian data tertunda",
          description: result.errorMessage,
          tone: "error",
        });
      } else if (result.appliedCount > 0 || result.conflictCount > 0) {
        toast({
          title: "Pengiriman data selesai",
          description: `${result.appliedCount} data terkirim, ${result.conflictCount} perbedaan menunggu pilihan koperasi.`,
          tone: result.conflictCount > 0 ? "warning" : "success",
        });
      } else {
        toast({
          title: "Semua data sudah terkirim",
          description: "Tidak ada catatan yang menunggu.",
          tone: "info",
        });
      }
      return result;
    },
    [toast]
  );

  return (
    <DashboardContext.Provider
      value={{
        user,
        userLoading,
        userError,
        refreshUser,
        logout,
        queue,
        offlineReadyAt,
        isWarmingOffline,
        warmOfflineNow,
        toggleSimulatedOffline,
        triggerSync,
      }}
    >
      {children}
    </DashboardContext.Provider>
  );
}

export function useDashboard(): DashboardContextValue {
  const ctx = React.useContext(DashboardContext);
  if (!ctx) {
    throw new Error("useDashboard harus dipakai di dalam DashboardProvider.");
  }
  return ctx;
}

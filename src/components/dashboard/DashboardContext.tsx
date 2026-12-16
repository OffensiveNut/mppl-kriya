"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  flushQueue,
  getQueueSnapshot,
  setSimulatedOffline,
  subscribeQueueState,
  type FlushQueueResult,
  type OfflineQueueSnapshot,
} from "@/lib/offline-queue";
import { useToast } from "@/components/ui";
import type { SessionUser } from "./types";

interface DashboardContextValue {
  user: SessionUser | null;
  userLoading: boolean;
  userError: string | null;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
  queue: OfflineQueueSnapshot;
  toggleSimulatedOffline: (offline: boolean) => Promise<void>;
  triggerSync: (force?: boolean) => Promise<FlushQueueResult>;
}

const initialQueueSnapshot: OfflineQueueSnapshot = {
  pending: [],
  pendingCount: 0,
  conflicts: [],
  navigatorOnline: true,
  simulatedOffline: false,
  effectiveOnline: true,
  isSyncing: false,
  lastSyncAt: null,
  storageMode: "indexeddb",
};

const DashboardContext = React.createContext<DashboardContextValue | null>(null);

function normalizeSessionUser(raw: unknown): SessionUser | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const u =
    r.user && typeof r.user === "object"
      ? (r.user as Record<string, unknown>)
      : r;
  const id = String(u.id ?? u.userId ?? u.user_id ?? "");
  if (!id) return null;
  return {
    id,
    email: String(u.email ?? ""),
    name: String(u.name ?? u.fullName ?? u.full_name ?? "Pengguna"),
    role: String(u.role ?? "perajin"),
    workshopId: (u.workshopId ?? u.workshop_id ?? null) as string | null,
    workshopName: (u.workshopName ?? u.workshop_name ?? null) as string | null,
    clusterCity: (u.clusterCity ?? u.cluster_city ?? null) as string | null,
    phone: (u.phone ?? null) as string | null,
    craftSpecialty: (u.craftSpecialty ?? u.craft_specialty ?? null) as string | null,
    literacyTier: (u.literacyTier ?? u.literacy_tier ?? null) as string | null,
  };
}

export function DashboardProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { toast } = useToast();
  const [user, setUser] = React.useState<SessionUser | null>(null);
  const [userLoading, setUserLoading] = React.useState(true);
  const [userError, setUserError] = React.useState<string | null>(null);
  const [queue, setQueue] = React.useState<OfflineQueueSnapshot>(
    initialQueueSnapshot
  );

  const refreshUser = React.useCallback(async () => {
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
        return;
      }
      const data = (await res.json().catch(() => null)) as unknown;
      if (!res.ok) {
        setUserError("Gagal memuat sesi pengguna.");
        return;
      }
      const parsed = normalizeSessionUser(data);
      if (!parsed) {
        router.replace("/login");
        return;
      }
      setUser(parsed);
    } catch {
      setUserError(
        "Koneksi bermasalah saat memuat profil sesi. Mode luring tetap aktif."
      );
    } finally {
      setUserLoading(false);
    }
  }, [router]);

  React.useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  React.useEffect(() => {
    let active = true;
    void getQueueSnapshot().then((snap) => {
      if (active) setQueue(snap);
    });
    const unsubscribe = subscribeQueueState((snap) => {
      if (active) setQueue(snap);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const logout = React.useCallback(async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });
    } catch {
      // Tetap arahkan ke halaman masuk meski jaringan terputus.
    }
    setUser(null);
    router.replace("/login");
    router.refresh();
  }, [router]);

  const toggleSimulatedOffline = React.useCallback(
    async (offline: boolean) => {
      await setSimulatedOffline(offline);
      toast({
        title: offline ? "Simulasi luring aktif" : "Mode daring kembali aktif",
        description: offline
          ? "Perubahan formulir disimpan ke antrean perangkat."
          : "Koneksi siap mengirim antrean yang tertunda.",
        tone: offline ? "warning" : "success",
      });
    },
    [toast]
  );

  const triggerSync = React.useCallback(
    async (force = false) => {
      const result = await flushQueue({ force });
      if (result.skippedOffline && !result.errorMessage) {
        toast({
          title: "Masih dalam mode luring",
          description: `${result.pendingCount} data tetap tersimpan aman di perangkat.`,
          tone: "warning",
        });
      } else if (result.errorMessage) {
        toast({
          title: "Sinkronisasi tertunda",
          description: result.errorMessage,
          tone: "error",
        });
      } else if (result.appliedCount > 0 || result.conflictCount > 0) {
        toast({
          title: "Sinkronisasi selesai",
          description: `${result.appliedCount} data terkirim, ${result.conflictCount} bentrokan perlu tinjau koperasi.`,
          tone: result.conflictCount > 0 ? "warning" : "success",
        });
      } else {
        toast({
          title: "Semua data sudah sinkron",
          description: "Tidak ada antrean yang menunggu.",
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

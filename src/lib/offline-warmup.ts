"use client";

import type { SessionUser } from "@/components/dashboard/types";
import {
  loadClusterLeadTimeChart,
  loadFurniture3DViewer,
  loadMarginTrendChart,
} from "@/components/dashboard/lazy-loaders";
import {
  isOfflineApiResponse,
  loadCachedResource,
  saveCachedResource,
} from "@/lib/offline-cache";

export interface OfflineWarmupMeta {
  warmedAt: string;
  routesCount: number;
  datasetsCount: number;
}

const WARMUP_TTL_MS = 5 * 60 * 1000;
let warmupInFlight: Promise<OfflineWarmupMeta | null> | null = null;

export function getOfflineRoutesForRole(role?: string | null): string[] {
  const base = [
    "/dashboard",
    "/dashboard/sinkronisasi",
    "/dashboard/pengaturan",
  ];
  switch (role) {
    case "pemasok":
      return [...base, "/dashboard/batch", "/dashboard/kapasitas"];
    case "eksportir":
      return [
        ...base,
        "/dashboard/katalog",
        "/dashboard/pesanan",
        "/dashboard/batch",
        "/dashboard/kapasitas",
        "/dashboard/pengiriman",
      ];
    case "desainer":
      return [...base, "/dashboard/katalog", "/dashboard/pesanan"];
    case "verifikator":
      return [...base, "/dashboard/batch"];
    case "koperasi":
      return [
        ...base,
        "/dashboard/batch",
        "/dashboard/pesanan",
        "/dashboard/pengiriman",
        "/dashboard/katalog",
        "/dashboard/kapasitas",
        "/dashboard/margin",
      ];
    case "perajin":
    default:
      return [
        ...base,
        "/dashboard/kapasitas",
        "/dashboard/batch",
        "/dashboard/katalog",
        "/dashboard/pesanan",
        "/dashboard/margin",
      ];
  }
}

async function fetchJsonForCache<T>(
  url: string,
  signal?: AbortSignal
): Promise<{ data: T | null; unauthorized: boolean }> {
  if (signal?.aborted) return { data: null, unauthorized: true };
  try {
    const res = await fetch(url, {
      credentials: "include",
      cache: "no-store",
      signal,
    });
    if (res.status === 401) {
      return { data: null, unauthorized: true };
    }
    const json = (await res.json().catch(() => null)) as
      | (T & Record<string, unknown>)
      | null;
    if (!res.ok || isOfflineApiResponse(res, json)) {
      return { data: null, unauthorized: false };
    }
    return { data: json, unauthorized: false };
  } catch {
    return { data: null, unauthorized: Boolean(signal?.aborted) };
  }
}

function isLoginRedirect(res: Response): boolean {
  if (!res.redirected || !res.url) return false;
  try {
    return new URL(res.url, window.location.origin).pathname === "/login";
  } catch {
    return false;
  }
}

async function runWarmup(
  user: SessionUser,
  force: boolean,
  signal?: AbortSignal
): Promise<OfflineWarmupMeta | null> {
  if (typeof window === "undefined" || signal?.aborted) return null;
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return null;
  }

  if (!force) {
    const existing = await loadCachedResource<OfflineWarmupMeta>(
      user.id,
      "offline_meta"
    );
    if (signal?.aborted) return null;
    if (existing?.data?.warmedAt) {
      const age = Date.now() - Date.parse(existing.data.warmedAt);
      if (Number.isFinite(age) && age >= 0 && age < WARMUP_TTL_MS) {
        return existing.data;
      }
    }
  }

  const routes = getOfflineRoutesForRole(user.role);

  // 1. Ask Service Worker to warm HTML + discovered /_next/static/* chunks + RSC payloads
  if ("serviceWorker" in navigator && !signal?.aborted) {
    try {
      const reg = await navigator.serviceWorker.ready.catch(() => null);
      if (signal?.aborted) return null;
      const target = navigator.serviceWorker.controller ?? reg?.active;
      if (target) {
        target.postMessage({ type: "WARM_ROUTES", routes });
      }
    } catch {
      // Ignore SW warmup error
    }
  }

  // 2. Also warm routes directly over fetch so Android LocalBridgeProxy mirrors HTML + RSC to flash storage
  let routesCount = 0;
  for (const route of routes) {
    if (signal?.aborted) return null;
    try {
      const htmlRes = await fetch(route, {
        credentials: "include",
        cache: "no-store",
        signal,
      });
      if (htmlRes.status === 401 || isLoginRedirect(htmlRes)) return null;
      if (htmlRes.ok) {
        routesCount += 1;
      }
    } catch {
      return null;
    }
    if (signal?.aborted) return null;
    try {
      const rscRes = await fetch(`${route}?_rsc=1`, {
        credentials: "include",
        cache: "no-store",
        headers: { RSC: "1" },
        signal,
      });
      if (rscRes.status === 401 || isLoginRedirect(rscRes)) return null;
    } catch {
      // Ignore individual RSC warmup failure
    }
  }

  // 3. Prefetch role-accessible API datasets into user-scoped IndexedDB
  let datasetsCount = 0;

  const movRes = await fetchJsonForCache<Record<string, unknown>>("/api/dashboard/mov", signal);
  if (movRes.unauthorized) return null;
  if (movRes.data) {
    await saveCachedResource(user.id, "dashboard_mov", movRes.data);
    datasetsCount += 1;
  }

  const profileRes = await fetchJsonForCache<Record<string, unknown>>("/api/profile", signal);
  if (profileRes.unauthorized) return null;
  if (profileRes.data) {
    await saveCachedResource(user.id, "profile_detail", profileRes.data);
    datasetsCount += 1;
  }

  if (user.role !== "verifikator" && user.role !== "desainer") {
    const capRes = await fetchJsonForCache<{ capacities?: unknown[] }>("/api/capacities", signal);
    if (capRes.unauthorized) return null;
    if (capRes.data?.capacities) {
      await saveCachedResource(user.id, "capacities", capRes.data.capacities);
      datasetsCount += 1;
    }
  }

  if (user.role !== "desainer") {
    const batRes = await fetchJsonForCache<{ batches?: unknown[] }>("/api/batches", signal);
    if (batRes.unauthorized) return null;
    if (batRes.data?.batches) {
      await saveCachedResource(user.id, "batches", batRes.data.batches);
      datasetsCount += 1;
    }
  }

  if (user.role !== "pemasok" && user.role !== "verifikator") {
    const ordRes = await fetchJsonForCache<{ orders?: unknown[] }>("/api/orders", signal);
    if (ordRes.unauthorized) return null;
    if (ordRes.data?.orders) {
      await saveCachedResource(user.id, "orders", ordRes.data.orders);
      datasetsCount += 1;
    }
    if (
      user.role === "perajin" ||
      user.role === "eksportir" ||
      user.role === "koperasi"
    ) {
      const qcRes = await fetchJsonForCache<{ scoped_summary?: unknown }>("/api/qc", signal);
      if (qcRes.unauthorized) return null;
      if (qcRes.data?.scoped_summary) {
        await saveCachedResource(user.id, "qc_summary", qcRes.data.scoped_summary);
        datasetsCount += 1;
      }
    }
  }

  if (
    user.role === "perajin" ||
    user.role === "desainer" ||
    user.role === "eksportir" ||
    user.role === "koperasi"
  ) {
    const catRes = await fetchJsonForCache<{
      items?: Array<{ preview_url?: string | null }>;
      analog_hole_notice?: string;
    }>("/api/catalog", signal);
    if (catRes.unauthorized) return null;
    if (catRes.data?.items) {
      await saveCachedResource(user.id, "catalog", catRes.data);
      datasetsCount += 1;
      for (const item of catRes.data.items.slice(0, 8)) {
        if (signal?.aborted) return null;
        if (item.preview_url && item.preview_url.startsWith("/")) {
          await fetch(item.preview_url, { credentials: "include", signal }).catch(
            () => undefined
          );
        }
      }
    }
    if (!signal?.aborted) {
      await loadFurniture3DViewer().catch(() => undefined);
    }
  }

  if (user.role === "perajin") {
    const hppRes = await fetchJsonForCache<{ records?: unknown[] }>("/api/hpp", signal);
    if (hppRes.unauthorized) return null;
    if (hppRes.data?.records) {
      await saveCachedResource(user.id, "hpp", hppRes.data.records);
      datasetsCount += 1;
    }
  }

  if (user.role === "perajin" || user.role === "koperasi") {
    const surveyRes = await fetchJsonForCache<Record<string, unknown>>("/api/hpp/survey", signal);
    if (surveyRes.unauthorized) return null;
    if (surveyRes.data) {
      await saveCachedResource(user.id, "hpp_survey", surveyRes.data);
      datasetsCount += 1;
    }
    const auditRes = await fetchJsonForCache<Record<string, unknown>>(
      "/api/audit-logs?limit=25",
      signal
    );
    if (auditRes.unauthorized) return null;
    if (auditRes.data) {
      await saveCachedResource(user.id, "audit_logs", auditRes.data);
      datasetsCount += 1;
    }
    if (!signal?.aborted) {
      await loadMarginTrendChart().catch(() => undefined);
    }
    if (user.role === "koperasi" && !signal?.aborted) {
      await loadClusterLeadTimeChart().catch(() => undefined);
    }
  }

  if (user.role === "eksportir" || user.role === "koperasi") {
    const shipRes = await fetchJsonForCache<Record<string, unknown>>("/api/shipments", signal);
    if (shipRes.unauthorized) return null;
    if (shipRes.data) {
      await saveCachedResource(user.id, "shipments", shipRes.data);
      datasetsCount += 1;
    }
  }

  const syncRes = await fetchJsonForCache<{ conflicts?: unknown[] }>("/api/sync", signal);
  if (syncRes.unauthorized) return null;
  if (syncRes.data?.conflicts) {
    await saveCachedResource(user.id, "sync_conflicts", syncRes.data.conflicts);
    datasetsCount += 1;
  }

  if (signal?.aborted) return null;
  const meta: OfflineWarmupMeta = {
    warmedAt: new Date().toISOString(),
    routesCount,
    datasetsCount,
  };
  await saveCachedResource(user.id, "offline_meta", meta);
  return meta;
}

export async function warmOfflineAppForUser(
  user: SessionUser,
  options?: { force?: boolean; signal?: AbortSignal }
): Promise<OfflineWarmupMeta | null> {
  if (warmupInFlight && !options?.force) {
    return warmupInFlight;
  }
  const current = runWarmup(user, Boolean(options?.force), options?.signal);
  warmupInFlight = current;
  current.finally(() => {
    if (warmupInFlight === current) {
      warmupInFlight = null;
    }
  });
  return current;
}

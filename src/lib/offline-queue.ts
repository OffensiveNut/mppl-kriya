"use client";

export type SyncEntityType =
  | "capacity"
  | "batch"
  | "order"
  | "qc"
  | "hpp"
  | string;

export interface OfflineMutationItem {
  clientId: string;
  userId?: string | null;
  entityType: SyncEntityType;
  entityId?: string | null;
  action?: "create" | "update" | "patch";
  baseVersion?: number;
  clientUpdatedAt: string;
  payload: Record<string, unknown>;
  label?: string;
  attempts?: number;
  lastError?: string | null;
}

export interface EnqueueMutationInput {
  clientId?: string;
  userId?: string | null;
  entityType: SyncEntityType;
  entityId?: string | null;
  action?: "create" | "update" | "patch";
  baseVersion?: number;
  clientUpdatedAt?: string;
  payload: Record<string, unknown>;
  label?: string;
}

export interface SyncConflictRecord {
  id: string;
  clientId: string;
  entityType: string;
  entityId?: string | null;
  clientUpdatedAt: string;
  baseVersion?: number;
  serverVersion?: number;
  clientPayload: Record<string, unknown>;
  serverPayload?: Record<string, unknown> | null;
  reason: string;
  status: string;
  createdAt: string;
}

export interface OfflineQueueSnapshot {
  pending: OfflineMutationItem[];
  pendingCount: number;
  conflicts: SyncConflictRecord[];
  navigatorOnline: boolean;
  serverReachable: boolean;
  simulatedOffline: boolean;
  effectiveOnline: boolean;
  isSyncing: boolean;
  lastSyncAt: string | null;
  storageMode: "indexeddb" | "localstorage" | "memory";
}

export interface FlushQueueResult {
  appliedCount: number;
  conflictCount: number;
  rejectedCount: number;
  pendingCount: number;
  applied: unknown[];
  conflicts: SyncConflictRecord[];
  skippedOffline: boolean;
  errorMessage?: string;
}

const DB_NAME = "kriyaekspor_offline_db";
const DB_VERSION = 2;
const STORE_PENDING = "pending_mutations";
const STORE_CONFLICTS = "sync_conflicts";
const STORE_META = "sync_meta";

const LS_PENDING_KEY = "kriyaekspor_offline_pending_v2";
const LS_CONFLICTS_KEY = "kriyaekspor_offline_conflicts_v2";
const LS_SIM_OFFLINE_KEY = "kriyaekspor_sim_offline_v1";
const LS_LAST_SYNC_KEY = "kriyaekspor_last_sync_v1";

const QUEUE_EVENT = "kriyaekspor:offline-queue-change";
const SYNC_COMPLETE_EVENT = "kriyaekspor:offline-sync-complete";

let activeUserId: string | null = null;
let memoryPending: OfflineMutationItem[] = [];
let memoryConflicts: SyncConflictRecord[] = [];
let memorySimOffline = false;
let memoryServerReachable = true;
let memoryLastSync: string | null = null;
let activeSyncPromise: Promise<FlushQueueResult> | null = null;
let probeInFlight: Promise<boolean> | null = null;
let listenersInitialized = false;

function generateClientId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `cli-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function hasBrowserWindow(): boolean {
  return typeof window !== "undefined";
}

function hasIndexedDb(): boolean {
  return hasBrowserWindow() && typeof window.indexedDB !== "undefined";
}

function readLocalStorageJson<T>(key: string, fallback: T): T {
  if (!hasBrowserWindow()) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalStorageJson(key: string, value: unknown): boolean {
  if (!hasBrowserWindow()) return false;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDb()) {
      reject(new Error("IndexedDB tidak tersedia."));
      return;
    }
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_PENDING)) {
          db.createObjectStore(STORE_PENDING, { keyPath: "clientId" });
        }
        if (!db.objectStoreNames.contains(STORE_CONFLICTS)) {
          db.createObjectStore(STORE_CONFLICTS, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: "key" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(request.error ?? new Error("Gagal membuka IndexedDB."));
    } catch (error) {
      reject(
        error instanceof Error ? error : new Error("Gagal inisialisasi IndexedDB.")
      );
    }
  });
}

async function idbGetAll<T>(
  storeName: string
): Promise<{ ok: boolean; items: T[] }> {
  if (!hasIndexedDb()) return { ok: false, items: [] };
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () =>
        resolve({ ok: true, items: (req.result as T[]) ?? [] });
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
      tx.onabort = () => db.close();
    });
  } catch {
    return { ok: false, items: [] };
  }
}

async function idbPut<T>(storeName: string, value: T): Promise<boolean> {
  if (!hasIndexedDb()) return false;
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    });
  } catch {
    return false;
  }
}

async function idbDelete(storeName: string, key: string): Promise<boolean> {
  if (!hasIndexedDb()) return false;
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    });
  } catch {
    return false;
  }
}

async function idbGetMeta<T>(key: string): Promise<{ ok: boolean; value?: T }> {
  if (!hasIndexedDb()) return { ok: false };
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_META, "readonly");
      const req = tx.objectStore(STORE_META).get(key);
      req.onsuccess = () => {
        const record = req.result as { key: string; value: T } | undefined;
        resolve({ ok: true, value: record?.value });
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return { ok: false };
  }
}

function getNavigatorOnline(): boolean {
  if (!hasBrowserWindow()) return true;
  if (typeof window.navigator?.onLine === "boolean") {
    return window.navigator.onLine;
  }
  return true;
}

function belongsToActiveUser(item: OfflineMutationItem): boolean {
  if (!activeUserId) return !item.userId;
  return !item.userId || item.userId === activeUserId;
}

export function setActiveQueueUser(userId: string | null): void {
  if (activeUserId === userId) return;
  activeUserId = userId;
  void notifyQueueListeners();
}

export async function getSimulatedOffline(): Promise<boolean> {
  if (!hasBrowserWindow()) return memorySimOffline;
  const meta = await idbGetMeta<boolean>("simulatedOffline");
  if (meta.ok && typeof meta.value === "boolean") {
    memorySimOffline = meta.value;
    return meta.value;
  }
  const fromLs = readLocalStorageJson<boolean>(
    LS_SIM_OFFLINE_KEY,
    memorySimOffline
  );
  memorySimOffline = Boolean(fromLs);
  return memorySimOffline;
}

export async function getLastSyncAt(): Promise<string | null> {
  if (!hasBrowserWindow()) return memoryLastSync;
  const meta = await idbGetMeta<string | null>("lastSyncAt");
  if (meta.ok && meta.value !== undefined) {
    memoryLastSync = meta.value;
    return meta.value;
  }
  const fromLs = readLocalStorageJson<string | null>(
    LS_LAST_SYNC_KEY,
    memoryLastSync
  );
  memoryLastSync = fromLs ?? null;
  return memoryLastSync;
}

async function setLastSyncAt(iso: string): Promise<void> {
  memoryLastSync = iso;
  await idbPut(STORE_META, { key: "lastSyncAt", value: iso });
  writeLocalStorageJson(LS_LAST_SYNC_KEY, iso);
}

export async function listPendingMutations(): Promise<{
  items: OfflineMutationItem[];
  storageMode: "indexeddb" | "localstorage" | "memory";
}> {
  const fromIdb = await idbGetAll<OfflineMutationItem>(STORE_PENDING);
  if (fromIdb.ok) {
    const sorted = [...fromIdb.items]
      .filter(belongsToActiveUser)
      .sort((a, b) => a.clientUpdatedAt.localeCompare(b.clientUpdatedAt));
    memoryPending = sorted;
    return { items: sorted, storageMode: "indexeddb" };
  }

  if (hasBrowserWindow()) {
    const fromLs = readLocalStorageJson<OfflineMutationItem[]>(
      LS_PENDING_KEY,
      memoryPending
    )
      .filter(belongsToActiveUser)
      .sort((a, b) => a.clientUpdatedAt.localeCompare(b.clientUpdatedAt));
    memoryPending = fromLs;
    return { items: fromLs, storageMode: "localstorage" };
  }

  return {
    items: [...memoryPending].filter(belongsToActiveUser),
    storageMode: "memory",
  };
}

export async function listCachedConflicts(): Promise<SyncConflictRecord[]> {
  const fromIdb = await idbGetAll<SyncConflictRecord>(STORE_CONFLICTS);
  if (fromIdb.ok) {
    memoryConflicts = fromIdb.items;
    return fromIdb.items;
  }
  if (hasBrowserWindow()) {
    const fromLs = readLocalStorageJson<SyncConflictRecord[]>(
      LS_CONFLICTS_KEY,
      memoryConflicts
    );
    memoryConflicts = fromLs;
    return fromLs;
  }
  return [...memoryConflicts];
}

export function reportNetworkOffline(): void {
  if (!memoryServerReachable) return;
  memoryServerReachable = false;
  void notifyQueueListeners();
}

export function reportNetworkOnline(): void {
  if (memoryServerReachable) return;
  memoryServerReachable = true;
  void notifyQueueListeners();
}

export async function probeServerReachability(): Promise<boolean> {
  if (!hasBrowserWindow()) return true;
  const simulatedOffline = await getSimulatedOffline();
  if (simulatedOffline) {
    return false;
  }
  if (!getNavigatorOnline()) {
    reportNetworkOffline();
    return false;
  }
  if (probeInFlight) {
    return probeInFlight;
  }

  const runProbe = async (): Promise<boolean> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch("/api/health", {
        method: "GET",
        cache: "no-store",
        credentials: "include",
        signal: controller.signal,
      });
      if (!res.ok || res.headers.get("X-Kriya-Offline") === "1") {
        reportNetworkOffline();
        return false;
      }
      const json = (await res.json().catch(() => null)) as {
        status?: string;
        offline?: boolean;
      } | null;
      if (!json || json.offline === true || json.status !== "ok") {
        reportNetworkOffline();
        return false;
      }

      const wasOffline = !memoryServerReachable;
      memoryServerReachable = true;
      const { items } = await listPendingMutations();
      if (wasOffline) {
        await notifyQueueListeners();
      }
      if ((wasOffline || items.length > 0) && items.length > 0) {
        void flushQueue();
      }
      return true;
    } catch {
      reportNetworkOffline();
      return false;
    } finally {
      window.clearTimeout(timer);
    }
  };

  probeInFlight = runProbe().finally(() => {
    probeInFlight = null;
  });
  return probeInFlight;
}

export async function getQueueSnapshot(): Promise<OfflineQueueSnapshot> {
  const [{ items: pending, storageMode }, conflicts, simulatedOffline, lastSyncAt] =
    await Promise.all([
      listPendingMutations(),
      listCachedConflicts(),
      getSimulatedOffline(),
      getLastSyncAt(),
    ]);

  const navigatorOnline = getNavigatorOnline();
  const serverReachable = navigatorOnline && memoryServerReachable;
  const effectiveOnline = navigatorOnline && serverReachable && !simulatedOffline;

  return {
    pending,
    pendingCount: pending.length,
    conflicts,
    navigatorOnline,
    serverReachable,
    simulatedOffline,
    effectiveOnline,
    isSyncing: activeSyncPromise !== null,
    lastSyncAt,
    storageMode,
  };
}

async function notifyQueueListeners(): Promise<void> {
  if (!hasBrowserWindow()) return;
  const snapshot = await getQueueSnapshot();
  window.dispatchEvent(
    new CustomEvent<OfflineQueueSnapshot>(QUEUE_EVENT, { detail: snapshot })
  );
}

function notifySyncComplete(result: FlushQueueResult): void {
  if (!hasBrowserWindow()) return;
  window.dispatchEvent(
    new CustomEvent<FlushQueueResult>(SYNC_COMPLETE_EVENT, { detail: result })
  );
}

export async function setSimulatedOffline(offline: boolean): Promise<boolean> {
  memorySimOffline = Boolean(offline);
  await idbPut(STORE_META, { key: "simulatedOffline", value: memorySimOffline });
  writeLocalStorageJson(LS_SIM_OFFLINE_KEY, memorySimOffline);
  await notifyQueueListeners();

  if (!memorySimOffline && getNavigatorOnline()) {
    memoryServerReachable = true;
    void flushQueue();
  }
  return memorySimOffline;
}

export async function enqueueMutation(
  input: EnqueueMutationInput
): Promise<OfflineMutationItem> {
  const item: OfflineMutationItem = {
    clientId: input.clientId ?? generateClientId(),
    userId: input.userId ?? activeUserId,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    action: input.action ?? "create",
    baseVersion: input.baseVersion ?? 1,
    clientUpdatedAt: input.clientUpdatedAt ?? new Date().toISOString(),
    payload: input.payload,
    label: input.label,
    attempts: 0,
    lastError: null,
  };

  const savedIdb = await idbPut(STORE_PENDING, item);
  if (!savedIdb) {
    const existingAll = readLocalStorageJson<OfflineMutationItem[]>(
      LS_PENDING_KEY,
      []
    ).filter((x) => x.clientId !== item.clientId);
    const next = [...existingAll, item];
    writeLocalStorageJson(LS_PENDING_KEY, next);
  }
  memoryPending = [...memoryPending.filter((x) => x.clientId !== item.clientId), item];

  await notifyQueueListeners();
  return item;
}

export async function removePendingMutation(clientId: string): Promise<void> {
  await idbDelete(STORE_PENDING, clientId);
  const existingAll = readLocalStorageJson<OfflineMutationItem[]>(
    LS_PENDING_KEY,
    []
  ).filter((item) => item.clientId !== clientId);
  writeLocalStorageJson(LS_PENDING_KEY, existingAll);
  memoryPending = memoryPending.filter((item) => item.clientId !== clientId);
  await notifyQueueListeners();
}

export async function clearPendingMutations(): Promise<void> {
  const { items } = await listPendingMutations();
  for (const item of items) {
    await idbDelete(STORE_PENDING, item.clientId);
  }
  const remainingOtherUsers = readLocalStorageJson<OfflineMutationItem[]>(
    LS_PENDING_KEY,
    []
  ).filter((item) => !belongsToActiveUser(item));
  writeLocalStorageJson(LS_PENDING_KEY, remainingOtherUsers);
  memoryPending = [];
  await notifyQueueListeners();
}

export async function saveCachedConflict(
  conflict: SyncConflictRecord
): Promise<void> {
  const saved = await idbPut(STORE_CONFLICTS, conflict);
  const next = [
    ...memoryConflicts.filter((c) => c.id !== conflict.id),
    conflict,
  ];
  memoryConflicts = next;
  if (!saved) {
    writeLocalStorageJson(LS_CONFLICTS_KEY, next);
  }
}

export async function removeCachedConflict(conflictId: string): Promise<void> {
  await idbDelete(STORE_CONFLICTS, conflictId);
  memoryConflicts = memoryConflicts.filter((c) => c.id !== conflictId);
  writeLocalStorageJson(LS_CONFLICTS_KEY, memoryConflicts);
  await notifyQueueListeners();
}

function normalizeServerConflict(raw: unknown): SyncConflictRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const id = String(obj.id ?? obj.conflictId ?? generateClientId());
  const clientId = String(obj.clientId ?? obj.client_uuid ?? obj.client_id ?? id);
  return {
    id,
    clientId,
    entityType: String(obj.entityType ?? obj.entity_type ?? "record"),
    entityId: obj.entityId
      ? String(obj.entityId)
      : obj.entity_id
        ? String(obj.entity_id)
        : null,
    clientUpdatedAt: String(
      obj.clientUpdatedAt ?? obj.client_updated_at ?? new Date().toISOString()
    ),
    baseVersion:
      typeof obj.baseVersion === "number"
        ? obj.baseVersion
        : typeof obj.base_version === "number"
          ? obj.base_version
          : undefined,
    serverVersion:
      typeof obj.serverVersion === "number"
        ? obj.serverVersion
        : typeof obj.server_version === "number"
          ? obj.server_version
          : undefined,
    clientPayload:
      (obj.clientPayload as Record<string, unknown>) ??
      (obj.payload as Record<string, unknown>) ??
      {},
    serverPayload:
      (obj.server_snapshot as Record<string, unknown>) ??
      (obj.serverPayload as Record<string, unknown>) ??
      null,
    reason: String(
      obj.reason ??
        obj.conflict_reason ??
        "Versi data HP tertinggal dari server. Menunggu pilihan pengurus koperasi."
    ),
    status: String(obj.status ?? "conflict_pending"),
    createdAt: String(obj.createdAt ?? obj.created_at ?? new Date().toISOString()),
  };
}

export async function flushQueue(options?: {
  force?: boolean;
}): Promise<FlushQueueResult> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  const run = async (): Promise<FlushQueueResult> => {
    const [{ items: pending }, simulatedOffline] = await Promise.all([
      listPendingMutations(),
      getSimulatedOffline(),
    ]);

    const navigatorOnline = getNavigatorOnline();
    // Respect simulatedOffline even on manual click so simulation is honest!
    if (simulatedOffline || (!options?.force && !navigatorOnline)) {
      return {
        appliedCount: 0,
        conflictCount: 0,
        rejectedCount: 0,
        pendingCount: pending.length,
        applied: [],
        conflicts: [],
        skippedOffline: true,
        errorMessage: simulatedOffline
          ? "Matikan Simulasi Tanpa Sinyal terlebih dahulu untuk mengirim data."
          : undefined,
      };
    }

    if (pending.length === 0) {
      return {
        appliedCount: 0,
        conflictCount: 0,
        rejectedCount: 0,
        pendingCount: 0,
        applied: [],
        conflicts: [],
        skippedOffline: false,
      };
    }

    await notifyQueueListeners();

    try {
      const response = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          items: pending.map((item) => ({
            clientId: item.clientId,
            client_uuid: item.clientId,
            entityType: item.entityType,
            entity_type: item.entityType,
            entityId: item.entityId ?? undefined,
            entity_id: item.entityId ?? undefined,
            action: item.action ?? "create",
            baseVersion: item.baseVersion ?? 1,
            base_version: item.baseVersion ?? 1,
            clientUpdatedAt: item.clientUpdatedAt,
            client_updated_at: item.clientUpdatedAt,
            payload: item.payload,
          })),
        }),
      });

      const data = (await response.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;

      if (
        response.status === 503 &&
        (data.offline === true || response.headers.get("X-Kriya-Offline") === "1")
      ) {
        reportNetworkOffline();
        return {
          appliedCount: 0,
          conflictCount: 0,
          rejectedCount: 0,
          pendingCount: pending.length,
          applied: [],
          conflicts: [],
          skippedOffline: true,
          errorMessage:
            "Server belum terjangkau. Catatan tetap aman di perangkat dan akan dikirim otomatis saat terhubung.",
        };
      }

      if (!response.ok) {
        const message =
          typeof data.error === "string"
            ? data.error
            : `Sinkronisasi gagal (HTTP ${response.status}).`;
        for (const item of pending) {
          const updated: OfflineMutationItem = {
            ...item,
            attempts: (item.attempts ?? 0) + 1,
            lastError: message,
          };
          await idbPut(STORE_PENDING, updated);
        }
        return {
          appliedCount: 0,
          conflictCount: 0,
          rejectedCount: pending.length,
          pendingCount: pending.length,
          applied: [],
          conflicts: [],
          skippedOffline: false,
          errorMessage: message,
        };
      }

      const appliedList = Array.isArray(data.applied) ? data.applied : [];
      const rawConflicts = Array.isArray(data.conflicts) ? data.conflicts : [];
      const rawRejected = Array.isArray(data.rejected)
        ? (data.rejected as Array<{ client_uuid?: string; error?: string }>)
        : [];
      const parsedConflicts = rawConflicts
        .map(normalizeServerConflict)
        .filter((c): c is SyncConflictRecord => c !== null);

      for (const conflict of parsedConflicts) {
        await saveCachedConflict(conflict);
      }

      const processedIds = new Set<string>();
      for (const entry of appliedList) {
        if (typeof entry === "string") {
          processedIds.add(entry);
        } else if (entry && typeof entry === "object") {
          const obj = entry as Record<string, unknown>;
          const cid = obj.clientId ?? obj.client_uuid ?? obj.client_id;
          if (typeof cid === "string") processedIds.add(cid);
        }
      }
      for (const c of parsedConflicts) {
        processedIds.add(c.clientId);
      }

      const rejectedMap = new Map<string, string>();
      for (const rej of rawRejected) {
        if (rej.client_uuid) {
          rejectedMap.set(rej.client_uuid, rej.error ?? "Data ditolak oleh server.");
        }
      }

      for (const item of pending) {
        if (processedIds.has(item.clientId)) {
          await removePendingMutation(item.clientId);
        } else if (rejectedMap.has(item.clientId)) {
          const updated: OfflineMutationItem = {
            ...item,
            attempts: (item.attempts ?? 0) + 1,
            lastError: rejectedMap.get(item.clientId) ?? "Ditolak server.",
          };
          await idbPut(STORE_PENDING, updated);
        }
      }

      memoryServerReachable = true;
      await setLastSyncAt(new Date().toISOString());
      const remaining = (await listPendingMutations()).items;

      const result: FlushQueueResult = {
        appliedCount: appliedList.length,
        conflictCount: parsedConflicts.length,
        rejectedCount: rawRejected.length,
        pendingCount: remaining.length,
        applied: appliedList,
        conflicts: parsedConflicts,
        skippedOffline: false,
        errorMessage:
          rawRejected.length > 0
            ? `${rawRejected.length} catatan ditolak server. Periksa pesan di daftar antrean.`
            : undefined,
      };
      notifySyncComplete(result);
      return result;
    } catch {
      reportNetworkOffline();
      return {
        appliedCount: 0,
        conflictCount: 0,
        rejectedCount: 0,
        pendingCount: pending.length,
        applied: [],
        conflicts: [],
        skippedOffline: true,
        errorMessage:
          "Koneksi terputus saat mengirim data. Catatan tetap aman di perangkat.",
      };
    }
  };

  activeSyncPromise = run().finally(async () => {
    activeSyncPromise = null;
    await notifyQueueListeners();
  });

  return activeSyncPromise;
}

export function subscribeQueueState(
  listener: (snapshot: OfflineQueueSnapshot) => void
): () => void {
  if (!hasBrowserWindow()) return () => {};

  if (!listenersInitialized) {
    listenersInitialized = true;
    window.addEventListener("online", () => {
      void probeServerReachability();
    });
    window.addEventListener("offline", () => {
      reportNetworkOffline();
      void notifyQueueListeners();
    });
    window.addEventListener("kriya:android-network", (ev: Event) => {
      const detail = (ev as CustomEvent<{ connected?: boolean }>).detail;
      if (detail && detail.connected === false) {
        reportNetworkOffline();
      } else {
        void probeServerReachability();
      }
    });
    document.addEventListener("visibilitychange", () => {
      if (
        document.visibilityState === "visible" &&
        !memorySimOffline &&
        (!memoryServerReachable || memoryPending.length > 0)
      ) {
        void probeServerReachability();
      }
    });
    window.addEventListener("focus", () => {
      if (
        !memorySimOffline &&
        (!memoryServerReachable || memoryPending.length > 0)
      ) {
        void probeServerReachability();
      }
    });
    window.setInterval(() => {
      if (
        !memorySimOffline &&
        document.visibilityState === "visible" &&
        (!memoryServerReachable || memoryPending.length > 0)
      ) {
        void probeServerReachability();
      }
    }, 6000);
  }

  const handler = (event: Event) => {
    const custom = event as CustomEvent<OfflineQueueSnapshot>;
    if (custom.detail) {
      listener(custom.detail);
    }
  };

  window.addEventListener(QUEUE_EVENT, handler);
  void getQueueSnapshot().then(listener);

  return () => {
    window.removeEventListener(QUEUE_EVENT, handler);
  };
}

export function subscribeSyncComplete(
  listener: (result: FlushQueueResult) => void
): () => void {
  if (!hasBrowserWindow()) return () => {};
  const handler = (event: Event) => {
    const custom = event as CustomEvent<FlushQueueResult>;
    if (custom.detail) {
      listener(custom.detail);
    }
  };
  window.addEventListener(SYNC_COMPLETE_EVENT, handler);
  return () => window.removeEventListener(SYNC_COMPLETE_EVENT, handler);
}

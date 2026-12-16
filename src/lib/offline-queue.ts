"use client";

export type SyncEntityType =
  | "capacity"
  | "batch"
  | "order"
  | "qc"
  | string;

export interface OfflineMutationItem {
  clientId: string;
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
  simulatedOffline: boolean;
  effectiveOnline: boolean;
  isSyncing: boolean;
  lastSyncAt: string | null;
  storageMode: "indexeddb" | "localstorage" | "memory";
}

export interface FlushQueueResult {
  appliedCount: number;
  conflictCount: number;
  pendingCount: number;
  applied: unknown[];
  conflicts: SyncConflictRecord[];
  skippedOffline: boolean;
  errorMessage?: string;
}

const DB_NAME = "kriyaekspor_offline_db";
const DB_VERSION = 1;
const STORE_PENDING = "pending_mutations";
const STORE_CONFLICTS = "sync_conflicts";
const STORE_META = "sync_meta";

const LS_PENDING_KEY = "kriyaekspor_offline_pending_v1";
const LS_CONFLICTS_KEY = "kriyaekspor_offline_conflicts_v1";
const LS_SIM_OFFLINE_KEY = "kriyaekspor_sim_offline_v1";
const LS_LAST_SYNC_KEY = "kriyaekspor_last_sync_v1";

const QUEUE_EVENT = "kriyaekspor:offline-queue-change";

let memoryPending: OfflineMutationItem[] = [];
let memoryConflicts: SyncConflictRecord[] = [];
let memorySimOffline = false;
let memoryLastSync: string | null = null;
let activeSyncPromise: Promise<FlushQueueResult> | null = null;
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
      reject(error instanceof Error ? error : new Error("Gagal inisialisasi IndexedDB."));
    }
  });
}

async function idbGetAll<T>(storeName: string): Promise<{ ok: boolean; items: T[] }> {
  if (!hasIndexedDb()) return { ok: false, items: [] };
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => {
        resolve({ ok: true, items: (req.result as T[]) ?? [] });
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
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
    });
  } catch {
    return false;
  }
}

async function idbClear(storeName: string): Promise<boolean> {
  if (!hasIndexedDb()) return false;
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).clear();
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    return false;
  }
}

async function idbGetMeta<T>(key: string): Promise<{ ok: boolean; value: T | null }> {
  if (!hasIndexedDb()) return { ok: false, value: null };
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_META, "readonly");
      const req = tx.objectStore(STORE_META).get(key);
      req.onsuccess = () => {
        const row = req.result as { key: string; value: T } | undefined;
        resolve({ ok: true, value: row ? row.value : null });
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return { ok: false, value: null };
  }
}

function emitQueueChange(): void {
  if (!hasBrowserWindow()) return;
  window.dispatchEvent(new CustomEvent(QUEUE_EVENT));
}

export async function listPendingMutations(): Promise<OfflineMutationItem[]> {
  const res = await idbGetAll<OfflineMutationItem>(STORE_PENDING);
  if (res.ok) {
    memoryPending = res.items;
    writeLocalStorageJson(LS_PENDING_KEY, res.items);
    return [...res.items].sort((a, b) =>
      a.clientUpdatedAt.localeCompare(b.clientUpdatedAt)
    );
  }
  const lsItems = readLocalStorageJson<OfflineMutationItem[]>(
    LS_PENDING_KEY,
    memoryPending
  );
  memoryPending = lsItems;
  return [...lsItems].sort((a, b) =>
    a.clientUpdatedAt.localeCompare(b.clientUpdatedAt)
  );
}

export async function listCachedConflicts(): Promise<SyncConflictRecord[]> {
  const res = await idbGetAll<SyncConflictRecord>(STORE_CONFLICTS);
  if (res.ok) {
    memoryConflicts = res.items;
    writeLocalStorageJson(LS_CONFLICTS_KEY, res.items);
    return [...res.items];
  }
  const lsItems = readLocalStorageJson<SyncConflictRecord[]>(
    LS_CONFLICTS_KEY,
    memoryConflicts
  );
  memoryConflicts = lsItems;
  return [...lsItems];
}

export async function getSimulatedOffline(): Promise<boolean> {
  const meta = await idbGetMeta<boolean>("simulatedOffline");
  if (meta.ok && meta.value !== null) {
    memorySimOffline = Boolean(meta.value);
    return memorySimOffline;
  }
  const lsVal = readLocalStorageJson<boolean>(LS_SIM_OFFLINE_KEY, memorySimOffline);
  memorySimOffline = Boolean(lsVal);
  return memorySimOffline;
}

export async function setSimulatedOffline(offline: boolean): Promise<void> {
  memorySimOffline = offline;
  writeLocalStorageJson(LS_SIM_OFFLINE_KEY, offline);
  await idbPut(STORE_META, { key: "simulatedOffline", value: offline });
  emitQueueChange();
  if (!offline && hasBrowserWindow() && window.navigator.onLine) {
    void flushQueue();
  }
}

export async function getLastSyncAt(): Promise<string | null> {
  const meta = await idbGetMeta<string>("lastSyncAt");
  if (meta.ok && meta.value) {
    memoryLastSync = meta.value;
    return meta.value;
  }
  const lsVal = readLocalStorageJson<string | null>(LS_LAST_SYNC_KEY, memoryLastSync);
  memoryLastSync = lsVal;
  return lsVal;
}

async function setLastSyncAt(iso: string): Promise<void> {
  memoryLastSync = iso;
  writeLocalStorageJson(LS_LAST_SYNC_KEY, iso);
  await idbPut(STORE_META, { key: "lastSyncAt", value: iso });
}

export function isNavigatorOnline(): boolean {
  if (!hasBrowserWindow()) return true;
  return window.navigator.onLine;
}

export async function isEffectiveOnline(): Promise<boolean> {
  const simOffline = await getSimulatedOffline();
  return isNavigatorOnline() && !simOffline;
}

export async function enqueueMutation(
  input: EnqueueMutationInput
): Promise<OfflineMutationItem> {
  const item: OfflineMutationItem = {
    clientId: input.clientId ?? generateClientId(),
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

  const current = await listPendingMutations();
  const next = [...current.filter((m) => m.clientId !== item.clientId), item];
  memoryPending = next;
  writeLocalStorageJson(LS_PENDING_KEY, next);
  await idbPut(STORE_PENDING, item);
  emitQueueChange();
  return item;
}

export async function removePendingMutation(clientId: string): Promise<void> {
  const current = await listPendingMutations();
  const next = current.filter((item) => item.clientId !== clientId);
  memoryPending = next;
  writeLocalStorageJson(LS_PENDING_KEY, next);
  await idbDelete(STORE_PENDING, clientId);
  emitQueueChange();
}

export async function clearPendingMutations(): Promise<void> {
  memoryPending = [];
  writeLocalStorageJson(LS_PENDING_KEY, []);
  await idbClear(STORE_PENDING);
  emitQueueChange();
}

export async function removeCachedConflict(conflictId: string): Promise<void> {
  const current = await listCachedConflicts();
  const next = current.filter((item) => item.id !== conflictId);
  memoryConflicts = next;
  writeLocalStorageJson(LS_CONFLICTS_KEY, next);
  await idbDelete(STORE_CONFLICTS, conflictId);
  emitQueueChange();
}

export async function getQueueSnapshot(): Promise<OfflineQueueSnapshot> {
  const [pending, conflicts, simulatedOffline, lastSyncAt] = await Promise.all([
    listPendingMutations(),
    listCachedConflicts(),
    getSimulatedOffline(),
    getLastSyncAt(),
  ]);
  const navigatorOnline = isNavigatorOnline();
  const storageMode = hasIndexedDb()
    ? "indexeddb"
    : hasBrowserWindow()
      ? "localstorage"
      : "memory";

  return {
    pending,
    pendingCount: pending.length,
    conflicts,
    navigatorOnline,
    simulatedOffline,
    effectiveOnline: navigatorOnline && !simulatedOffline,
    isSyncing: activeSyncPromise !== null,
    lastSyncAt,
    storageMode,
  };
}

function normalizeConflict(raw: Record<string, unknown>): SyncConflictRecord {
  const clientId = String(raw.clientId ?? raw.client_id ?? "");
  const id = String(raw.id ?? raw.conflictId ?? (clientId || generateClientId()));
  return {
    id,
    clientId,
    entityType: String(raw.entityType ?? raw.entity_type ?? "unknown"),
    entityId: raw.entityId ? String(raw.entityId) : raw.entity_id ? String(raw.entity_id) : null,
    clientUpdatedAt: String(
      raw.clientUpdatedAt ?? raw.client_updated_at ?? new Date().toISOString()
    ),
    baseVersion:
      typeof raw.baseVersion === "number"
        ? raw.baseVersion
        : typeof raw.base_version === "number"
          ? raw.base_version
          : undefined,
    serverVersion:
      typeof raw.serverVersion === "number"
        ? raw.serverVersion
        : typeof raw.server_version === "number"
          ? raw.server_version
          : undefined,
    clientPayload:
      (raw.clientPayload as Record<string, unknown>) ??
      (raw.client_payload as Record<string, unknown>) ??
      (raw.payload as Record<string, unknown>) ??
      {},
    serverPayload:
      (raw.serverPayload as Record<string, unknown> | null | undefined) ??
      (raw.server_payload as Record<string, unknown> | null | undefined) ??
      null,
    reason: String(raw.reason ?? "Bentrokan versi saat sinkronisasi luring."),
    status: String(raw.status ?? "pending"),
    createdAt: String(raw.createdAt ?? raw.created_at ?? new Date().toISOString()),
  };
}

export async function flushQueue(options?: {
  force?: boolean;
  endpoint?: string;
}): Promise<FlushQueueResult> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  const run = async (): Promise<FlushQueueResult> => {
    const pending = await listPendingMutations();
    if (pending.length === 0) {
      return {
        appliedCount: 0,
        conflictCount: 0,
        pendingCount: 0,
        applied: [],
        conflicts: [],
        skippedOffline: false,
      };
    }

    const online = await isEffectiveOnline();
    if (!online && !options?.force) {
      return {
        appliedCount: 0,
        conflictCount: 0,
        pendingCount: pending.length,
        applied: [],
        conflicts: [],
        skippedOffline: true,
      };
    }

    emitQueueChange();
    const endpoint = options?.endpoint ?? "/api/sync";

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          items: pending.map((item) => ({
            clientId: item.clientId,
            entityType: item.entityType,
            entityId: item.entityId ?? undefined,
            action: item.action ?? "create",
            baseVersion: item.baseVersion ?? 1,
            clientUpdatedAt: item.clientUpdatedAt,
            payload: item.payload,
          })),
        }),
      });

      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok) {
        const message = String(
          body.error ?? body.message ?? `Sinkronisasi gagal (${response.status}).`
        );
        const updatedPending = pending.map((item) => ({
          ...item,
          attempts: (item.attempts ?? 0) + 1,
          lastError: message,
        }));
        memoryPending = updatedPending;
        writeLocalStorageJson(LS_PENDING_KEY, updatedPending);
        await Promise.all(updatedPending.map((item) => idbPut(STORE_PENDING, item)));
        emitQueueChange();
        return {
          appliedCount: 0,
          conflictCount: 0,
          pendingCount: updatedPending.length,
          applied: [],
          conflicts: [],
          skippedOffline: false,
          errorMessage: message,
        };
      }

      const appliedRaw = Array.isArray(body.applied) ? body.applied : [];
      const conflictsRaw = Array.isArray(body.conflicts) ? body.conflicts : [];

      const appliedIds = new Set<string>();
      for (const entry of appliedRaw) {
        if (entry && typeof entry === "object") {
          const rec = entry as Record<string, unknown>;
          const cid = String(rec.clientId ?? rec.client_id ?? "");
          if (cid) appliedIds.add(cid);
        }
      }

      const normalizedConflicts: SyncConflictRecord[] = [];
      const conflictIds = new Set<string>();
      for (const entry of conflictsRaw) {
        if (entry && typeof entry === "object") {
          const conflict = normalizeConflict(entry as Record<string, unknown>);
          normalizedConflicts.push(conflict);
          if (conflict.clientId) conflictIds.add(conflict.clientId);
        }
      }

      // If server processed items without returning per-item clientId list, clear all submitted items when appliedCount matches.
      const serverAppliedCount =
        typeof body.appliedCount === "number" ? body.appliedCount : appliedRaw.length;
      const handledIds = new Set([...appliedIds, ...conflictIds]);
      const remaining =
        handledIds.size > 0
          ? pending.filter((item) => !handledIds.has(item.clientId))
          : serverAppliedCount >= pending.length && normalizedConflicts.length === 0
            ? []
            : pending;

      memoryPending = remaining;
      writeLocalStorageJson(LS_PENDING_KEY, remaining);
      await idbClear(STORE_PENDING);
      await Promise.all(remaining.map((item) => idbPut(STORE_PENDING, item)));

      if (normalizedConflicts.length > 0) {
        const existingConflicts = await listCachedConflicts();
        const merged = [
          ...existingConflicts.filter(
            (c) => !normalizedConflicts.some((nc) => nc.id === c.id)
          ),
          ...normalizedConflicts,
        ];
        memoryConflicts = merged;
        writeLocalStorageJson(LS_CONFLICTS_KEY, merged);
        await Promise.all(merged.map((c) => idbPut(STORE_CONFLICTS, c)));
      }

      await setLastSyncAt(new Date().toISOString());
      emitQueueChange();

      return {
        appliedCount: appliedRaw.length || serverAppliedCount,
        conflictCount: normalizedConflicts.length,
        pendingCount: remaining.length,
        applied: appliedRaw,
        conflicts: normalizedConflicts,
        skippedOffline: false,
      };
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Jaringan tidak terhubung. Data tetap aman di antrean luring.";
      const updatedPending = pending.map((item) => ({
        ...item,
        attempts: (item.attempts ?? 0) + 1,
        lastError: message,
      }));
      memoryPending = updatedPending;
      writeLocalStorageJson(LS_PENDING_KEY, updatedPending);
      await Promise.all(updatedPending.map((item) => idbPut(STORE_PENDING, item)));
      emitQueueChange();
      return {
        appliedCount: 0,
        conflictCount: 0,
        pendingCount: updatedPending.length,
        applied: [],
        conflicts: [],
        skippedOffline: true,
        errorMessage: message,
      };
    }
  };

  activeSyncPromise = run().finally(() => {
    activeSyncPromise = null;
    emitQueueChange();
  });
  return activeSyncPromise;
}

export function ensureNetworkListeners(): void {
  if (!hasBrowserWindow() || listenersInitialized) return;
  listenersInitialized = true;

  window.addEventListener("online", () => {
    emitQueueChange();
    void (async () => {
      const simOffline = await getSimulatedOffline();
      const pending = await listPendingMutations();
      if (!simOffline && pending.length > 0) {
        await flushQueue();
      }
    })();
  });

  window.addEventListener("offline", () => {
    emitQueueChange();
  });
}

export function subscribeQueueState(
  onUpdate: (snapshot: OfflineQueueSnapshot) => void
): () => void {
  if (!hasBrowserWindow()) {
    return () => {};
  }
  ensureNetworkListeners();

  let cancelled = false;
  const refresh = () => {
    void getQueueSnapshot().then((snapshot) => {
      if (!cancelled) onUpdate(snapshot);
    });
  };

  const handleStorage = (event: StorageEvent) => {
    if (
      event.key === LS_PENDING_KEY ||
      event.key === LS_CONFLICTS_KEY ||
      event.key === LS_SIM_OFFLINE_KEY ||
      event.key === LS_LAST_SYNC_KEY
    ) {
      refresh();
    }
  };

  window.addEventListener(QUEUE_EVENT, refresh);
  window.addEventListener("online", refresh);
  window.addEventListener("offline", refresh);
  window.addEventListener("storage", handleStorage);
  refresh();

  return () => {
    cancelled = true;
    window.removeEventListener(QUEUE_EVENT, refresh);
    window.removeEventListener("online", refresh);
    window.removeEventListener("offline", refresh);
    window.removeEventListener("storage", handleStorage);
  };
}

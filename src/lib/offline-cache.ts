"use client";

export type CachedResourceKey =
  | "profile"
  | "profile_detail"
  | "dashboard_mov"
  | "capacities"
  | "batches"
  | "orders"
  | "qc_summary"
  | "hpp"
  | "hpp_survey"
  | "audit_logs"
  | "catalog"
  | "shipments"
  | "sync_conflicts"
  | "offline_meta";

export function isOfflineApiResponse(
  res: Response,
  body?: Record<string, unknown> | null
): boolean {
  if (res.headers.get("X-Kriya-Offline") === "1") return true;
  if (res.status === 503 && body && body.offline === true) return true;
  return false;
}

interface CacheEnvelope<T> {
  key: string;
  userId: string;
  savedAt: string;
  data: T;
}

const CACHE_DB_NAME = "kriyaekspor_read_cache_v1";
const CACHE_STORE = "resources";
const LS_PREFIX = "kriya_rc_v1:";

function hasWindow(): boolean {
  return typeof window !== "undefined";
}

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasWindow() || typeof window.indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = window.indexedDB.open(CACHE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(CACHE_STORE)) {
        db.createObjectStore(CACHE_STORE, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Cache DB open failed"));
  });
}

function buildKey(userId: string, resource: CachedResourceKey): string {
  return `${userId}:${resource}`;
}

export async function saveCachedResource<T>(
  userId: string | undefined | null,
  resource: CachedResourceKey,
  data: T
): Promise<void> {
  if (!userId || !hasWindow()) return;
  const fullKey = buildKey(userId, resource);
  const envelope: CacheEnvelope<T> = {
    key: fullKey,
    userId,
    savedAt: new Date().toISOString(),
    data,
  };

  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, "readwrite");
      tx.objectStore(CACHE_STORE).put(envelope);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    try {
      window.localStorage.setItem(LS_PREFIX + fullKey, JSON.stringify(envelope));
    } catch {
      // Ignore storage quota errors
    }
  }
}

export async function loadCachedResource<T>(
  userId: string | undefined | null,
  resource: CachedResourceKey
): Promise<{ data: T; savedAt: string } | null> {
  if (!userId || !hasWindow()) return null;
  const fullKey = buildKey(userId, resource);

  try {
    const db = await openCacheDb();
    const record = await new Promise<CacheEnvelope<T> | undefined>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, "readonly");
      const req = tx.objectStore(CACHE_STORE).get(fullKey);
      req.onsuccess = () => resolve(req.result as CacheEnvelope<T> | undefined);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
    if (record) {
      return { data: record.data, savedAt: record.savedAt };
    }
  } catch {
    // Fallback to localStorage
  }

  try {
    const raw = window.localStorage.getItem(LS_PREFIX + fullKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    return { data: parsed.data, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}

export async function clearUserReadCache(
  userId?: string | null
): Promise<void> {
  if (!hasWindow()) return;

  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, "readwrite");
      const store = tx.objectStore(CACHE_STORE);
      if (!userId) {
        store.clear();
      } else {
        const req = store.getAll();
        req.onsuccess = () => {
          const all = (req.result as CacheEnvelope<unknown>[]) ?? [];
          for (const item of all) {
            if (item.userId === userId) {
              store.delete(item.key);
            }
          }
        };
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Ignore IDB clear failure
  }

  try {
    const prefix = userId ? `${LS_PREFIX}${userId}:` : LS_PREFIX;
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(prefix)) {
        toRemove.push(k);
      }
    }
    toRemove.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // Ignore localStorage error
  }
}

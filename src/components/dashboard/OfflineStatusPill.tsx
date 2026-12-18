"use client";

import * as React from "react";
import Link from "next/link";
import { RefreshCw, Wifi, WifiOff } from "lucide-react";
import { cn } from "@/components/ui";
import { useDashboard } from "./DashboardContext";

export function OfflineStatusPill({ compact = false }: { compact?: boolean }) {
  const { queue, triggerSync } = useDashboard();
  const isOnline = queue.effectiveOnline;

  const statusText = queue.isSyncing
    ? "Menyinkronkan…"
    : isOnline
      ? queue.pendingCount > 0
        ? compact
          ? `Terhubung (${queue.pendingCount})`
          : `Terhubung · ${queue.pendingCount} menunggu`
        : "Terhubung"
      : queue.pendingCount > 0
        ? `Offline · ${queue.pendingCount} menunggu`
        : "Offline";

  return (
    <div className="flex items-center gap-2">
      <Link
        href="/dashboard/sinkronisasi"
        aria-label={`Status koneksi ${isOnline ? "Terhubung" : "Offline"}, ${queue.pendingCount} data menunggu`}
        className={cn(
          "inline-flex h-9 items-center gap-2 rounded-full border px-3 text-xs font-medium tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg focus-visible:ring-offset-2 focus-visible:ring-offset-canvas",
          isOnline
            ? "border-success-border bg-success-bg text-success-fg hover:opacity-90"
            : "border-warning-border bg-warning-bg text-warning-fg hover:opacity-90"
        )}
      >
        {isOnline ? (
          <Wifi className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>{statusText}</span>
      </Link>

      {queue.pendingCount > 0 && isOnline ? (
        <button
          type="button"
          onClick={() => void triggerSync()}
          disabled={queue.isSyncing}
          aria-label="Kirim data yang menunggu sekarang"
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border-strong bg-surface px-3 text-xs font-semibold text-ink transition-colors hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw
            className={cn("h-3.5 w-3.5", queue.isSyncing && "animate-spin")}
            aria-hidden="true"
          />
          <span>{queue.isSyncing ? "Mengirim…" : "Kirim"}</span>
        </button>
      ) : null}
    </div>
  );
}

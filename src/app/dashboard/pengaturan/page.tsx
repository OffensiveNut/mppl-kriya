"use client";

import * as React from "react";
import { LogOut, Moon, RefreshCw, UserCheck } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Skeleton,
  Switch,
  useToast,
} from "@/components/ui";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import { formatDateTimeId, getRoleLabel } from "@/components/dashboard/types";
import { useTheme } from "@/components/theme/ThemeProvider";

export default function PengaturanPage() {
  const { user, userLoading, refreshUser, logout, queue } = useDashboard();
  const { theme, setTheme } = useTheme();
  const { toast } = useToast();
  const [verifying, setVerifying] = React.useState(false);

  const handleRefreshSession = async () => {
    try {
      setVerifying(true);
      await refreshUser();
      toast({
        title: "Akun aktif",
        description: "Data akun Anda berhasil diperbarui.",
        tone: "success",
      });
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ink">
            Akun Saya
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Informasi akun, tampilan aplikasi, dan bengkel Anda saat ini.
          </p>
        </div>

        <Button
          variant="outline"
          size="md"
          onClick={() => void logout()}
          className="self-start sm:self-auto"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          <span>Keluar</span>
        </Button>
      </div>

      <Card>
        <CardContent className="flex items-center justify-between gap-4 p-5">
          <div className="flex items-center gap-3">
            <Moon className="h-5 w-5 text-accent-fg" aria-hidden="true" />
            <div>
              <label
                htmlFor="settings-dark-mode"
                className="cursor-pointer text-sm font-semibold text-ink"
              >
                Tampilan Gelap
              </label>
              <p className="text-xs text-ink-muted">
                Nyaman dipakai saat malam atau di ruangan redup.
              </p>
            </div>
          </div>
          <Switch
            id="settings-dark-mode"
            checked={theme === "dark"}
            onCheckedChange={(checked) => setTheme(checked ? "dark" : "light")}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <UserCheck className="h-5 w-5 text-accent-fg" aria-hidden="true" />
            <span>Identitas Pengguna</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {userLoading && !user ? (
            <Skeleton className="h-36 w-full" />
          ) : user ? (
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-canvas p-4">
                <dt className="text-xs text-ink-muted">Nama</dt>
                <dd className="mt-1 font-semibold text-ink">{user.name}</dd>
              </div>
              <div className="rounded-xl border border-border bg-canvas p-4">
                <dt className="text-xs text-ink-muted">Peran</dt>
                <dd className="mt-1">
                  <Badge variant="terracotta">{getRoleLabel(user.role)}</Badge>
                </dd>
              </div>
              <div className="rounded-xl border border-border bg-canvas p-4">
                <dt className="text-xs text-ink-muted">Email</dt>
                <dd className="mt-1 truncate font-medium text-ink">
                  {user.email}
                </dd>
              </div>
              <div className="rounded-xl border border-border bg-canvas p-4">
                <dt className="text-xs text-ink-muted">Wilayah &amp; Telepon</dt>
                <dd className="mt-1 font-medium tabular-nums text-ink">
                  {user.clusterCity ?? "-"} · {user.phone ?? "-"}
                </dd>
              </div>
              <div className="rounded-xl border border-border bg-canvas p-4 sm:col-span-2">
                <dt className="text-xs text-ink-muted">Bengkel / Usaha</dt>
                <dd className="mt-1 font-semibold text-ink">
                  {user.workshopName ?? "Mitra ekosistem KriyaEkspor"}
                </dd>
              </div>
            </dl>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-xs text-ink-muted">
            <span>
              Data menunggu kirim:{" "}
              <strong className="tabular-nums text-ink">
                {queue.pendingCount}
              </strong>
              {queue.lastSyncAt
                ? ` · Terakhir kirim ${formatDateTimeId(queue.lastSyncAt)}`
                : ""}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleRefreshSession()}
              disabled={verifying}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${verifying ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>Perbarui Data Akun</span>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

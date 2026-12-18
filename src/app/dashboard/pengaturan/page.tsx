"use client";

import * as React from "react";
import { KeyRound, LogOut, Moon, RefreshCw, Save, Server, Sun, UserCircle } from "lucide-react";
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
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Switch,
  useToast,
} from "@/components/ui";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import { getRoleLabel } from "@/components/dashboard/types";
import { useTheme } from "@/components/theme/ThemeProvider";
import {
  isOfflineApiResponse,
  loadCachedResource,
  saveCachedResource,
} from "@/lib/offline-cache";
import { reportNetworkOffline, reportNetworkOnline } from "@/lib/offline-queue";

interface AndroidBridgeApi {
  getServerConfig?: () => string;
  changeServer?: () => void;
}

interface WorkshopData {
  id: string;
  name: string;
  cluster_city: string;
  craft_specialty: string;
  address: string;
  kiln_count: number;
  weekly_capacity_baseline: number;
  literacy_tier: "dasar" | "menengah" | "mahir";
}

export default function PengaturanPage() {
  const { user, userLoading, refreshUser, logout } = useDashboard();
  const { theme, setTheme } = useTheme();
  const { toast } = useToast();

  const [refreshing, setRefreshing] = React.useState(false);
  const [savingProfile, setSavingProfile] = React.useState(false);
  const [savingPassword, setSavingPassword] = React.useState(false);
  const [profileError, setProfileError] = React.useState<string | null>(null);

  const [name, setName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [craftSpecialty, setCraftSpecialty] = React.useState("");
  const [literacyTier, setLiteracyTier] = React.useState<"dasar" | "menengah" | "mahir">("menengah");

  const [workshop, setWorkshop] = React.useState<WorkshopData | null>(null);
  const [workshopName, setWorkshopName] = React.useState("");
  const [workshopAddress, setWorkshopAddress] = React.useState("");
  const [kilnCount, setKilnCount] = React.useState("1");
  const [weeklyBaseline, setWeeklyBaseline] = React.useState("25");

  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [androidBridge, setAndroidBridge] = React.useState<AndroidBridgeApi | null>(null);
  const [androidServerLabel, setAndroidServerLabel] = React.useState<string>("");

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const bridge = (window as { KriyaAndroid?: AndroidBridgeApi }).KriyaAndroid;
    if (bridge) {
      setAndroidBridge(bridge);
      try {
        setAndroidServerLabel(bridge.getServerConfig?.() ?? "Otomatis (USB / Wi-Fi LAN)");
      } catch {
        setAndroidServerLabel("Otomatis (USB / Wi-Fi LAN)");
      }
    }
  }, []);

  const applyProfileJson = React.useCallback(
    (json: {
      user?: {
        name: string;
        phone: string;
        craft_specialty: string;
        literacy_tier: "dasar" | "menengah" | "mahir";
        workshop_name: string | null;
      };
      workshop?: WorkshopData | null;
    }) => {
      if (json.user) {
        setName(json.user.name);
        setPhone(json.user.phone ?? "");
        setCraftSpecialty(json.user.craft_specialty ?? "");
        setLiteracyTier(json.user.literacy_tier ?? "menengah");
      }
      if (json.workshop) {
        setWorkshop(json.workshop);
        setWorkshopName(json.workshop.name);
        setWorkshopAddress(json.workshop.address ?? "");
        setKilnCount(String(json.workshop.kiln_count));
        setWeeklyBaseline(String(json.workshop.weekly_capacity_baseline));
      }
    },
    []
  );

  const loadProfile = React.useCallback(async () => {
    try {
      const res = await fetch("/api/profile", {
        credentials: "include",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        user?: {
          name: string;
          phone: string;
          craft_specialty: string;
          literacy_tier: "dasar" | "menengah" | "mahir";
          workshop_name: string | null;
        };
        workshop?: WorkshopData | null;
        offline?: boolean;
      };
      if (isOfflineApiResponse(res, json as Record<string, unknown>)) {
        reportNetworkOffline();
        const cached = await loadCachedResource<typeof json>(
          user?.id,
          "profile_detail"
        );
        if (cached?.data) applyProfileJson(cached.data);
        return;
      }
      if (!res.ok) return;
      reportNetworkOnline();
      applyProfileJson(json);
      if (user?.id) {
        void saveCachedResource(user.id, "profile_detail", json);
      }
    } catch {
      reportNetworkOffline();
      const cached = await loadCachedResource<{
        user?: {
          name: string;
          phone: string;
          craft_specialty: string;
          literacy_tier: "dasar" | "menengah" | "mahir";
          workshop_name: string | null;
        };
        workshop?: WorkshopData | null;
      }>(user?.id, "profile_detail");
      if (cached?.data) applyProfileJson(cached.data);
    }
  }, [applyProfileJson, user?.id]);

  React.useEffect(() => {
    if (!user?.id) return;
    void loadProfile();
  }, [loadProfile, user?.id]);

  const handleRefresh = async () => {
    setRefreshing(true);
    const ok = await refreshUser();
    if (ok) {
      await loadProfile();
      toast({
        title: "Akun aktif",
        description: "Data akun Anda berhasil dimuat ulang dari server.",
        tone: "success",
      });
    } else {
      toast({
        title: "Gagal memuat ulang",
        description: "Periksa koneksi internet Anda.",
        tone: "error",
      });
    }
    setRefreshing(false);
  };

  const handleSaveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    setProfileError(null);
    try {
      setSavingProfile(true);
      const body: Record<string, unknown> = {
        name: name.trim(),
        phone: phone.trim(),
        craft_specialty: craftSpecialty.trim(),
        literacy_tier: literacyTier,
      };
      if (user?.role === "perajin" && workshop) {
        body.workshop_name = workshopName.trim();
        body.workshop_address = workshopAddress.trim();
        body.kiln_count = Number(kilnCount) || 1;
        body.weekly_capacity_baseline = Number(weeklyBaseline) || 25;
      }

      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setProfileError(json.error ?? "Gagal menyimpan perubahan profil.");
        return;
      }
      await refreshUser();
      await loadProfile();
      toast({
        title: "Profil tersimpan",
        description: "Perubahan akun dan profil bengkel sudah aktif.",
        tone: "success",
      });
    } catch {
      setProfileError("Tidak dapat terhubung ke server.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (newPassword.length < 8) {
      toast({
        title: "Kata sandi terlalu pendek",
        description: "Kata sandi baru minimal 8 karakter.",
        tone: "error",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      toast({
        title: "Konfirmasi kata sandi tidak cocok",
        tone: "error",
      });
      return;
    }

    try {
      setSavingPassword(true);
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({
          title: "Gagal mengubah kata sandi",
          description: json.error ?? "Kata sandi saat ini salah.",
          tone: "error",
        });
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast({
        title: "Kata sandi diperbarui",
        description: "Gunakan kata sandi baru saat masuk berikutnya.",
        tone: "success",
      });
    } catch {
      toast({ title: "Koneksi terputus", tone: "error" });
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-ink">Akun Saya</h2>
        <p className="mt-1 text-sm text-ink-secondary">
          Perbarui profil akun, data bengkel, kata sandi, dan pilihan tampilan layar.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <UserCircle className="h-5 w-5 text-accent-fg" aria-hidden="true" />
            <span>Profil Pengguna &amp; Bengkel</span>
          </CardTitle>
          <CardDescription>
            Informasi ini tampil pada catatan produksi dan pesanan Anda.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {userLoading ? (
            <Skeleton className="h-36 w-full" />
          ) : user ? (
            <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-5">
              {profileError ? (
                <Alert variant="error">
                  <AlertDescription>{profileError}</AlertDescription>
                </Alert>
              ) : null}

              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-canvas px-4 py-3 text-xs">
                <Badge variant="sage">{getRoleLabel(user.role)}</Badge>
                <span className="font-medium text-ink">{user.email}</span>
                {user.clusterCity ? (
                  <span className="text-ink-muted">· Klaster {user.clusterCity}</span>
                ) : null}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="prof-name">Nama Lengkap</Label>
                  <Input
                    id="prof-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prof-phone">Nomor HP / WhatsApp</Label>
                  <Input
                    id="prof-phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+62-812-xxxx-xxxx"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prof-specialty">Bidang Keahlian / Usaha</Label>
                  <Input
                    id="prof-specialty"
                    value={craftSpecialty}
                    onChange={(e) => setCraftSpecialty(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prof-literacy">Tingkat Kemudahan Antarmuka</Label>
                  <Select
                    value={literacyTier}
                    onValueChange={(v) =>
                      setLiteracyTier(v as "dasar" | "menengah" | "mahir")
                    }
                  >
                    <SelectTrigger id="prof-literacy">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="dasar">Dasar (Ringkas)</SelectItem>
                      <SelectItem value="menengah">Menengah</SelectItem>
                      <SelectItem value="mahir">Mahir</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {user.role === "perajin" && workshop ? (
                <div className="space-y-4 rounded-xl border border-border bg-canvas p-4">
                  <p className="text-sm font-semibold text-ink">
                    Data Bengkel &amp; Ruang Oven Pengering
                  </p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="ws-name">Nama Bengkel</Label>
                      <Input
                        id="ws-name"
                        value={workshopName}
                        onChange={(e) => setWorkshopName(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ws-address">Alamat Bengkel</Label>
                      <Input
                        id="ws-address"
                        value={workshopAddress}
                        onChange={(e) => setWorkshopAddress(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ws-kiln">Jumlah Ruang Oven Pengering</Label>
                      <Input
                        id="ws-kiln"
                        type="number"
                        min={0}
                        max={50}
                        value={kilnCount}
                        onChange={(e) => setKilnCount(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ws-cap">Kapasitas Dasar per Minggu (unit)</Label>
                      <Input
                        id="ws-cap"
                        type="number"
                        min={1}
                        max={5000}
                        value={weeklyBaseline}
                        onChange={(e) => setWeeklyBaseline(e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button type="submit" variant="primary" disabled={savingProfile}>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  <span>{savingProfile ? "Menyimpan…" : "Simpan Profil"}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleRefresh()}
                  disabled={refreshing}
                >
                  <RefreshCw
                    className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                  <span>Perbarui Data Akun</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void logout()}
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>Keluar</span>
                </Button>
              </div>
            </form>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-5 w-5 text-accent-fg" aria-hidden="true" />
            <span>Ubah Kata Sandi</span>
          </CardTitle>
          <CardDescription>
            Ganti kata sandi akun secara berkala untuk menjaga keamanan data bengkel.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => void handleChangePassword(e)}
            className="grid gap-4 sm:grid-cols-3"
          >
            <div className="space-y-1.5">
              <Label htmlFor="pwd-current">Kata Sandi Saat Ini</Label>
              <Input
                id="pwd-current"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pwd-new">Kata Sandi Baru</Label>
              <Input
                id="pwd-new"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pwd-confirm">Ulangi Kata Sandi Baru</Label>
              <Input
                id="pwd-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>
            <div className="sm:col-span-3">
              <Button type="submit" variant="outline" disabled={savingPassword}>
                {savingPassword ? "Memproses…" : "Ganti Kata Sandi"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent-soft text-accent-fg">
              {theme === "dark" ? (
                <Moon className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Sun className="h-5 w-5" aria-hidden="true" />
              )}
            </span>
            <div>
              <label
                htmlFor="settings-dark-mode"
                className="cursor-pointer text-sm font-semibold text-ink"
              >
                Tampilan Gelap
              </label>
              <p className="text-xs text-ink-muted">
                Lebih nyaman untuk mata saat bekerja di malam hari.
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

      {androidBridge ? (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent-soft text-accent-fg">
                <Server className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-semibold text-ink">
                  Server Sinkronisasi (Android)
                </p>
                <p className="text-xs text-ink-muted">
                  Aktif: {androidServerLabel || "Otomatis (USB / Wi-Fi LAN)"}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => androidBridge.changeServer?.()}
            >
              Ganti Alamat Server
            </Button>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

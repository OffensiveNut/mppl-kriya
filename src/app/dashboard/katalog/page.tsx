"use client";

import * as React from "react";
import {
  Eye,
  FileSignature,
  Lock,
  Plus,
  RefreshCw,
  ShoppingBag,
  Unlock,
} from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  useToast,
} from "@/components/ui";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import { formatDateTimeId } from "@/components/dashboard/types";

interface CatalogItem {
  id: string;
  code: string;
  title: string;
  category: string;
  cluster_city: string;
  wood_or_material: string;
  dimensions: string;
  lead_days: number;
  moisture_limit_pct: number;
  price_band_public: string;
  owner_workshop_id: string;
  owner_workshop_name: string;
  spec_version: number;
  is_restricted: boolean;
  nda_signed: boolean;
  preview_available: boolean;
  preview_svg_seed: string | null;
  watermark_text: string | null;
  cad_locked: boolean;
  cad_file_ref: string | null;
  analog_hole_notice: string;
}

function CraftBlueprintPreview({
  seed,
  title,
  dimensions,
}: {
  seed: string;
  title: string;
  dimensions: string;
}) {
  return (
    <svg
      viewBox="0 0 420 220"
      className="h-52 w-full rounded-xl border border-border bg-canvas"
      role="img"
      aria-label={`Sketsa ukuran untuk ${title}`}
    >
      <defs>
        <pattern
          id={`grid-${seed}`}
          width="20"
          height="20"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M 20 0 L 0 0 0 20"
            fill="none"
            stroke="var(--border)"
            strokeWidth="0.8"
          />
        </pattern>
      </defs>
      <rect width="420" height="220" fill={`url(#grid-${seed})`} />
      <g
        stroke="var(--ink)"
        strokeWidth="1.5"
        fill="var(--subtle)"
        fillOpacity="0.85"
      >
        <rect x="70" y="55" width="280" height="24" rx="2" />
        <rect x="86" y="79" width="18" height="96" rx="1" />
        <rect x="316" y="79" width="18" height="96" rx="1" />
        <line x1="104" y1="138" x2="316" y2="138" />
        <line x1="104" y1="146" x2="316" y2="146" />
        <rect x="135" y="79" width="150" height="12" fill="var(--accent-soft)" />
      </g>
      <g stroke="var(--accent-fg)" strokeWidth="1" strokeDasharray="3 2">
        <line x1="70" y1="36" x2="350" y2="36" />
        <line x1="70" y1="30" x2="70" y2="48" />
        <line x1="350" y1="30" x2="350" y2="48" />
      </g>
      <text
        x="210"
        y="30"
        textAnchor="middle"
        fill="var(--accent-fg)"
        fontSize="11"
        fontFamily="sans-serif"
        fontWeight="600"
      >
        {dimensions}
      </text>
    </svg>
  );
}

export default function KatalogPage() {
  const { user } = useDashboard();
  const { toast } = useToast();

  const [items, setItems] = React.useState<CatalogItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [forbiddenError, setForbiddenError] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const [selectedItem, setSelectedItem] = React.useState<CatalogItem | null>(null);
  const [ndaAcceptedCheck, setNdaAcceptedCheck] = React.useState(false);
  const [signingNda, setSigningNda] = React.useState(false);
  const [liveTimestamp, setLiveTimestamp] = React.useState("");

  const [poQty, setPoQty] = React.useState("25");
  const [poPrice, setPoPrice] = React.useState("32000000");
  const [poDate, setPoDate] = React.useState("2027-07-15");
  const [creatingPo, setCreatingPo] = React.useState(false);

  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [upTitle, setUpTitle] = React.useState("");
  const [upCategory, setUpCategory] = React.useState("Furnitur Kayu");
  const [upCluster, setUpCluster] = React.useState<
    "Jepara" | "Yogyakarta" | "Bali"
  >("Jepara");
  const [upMaterial, setUpMaterial] = React.useState("Kayu Jati Perhutani");
  const [upDimensions, setUpDimensions] = React.useState("180x90x75 cm");
  const [upLeadDays, setUpLeadDays] = React.useState("21");
  const [upMoisture, setUpMoisture] = React.useState("12");
  const [upPriceBand, setUpPriceBand] = React.useState("Rp 2.200.000 - 2.600.000");

  const canUpload =
    user?.role === "eksportir" ||
    user?.role === "perajin" ||
    user?.role === "koperasi";
  const canSignNda =
    user?.role === "eksportir" ||
    user?.role === "pembeli" ||
    user?.role === "koperasi";
  const canCreateOrder = canSignNda;

  React.useEffect(() => {
    const updateNow = () => setLiveTimestamp(new Date().toISOString());
    updateNow();
    const timer = setInterval(updateNow, 15000);
    return () => clearInterval(timer);
  }, []);

  const loadCatalog = React.useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      setForbiddenError(null);
      const res = await fetch("/api/catalog", {
        credentials: "include",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        items?: CatalogItem[];
        error?: string;
      };
      if (res.status === 403) {
        setForbiddenError(
          json.error ?? "Menu katalog tidak tersedia untuk akun Anda."
        );
        setItems([]);
        return;
      }
      if (!res.ok) {
        setError(json.error ?? "Gagal memuat katalog desain.");
        return;
      }
      const nextItems = json.items ?? [];
      setItems(nextItems);
      setSelectedItem((prev) =>
        prev ? nextItems.find((i) => i.id === prev.id) ?? null : null
      );
    } catch {
      setError("Koneksi terputus saat memuat katalog.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const handleAcceptNda = async () => {
    if (!selectedItem || !ndaAcceptedCheck) return;
    try {
      setSigningNda(true);
      const res = await fetch(`/api/catalog/${selectedItem.id}/nda`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ accepted: true, nda_version: "NDA-KRIYA-v1.0" }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({
          title: "Persetujuan gagal",
          description: json.error ?? "Periksa akun Anda.",
          tone: "error",
        });
        return;
      }
      toast({
        title: "Perjanjian kerahasiaan disetujui",
        description: "Pratinjau desain sudah bisa dilihat.",
        tone: "success",
      });
      setNdaAcceptedCheck(false);
      await loadCatalog();
    } catch {
      toast({
        title: "Gagal menyimpan persetujuan",
        description: "Periksa koneksi internet Anda.",
        tone: "error",
      });
    } finally {
      setSigningNda(false);
    }
  };

  const handleCreateOrder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedItem) return;
    try {
      setCreatingPo(true);
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          catalog_item_id: selectedItem.id,
          qty: Number(poQty),
          agreed_price_idr: Number(poPrice),
          target_delivery_date: poDate,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        order?: { order_code: string };
        error?: string;
      };
      if (!res.ok) {
        toast({
          title: "Gagal membuat pesanan",
          description: json.error ?? "Periksa isian pesanan.",
          tone: "error",
        });
        return;
      }
      toast({
        title: `Pesanan ${json.order?.order_code ?? ""} dibuat`,
        description: "Gambar kerja lengkap sekarang sudah terbuka.",
        tone: "success",
      });
      await loadCatalog();
    } catch {
      toast({
        title: "Gagal membuat pesanan",
        description: "Periksa koneksi jaringan.",
        tone: "error",
      });
    } finally {
      setCreatingPo(false);
    }
  };

  const handleUploadSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      setUploading(true);
      const res = await fetch("/api/catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          title: upTitle,
          category: upCategory,
          cluster_city: upCluster,
          wood_or_material: upMaterial,
          dimensions: upDimensions,
          lead_days: Number(upLeadDays),
          moisture_limit_pct: Number(upMoisture),
          price_band_public: upPriceBand,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({
          title: "Gagal menambah desain",
          description: json.error ?? "Periksa kelengkapan kolom.",
          tone: "error",
        });
        return;
      }
      toast({
        title: "Desain ditambahkan",
        description: "Gambar kerja dikunci sampai pesanan dibuat.",
        tone: "success",
      });
      setUploadOpen(false);
      setUpTitle("");
      await loadCatalog();
    } catch {
      toast({
        title: "Gagal menghubungi server",
        description: "Coba beberapa saat lagi.",
        tone: "error",
      });
    } finally {
      setUploading(false);
    }
  };

  const dynamicWatermarkLabel = selectedItem
    ? `${selectedItem.watermark_text ?? user?.name ?? "Peninjau"} · ${formatDateTimeId(liveTimestamp)}`
    : "";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ink">
            Katalog Desain
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Desain perajin dilindungi perjanjian kerahasiaan sebelum pemesanan resmi.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="md"
            onClick={() => void loadCatalog()}
            disabled={loading}
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Muat Ulang</span>
          </Button>
          {canUpload ? (
            <Button
              variant="primary"
              size="md"
              onClick={() => setUploadOpen(true)}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Tambah Desain</span>
            </Button>
          ) : null}
        </div>
      </div>

      {forbiddenError ? (
        <Alert variant="error">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <AlertTitle>Akses Terbatas</AlertTitle>
            <AlertDescription>{forbiddenError}</AlertDescription>
          </div>
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="warning">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <Skeleton key={idx} className="h-60 w-full" />
          ))}
        </div>
      ) : !forbiddenError && items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-ink-muted">
            Belum ada desain katalog yang tersedia untuk akun Anda.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <Card key={item.id} className="flex flex-col justify-between">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold tabular-nums text-accent-fg">
                    {item.code}
                  </span>
                  <Badge variant={item.nda_signed ? "sage" : "amber"}>
                    {item.nda_signed ? "Bisa Dilihat" : "Perlu Persetujuan"}
                  </Badge>
                </div>
                <CardTitle className="pt-1 text-base">{item.title}</CardTitle>
                <p className="text-xs text-ink-muted">
                  {item.owner_workshop_name} · {item.cluster_city}
                </p>
              </CardHeader>

              <CardContent className="space-y-2 pt-1 text-xs text-ink-secondary">
                <p>Bahan: {item.wood_or_material}</p>
                <p className="tabular-nums">
                  Ukuran: {item.dimensions} · Estimasi {item.lead_days} hari
                </p>
                <p className="font-semibold text-ink">{item.price_band_public}</p>
              </CardContent>

              <CardFooter>
                <Button
                  variant={item.nda_signed ? "outline" : "primary"}
                  size="md"
                  className="w-full"
                  onClick={() => {
                    setNdaAcceptedCheck(false);
                    setSelectedItem(item);
                  }}
                >
                  <Eye className="h-4 w-4" aria-hidden="true" />
                  <span>{item.nda_signed ? "Lihat Detail" : "Buka Desain"}</span>
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      <p className="text-xs text-ink-muted">
        Perlindungan desain mengandalkan seleksi pembeli, perjanjian kerahasiaan, dan penandaan identitas peninjau.
      </p>

      <Dialog
        open={Boolean(selectedItem)}
        onOpenChange={(open) => {
          if (!open) setSelectedItem(null);
        }}
      >
        <DialogContent className="max-w-2xl">
          {selectedItem ? (
            <>
              <DialogHeader>
                <DialogTitle>{selectedItem.title}</DialogTitle>
                <DialogDescription>
                  {selectedItem.owner_workshop_name} · {selectedItem.cluster_city} ·{" "}
                  {selectedItem.wood_or_material}
                </DialogDescription>
              </DialogHeader>

              {!selectedItem.nda_signed ? (
                <div className="space-y-4 rounded-xl border border-warning-border bg-warning-bg p-5">
                  <div className="flex items-start gap-3">
                    <FileSignature
                      className="mt-0.5 h-5 w-5 shrink-0 text-warning-fg"
                      aria-hidden="true"
                    />
                    <div className="space-y-1 text-sm text-ink">
                      <p className="font-semibold">Setujui Kerahasiaan Desain</p>
                      <p className="text-xs leading-relaxed text-ink-secondary">
                        Dengan menyetujui ini, Anda berjanji tidak meniru atau
                        memproduksi desain ini di luar bengkel pemilik tanpa
                        pesanan resmi.
                      </p>
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-surface p-3 text-xs text-ink">
                    <input
                      type="checkbox"
                      checked={ndaAcceptedCheck}
                      onChange={(e) => setNdaAcceptedCheck(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-accent-bg"
                    />
                    <span>
                      Saya setuju menjaga kerahasiaan desain{" "}
                      <strong>{selectedItem.title}</strong>.
                    </span>
                  </label>

                  {canSignNda ? (
                    <Button
                      variant="primary"
                      size="md"
                      disabled={!ndaAcceptedCheck || signingNda}
                      onClick={() => void handleAcceptNda()}
                    >
                      {signingNda ? "Memproses…" : "Setujui & Lihat Desain"}
                    </Button>
                  ) : (
                    <p className="text-xs font-medium text-danger-fg">
                      Akun Anda hanya dapat melihat ringkasan katalog.
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="relative overflow-hidden rounded-xl border border-border">
                    <CraftBlueprintPreview
                      seed={selectedItem.preview_svg_seed ?? selectedItem.code}
                      title={selectedItem.title}
                      dimensions={selectedItem.dimensions}
                    />
                    <div
                      aria-label="Penanda identitas peninjau"
                      className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden p-4 select-none"
                    >
                      <span className="-rotate-12 rounded-md border border-accent-border bg-surface/90 px-3 py-1 text-xs font-semibold tabular-nums text-accent-fg">
                        {dynamicWatermarkLabel}
                      </span>
                    </div>
                  </div>

                  <div
                    className={`rounded-xl border p-3.5 text-xs ${
                      selectedItem.cad_locked
                        ? "border-border bg-canvas text-ink-secondary"
                        : "border-success-border bg-success-bg text-success-fg"
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold">
                      {selectedItem.cad_locked ? (
                        <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                      ) : (
                        <Unlock className="h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        {selectedItem.cad_locked
                          ? "Gambar kerja lengkap terbuka setelah pesanan resmi dibuat."
                          : `File gambar kerja terbuka: ${selectedItem.cad_file_ref}`}
                      </span>
                    </div>
                  </div>

                  {canCreateOrder ? (
                    <form
                      onSubmit={(e) => void handleCreateOrder(e)}
                      className="space-y-3 rounded-xl border border-border bg-canvas p-4"
                    >
                      <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                        <ShoppingBag
                          className="h-4 w-4 text-accent-fg"
                          aria-hidden="true"
                        />
                        <span>Buat Pesanan Resmi</span>
                      </p>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="space-y-1">
                          <Label htmlFor="po-qty" className="text-xs">
                            Jumlah (unit)
                          </Label>
                          <Input
                            id="po-qty"
                            type="number"
                            min={1}
                            value={poQty}
                            onChange={(e) => setPoQty(e.target.value)}
                            required
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="po-price" className="text-xs">
                            Total Harga (Rp)
                          </Label>
                          <Input
                            id="po-price"
                            type="number"
                            min={1000}
                            value={poPrice}
                            onChange={(e) => setPoPrice(e.target.value)}
                            required
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="po-date" className="text-xs">
                            Target Kirim
                          </Label>
                          <Input
                            id="po-date"
                            type="date"
                            value={poDate}
                            onChange={(e) => setPoDate(e.target.value)}
                            required
                          />
                        </div>
                      </div>
                      <Button
                        type="submit"
                        variant="primary"
                        size="md"
                        disabled={creatingPo}
                      >
                        {creatingPo ? "Membuat Pesanan…" : "Kirim Pesanan"}
                      </Button>
                    </form>
                  ) : null}
                </div>
              )}
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Tambah Desain Katalog</DialogTitle>
            <DialogDescription>
              Gambar kerja lengkap tetap terkunci sampai ada pesanan resmi.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => void handleUploadSubmit(e)}
            className="space-y-3.5"
          >
            <div className="space-y-1">
              <Label htmlFor="up-title">Nama Desain</Label>
              <Input
                id="up-title"
                value={upTitle}
                onChange={(e) => setUpTitle(e.target.value)}
                placeholder="Contoh: Kursi Teras Jati Minimalis"
                required
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="up-cat">Jenis Produk</Label>
                <Input
                  id="up-cat"
                  value={upCategory}
                  onChange={(e) => setUpCategory(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="up-cluster">Klaster</Label>
                <Select
                  value={upCluster}
                  onValueChange={(v) =>
                    setUpCluster(v as "Jepara" | "Yogyakarta" | "Bali")
                  }
                >
                  <SelectTrigger id="up-cluster">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Jepara">Jepara</SelectItem>
                    <SelectItem value="Yogyakarta">Yogyakarta</SelectItem>
                    <SelectItem value="Bali">Bali</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="up-mat">Bahan Utama</Label>
                <Input
                  id="up-mat"
                  value={upMaterial}
                  onChange={(e) => setUpMaterial(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="up-dim">Ukuran</Label>
                <Input
                  id="up-dim"
                  value={upDimensions}
                  onChange={(e) => setUpDimensions(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="up-lead">Waktu (hari)</Label>
                <Input
                  id="up-lead"
                  type="number"
                  min={7}
                  max={90}
                  value={upLeadDays}
                  onChange={(e) => setUpLeadDays(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="up-mc">Batas Air %</Label>
                <Input
                  id="up-mc"
                  type="number"
                  min={6}
                  max={20}
                  value={upMoisture}
                  onChange={(e) => setUpMoisture(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="up-price">Kisaran Harga</Label>
                <Input
                  id="up-price"
                  value={upPriceBand}
                  onChange={(e) => setUpPriceBand(e.target.value)}
                  required
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setUploadOpen(false)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={uploading}>
                {uploading ? "Menyimpan…" : "Simpan Desain"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

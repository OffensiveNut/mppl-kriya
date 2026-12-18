"use client";

import * as React from "react";
import {
  Ban,
  Box,
  CheckCircle2,
  Download,
  Edit2,
  Eye,
  FileImage,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShoppingBag,
  Trash2,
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
  CardDescription,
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
import dynamic from "next/dynamic";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import { loadFurniture3DViewer } from "@/components/dashboard/lazy-loaders";
import { WatermarkOverlay } from "@/components/dashboard/WatermarkOverlay";
import { formatDateTimeId } from "@/components/dashboard/types";

const Furniture3DViewer = dynamic(
  () => loadFurniture3DViewer().then((mod) => mod.Furniture3DViewer),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[300px] w-full items-center justify-center rounded-lg border border-border bg-surface text-xs text-ink-muted sm:h-[340px]">
        Memuat pratinjau 3D...
      </div>
    ),
  }
);
import {
  compressPhotoFile,
  readCadOrSpecFile,
  uploadCompressedMedia,
  type CompressedMediaResult,
} from "@/lib/image-compress";
import {
  isOfflineApiResponse,
  loadCachedResource,
  saveCachedResource,
} from "@/lib/offline-cache";
import {
  reportNetworkOffline,
  reportNetworkOnline,
  subscribeSyncComplete,
} from "@/lib/offline-queue";

interface NdaSigner {
  user_id: string;
  user_name: string;
  user_email: string;
  signed_at: string;
  revoked: boolean;
  revoked_reason: string;
}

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
  blueprint_kind?: "chair" | "table" | "lamp" | "sofa" | "cabinet";
  spec_version: number;
  nda_signed: boolean;
  nda_revoked?: boolean;
  nda_revoked_reason?: string;
  preview_available: boolean;
  preview_svg_seed: string | null;
  preview_url?: string | null;
  preview_filename?: string | null;
  preview_mime_type?: string | null;
  watermark_text: string | null;
  cad_locked: boolean;
  cad_file_ref: string | null;
  cad_download_url?: string | null;
  cad_filename?: string | null;
  can_edit?: boolean;
  nda_signers?: NdaSigner[];
  analog_hole_notice: string;
}

export default function KatalogPage() {
  const { user } = useDashboard();
  const { toast } = useToast();

  const [items, setItems] = React.useState<CatalogItem[]>([]);
  const [analogNotice, setAnalogNotice] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [forbidden, setForbidden] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [searchQuery, setSearchQuery] = React.useState("");

  const [selectedItem, setSelectedItem] = React.useState<CatalogItem | null>(
    null
  );
  const [detailOpen, setDetailOpen] = React.useState(false);
  const [ndaChecked, setNdaChecked] = React.useState(false);
  const [signingNda, setSigningNda] = React.useState(false);
  const [liveTimestamp, setLiveTimestamp] = React.useState("");

  const [poQty, setPoQty] = React.useState("20");
  const [poPrice, setPoPrice] = React.useState("32000000");
  const [poDate, setPoDate] = React.useState("2027-07-15");
  const [creatingPo, setCreatingPo] = React.useState(false);

  // Create / Upload design modal
  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState("Kursi & Meja Makan");
  const [blueprintKind, setBlueprintKind] = React.useState<
    "chair" | "table" | "lamp" | "sofa" | "cabinet"
  >("chair");
  const [woodMaterial, setWoodMaterial] = React.useState("Kayu Jati Grade A");
  const [dimensions, setDimensions] = React.useState("60 x 58 x 82 cm");
  const [leadDays, setLeadDays] = React.useState("24");
  const [moistureLimit, setMoistureLimit] = React.useState("12");
  const [priceBand, setPriceBand] = React.useState("Rp2.600.000 - Rp3.100.000");
  const [previewFile, setPreviewFile] = React.useState<CompressedMediaResult | null>(null);
  const [cadFile, setCadFile] = React.useState<CompressedMediaResult | null>(null);

  // Edit modal
  const [editItem, setEditItem] = React.useState<CatalogItem | null>(null);
  const [editTitle, setEditTitle] = React.useState("");
  const [editBlueprintKind, setEditBlueprintKind] = React.useState<
    "chair" | "table" | "lamp" | "sofa" | "cabinet"
  >("chair");
  const [editWood, setEditWood] = React.useState("");
  const [editDims, setEditDims] = React.useState("");
  const [editMoisture, setEditMoisture] = React.useState("12");
  const [editPriceBand, setEditPriceBand] = React.useState("");
  const [editLeadDays, setEditLeadDays] = React.useState("24");
  const [editPreviewFile, setEditPreviewFile] =
    React.useState<CompressedMediaResult | null>(null);
  const [editCadFile, setEditCadFile] =
    React.useState<CompressedMediaResult | null>(null);
  const [editRegenerateBlueprint, setEditRegenerateBlueprint] =
    React.useState(false);
  const [savingEdit, setSavingEdit] = React.useState(false);
  const [previewMode, setPreviewMode] = React.useState<"3d" | "2d">("3d");

  const openEditModal = (item: CatalogItem) => {
    setEditItem(item);
    setEditTitle(item.title);
    setEditBlueprintKind(item.blueprint_kind ?? "table");
    setEditWood(item.wood_or_material);
    setEditDims(item.dimensions);
    setEditMoisture(String(item.moisture_limit_pct));
    setEditPriceBand(item.price_band_public);
    setEditLeadDays(String(item.lead_days));
    setEditPreviewFile(null);
    setEditCadFile(null);
    setEditRegenerateBlueprint(false);
  };

  const canUpload =
    user?.role === "perajin" ||
    user?.role === "desainer" ||
    user?.role === "koperasi" ||
    user?.role === "eksportir";
  const canCreatePo =
    user?.role === "eksportir" ||
    user?.role === "koperasi";

  const loadCatalog = React.useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      setForbidden(null);
      const res = await fetch("/api/catalog", {
        credentials: "include",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        items?: CatalogItem[];
        analog_hole_notice?: string;
        error?: string;
        offline?: boolean;
      };
      if (isOfflineApiResponse(res, json as Record<string, unknown>)) {
        reportNetworkOffline();
        const cached = await loadCachedResource<{
          items?: CatalogItem[];
          analog_hole_notice?: string;
        }>(user?.id, "catalog");
        if (cached?.data?.items) {
          setItems(cached.data.items);
          if (cached.data.analog_hole_notice) {
            setAnalogNotice(cached.data.analog_hole_notice);
          }
        } else {
          setError("Sinyal terputus dan belum ada katalog tersimpan di perangkat.");
        }
        return;
      }
      if (res.status === 403) {
        setForbidden(
          json.error ?? "Katalog desain tidak tersedia untuk peran Anda."
        );
        setItems([]);
        return;
      }
      if (!res.ok) {
        setError(json.error ?? "Gagal memuat katalog desain.");
        return;
      }
      reportNetworkOnline();
      const nextItems = json.items ?? [];
      setItems(nextItems);
      if (json.analog_hole_notice) {
        setAnalogNotice(json.analog_hole_notice);
      }
      if (user?.id) {
        void saveCachedResource(user.id, "catalog", {
          items: nextItems,
          analog_hole_notice: json.analog_hole_notice,
        });
      }
      setSelectedItem((prev) =>
        prev ? nextItems.find((i) => i.id === prev.id) ?? null : null
      );
    } catch {
      reportNetworkOffline();
      const cached = await loadCachedResource<{
        items?: CatalogItem[];
        analog_hole_notice?: string;
      }>(user?.id, "catalog");
      if (cached?.data?.items) {
        setItems(cached.data.items);
        if (cached.data.analog_hole_notice) {
          setAnalogNotice(cached.data.analog_hole_notice);
        }
      } else {
        setError("Koneksi terputus saat memuat katalog desain.");
      }
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  React.useEffect(() => {
    if (!user?.id) return;
    void loadCatalog();
  }, [loadCatalog, user?.id]);

  React.useEffect(() => {
    return subscribeSyncComplete((res) => {
      if (res.appliedCount > 0) {
        void loadCatalog();
      }
    });
  }, [loadCatalog]);

  const openDetail = async (item: CatalogItem) => {
    setSelectedItem(item);
    setPreviewMode("3d");
    setNdaChecked(false);
    setPoQty("20");
    setPoPrice("32000000");
    setPoDate("2027-07-15");
    setLiveTimestamp(formatDateTimeId(new Date().toISOString()));
    setDetailOpen(true);

    // Fetch single item so server records CATALOG_PREVIEW_VIEWED audit event when NDA is active
    if (item.preview_available) {
      void fetch(`/api/catalog?id=${encodeURIComponent(item.id)}`, {
        credentials: "include",
        cache: "no-store",
      });
    }
  };

  const handleSignNda = async () => {
    if (!selectedItem || !ndaChecked) return;
    try {
      setSigningNda(true);
      const res = await fetch(`/api/catalog/${selectedItem.id}/nda`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ accepted: true }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({
          title: "Persetujuan NDA ditolak",
          description: json.error ?? "Gagal mencatat NDA.",
          tone: "error",
        });
        return;
      }
      toast({
        title: "NDA disetujui",
        description: "Gambar kerja ber-watermark kini dapat dilihat. File CAD tetap terkunci sampai pesanan dikonfirmasi bengkel.",
        tone: "success",
      });
      setLiveTimestamp(formatDateTimeId(new Date().toISOString()));
      await loadCatalog();
    } catch {
      toast({ title: "Koneksi terputus", tone: "error" });
    } finally {
      setSigningNda(false);
    }
  };

  const handleRevokeNda = async (catalogId: string, buyerUserId: string, buyerEmail: string) => {
    const res = await fetch(`/api/catalog/${catalogId}/nda`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        user_id: buyerUserId,
        reason: "Pencabutan akses oleh Komite Etik Koperasi untuk perlindungan hak cipta desain.",
      }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      toast({
        title: "Gagal mencabut NDA",
        description: json.error ?? "Coba lagi.",
        tone: "error",
      });
      return;
    }
    toast({
      title: `Akses NDA ${buyerEmail} dicabut`,
      description: "Pembeli tidak dapat membuka ulang pratinjau desain ini.",
      tone: "warning",
    });
    await loadCatalog();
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
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        toast({
          title: "Gagal mengajukan pesanan",
          description: json.error ?? "Periksa data pesanan Anda.",
          tone: "error",
        });
        return;
      }
      toast({
        title: `Permintaan pesanan ${json.order?.order_code ?? ""} tercatat`,
        description:
          json.message ??
          "Menunggu konfirmasi bengkel agar file CAD terbuka.",
        tone: "success",
      });
      await loadCatalog();
    } catch {
      toast({ title: "Koneksi terputus", tone: "error" });
    } finally {
      setCreatingPo(false);
    }
  };

  const handleUploadDesign = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      setUploading(true);
      let previewMediaId: string | undefined;
      let cadMediaId: string | undefined;
      if (previewFile) {
        const up = await uploadCompressedMedia("design_preview", previewFile);
        previewMediaId = up.id;
      }
      if (cadFile) {
        const up = await uploadCompressedMedia("design_cad", cadFile);
        cadMediaId = up.id;
      }

      const res = await fetch("/api/catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          title: title.trim(),
          category: category.trim(),
          blueprint_kind: blueprintKind,
          wood_or_material: woodMaterial.trim(),
          dimensions: dimensions.trim(),
          lead_days: Number(leadDays),
          moisture_limit_pct: Number(moistureLimit),
          price_band_public: priceBand.trim(),
          ...(previewMediaId ? { preview_media_id: previewMediaId } : {}),
          ...(cadMediaId ? { cad_media_id: cadMediaId } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({
          title: "Gagal mengunggah desain",
          description: json.error ?? "Periksa isian formulir.",
          tone: "error",
        });
        return;
      }
      toast({
        title: "Desain tersimpan dengan kunci NDA & CAD",
        tone: "success",
      });
      setUploadOpen(false);
      setTitle("");
      setPreviewFile(null);
      setCadFile(null);
      await loadCatalog();
    } catch (err) {
      toast({
        title: "Gagal mengunggah desain",
        description: err instanceof Error ? err.message : "Periksa koneksi.",
        tone: "error",
      });
    } finally {
      setUploading(false);
    }
  };

  const handleSaveEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editItem) return;
    try {
      setSavingEdit(true);
      let previewMediaId: string | undefined;
      let cadMediaId: string | undefined;
      if (editPreviewFile) {
        const up = await uploadCompressedMedia("design_preview", editPreviewFile);
        previewMediaId = up.id;
      }
      if (editCadFile) {
        const up = await uploadCompressedMedia("design_cad", editCadFile);
        cadMediaId = up.id;
      }

      const res = await fetch("/api/catalog", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          id: editItem.id,
          title: editTitle.trim(),
          blueprint_kind: editBlueprintKind,
          wood_or_material: editWood.trim(),
          dimensions: editDims.trim(),
          moisture_limit_pct: Number(editMoisture),
          price_band_public: editPriceBand.trim(),
          lead_days: Number(editLeadDays),
          ...(previewMediaId ? { preview_media_id: previewMediaId } : {}),
          ...(cadMediaId ? { cad_media_id: cadMediaId } : {}),
          ...(!previewMediaId && editRegenerateBlueprint
            ? { regenerate_blueprint: true }
            : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        spec_version?: number;
        error?: string;
      };
      if (!res.ok) {
        toast({
          title: "Gagal memperbarui desain",
          description: json.error ?? "Periksa isian formulir dan berkas 2D/3D Anda.",
          tone: "error",
        });
        return;
      }
      toast({
        title: `Desain & berkas 2D/3D diperbarui (Spec v${json.spec_version ?? editItem.spec_version})`,
        tone: "success",
      });
      setEditItem(null);
      setEditPreviewFile(null);
      setEditCadFile(null);
      setEditRegenerateBlueprint(false);
      await loadCatalog();
    } catch (err) {
      toast({
        title: "Gagal memperbarui desain",
        description: err instanceof Error ? err.message : "Periksa koneksi.",
        tone: "error",
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteDesign = async (item: CatalogItem) => {
    const res = await fetch(`/api/catalog?id=${encodeURIComponent(item.id)}`, {
      method: "DELETE",
      credentials: "include",
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      toast({
        title: "Tidak dapat menghapus desain",
        description: json.error ?? "Desain dipakai pesanan aktif.",
        tone: "error",
      });
      return;
    }
    toast({ title: "Desain dihapus", tone: "info" });
    await loadCatalog();
  };

  const filteredItems = items.filter((item) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      item.title.toLowerCase().includes(q) ||
      item.code.toLowerCase().includes(q) ||
      item.cluster_city.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ink">
            Katalog Desain Terbatas
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Desain bengkel dilindungi NDA digital, watermark pelacakan, dan kunci file CAD sampai pesanan dikonfirmasi bengkel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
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
              <span>Unggah Desain</span>
            </Button>
          ) : null}
        </div>
      </div>

      {forbidden ? (
        <Alert variant="error">
          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <AlertTitle>Akses Terbatas</AlertTitle>
            <AlertDescription>{forbidden}</AlertDescription>
          </div>
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="warning">
          <AlertTitle>Perhatian</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {!forbidden && items.length > 0 ? (
        <Input
          placeholder="Cari judul desain, kode, klaster, atau kategori…"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="max-w-md"
        />
      ) : null}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-56 w-full" />
          <Skeleton className="h-56 w-full" />
        </div>
      ) : !forbidden && filteredItems.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-ink-muted">
            Belum ada desain katalog yang sesuai.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filteredItems.map((item) => (
            <Card key={item.id} className="flex flex-col justify-between">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold tabular-nums text-ink-muted">
                      {item.code} · {item.cluster_city} · Spec v{item.spec_version}
                    </p>
                    <CardTitle className="mt-1 text-base">{item.title}</CardTitle>
                    <CardDescription className="mt-0.5">
                      {item.owner_workshop_name}
                    </CardDescription>
                  </div>
                  {item.nda_revoked ? (
                    <Badge variant="crimson">NDA Dicabut</Badge>
                  ) : (
                    <Badge variant={item.preview_available ? "sage" : "amber"}>
                      {item.preview_available ? "Pratinjau Aktif" : "Perlu NDA"}
                    </Badge>
                  )}
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-canvas p-3 text-xs">
                  <div>
                    <p className="text-ink-muted">Bahan</p>
                    <p className="mt-0.5 font-medium text-ink">
                      {item.wood_or_material}
                    </p>
                  </div>
                  <div>
                    <p className="text-ink-muted">Dimensi</p>
                    <p className="mt-0.5 font-medium tabular-nums text-ink">
                      {item.dimensions}
                    </p>
                  </div>
                  <div>
                    <p className="text-ink-muted">Perkiraan Harga</p>
                    <p className="mt-0.5 font-semibold text-ink">
                      {item.price_band_public}
                    </p>
                  </div>
                  <div>
                    <p className="text-ink-muted">File CAD</p>
                    <p className="mt-0.5 flex items-center gap-1 font-medium text-ink">
                      {item.cad_locked ? (
                        <>
                          <Lock className="h-3.5 w-3.5 text-warning-fg" aria-hidden="true" />
                          <span>Terkunci s.d. Konfirmasi</span>
                        </>
                      ) : (
                        <>
                          <Unlock className="h-3.5 w-3.5 text-success-fg" aria-hidden="true" />
                          <span>Siap Diunduh</span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="md"
                    className="flex-1"
                    onClick={() => void openDetail(item)}
                  >
                    <Eye className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {item.preview_available
                        ? "Lihat Gambar & Pesan"
                        : "Buka dengan NDA"}
                    </span>
                  </Button>
                  {item.can_edit ? (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Ubah ${item.code}`}
                        onClick={() => openEditModal(item)}
                      >
                        <Edit2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Hapus ${item.code}`}
                        onClick={() => void handleDeleteDesign(item)}
                      >
                        <Trash2 className="h-4 w-4 text-danger-fg" aria-hidden="true" />
                      </Button>
                    </>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Detail, NDA, Watermarked Preview, Real CAD Download & Koperasi NDA Revocation */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-2xl">
          {selectedItem ? (
            <>
              <DialogHeader>
                <DialogTitle>{selectedItem.title}</DialogTitle>
                <DialogDescription>
                  {selectedItem.code} · {selectedItem.owner_workshop_name} · Spec v
                  {selectedItem.spec_version}
                </DialogDescription>
              </DialogHeader>

              {selectedItem.nda_revoked ? (
                <Alert variant="error">
                  <Ban className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <div>
                    <AlertTitle>Akses NDA Anda Dicabut Koperasi</AlertTitle>
                    <AlertDescription>
                      {selectedItem.nda_revoked_reason ||
                        "Hubungi Komite Etik Koperasi untuk peninjauan akses katalog."}
                    </AlertDescription>
                  </div>
                </Alert>
              ) : !selectedItem.preview_available ? (
                <div className="space-y-4">
                  <Alert variant="warning">
                    <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <div>
                      <AlertTitle>Persetujuan Kerahasiaan (NDA) Diperlukan</AlertTitle>
                      <AlertDescription>
                        Setujui NDA digital terlebih dahulu untuk melihat gambar kerja ber-watermark. File CAD tetap terkunci sampai bengkel mengonfirmasi pesanan.
                      </AlertDescription>
                    </div>
                  </Alert>

                  <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-canvas p-4 text-sm text-ink">
                    <input
                      type="checkbox"
                      checked={ndaChecked}
                      onChange={(e) => setNdaChecked(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[var(--accent-bg)]"
                    />
                    <span>
                      Saya menyetujui perjanjian kerahasiaan desain (NDA-KRIYA-v1.0) dan memahami seluruh akses dicatat pada jejak audit serta dapat dikenai sanksi pencabutan akses oleh koperasi.
                    </span>
                  </label>

                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setDetailOpen(false)}
                    >
                      Tutup
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      disabled={!ndaChecked || signingNda}
                      onClick={() => void handleSignNda()}
                    >
                      {signingNda ? "Memproses…" : "Setujui NDA & Buka Gambar"}
                    </Button>
                  </DialogFooter>
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Preview Mode Switcher: Interactive 3D Model vs 2D Technical Blueprint */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div
                        role="group"
                        aria-label="Mode tampilan pratinjau desain"
                        className="inline-flex rounded-lg border border-border bg-canvas p-1 text-xs"
                      >
                        <button
                          type="button"
                          aria-pressed={previewMode === "3d"}
                          onClick={() => setPreviewMode("3d")}
                          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors cursor-pointer ${
                            previewMode === "3d"
                              ? "bg-surface text-ink shadow-sm"
                              : "text-ink-muted hover:text-ink"
                          }`}
                        >
                          <Box className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Pratinjau 3D</span>
                        </button>
                        <button
                          type="button"
                          aria-pressed={previewMode === "2d"}
                          onClick={() => setPreviewMode("2d")}
                          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors cursor-pointer ${
                            previewMode === "2d"
                              ? "bg-surface text-ink shadow-sm"
                              : "text-ink-muted hover:text-ink"
                          }`}
                        >
                          <FileImage className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Gambar Kerja 2D</span>
                        </button>
                      </div>

                      {selectedItem.can_edit ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const target = selectedItem;
                            setDetailOpen(false);
                            openEditModal(target);
                          }}
                        >
                          <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Ubah Desain &amp; File 2D/3D</span>
                        </Button>
                      ) : null}
                    </div>

                    {/* Interactive 3D Studio Viewer or 2D Technical Blueprint with Clipped Forensic Watermark */}
                    <div className="rounded-xl border border-border bg-canvas p-3">
                      {previewMode === "3d" ? (
                        <Furniture3DViewer
                          kind={selectedItem.blueprint_kind ?? "table"}
                          title={selectedItem.title}
                          woodOrMaterial={selectedItem.wood_or_material}
                          dimensions={selectedItem.dimensions}
                          specVersion={selectedItem.spec_version}
                          customModelUrl={
                            !selectedItem.cad_locked
                              ? selectedItem.cad_download_url
                              : null
                          }
                          customModelFilename={selectedItem.cad_filename ?? null}
                          watermarkText={selectedItem.watermark_text}
                          watermarkTimestamp={liveTimestamp}
                        />
                      ) : selectedItem.preview_url ? (
                        <div className="relative overflow-hidden rounded-lg bg-white">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={selectedItem.preview_url}
                            alt={`Gambar kerja ${selectedItem.title}`}
                            className="min-h-[220px] h-auto w-full object-contain"
                          />
                          <WatermarkOverlay
                            text={selectedItem.watermark_text}
                            timestamp={liveTimestamp}
                            tone="light"
                          />
                        </div>
                      ) : (
                        <div className="py-12 text-center text-xs text-ink-muted">
                          Pratinjau gambar tidak tersedia.
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Honest analog-hole notice */}
                  <p className="rounded-lg border border-border bg-canvas px-3 py-2 text-[11px] text-ink-muted">
                    {selectedItem.analog_hole_notice || analogNotice}
                  </p>

                  {/* Real CAD Download Section */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-canvas p-4 text-xs">
                    {selectedItem.cad_locked ? (
                      <div className="flex items-center gap-2 text-warning-fg">
                        <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          File gambar kerja CAD (.step) terkunci sampai bengkel mengonfirmasi pesanan (PO) Anda.
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 text-success-fg">
                          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>
                            File gambar kerja CAD sudah terbuka dan tercatat di log audit.
                          </span>
                        </div>
                        {selectedItem.cad_download_url ? (
                          <Button asChild size="sm" variant="primary">
                            <a href={selectedItem.cad_download_url} download>
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                Unduh File CAD ({selectedItem.cad_filename || ".step"})
                              </span>
                            </a>
                          </Button>
                        ) : null}
                      </>
                    )}
                  </div>

                  {/* Koperasi NDA Revocation Panel */}
                  {user?.role === "koperasi" &&
                  selectedItem.nda_signers &&
                  selectedItem.nda_signers.length > 0 ? (
                    <div className="space-y-2 rounded-xl border border-border bg-canvas p-4">
                      <p className="text-xs font-semibold text-ink">
                        Daftar Pembeli Penerima Akses NDA ({selectedItem.nda_signers.length})
                      </p>
                      <div className="space-y-2">
                        {selectedItem.nda_signers.map((signer) => (
                          <div
                            key={signer.user_id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs"
                          >
                            <div>
                              <p className="font-semibold text-ink">
                                {signer.user_name} ({signer.user_email})
                              </p>
                              <p className="text-ink-muted">
                                Disetujui {formatDateTimeId(signer.signed_at)}
                              </p>
                            </div>
                            {signer.revoked ? (
                              <Badge variant="crimson">Akses Dicabut</Badge>
                            ) : (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  void handleRevokeNda(
                                    selectedItem.id,
                                    signer.user_id,
                                    signer.user_email
                                  )
                                }
                              >
                                <Ban className="h-3.5 w-3.5 text-danger-fg" aria-hidden="true" />
                                <span>Cabut Akses NDA</span>
                              </Button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {/* Buyer / Exporter RFQ Submission Form */}
                  {canCreatePo ? (
                    <form
                      onSubmit={(e) => void handleCreateOrder(e)}
                      className="space-y-3 rounded-xl border border-border bg-surface p-4"
                    >
                      <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                        <ShoppingBag className="h-4 w-4 text-accent-fg" aria-hidden="true" />
                        <span>Ajukan Permintaan Pesanan (RFQ)</span>
                      </div>
                      <p className="text-xs text-ink-muted">
                        Setelah bengkel mengonfirmasi pesanan di halaman Pesanan, file CAD otomatis terbuka untuk diunduh.
                      </p>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="space-y-1">
                          <Label htmlFor="po-qty">Jumlah (unit)</Label>
                          <Input
                            id="po-qty"
                            type="number"
                            min={1}
                            max={10000}
                            value={poQty}
                            onChange={(e) => setPoQty(e.target.value)}
                            required
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="po-price">Total Penawaran (Rp)</Label>
                          <Input
                            id="po-price"
                            type="number"
                            min={10000}
                            step={1}
                            value={poPrice}
                            onChange={(e) => setPoPrice(e.target.value)}
                            required
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="po-date">Target Kirim</Label>
                          <Input
                            id="po-date"
                            type="date"
                            value={poDate}
                            onChange={(e) => setPoDate(e.target.value)}
                            required
                          />
                        </div>
                      </div>
                      <div className="flex justify-end gap-2 pt-1">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setDetailOpen(false)}
                        >
                          Tutup
                        </Button>
                        <Button type="submit" disabled={creatingPo}>
                          {creatingPo ? "Mengirim…" : "Ajukan Permintaan Pesanan"}
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <DialogFooter>
                      <Button
                        type="button"
                        variant="primary"
                        onClick={() => setDetailOpen(false)}
                      >
                        Tutup
                      </Button>
                    </DialogFooter>
                  )}
                </div>
              )}
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Upload New Design Modal */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Unggah Desain Baru</DialogTitle>
            <DialogDescription>
              Desain langsung dikunci untuk bengkel pesaing. Unggah gambar pratinjau &amp; file CAD asli atau gunakan cetak biru otomatis.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleUploadDesign(e)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="cat-title">Nama Produk</Label>
              <Input
                id="cat-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Kursi Lounge Jati Ukir"
                required
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="cat-category">Kategori</Label>
                <Input
                  id="cat-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cat-kind">Bentuk Cetak Biru</Label>
                <Select
                  value={blueprintKind}
                  onValueChange={(v) =>
                    setBlueprintKind(
                      v as "chair" | "table" | "lamp" | "sofa" | "cabinet"
                    )
                  }
                >
                  <SelectTrigger id="cat-kind">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="chair">Kursi / Bangku</SelectItem>
                    <SelectItem value="table">Meja / Konsol</SelectItem>
                    <SelectItem value="lamp">Lampu / Anyaman</SelectItem>
                    <SelectItem value="sofa">Sofa / Resor</SelectItem>
                    <SelectItem value="cabinet">Bufet / Lemari</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="cat-wood">Bahan Utama</Label>
                <Input
                  id="cat-wood"
                  value={woodMaterial}
                  onChange={(e) => setWoodMaterial(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cat-dim">Ukuran / Dimensi</Label>
                <Input
                  id="cat-dim"
                  value={dimensions}
                  onChange={(e) => setDimensions(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="cat-price">Kisaran Harga</Label>
                <Input
                  id="cat-price"
                  value={priceBand}
                  onChange={(e) => setPriceBand(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cat-lead">Waktu Kerja (hari)</Label>
                <Input
                  id="cat-lead"
                  type="number"
                  min={7}
                  max={90}
                  value={leadDays}
                  onChange={(e) => setLeadDays(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cat-mc">Batas Kadar Air (%)</Label>
                <Input
                  id="cat-mc"
                  type="number"
                  step="0.5"
                  min={6}
                  max={20}
                  value={moistureLimit}
                  onChange={(e) => setMoistureLimit(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="cat-preview-file">Foto/Sketsa Pratinjau (Opsional)</Label>
                <Input
                  id="cat-preview-file"
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      setPreviewFile(await compressPhotoFile(f));
                    } catch (err) {
                      toast({
                        title: "Gambar gagal diproses",
                        description: err instanceof Error ? err.message : "",
                        tone: "error",
                      });
                    }
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cat-cad-file">
                  File 3D / CAD (.step/.obj/.stl/.glb/.dxf/.pdf, Opsional)
                </Label>
                <Input
                  id="cat-cad-file"
                  type="file"
                  accept=".step,.stp,.obj,.stl,.glb,.gltf,.dxf,.pdf,.txt"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      setCadFile(await readCadOrSpecFile(f));
                    } catch (err) {
                      toast({
                        title: "File CAD gagal diproses",
                        description: err instanceof Error ? err.message : "",
                        tone: "error",
                      });
                    }
                  }}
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

      {/* Edit Design Modal (Metadata + 2D Preview + 3D Model / CAD Files) */}
      <Dialog
        open={editItem !== null}
        onOpenChange={(open) => {
          if (!open) setEditItem(null);
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Ubah Desain &amp; File 2D/3D ({editItem?.code})</DialogTitle>
            <DialogDescription>
              Perubahan spesifikasi, gambar 2D, atau file 3D/CAD otomatis menaikkan versi spesifikasi dan tercatat di jejak audit.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="edit-cat-title">Nama Produk</Label>
                <Input
                  id="edit-cat-title"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-cat-kind">Model 3D &amp; Tipe Blueprint</Label>
                <Select
                  value={editBlueprintKind}
                  onValueChange={(v) =>
                    setEditBlueprintKind(v as typeof editBlueprintKind)
                  }
                >
                  <SelectTrigger id="edit-cat-kind">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="chair">Kursi</SelectItem>
                    <SelectItem value="table">Meja / Konsol</SelectItem>
                    <SelectItem value="lamp">Lampu Gantung</SelectItem>
                    <SelectItem value="sofa">Sofa / Lounge</SelectItem>
                    <SelectItem value="cabinet">Bufet / Lemari</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="edit-cat-wood">Bahan Utama</Label>
                <Input
                  id="edit-cat-wood"
                  value={editWood}
                  onChange={(e) => setEditWood(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-cat-dims">Dimensi</Label>
                <Input
                  id="edit-cat-dims"
                  value={editDims}
                  onChange={(e) => setEditDims(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit-cat-price">Kisaran Harga</Label>
                <Input
                  id="edit-cat-price"
                  value={editPriceBand}
                  onChange={(e) => setEditPriceBand(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-cat-lead">Waktu Kerja (hari)</Label>
                <Input
                  id="edit-cat-lead"
                  type="number"
                  min={7}
                  max={90}
                  value={editLeadDays}
                  onChange={(e) => setEditLeadDays(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-cat-mc">Batas Kadar Air (%)</Label>
                <Input
                  id="edit-cat-mc"
                  type="number"
                  step="0.5"
                  min={6}
                  max={20}
                  value={editMoisture}
                  onChange={(e) => setEditMoisture(e.target.value)}
                  required
                />
              </div>
            </div>

            {/* 2D Preview Replacement */}
            <div className="space-y-2 rounded-xl border border-border bg-canvas p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="edit-cat-preview-file" className="text-xs font-semibold">
                  Ganti File 2D (JPG/PNG/WebP/SVG)
                </Label>
                {editItem?.preview_filename ? (
                  <span className="text-[11px] text-ink-muted">
                    Saat ini: {editItem.preview_filename}
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-3">
                {editPreviewFile?.dataUrl || editItem?.preview_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={editPreviewFile?.dataUrl || editItem?.preview_url || ""}
                    alt="Pratinjau 2D saat ini"
                    className="h-14 w-20 shrink-0 rounded-md border border-border bg-white object-contain p-0.5"
                  />
                ) : null}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Input
                    id="edit-cat-preview-file"
                    type="file"
                    accept="image/*"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try {
                        const processed = await compressPhotoFile(f);
                        setEditPreviewFile(processed);
                        setEditRegenerateBlueprint(false);
                      } catch (err) {
                        toast({
                          title: "File 2D gagal diproses",
                          description: err instanceof Error ? err.message : "",
                          tone: "error",
                        });
                      }
                    }}
                  />
                  {editPreviewFile ? (
                    <p className="text-[11px] text-success-fg">
                      Siap diunggah: {editPreviewFile.filename} (
                      {Math.max(1, Math.round(editPreviewFile.compressedBytes / 1024))} KB)
                    </p>
                  ) : (
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-secondary">
                      <input
                        type="checkbox"
                        checked={editRegenerateBlueprint}
                        onChange={(e) => setEditRegenerateBlueprint(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[var(--accent-bg)]"
                      />
                      <span>Buat ulang gambar kerja 2D otomatis dari spesifikasi</span>
                    </label>
                  )}
                </div>
              </div>
            </div>

            {/* 3D / CAD File Replacement */}
            <div className="space-y-2 rounded-xl border border-border bg-canvas p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="edit-cat-cad-file" className="text-xs font-semibold">
                  Ganti File 3D / CAD (.step/.obj/.stl/.glb/.dxf/.pdf)
                </Label>
                {editItem?.cad_filename ? (
                  <span className="text-[11px] text-ink-muted">
                    Saat ini: {editItem.cad_filename}
                  </span>
                ) : null}
              </div>
              <Input
                id="edit-cat-cad-file"
                type="file"
                accept=".step,.stp,.obj,.stl,.glb,.gltf,.dxf,.pdf,.txt"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    setEditCadFile(await readCadOrSpecFile(f));
                  } catch (err) {
                    toast({
                      title: "File 3D/CAD gagal diproses",
                      description: err instanceof Error ? err.message : "",
                      tone: "error",
                    });
                  }
                }}
              />
              {editCadFile ? (
                <p className="text-[11px] text-success-fg">
                  Siap diunggah: {editCadFile.filename} (
                  {Math.max(1, Math.round(editCadFile.compressedBytes / 1024))} KB)
                </p>
              ) : (
                <p className="text-[11px] text-ink-muted">
                  Unggah file .obj untuk menampilkan mesh 3D kustom di pratinjau, atau .step/.stl/.glb/.dxf untuk paket produksi bengkel.
                </p>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditItem(null)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={savingEdit}>
                {savingEdit ? "Menyimpan…" : "Simpan Perubahan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

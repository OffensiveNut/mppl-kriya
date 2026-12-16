"use client";

import * as React from "react";
import { Download, Plus, QrCode, RefreshCw, WifiOff } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsList,
  TabsTrigger,
  useToast,
} from "@/components/ui";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import { formatDateTimeId } from "@/components/dashboard/types";
import { enqueueMutation } from "@/lib/offline-queue";

interface BatchItem {
  id: string;
  batch_code: string;
  workshop_id: string;
  workshop_name: string;
  cluster_city: string;
  supplier_name: string;
  supplier_tier: string;
  wood_or_material: string;
  volume_m3: number;
  legality_scheme: "SVLK" | "V-Legal" | "Non-Kayu/Rotan";
  legality_status: "Terverifikasi" | "Dalam Pendampingan" | "Perlu Kelengkapan";
  doc_photo_name: string;
  stk04_qr_token: string | null;
  legal_disclaimer: string;
  version: number;
  updated_at: string;
}

interface BatchQrResponse {
  batch_id: string;
  batch_code: string;
  legality_scheme: string;
  legality_status: string;
  legal_disclaimer: string;
  qr_png_data_url: string;
  qr_svg: string;
  bundle: Record<string, unknown>;
}

const DEFAULT_DISCLAIMER =
  "Verifikasi legalitas tetap kewenangan lembaga resmi.";

function getLegalityBadgeVariant(status: BatchItem["legality_status"]) {
  if (status === "Terverifikasi") return "sage" as const;
  if (status === "Dalam Pendampingan") return "amber" as const;
  return "crimson" as const;
}

export default function BatchPage() {
  const { user, queue } = useDashboard();
  const { toast } = useToast();

  const [batches, setBatches] = React.useState<BatchItem[]>([]);
  const [disclaimer, setDisclaimer] = React.useState(DEFAULT_DISCLAIMER);
  const [statusFilter, setStatusFilter] = React.useState<string>("semua");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [woodOrMaterial, setWoodOrMaterial] = React.useState("Kayu Jati Gelondong");
  const [supplierName, setSupplierName] = React.useState("UD Rimba Jepara");
  const [volumeM3, setVolumeM3] = React.useState("3.5");
  const [legalityScheme, setLegalityScheme] = React.useState<
    "SVLK" | "V-Legal" | "Non-Kayu/Rotan"
  >("SVLK");
  const [docPhotoName, setDocPhotoName] = React.useState("");
  const [formError, setFormError] = React.useState<string | null>(null);

  const [qrOpen, setQrOpen] = React.useState(false);
  const [qrLoading, setQrLoading] = React.useState(false);
  const [qrData, setQrData] = React.useState<BatchQrResponse | null>(null);
  const [qrFormat, setQrFormat] = React.useState<"png" | "svg">("png");

  const [updatingId, setUpdatingId] = React.useState<string | null>(null);

  const canCreate =
    user?.role === "perajin" ||
    user?.role === "pemasok" ||
    user?.role === "koperasi";
  const canPatchStatus = canCreate;

  const loadBatches = React.useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch("/api/batches", {
        credentials: "include",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        batches?: BatchItem[];
        legal_disclaimer?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(json.error ?? "Gagal memuat catatan asal bahan.");
        return;
      }
      setBatches(json.batches ?? []);
      if (json.legal_disclaimer) {
        setDisclaimer(json.legal_disclaimer);
      }
    } catch {
      setError("Koneksi ke server terputus.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadBatches();
  }, [loadBatches]);

  const handlePhotoFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 300 * 1024) {
      toast({
        title: "Ukuran foto cukup besar",
        description: `Foto ${file.name} (${Math.round(file.size / 1024)} KB) tetap dicatat namanya.`,
        tone: "warning",
      });
    }
    setDocPhotoName(file.name);
  };

  const handleCreateSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const vol = Number(volumeM3);
    if (woodOrMaterial.trim().length < 2) {
      setFormError("Nama bahan wajib diisi.");
      return;
    }
    if (supplierName.trim().length < 2) {
      setFormError("Nama pemasok wajib diisi.");
      return;
    }
    if (!Number.isFinite(vol) || vol <= 0 || vol > 1000) {
      setFormError("Volume harus lebih dari 0 dan maksimal 1000 m3.");
      return;
    }

    const payload = {
      wood_or_material: woodOrMaterial.trim(),
      supplier_name: supplierName.trim(),
      volume_m3: vol,
      legality_scheme: legalityScheme,
      doc_photo_name: docPhotoName.trim(),
    };

    try {
      setSubmitting(true);
      if (!queue.effectiveOnline) {
        await enqueueMutation({
          entityType: "batch",
          action: "create",
          payload,
          label: `Bahan ${payload.wood_or_material} (${payload.legality_scheme})`,
        });
        toast({
          title: "Disimpan di perangkat",
          description: "Catatan bahan akan otomatis dikirim saat terhubung.",
          tone: "warning",
        });
        setCreateOpen(false);
        setDocPhotoName("");
        return;
      }

      const res = await fetch("/api/batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFormError(json.error ?? "Gagal mencatat bahan.");
        return;
      }
      toast({
        title: "Catatan bahan tersimpan",
        description: "Kode QR asal bahan sudah siap dilihat.",
        tone: "success",
      });
      setCreateOpen(false);
      setDocPhotoName("");
      await loadBatches();
    } catch {
      await enqueueMutation({
        entityType: "batch",
        action: "create",
        payload,
        label: `Bahan ${payload.wood_or_material} (${payload.legality_scheme})`,
      });
      toast({
        title: "Sinyal putus, tersimpan offline",
        description: "Data aman di HP dan siap dikirim nanti.",
        tone: "warning",
      });
      setCreateOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenQr = async (batchId: string) => {
    setQrOpen(true);
    setQrLoading(true);
    setQrData(null);
    try {
      const res = await fetch(`/api/batches/${batchId}/qr`, {
        credentials: "include",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as BatchQrResponse & {
        error?: string;
      };
      if (!res.ok) {
        toast({
          title: "Gagal membuka kode QR",
          description: json.error ?? "Terjadi gangguan pada server.",
          tone: "error",
        });
        setQrOpen(false);
        return;
      }
      setQrData(json);
    } catch {
      toast({
        title: "Membutuhkan sinyal internet",
        description: "Hubungkan jaringan untuk membuat kode QR.",
        tone: "warning",
      });
      setQrOpen(false);
    } finally {
      setQrLoading(false);
    }
  };

  const handleStatusChange = async (
    batchId: string,
    nextStatus: BatchItem["legality_status"]
  ) => {
    try {
      setUpdatingId(batchId);
      const res = await fetch("/api/batches", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id: batchId, legality_status: nextStatus }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({
          title: "Tidak dapat mengubah status",
          description: json.error ?? "Peran Anda tidak diizinkan mengubah status ini.",
          tone: "error",
        });
        return;
      }
      toast({
        title: "Status diperbarui",
        description: `Status sekarang: ${nextStatus}.`,
        tone: "success",
      });
      await loadBatches();
    } catch {
      toast({
        title: "Gagal memperbarui status",
        description: "Periksa koneksi internet Anda.",
        tone: "error",
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDownloadBundle = () => {
    if (!qrData) return;
    const blob = new Blob([JSON.stringify(qrData.bundle, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${qrData.batch_code.toLowerCase()}-bundle.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredBatches = batches.filter((b) =>
    statusFilter === "semua" ? true : b.legality_status === statusFilter
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ink">
            Catatan Asal Bahan
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Catat asal kayu atau rotan cukup dalam 5 kolom singkat beserta kode QR.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="md"
            onClick={() => void loadBatches()}
            disabled={loading}
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Muat Ulang</span>
          </Button>
          {canCreate ? (
            <Button
              variant="primary"
              size="md"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Catat Bahan</span>
            </Button>
          ) : null}
        </div>
      </div>

      {error ? (
        <Alert variant="warning">
          <AlertTitle>Perhatian</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <Tabs value={statusFilter} onValueChange={setStatusFilter}>
        <TabsList>
          <TabsTrigger value="semua">Semua ({batches.length})</TabsTrigger>
          <TabsTrigger value="Terverifikasi">
            Terverifikasi (
            {batches.filter((b) => b.legality_status === "Terverifikasi").length})
          </TabsTrigger>
          <TabsTrigger value="Dalam Pendampingan">
            Pendampingan (
            {
              batches.filter((b) => b.legality_status === "Dalam Pendampingan")
                .length
            }
            )
          </TabsTrigger>
          <TabsTrigger value="Perlu Kelengkapan">
            Perlu Dilengkapi (
            {batches.filter((b) => b.legality_status === "Perlu Kelengkapan").length}
            )
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : filteredBatches.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-ink-muted">
            Belum ada catatan bahan di kategori ini.
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="hidden lg:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Kode</TableHead>
                  <TableHead>Bahan &amp; Volume</TableHead>
                  <TableHead>Pemasok</TableHead>
                  <TableHead>Jenis Dokumen</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Kode QR</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredBatches.map((batch) => (
                  <TableRow key={batch.id}>
                    <TableCell>
                      <p className="font-semibold tabular-nums text-ink">
                        {batch.batch_code}
                      </p>
                      <p className="text-xs text-ink-muted">{batch.workshop_name}</p>
                    </TableCell>
                    <TableCell>
                      <p className="font-medium text-ink">{batch.wood_or_material}</p>
                      <p className="text-xs tabular-nums text-ink-muted">
                        {batch.volume_m3} m3
                        {batch.doc_photo_name ? ` · ${batch.doc_photo_name}` : ""}
                      </p>
                    </TableCell>
                    <TableCell>
                      <p className="text-sm text-ink">{batch.supplier_name}</p>
                      <p className="text-xs text-ink-muted">{batch.cluster_city}</p>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{batch.legality_scheme}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={getLegalityBadgeVariant(batch.legality_status)}
                      >
                        {batch.legality_status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        {canPatchStatus ? (
                          <Select
                            value={batch.legality_status}
                            disabled={
                              updatingId === batch.id ||
                              (user?.role !== "koperasi" &&
                                batch.legality_status === "Terverifikasi")
                            }
                            onValueChange={(val) =>
                              void handleStatusChange(
                                batch.id,
                                val as BatchItem["legality_status"]
                              )
                            }
                          >
                            <SelectTrigger
                              aria-label={`Ubah status ${batch.batch_code}`}
                              className="h-9 w-[176px] text-xs"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem
                                value="Terverifikasi"
                                disabled={user?.role !== "koperasi"}
                              >
                                Terverifikasi
                              </SelectItem>
                              <SelectItem value="Dalam Pendampingan">
                                Dalam Pendampingan
                              </SelectItem>
                              <SelectItem value="Perlu Kelengkapan">
                                Perlu Kelengkapan
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        ) : null}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void handleOpenQr(batch.id)}
                        >
                          <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Lihat QR</span>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="grid gap-3 lg:hidden">
            {filteredBatches.map((batch) => (
              <Card key={batch.id} className="min-w-0 overflow-hidden">
                <CardContent className="min-w-0 space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold tabular-nums text-ink-muted">
                        {batch.batch_code}
                      </p>
                      <p className="mt-0.5 break-words font-semibold text-ink">
                        {batch.wood_or_material}
                      </p>
                      <p className="text-xs text-ink-muted">
                        {batch.supplier_name} · {batch.volume_m3} m3
                      </p>
                    </div>
                    <Badge
                      variant={getLegalityBadgeVariant(batch.legality_status)}
                    >
                      {batch.legality_status}
                    </Badge>
                  </div>

                  <p className="text-xs text-ink-muted">
                    {batch.legality_scheme} · {formatDateTimeId(batch.updated_at)}
                  </p>

                  <div className="flex flex-wrap items-center gap-2">
                    {canPatchStatus ? (
                      <Select
                        value={batch.legality_status}
                        disabled={
                          updatingId === batch.id ||
                          (user?.role !== "koperasi" &&
                            batch.legality_status === "Terverifikasi")
                        }
                        onValueChange={(val) =>
                          void handleStatusChange(
                            batch.id,
                            val as BatchItem["legality_status"]
                          )
                        }
                      >
                        <SelectTrigger
                          aria-label={`Ubah status ${batch.batch_code}`}
                          className="h-10 min-w-0 flex-1 text-xs"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem
                            value="Terverifikasi"
                            disabled={user?.role !== "koperasi"}
                          >
                            Terverifikasi
                          </SelectItem>
                          <SelectItem value="Dalam Pendampingan">
                            Dalam Pendampingan
                          </SelectItem>
                          <SelectItem value="Perlu Kelengkapan">
                            Perlu Kelengkapan
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    ) : null}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleOpenQr(batch.id)}
                    >
                      <QrCode className="h-4 w-4" aria-hidden="true" />
                      <span>Lihat QR</span>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      <p className="text-xs text-ink-muted">Catatan: {disclaimer}</p>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Catat Asal Bahan</DialogTitle>
            <DialogDescription>
              Isi 5 kolom singkat berikut. {disclaimer}
            </DialogDescription>
          </DialogHeader>

          {!queue.effectiveOnline ? (
            <Alert variant="warning">
              <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <AlertTitle>Sedang Offline</AlertTitle>
                <AlertDescription>
                  Catatan disimpan di HP dan dikirim saat terhubung lagi.
                </AlertDescription>
              </div>
            </Alert>
          ) : null}

          <form
            onSubmit={(e) => void handleCreateSubmit(e)}
            className="space-y-4"
          >
            {formError ? (
              <Alert variant="error">
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="batch-material">1. Jenis Kayu atau Bahan</Label>
              <Input
                id="batch-material"
                name="wood_or_material"
                autoComplete="off"
                value={woodOrMaterial}
                onChange={(e) => setWoodOrMaterial(e.target.value)}
                placeholder="Contoh: Kayu Jati Gelondong / Rotan"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="batch-supplier">2. Nama Pemasok</Label>
              <Input
                id="batch-supplier"
                name="supplier_name"
                autoComplete="off"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="Contoh: UD Rimba Jepara"
                required
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="batch-volume">3. Jumlah Volume (m3)</Label>
                <Input
                  id="batch-volume"
                  name="volume_m3"
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="1000"
                  inputMode="decimal"
                  value={volumeM3}
                  onChange={(e) => setVolumeM3(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="batch-scheme">4. Jenis Dokumen</Label>
                <Select
                  value={legalityScheme}
                  onValueChange={(val) =>
                    setLegalityScheme(
                      val as "SVLK" | "V-Legal" | "Non-Kayu/Rotan"
                    )
                  }
                >
                  <SelectTrigger id="batch-scheme">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SVLK">SVLK</SelectItem>
                    <SelectItem value="V-Legal">V-Legal</SelectItem>
                    <SelectItem value="Non-Kayu/Rotan">Non-Kayu / Rotan</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="batch-photo-file">
                5. Foto Nota Pembelian (Opsional)
              </Label>
              <Input
                id="batch-photo-file"
                name="doc_photo_file"
                type="file"
                accept="image/*,.pdf"
                onChange={handlePhotoFileChange}
              />
              <Input
                id="batch-photo-name"
                name="doc_photo_name"
                autoComplete="off"
                value={docPhotoName}
                onChange={(e) => setDocPhotoName(e.target.value)}
                placeholder="Atau ketik nama nota, mis. nota-jati-01.jpg"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Menyimpan…" : "Simpan Catatan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={qrOpen} onOpenChange={setQrOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Kode QR Asal Bahan</DialogTitle>
            <DialogDescription>
              Tunjukkan kode ini saat pemeriksaan barang atau pengiriman.
            </DialogDescription>
          </DialogHeader>

          {qrLoading ? (
            <div className="flex flex-col items-center gap-3 py-6">
              <Skeleton className="h-52 w-52 rounded-xl" />
              <Skeleton className="h-4 w-40" />
            </div>
          ) : qrData ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold tabular-nums text-ink">
                  {qrData.batch_code}
                </span>
                <div className="flex gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant={qrFormat === "png" ? "primary" : "outline"}
                    onClick={() => setQrFormat("png")}
                  >
                    Gambar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={qrFormat === "svg" ? "primary" : "outline"}
                    onClick={() => setQrFormat("svg")}
                  >
                    Vektor
                  </Button>
                </div>
              </div>

              <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-canvas p-5">
                {qrFormat === "png" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={qrData.qr_png_data_url}
                    alt={`Kode QR ${qrData.batch_code}`}
                    width={220}
                    height={220}
                    className="rounded-lg border border-border bg-white p-2"
                  />
                ) : (
                  <div
                    className="h-[220px] w-[220px] rounded-lg border border-border bg-white p-2 [&>svg]:h-full [&>svg]:w-full"
                    dangerouslySetInnerHTML={{ __html: qrData.qr_svg }}
                  />
                )}
                <p className="mt-3 text-xs text-ink-secondary">
                  {qrData.legality_scheme} · {qrData.legality_status}
                </p>
              </div>

              <p className="text-xs text-ink-muted">{qrData.legal_disclaimer}</p>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleDownloadBundle}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Simpan Data</span>
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => setQrOpen(false)}
                >
                  Tutup
                </Button>
              </DialogFooter>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

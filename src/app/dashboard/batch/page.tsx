"use client";

import * as React from "react";
import Link from "next/link";
import {
  Download,
  ExternalLink,
  FileSpreadsheet,
  Image as ImageIcon,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  WifiOff,
} from "lucide-react";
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
import { formatDateId, formatDateTimeId } from "@/components/dashboard/types";
import {
  compressPhotoFile,
  uploadCompressedMedia,
  type CompressedMediaResult,
} from "@/lib/image-compress";
import {
  isOfflineApiResponse,
  loadCachedResource,
  saveCachedResource,
} from "@/lib/offline-cache";
import {
  enqueueMutation,
  reportNetworkOffline,
  reportNetworkOnline,
  subscribeSyncComplete,
} from "@/lib/offline-queue";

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
  doc_media_id: string | null;
  doc_media_url?: string | null;
  stk04_qr_token: string | null;
  verified_by_org?: string;
  verify_path?: string;
  legal_disclaimer: string;
  version: number;
  updated_at: string;
  can_verify?: boolean;
  can_edit?: boolean;
  can_delete?: boolean;
  is_offline_pending?: boolean;
}

interface WorkshopOption {
  id: string;
  name: string;
  cluster_city: string;
}

interface SupplierInfo {
  name: string;
  tier: string;
  doc_clinic_enrolled: number;
  transition_deadline: string;
}

interface BatchQrResponse {
  batch_id: string;
  batch_code: string;
  legality_scheme: string;
  legality_status: string;
  verified_by_org?: string;
  verify_url: string;
  verify_path: string;
  legal_disclaimer: string;
  qr_png_data_url: string;
  qr_svg: string;
  bundle_csv: string;
  bundle: Record<string, unknown>;
}

const DEFAULT_DISCLAIMER =
  "Verifikasi legalitas tetap kewenangan lembaga resmi.";

const SAMPLE_CSV = [
  "wood_or_material,supplier_name,volume_m3,legality_scheme,doc_photo_name",
  "Kayu Jati Rakyat Kering,Koperasi Tani Hutan Gunungkidul,4.2,SVLK,nota-kth-01.jpg",
  "Rotan Manau Pilihan,UD Rotan Nusantara,2.8,Non-Kayu/Rotan,nota-rotan-02.jpg",
].join("\n");

function parseCsvPreview(csvText: string): {
  headers: string[];
  rows: Array<Record<string, string>>;
  totalRows: number;
} {
  const cleaned = csvText.replace(/^\uFEFF/, "");
  const lines = cleaned
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) {
    return { headers: [], rows: [], totalRows: 0 };
  }
  const delimiter =
    lines[0].includes(";") && !lines[0].includes(",") ? ";" : ",";
  const splitRow = (line: string): string[] => {
    const out: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === delimiter && !inQuotes) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitRow(lines[0]).map((h) =>
    h.replace(/^\uFEFF/, "").trim().toLowerCase()
  );
  const rows: Array<Record<string, string>> = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitRow(lines[i]);
    const rec: Record<string, string> = {};
    headers.forEach((h, idx) => {
      rec[h] = cols[idx] ?? "";
    });
    rows.push(rec);
  }
  return { headers, rows, totalRows: rows.length };
}

function getLegalityBadgeVariant(status: BatchItem["legality_status"]) {
  if (status === "Terverifikasi") return "sage" as const;
  if (status === "Dalam Pendampingan") return "amber" as const;
  return "crimson" as const;
}

export default function BatchPage() {
  const { user, queue } = useDashboard();
  const { toast } = useToast();

  const [batches, setBatches] = React.useState<BatchItem[]>([]);
  const [workshops, setWorkshops] = React.useState<WorkshopOption[]>([]);
  const [supplierInfo, setSupplierInfo] = React.useState<SupplierInfo | null>(null);
  const [disclaimer, setDisclaimer] = React.useState(DEFAULT_DISCLAIMER);
  const [statusFilter, setStatusFilter] = React.useState<string>("semua");
  const [loading, setLoading] = React.useState(true);
  const [offlineCachedAt, setOfflineCachedAt] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  // Create batch modal
  const [createOpen, setCreateOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [woodOrMaterial, setWoodOrMaterial] = React.useState("Kayu Jati Gelondong");
  const [supplierName, setSupplierName] = React.useState("");
  const [targetWorkshopId, setTargetWorkshopId] = React.useState("");
  const [volumeM3, setVolumeM3] = React.useState("3.5");
  const [legalityScheme, setLegalityScheme] = React.useState<
    "SVLK" | "V-Legal" | "Non-Kayu/Rotan"
  >("SVLK");
  const [docPhotoName, setDocPhotoName] = React.useState("");
  const [compressedPhoto, setCompressedPhoto] =
    React.useState<CompressedMediaResult | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);

  // Attach doc / edit modal
  const [attachBatch, setAttachBatch] = React.useState<BatchItem | null>(null);
  const [attachPhoto, setAttachPhoto] = React.useState<CompressedMediaResult | null>(null);
  const [attachSubmitting, setAttachSubmitting] = React.useState(false);

  // Lightbox preview modal
  const [previewDoc, setPreviewDoc] = React.useState<{
    title: string;
    url: string;
  } | null>(null);

  // CSV bulk import modal (real file upload + drag & drop + preview)
  const [importOpen, setImportOpen] = React.useState(false);
  const [csvFile, setCsvFile] = React.useState<File | null>(null);
  const [csvPreview, setCsvPreview] = React.useState<{
    rows: Array<Record<string, string>>;
    totalRows: number;
  } | null>(null);
  const [csvFileError, setCsvFileError] = React.useState<string | null>(null);
  const [isDraggingCsv, setIsDraggingCsv] = React.useState(false);
  const csvInputRef = React.useRef<HTMLInputElement | null>(null);
  const [importResult, setImportResult] = React.useState<{
    imported_count: number;
    errors: Array<{ row: number; message: string }>;
  } | null>(null);
  const [importing, setImporting] = React.useState(false);

  // QR modal
  const [qrOpen, setQrOpen] = React.useState(false);
  const [qrLoading, setQrLoading] = React.useState(false);
  const [qrData, setQrData] = React.useState<BatchQrResponse | null>(null);
  const [qrFormat, setQrFormat] = React.useState<"png" | "svg">("png");

  const [updatingId, setUpdatingId] = React.useState<string | null>(null);

  const canCreate =
    user?.role === "perajin" ||
    user?.role === "pemasok" ||
    user?.role === "koperasi";
  const isVerifier = user?.role === "verifikator" || user?.role === "koperasi";
  const isPemasok = user?.role === "pemasok";

  React.useEffect(() => {
    if (user?.role === "pemasok" && user.workshopName && !supplierName) {
      setSupplierName(user.workshopName);
    } else if (!supplierName) {
      setSupplierName("UD Rimba Jepara");
    }
    if (typeof window !== "undefined") {
      const wsParam = new URLSearchParams(window.location.search).get("workshop");
      if (wsParam) {
        setTargetWorkshopId(wsParam);
      }
    }
  }, [user, supplierName]);

  const loadBatches = React.useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      setOfflineCachedAt(null);
      const res = await fetch("/api/batches", {
        credentials: "include",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        batches?: BatchItem[];
        workshops?: WorkshopOption[];
        supplier_info?: SupplierInfo | null;
        legal_disclaimer?: string;
        error?: string;
        offline?: boolean;
      };
      if (isOfflineApiResponse(res, json as Record<string, unknown>)) {
        reportNetworkOffline();
        const cached = await loadCachedResource<BatchItem[]>(user?.id, "batches");
        if (cached) {
          setBatches(cached.data);
          setOfflineCachedAt(cached.savedAt);
        } else {
          setError("Sinyal terputus dan belum ada catatan bahan tersimpan di perangkat.");
        }
        return;
      }
      if (!res.ok) {
        setError(json.error ?? "Gagal memuat catatan asal bahan.");
        return;
      }
      reportNetworkOnline();
      const list = json.batches ?? [];
      setBatches(list);
      if (json.workshops) {
        setWorkshops(json.workshops);
        if (!targetWorkshopId && json.workshops.length > 0) {
          setTargetWorkshopId(json.workshops[0].id);
        }
      }
      if (json.supplier_info !== undefined) {
        setSupplierInfo(json.supplier_info);
      }
      if (json.legal_disclaimer) {
        setDisclaimer(json.legal_disclaimer);
      }
      if (user?.id) {
        void saveCachedResource(user.id, "batches", list);
      }
    } catch {
      reportNetworkOffline();
      const cached = await loadCachedResource<BatchItem[]>(user?.id, "batches");
      if (cached) {
        setBatches(cached.data);
        setOfflineCachedAt(cached.savedAt);
      } else {
        setError("Sinyal terputus dan belum ada catatan bahan tersimpan di perangkat.");
      }
    } finally {
      setLoading(false);
    }
  }, [targetWorkshopId, user?.id]);

  React.useEffect(() => {
    if (!user?.id) return;
    void loadBatches();
  }, [loadBatches, user?.id]);

  React.useEffect(() => {
    return subscribeSyncComplete((res) => {
      if (res.appliedCount > 0) {
        void loadBatches();
      }
    });
  }, [loadBatches]);

  const optimisticPendingRows = React.useMemo<BatchItem[]>(() => {
    return queue.pending
      .filter((p) => p.entityType === "batch" && p.action !== "update")
      .map((p) => {
        const pay = p.payload;
        return {
          id: `pending-${p.clientId}`,
          batch_code: "MENUNGGU-KIRIM",
          workshop_id: user?.workshopId ?? "",
          workshop_name: user?.workshopName ?? "Bengkel Anda",
          cluster_city: user?.clusterCity ?? "Jepara",
          supplier_name: String(pay.supplier_name ?? ""),
          supplier_tier: "kecil_transisi",
          wood_or_material: String(pay.wood_or_material ?? ""),
          volume_m3: Number(pay.volume_m3 ?? 0),
          legality_scheme: (pay.legality_scheme as BatchItem["legality_scheme"]) ?? "SVLK",
          legality_status: "Dalam Pendampingan",
          doc_photo_name: String(pay.doc_photo_name ?? ""),
          doc_media_id: null,
          stk04_qr_token: null,
          legal_disclaimer: disclaimer,
          version: 1,
          updated_at: p.clientUpdatedAt,
          is_offline_pending: true,
        };
      });
  }, [queue.pending, user, disclaimer]);

  const allBatches = React.useMemo(
    () => [...optimisticPendingRows, ...batches],
    [optimisticPendingRows, batches]
  );

  const handlePhotoFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
    mode: "create" | "attach"
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressPhotoFile(file);
      if (mode === "create") {
        setCompressedPhoto(compressed);
        setDocPhotoName(compressed.filename);
      } else {
        setAttachPhoto(compressed);
      }
      toast({
        title: "Foto nota siap diunggah",
        description: `${compressed.filename} (${Math.max(1, Math.round(compressed.compressedBytes / 1024))} KB terkompresi <=300 KB).`,
        tone: "success",
      });
    } catch (err) {
      toast({
        title: "Berkas tidak dapat diproses",
        description: err instanceof Error ? err.message : "Pilih gambar lain.",
        tone: "error",
      });
    }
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
      setFormError("Volume harus lebih dari 0 dan maksimal 1000 m³.");
      return;
    }

    const basePayload: Record<string, unknown> = {
      wood_or_material: woodOrMaterial.trim(),
      supplier_name: supplierName.trim(),
      volume_m3: vol,
      legality_scheme: legalityScheme,
      doc_photo_name: docPhotoName.trim(),
    };
    if ((isPemasok || user?.role === "koperasi") && targetWorkshopId) {
      basePayload.target_workshop_id = targetWorkshopId;
    }

    try {
      setSubmitting(true);
      const queueBatchOffline = async (titleMsg: string) => {
        const offlinePayload = {
          ...basePayload,
          ...(compressedPhoto
            ? {
                media_upload: {
                  kind: "batch_doc",
                  filename: compressedPhoto.filename,
                  mime_type: compressedPhoto.mimeType,
                  content_base64: compressedPhoto.base64,
                },
              }
            : {}),
        };
        await enqueueMutation({
          entityType: "batch",
          action: "create",
          payload: offlinePayload,
          label: `Bahan ${woodOrMaterial.trim()} (${legalityScheme})`,
        });
        toast({
          title: titleMsg,
          description: "Foto & catatan bahan otomatis dikirim saat sinyal kembali.",
          tone: "warning",
        });
        setCreateOpen(false);
        setDocPhotoName("");
        setCompressedPhoto(null);
      };

      if (!queue.effectiveOnline) {
        await queueBatchOffline("Disimpan di perangkat (Tanpa Sinyal)");
        return;
      }

      let uploadedMediaId: string | undefined;
      if (compressedPhoto) {
        const uploaded = await uploadCompressedMedia("batch_doc", compressedPhoto);
        uploadedMediaId = uploaded.id;
      }

      const res = await fetch("/api/batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          ...basePayload,
          ...(uploadedMediaId ? { doc_media_id: uploadedMediaId } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        offline?: boolean;
      };
      if (isOfflineApiResponse(res, json as Record<string, unknown>)) {
        reportNetworkOffline();
        await queueBatchOffline("Sinyal putus, disimpan di perangkat");
        return;
      }
      if (!res.ok) {
        setFormError(json.error ?? "Gagal mencatat bahan.");
        return;
      }
      reportNetworkOnline();
      toast({
        title: "Catatan bahan tersimpan",
        description: "Kode QR asal bahan dan tautan verifikasi sudah siap.",
        tone: "success",
      });
      setCreateOpen(false);
      setDocPhotoName("");
      setCompressedPhoto(null);
      await loadBatches();
    } catch {
      reportNetworkOffline();
      const offlinePayload = {
        ...basePayload,
        ...(compressedPhoto
          ? {
              media_upload: {
                kind: "batch_doc",
                filename: compressedPhoto.filename,
                mime_type: compressedPhoto.mimeType,
                content_base64: compressedPhoto.base64,
              },
            }
          : {}),
      };
      await enqueueMutation({
        entityType: "batch",
        action: "create",
        payload: offlinePayload,
        label: `Bahan ${woodOrMaterial.trim()} (${legalityScheme})`,
      });
      toast({
        title: "Sinyal putus, tersimpan di perangkat",
        description: "Foto & catatan bahan aman di HP dan dikirim otomatis saat terhubung.",
        tone: "warning",
      });
      setCreateOpen(false);
      setDocPhotoName("");
      setCompressedPhoto(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAttachDocSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!attachBatch || !attachPhoto) return;
    try {
      setAttachSubmitting(true);
      const uploaded = await uploadCompressedMedia("batch_doc", attachPhoto);
      const res = await fetch("/api/batches", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          id: attachBatch.id,
          expected_version: attachBatch.version,
          doc_media_id: uploaded.id,
          doc_photo_name: uploaded.filename,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({
          title: "Gagal melampirkan foto nota",
          description: json.error ?? "Coba lagi.",
          tone: "error",
        });
        return;
      }
      toast({
        title: "Bukti foto nota terlampir",
        description: "Status diperbarui untuk pemeriksaan lembaga verifikasi.",
        tone: "success",
      });
      setAttachBatch(null);
      setAttachPhoto(null);
      await loadBatches();
    } catch (err) {
      toast({
        title: "Gagal mengunggah foto",
        description: err instanceof Error ? err.message : "Periksa koneksi.",
        tone: "error",
      });
    } finally {
      setAttachSubmitting(false);
    }
  };

  const resetCsvImportState = () => {
    setCsvFile(null);
    setCsvPreview(null);
    setCsvFileError(null);
    setImportResult(null);
    setIsDraggingCsv(false);
    if (csvInputRef.current) {
      csvInputRef.current.value = "";
    }
  };

  const handleSelectCsvFile = async (file: File | null) => {
    setImportResult(null);
    setCsvFileError(null);
    if (!file) {
      setCsvFile(null);
      setCsvPreview(null);
      return;
    }
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".csv") && !lower.endsWith(".txt")) {
      setCsvFile(null);
      setCsvPreview(null);
      setCsvFileError("Pilih file berformat .csv (misalnya hasil ekspor Excel).");
      return;
    }
    if (file.size === 0 || file.size > 1024 * 1024) {
      setCsvFile(null);
      setCsvPreview(null);
      setCsvFileError("Ukuran file CSV harus antara 1 byte sampai 1 MB.");
      return;
    }
    try {
      const text = await file.text();
      const parsed = parseCsvPreview(text);
      if (parsed.totalRows === 0) {
        setCsvFile(null);
        setCsvPreview(null);
        setCsvFileError(
          "File CSV belum berisi baris data. Pastikan ada baris header dan minimal 1 baris data."
        );
        return;
      }
      if (
        !parsed.headers.includes("wood_or_material") ||
        !parsed.headers.includes("supplier_name")
      ) {
        setCsvFile(null);
        setCsvPreview(null);
        setCsvFileError(
          "Header CSV tidak sesuai. Unduh contoh CSV untuk melihat nama kolom wajib (wood_or_material, supplier_name, volume_m3, legality_scheme, doc_photo_name)."
        );
        return;
      }
      setCsvFile(file);
      setCsvPreview({
        rows: parsed.rows.slice(0, 5),
        totalRows: parsed.totalRows,
      });
    } catch {
      setCsvFile(null);
      setCsvPreview(null);
      setCsvFileError("Gagal membaca file CSV dari perangkat.");
    }
  };

  const handleDownloadCsvTemplate = () => {
    const blob = new Blob([SAMPLE_CSV + "\n"], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "template-impor-bahan-kriyaekspor.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleBulkImport = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!csvFile) {
      setCsvFileError("Pilih file .csv terlebih dahulu sebelum mengimpor.");
      return;
    }
    try {
      setImporting(true);
      setImportResult(null);
      const formData = new FormData();
      formData.append("file", csvFile);
      const res = await fetch("/api/batches/import", {
        method: "POST",
        credentials: "include",
        body: formData,
      });
      const json = (await res.json().catch(() => ({}))) as {
        imported_count?: number;
        errors?: Array<{ row: number; message: string }>;
        error?: string;
      };
      if (!res.ok) {
        toast({
          title: "Impor CSV gagal",
          description: json.error ?? "Periksa format baris CSV.",
          tone: "error",
        });
        setImportResult({ imported_count: 0, errors: json.errors ?? [] });
        return;
      }
      setImportResult({
        imported_count: json.imported_count ?? 0,
        errors: json.errors ?? [],
      });
      toast({
        title: `${json.imported_count ?? 0} catatan bahan berhasil diimpor`,
        tone: "success",
      });
      setCsvFile(null);
      setCsvPreview(null);
      if (csvInputRef.current) {
        csvInputRef.current.value = "";
      }
      await loadBatches();
    } catch {
      toast({ title: "Koneksi terputus saat impor", tone: "error" });
    } finally {
      setImporting(false);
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
        description: "Hubungkan jaringan untuk membuat kode QR resmi.",
        tone: "warning",
      });
      setQrOpen(false);
    } finally {
      setQrLoading(false);
    }
  };

  const handleStatusChange = async (
    batch: BatchItem,
    nextStatus: BatchItem["legality_status"]
  ) => {
    try {
      setUpdatingId(batch.id);
      const res = await fetch("/api/batches", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          id: batch.id,
          expected_version: batch.version,
          legality_status: nextStatus,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({
          title: "Tidak dapat mengubah status",
          description:
            json.error ?? "Peran Anda tidak diizinkan mengubah status ini.",
          tone: "error",
        });
        return;
      }
      toast({
        title: "Status legalitas diperbarui",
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

  const handleDeleteBatch = async (batch: BatchItem) => {
    const res = await fetch(`/api/batches?id=${encodeURIComponent(batch.id)}`, {
      method: "DELETE",
      credentials: "include",
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      toast({
        title: "Tidak dapat menghapus",
        description: json.error ?? "Batch sudah terverifikasi atau tertaut pesanan.",
        tone: "error",
      });
      return;
    }
    toast({ title: "Catatan bahan dihapus", tone: "info" });
    await loadBatches();
  };

  const handleDownloadBundleJson = () => {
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

  const handleDownloadBundleCsv = () => {
    if (!qrData) return;
    const blob = new Blob([qrData.bundle_csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${qrData.batch_code.toLowerCase()}-bundle.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPng = () => {
    if (!qrData) return;
    const a = document.createElement("a");
    a.href = qrData.qr_png_data_url;
    a.download = `qr-${qrData.batch_code.toLowerCase()}.png`;
    a.click();
  };

  const filteredBatches = allBatches.filter((b) =>
    statusFilter === "semua" ? true : b.legality_status === statusFilter
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ink">
            {user?.role === "verifikator"
              ? "Verifikasi Legalitas Bahan (LVLK)"
              : "Catatan Asal Bahan"}
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            {user?.role === "verifikator"
              ? "Periksa foto nota bahan baku, sahkan status Terverifikasi, dan tanda tangani kode QR resmi."
              : "Catat asal kayu atau rotan maksimal 5 kolom beserta foto nota terkompresi dan kode QR."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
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
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  resetCsvImportState();
                  setImportOpen(true);
                }}
              >
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                <span>Impor CSV</span>
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={() => setCreateOpen(true)}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Catat Bahan</span>
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {supplierInfo && supplierInfo.tier === "kecil_transisi" ? (
        <Alert variant="info">
          <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <AlertTitle>Jalur Pendampingan Pemasok Kecil (Transisi 6 Bulan)</AlertTitle>
            <AlertDescription>
              Anda terdaftar di Klinik Dokumen Koperasi hingga{" "}
              <strong>{formatDateId(supplierInfo.transition_deadline)}</strong>. Bahan dengan nota rakyat tetap diterima masuk rantai pasok tanpa blokir sepihak.
            </AlertDescription>
          </div>
        </Alert>
      ) : null}

      {offlineCachedAt ? (
        <Alert variant="info">
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <AlertDescription>
            Menampilkan data tersimpan di perangkat (mode tanpa sinyal).
          </AlertDescription>
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="warning">
          <AlertTitle>Perhatian</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <Tabs value={statusFilter} onValueChange={setStatusFilter}>
        <TabsList>
          <TabsTrigger value="semua">Semua ({allBatches.length})</TabsTrigger>
          <TabsTrigger value="Terverifikasi">
            Terverifikasi (
            {allBatches.filter((b) => b.legality_status === "Terverifikasi").length})
          </TabsTrigger>
          <TabsTrigger value="Dalam Pendampingan">
            Pendampingan (
            {
              allBatches.filter((b) => b.legality_status === "Dalam Pendampingan")
                .length
            }
            )
          </TabsTrigger>
          <TabsTrigger value="Perlu Kelengkapan">
            Perlu Dilengkapi (
            {allBatches.filter((b) => b.legality_status === "Perlu Kelengkapan").length}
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
                  <TableHead>Kode &amp; Bengkel</TableHead>
                  <TableHead>Bahan &amp; Bukti Nota</TableHead>
                  <TableHead>Pemasok</TableHead>
                  <TableHead>Dokumen</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Aksi &amp; QR</TableHead>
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
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs tabular-nums text-ink-muted">
                        <span>{batch.volume_m3} m³</span>
                        {batch.doc_media_url ? (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewDoc({
                                title: `${batch.batch_code} · ${batch.doc_photo_name || "Bukti Nota"}`,
                                url: batch.doc_media_url!,
                              })
                            }
                            className="inline-flex items-center gap-1 font-semibold text-accent-fg hover:underline cursor-pointer"
                          >
                            <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Lihat Foto Nota</span>
                          </button>
                        ) : batch.doc_photo_name ? (
                          <span>· {batch.doc_photo_name}</span>
                        ) : (
                          <span>· Belum ada foto</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <p className="text-sm text-ink">{batch.supplier_name}</p>
                      <p className="text-xs text-ink-muted">{batch.cluster_city}</p>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{batch.legality_scheme}</Badge>
                    </TableCell>
                    <TableCell>
                      {batch.is_offline_pending ? (
                        <Badge variant="amber">Belum Terkirim (Offline)</Badge>
                      ) : (
                        <div className="space-y-1">
                          <Badge
                            variant={getLegalityBadgeVariant(batch.legality_status)}
                          >
                            {batch.legality_status}
                          </Badge>
                          {batch.verified_by_org ? (
                            <p className="text-[11px] text-ink-muted">
                              {batch.verified_by_org}
                            </p>
                          ) : null}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {batch.is_offline_pending ? (
                        <span className="text-xs text-ink-muted">Menunggu sinyal</span>
                      ) : (
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {batch.can_edit && !batch.doc_media_url ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setAttachBatch(batch);
                                setAttachPhoto(null);
                              }}
                            >
                              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Foto Nota</span>
                            </Button>
                          ) : null}

                          {batch.can_verify || batch.can_edit ? (
                            <Select
                              value={batch.legality_status}
                              disabled={
                                updatingId === batch.id ||
                                (!isVerifier &&
                                  batch.legality_status === "Terverifikasi")
                              }
                              onValueChange={(val) =>
                                void handleStatusChange(
                                  batch,
                                  val as BatchItem["legality_status"]
                                )
                              }
                            >
                              <SelectTrigger
                                aria-label={`Ubah status ${batch.batch_code}`}
                                className="h-9 w-[168px] text-xs"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem
                                  value="Terverifikasi"
                                  disabled={!isVerifier}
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

                          {batch.can_delete ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Hapus ${batch.batch_code}`}
                              onClick={() => void handleDeleteBatch(batch)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-danger-fg" aria-hidden="true" />
                            </Button>
                          ) : null}
                        </div>
                      )}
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
                        {batch.supplier_name} · {batch.volume_m3} m³
                      </p>
                    </div>
                    <Badge
                      variant={
                        batch.is_offline_pending
                          ? "amber"
                          : getLegalityBadgeVariant(batch.legality_status)
                      }
                    >
                      {batch.is_offline_pending
                        ? "Belum Terkirim"
                        : batch.legality_status}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                    <span>
                      {batch.legality_scheme} · {formatDateTimeId(batch.updated_at)}
                    </span>
                    {batch.doc_media_url ? (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewDoc({
                            title: `${batch.batch_code} · Bukti Nota`,
                            url: batch.doc_media_url!,
                          })
                        }
                        className="font-semibold text-accent-fg hover:underline"
                      >
                        Lihat Foto Nota
                      </button>
                    ) : null}
                  </div>

                  {!batch.is_offline_pending ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {batch.can_verify || batch.can_edit ? (
                        <Select
                          value={batch.legality_status}
                          disabled={
                            updatingId === batch.id ||
                            (!isVerifier &&
                              batch.legality_status === "Terverifikasi")
                          }
                          onValueChange={(val) =>
                            void handleStatusChange(
                              batch,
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
                              disabled={!isVerifier}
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
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      <p className="text-xs text-ink-muted">Catatan: {disclaimer}</p>

      {/* Create Batch Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Catat Asal Bahan</DialogTitle>
            <DialogDescription>
              Isi 5 kolom singkat berikut. Foto nota otomatis dikompresi maksimal 300 KB. {disclaimer}
            </DialogDescription>
          </DialogHeader>

          {!queue.effectiveOnline ? (
            <Alert variant="warning">
              <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <AlertTitle>Sedang Tanpa Sinyal</AlertTitle>
                <AlertDescription>
                  Catatan dan foto nota disimpan di HP lalu dikirim saat terhubung lagi.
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

            {(isPemasok || user?.role === "koperasi") && workshops.length > 0 ? (
              <div className="space-y-1.5">
                <Label htmlFor="batch-target-ws">Bengkel Penerima Bahan</Label>
                <Select
                  value={targetWorkshopId}
                  onValueChange={setTargetWorkshopId}
                >
                  <SelectTrigger id="batch-target-ws">
                    <SelectValue placeholder="Pilih bengkel penerima" />
                  </SelectTrigger>
                  <SelectContent>
                    {workshops.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name} ({w.cluster_city})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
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
                placeholder="Contoh: Koperasi Tani Hutan Gunungkidul"
                required
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="batch-volume">3. Jumlah Volume (m³)</Label>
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
                    <SelectItem value="SVLK">SVLK (Kayu Hutan/Rakyat)</SelectItem>
                    <SelectItem value="V-Legal">V-Legal (Dokumen Ekspor)</SelectItem>
                    <SelectItem value="Non-Kayu/Rotan">Non-Kayu / Rotan / Bambu</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="batch-photo-file">
                5. Foto Nota Pembelian (Otomatis &lt;= 300 KB)
              </Label>
              <Input
                id="batch-photo-file"
                name="doc_photo_file"
                type="file"
                accept="image/*,.pdf"
                onChange={(e) => void handlePhotoFileChange(e, "create")}
              />
              {compressedPhoto && compressedPhoto.mimeType.startsWith("image/") ? (
                <div className="flex items-center gap-3 rounded-lg border border-border bg-canvas p-2.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={compressedPhoto.dataUrl}
                    alt="Pratinjau foto nota"
                    className="h-14 w-14 rounded-md border border-border object-cover"
                  />
                  <div className="text-xs">
                    <p className="font-semibold text-ink">{compressedPhoto.filename}</p>
                    <p className="text-ink-muted">
                      Terkompresi: {Math.max(1, Math.round(compressedPhoto.compressedBytes / 1024))} KB
                    </p>
                  </div>
                </div>
              ) : null}
              <Input
                id="batch-photo-name"
                name="doc_photo_name"
                autoComplete="off"
                value={docPhotoName}
                onChange={(e) => setDocPhotoName(e.target.value)}
                placeholder="Atau ketik nomor/nama nota fisik jika belum difoto"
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

      {/* Attach Doc Later Modal */}
      <Dialog
        open={attachBatch !== null}
        onOpenChange={(open) => {
          if (!open) setAttachBatch(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Lampirkan Foto Nota {attachBatch?.batch_code}</DialogTitle>
            <DialogDescription>
              Unggah foto nota pembelian atau dokumen SVLK/SKAU agar dapat diperiksa LVLK.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleAttachDocSubmit(e)} className="space-y-4">
            <Input
              type="file"
              accept="image/*,.pdf"
              onChange={(e) => void handlePhotoFileChange(e, "attach")}
              required
            />
            {attachPhoto && attachPhoto.mimeType.startsWith("image/") ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={attachPhoto.dataUrl}
                alt="Pratinjau lampiran nota"
                className="max-h-48 w-full rounded-lg border border-border object-contain bg-canvas p-2"
              />
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAttachBatch(null)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={!attachPhoto || attachSubmitting}>
                {attachSubmitting ? "Mengunggah…" : "Simpan Lampiran"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* CSV Bulk Import Modal (US-05: Real File Picker + Dropzone + Row Preview) */}
      <Dialog
        open={importOpen}
        onOpenChange={(open) => {
          setImportOpen(open);
          if (!open) resetCsvImportState();
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Impor Massal Daftar Bahan (CSV)</DialogTitle>
            <DialogDescription>
              Pilih file .csv dari perangkat Anda (mendukung pemisah koma atau titik koma dari Excel).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleBulkImport(e)} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-xs">
              <span className="text-ink-secondary">
                Belum punya formatnya? Unduh file contoh lalu isi di Excel.
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDownloadCsvTemplate}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Unduh Contoh CSV</span>
              </Button>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingCsv(true);
              }}
              onDragLeave={() => setIsDraggingCsv(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingCsv(false);
                const dropped = e.dataTransfer.files?.[0] ?? null;
                void handleSelectCsvFile(dropped);
              }}
              className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
                isDraggingCsv
                  ? "border-accent-fg bg-accent-soft/40"
                  : "border-border bg-canvas"
              }`}
            >
              <Upload
                className="mx-auto mb-2 h-6 w-6 text-ink-muted"
                aria-hidden="true"
              />
              <Label
                htmlFor="batch-csv-file"
                className="block cursor-pointer text-sm font-semibold text-ink"
              >
                Pilih atau seret file .csv ke sini
              </Label>
              <p className="mt-1 text-xs text-ink-muted">
                Maksimal 1 MB dan 200 baris per unggahan.
              </p>
              <div className="mt-3">
                <Input
                  ref={csvInputRef}
                  id="batch-csv-file"
                  name="csv_file"
                  type="file"
                  accept=".csv,text/csv,text/plain"
                  onChange={(e) =>
                    void handleSelectCsvFile(e.target.files?.[0] ?? null)
                  }
                />
              </div>
            </div>

            {csvFileError ? (
              <Alert variant="error">
                <AlertDescription>{csvFileError}</AlertDescription>
              </Alert>
            ) : null}

            {csvFile && csvPreview ? (
              <div className="space-y-2.5 rounded-xl border border-border bg-surface p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-semibold text-ink">{csvFile.name}</p>
                    <p className="text-ink-muted">
                      {Math.max(1, Math.round(csvFile.size / 1024))} KB ·{" "}
                      <strong>{csvPreview.totalRows} baris terdeteksi</strong>
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleSelectCsvFile(null)}
                  >
                    Hapus Pilihan
                  </Button>
                </div>

                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-canvas text-ink-muted">
                      <tr>
                        <th className="px-2.5 py-1.5 font-medium">Bahan</th>
                        <th className="px-2.5 py-1.5 font-medium">Pemasok</th>
                        <th className="px-2.5 py-1.5 font-medium">Vol (m³)</th>
                        <th className="px-2.5 py-1.5 font-medium">Dokumen</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {csvPreview.rows.map((row, idx) => (
                        <tr key={idx}>
                          <td className="px-2.5 py-1.5 font-medium text-ink">
                            {row.wood_or_material || "-"}
                          </td>
                          <td className="px-2.5 py-1.5 text-ink-secondary">
                            {row.supplier_name || "-"}
                          </td>
                          <td className="px-2.5 py-1.5 tabular-nums text-ink">
                            {row.volume_m3 || "-"}
                          </td>
                          <td className="px-2.5 py-1.5 text-ink-secondary">
                            {row.legality_scheme || "-"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {csvPreview.totalRows > csvPreview.rows.length ? (
                  <p className="text-[11px] text-ink-muted">
                    Menampilkan {csvPreview.rows.length} dari {csvPreview.totalRows} baris.
                  </p>
                ) : null}
              </div>
            ) : null}

            {importResult ? (
              <Alert variant={importResult.errors.length > 0 ? "warning" : "success"}>
                <AlertDescription>
                  Berhasil diimpor: <strong>{importResult.imported_count} baris</strong>.
                  {importResult.errors.length > 0
                    ? ` Baris bermasalah: ${importResult.errors
                        .map((e) => `Baris ${e.row} (${e.message})`)
                        .join("; ")}`
                    : ""}
                </AlertDescription>
              </Alert>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setImportOpen(false)}
              >
                Tutup
              </Button>
              <Button
                type="submit"
                disabled={
                  importing || !csvFile || !csvPreview || csvPreview.totalRows === 0
                }
              >
                {importing ? "Mengimpor…" : "Impor Sekarang"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Photo Preview Lightbox */}
      <Dialog
        open={previewDoc !== null}
        onOpenChange={(open) => {
          if (!open) setPreviewDoc(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{previewDoc?.title}</DialogTitle>
            <DialogDescription>
              Arsip foto nota pembelian yang tersimpan di server KriyaEkspor.
            </DialogDescription>
          </DialogHeader>
          {previewDoc ? (
            <div className="rounded-xl border border-border bg-canvas p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewDoc.url}
                alt={previewDoc.title}
                className="max-h-[420px] w-full rounded-lg object-contain"
              />
            </div>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="primary"
              onClick={() => setPreviewDoc(null)}
            >
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* QR Code Modal with Printable Label & Public Verification Link */}
      <Dialog open={qrOpen} onOpenChange={setQrOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Kode QR Asal Bahan</DialogTitle>
            <DialogDescription>
              Pindai kode ini untuk membuka halaman verifikasi publik tanpa perlu login.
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
                    Gambar Vektor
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
                <p className="mt-3 text-xs font-medium text-ink">
                  {qrData.legality_scheme} · {qrData.legality_status}
                </p>
                {qrData.verified_by_org ? (
                  <p className="text-[11px] text-ink-muted">
                    Disahkan: {qrData.verified_by_org}
                  </p>
                ) : null}
                <Link
                  href={qrData.verify_path}
                  target="_blank"
                  className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-accent-fg hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Buka Halaman Verifikasi Publik</span>
                </Link>
              </div>

              <p className="text-xs text-ink-muted">{qrData.legal_disclaimer}</p>

              <DialogFooter className="flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadPng}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Unduh PNG</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => window.print()}
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Cetak</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadBundleCsv}
                >
                  <span>CSV</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadBundleJson}
                >
                  <span>Simpan Data</span>
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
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

"use client";

import * as React from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileEdit,
  GitBranch,
  Image as ImageIcon,
  Link2,
  RefreshCw,
  ShieldAlert,
  WifiOff,
  XCircle,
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
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useToast,
} from "@/components/ui";
import { useDashboard } from "@/components/dashboard/DashboardContext";
import {
  formatDateId,
  formatDateTimeId,
  formatIdr,
} from "@/components/dashboard/types";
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

interface QcItem {
  id: string;
  order_id: string;
  inspector_name: string;
  moisture_content_pct: number;
  dimension_pass: number;
  finishing_pass: number;
  evidence_photo_ref: string;
  evidence_media_url?: string | null;
  first_pass_result: "PASS" | "FAIL";
  is_first_pass: number;
  notes: string;
  created_at: string;
}

interface SuborderItem {
  id: string;
  order_id: string;
  workshop_id: string;
  workshop_name: string;
  cluster_city: string;
  allocated_qty: number;
  part_scope: string;
  drying_start: string;
  drying_end: string;
  status: "Dialokasikan" | "Pengeringan" | "Produksi" | "Selesai";
}

interface SpecRevisionItem {
  id: string;
  spec_version: number;
  change_summary: string;
  proposed_qty: number | null;
  proposed_delivery_date: string | null;
  requested_by: string;
  requested_by_name: string;
  status: "Menunggu Persetujuan" | "Disetujui" | "Ditolak";
  created_at: string;
}

interface LinkedBatchItem {
  id: string;
  batch_code: string;
  wood_or_material: string;
  legality_scheme: string;
  legality_status: string;
}

interface OrderItem {
  id: string;
  order_code: string;
  catalog_code: string;
  catalog_title: string;
  catalog_dimensions: string;
  moisture_limit_pct: number;
  buyer_name: string;
  workshop_id: string;
  workshop_name: string;
  qty: number;
  agreed_price_idr: number;
  target_delivery_date: string;
  status: "RFQ" | "Dikonfirmasi" | "Produksi" | "QC" | "Siap Kirim" | "Selesai";
  spec_version: number;
  spec_hash: string;
  cad_unlocked: number;
  cad_download_url?: string | null;
  rework_required: number;
  rework_notes: string;
  version: number;
  updated_at: string;
  can_confirm_rfq?: boolean;
  can_update_production?: boolean;
  can_complete_order?: boolean;
  can_submit_qc?: boolean;
  qc_history: QcItem[];
  suborders: SuborderItem[];
  spec_revisions: SpecRevisionItem[];
  linked_batches: LinkedBatchItem[];
}

interface WorkshopOption {
  id: string;
  name: string;
  cluster_city: string;
}

interface BatchOption {
  id: string;
  batch_code: string;
  wood_or_material: string;
  legality_status: string;
}

function getOrderBadgeVariant(status: OrderItem["status"]) {
  if (status === "Selesai" || status === "Siap Kirim") return "sage" as const;
  if (status === "QC" || status === "RFQ") return "amber" as const;
  return "outline" as const;
}

function getOrderStatusLabel(status: OrderItem["status"]) {
  if (status === "RFQ") return "Permintaan Harga";
  if (status === "QC") return "Cek Mutu";
  return status;
}

export default function PesananPage() {
  const { user, queue } = useDashboard();
  const { toast } = useToast();

  const [orders, setOrders] = React.useState<OrderItem[]>([]);
  const [workshops, setWorkshops] = React.useState<WorkshopOption[]>([]);
  const [availableBatches, setAvailableBatches] = React.useState<BatchOption[]>([]);
  const [scopedQc, setScopedQc] = React.useState<{
    total: number;
    passed: number;
  } | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [offlineCachedAt, setOfflineCachedAt] = React.useState<string | null>(null);
  const [forbidden, setForbidden] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const [selectedOrder, setSelectedOrder] = React.useState<OrderItem | null>(null);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [activeTab, setActiveTab] = React.useState("status");

  // Status update form
  const [editStatus, setEditStatus] = React.useState<OrderItem["status"]>("Produksi");
  const [editQty, setEditQty] = React.useState("10");
  const [editDate, setEditDate] = React.useState("2027-07-01");
  const [savingOrder, setSavingOrder] = React.useState(false);
  const [conflictInfo, setConflictInfo] = React.useState<{
    message: string;
    serverVersion: number;
  } | null>(null);

  // QC form
  const [qcMoisture, setQcMoisture] = React.useState("11.2");
  const [qcDimPass, setQcDimPass] = React.useState(true);
  const [qcFinishPass, setQcFinishPass] = React.useState(true);
  const [qcPhotoFile, setQcPhotoFile] = React.useState<CompressedMediaResult | null>(null);
  const [qcNotes, setQcNotes] = React.useState("");
  const [submittingQc, setSubmittingQc] = React.useState(false);

  // Spec Revision form
  const [revSummary, setRevSummary] = React.useState("");
  const [revQty, setRevQty] = React.useState("");
  const [revDate, setRevDate] = React.useState("");
  const [submittingRev, setSubmittingRev] = React.useState(false);

  // Multi-workshop Suborder form (Koperasi)
  const [subWsId, setSubWsId] = React.useState("");
  const [subQty, setSubQty] = React.useState("10");
  const [subScope, setSubScope] = React.useState("");
  const [subDryStart, setSubDryStart] = React.useState("2027-03-01");
  const [subDryEnd, setSubDryEnd] = React.useState("2027-03-17");
  const [submittingSub, setSubmittingSub] = React.useState(false);

  // Link Batch
  const [linkBatchId, setLinkBatchId] = React.useState("");

  // Photo lightbox
  const [photoPreview, setPhotoPreview] = React.useState<{
    title: string;
    url: string;
  } | null>(null);

  const loadOrders = React.useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      setForbidden(null);
      setOfflineCachedAt(null);

      const [ordersRes, qcRes, batchRes] = await Promise.all([
        fetch("/api/orders", { credentials: "include", cache: "no-store" }),
        fetch("/api/qc", { credentials: "include", cache: "no-store" }),
        fetch("/api/batches", { credentials: "include", cache: "no-store" }),
      ]);

      const ordersJson = (await ordersRes.json().catch(() => ({}))) as {
        orders?: OrderItem[];
        workshops?: WorkshopOption[];
        error?: string;
        offline?: boolean;
      };
      if (isOfflineApiResponse(ordersRes, ordersJson as Record<string, unknown>)) {
        reportNetworkOffline();
        const [cachedOrders, cachedQc, cachedBatches] = await Promise.all([
          loadCachedResource<OrderItem[]>(user?.id, "orders"),
          loadCachedResource<{ total: number; passed: number }>(user?.id, "qc_summary"),
          loadCachedResource<BatchOption[]>(user?.id, "batches"),
        ]);
        if (cachedOrders) {
          setOrders(cachedOrders.data);
          setOfflineCachedAt(cachedOrders.savedAt);
        } else {
          setError("Sinyal terputus dan belum ada pesanan tersimpan di perangkat.");
        }
        if (cachedQc) setScopedQc(cachedQc.data);
        if (cachedBatches) setAvailableBatches(cachedBatches.data);
        return;
      }
      if (ordersRes.status === 403) {
        setForbidden(
          ordersJson.error ?? "Daftar pesanan tidak tersedia untuk peran Anda."
        );
        setOrders([]);
        return;
      }
      if (!ordersRes.ok) {
        setError(ordersJson.error ?? "Gagal memuat daftar pesanan.");
        return;
      }

      reportNetworkOnline();
      const list = ordersJson.orders ?? [];
      setOrders(list);
      if (ordersJson.workshops) {
        setWorkshops(ordersJson.workshops);
        if (!subWsId && ordersJson.workshops.length > 0) {
          setSubWsId(ordersJson.workshops[0].id);
        }
      }

      if (qcRes.ok) {
        const qcJson = (await qcRes.json().catch(() => ({}))) as {
          scoped_summary?: { total: number; passed: number };
        };
        if (qcJson.scoped_summary) {
          setScopedQc(qcJson.scoped_summary);
          if (user?.id) {
            void saveCachedResource(user.id, "qc_summary", qcJson.scoped_summary);
          }
        }
      }

      if (batchRes.ok) {
        const batchJson = (await batchRes.json().catch(() => ({}))) as {
          batches?: BatchOption[];
        };
        setAvailableBatches(batchJson.batches ?? []);
      }

      if (user?.id) {
        void saveCachedResource(user.id, "orders", list);
      }

      setSelectedOrder((prev) =>
        prev ? list.find((o) => o.id === prev.id) ?? null : null
      );
    } catch {
      reportNetworkOffline();
      const [cachedOrders, cachedQc, cachedBatches] = await Promise.all([
        loadCachedResource<OrderItem[]>(user?.id, "orders"),
        loadCachedResource<{ total: number; passed: number }>(user?.id, "qc_summary"),
        loadCachedResource<BatchOption[]>(user?.id, "batches"),
      ]);
      if (cachedOrders) {
        setOrders(cachedOrders.data);
        setOfflineCachedAt(cachedOrders.savedAt);
      } else {
        setError("Sinyal terputus dan belum ada pesanan tersimpan di perangkat.");
      }
      if (cachedQc) setScopedQc(cachedQc.data);
      if (cachedBatches) setAvailableBatches(cachedBatches.data);
    } finally {
      setLoading(false);
    }
  }, [subWsId, user?.id]);

  React.useEffect(() => {
    if (!user?.id) return;
    void loadOrders();
  }, [loadOrders, user?.id]);

  React.useEffect(() => {
    return subscribeSyncComplete((res) => {
      if (res.appliedCount > 0) {
        void loadOrders();
      }
    });
  }, [loadOrders]);

  const openOrderDrawer = (order: OrderItem, tab = "status") => {
    setSelectedOrder(order);
    setEditStatus(order.status);
    setEditQty(String(order.qty));
    setEditDate(order.target_delivery_date);
    setConflictInfo(null);
    setQcPhotoFile(null);
    setQcNotes("");
    setRevSummary("");
    setRevQty(String(order.qty));
    setRevDate(order.target_delivery_date);
    setActiveTab(tab);
    setDrawerOpen(true);
  };

  const handleConfirmRfq = async (order: OrderItem) => {
    try {
      setSavingOrder(true);
      const res = await fetch("/api/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          id: order.id,
          expected_version: order.version,
          status: "Dikonfirmasi",
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({
          title: "Gagal mengonfirmasi pesanan",
          description: json.error ?? "Muat ulang pesanan terbaru.",
          tone: "error",
        });
        return;
      }
      toast({
        title: `Pesanan ${order.order_code} dikonfirmasi`,
        description: "File gambar kerja CAD kini resmi terbuka untuk pembeli.",
        tone: "success",
      });
      await loadOrders();
    } finally {
      setSavingOrder(false);
    }
  };

  const handleSaveOrder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedOrder) return;
    setConflictInfo(null);

    const payload: Record<string, unknown> = {
      status: editStatus,
    };
    if (selectedOrder.status === "RFQ" || user?.role === "koperasi") {
      payload.qty = Number(editQty);
      payload.target_delivery_date = editDate;
    }

    try {
      setSavingOrder(true);
      if (!queue.effectiveOnline) {
        await enqueueMutation({
          entityType: "order",
          entityId: selectedOrder.id,
          action: "update",
          baseVersion: selectedOrder.version,
          payload,
          label: `Status ${selectedOrder.order_code} -> ${getOrderStatusLabel(editStatus)}`,
        });
        toast({
          title: "Pembaruan pesanan disimpan di perangkat",
          description: "Akan otomatis dikirim ke server saat sinyal kembali.",
          tone: "warning",
        });
        setDrawerOpen(false);
        return;
      }

      const res = await fetch("/api/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          id: selectedOrder.id,
          expected_version: selectedOrder.version,
          ...payload,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        offline?: boolean;
        current_version?: number;
        order?: OrderItem;
      };

      if (isOfflineApiResponse(res, json as Record<string, unknown>)) {
        reportNetworkOffline();
        await enqueueMutation({
          entityType: "order",
          entityId: selectedOrder.id,
          action: "update",
          baseVersion: selectedOrder.version,
          payload,
          label: `Status ${selectedOrder.order_code} -> ${getOrderStatusLabel(editStatus)}`,
        });
        toast({
          title: "Sinyal putus, pembaruan disimpan di perangkat",
          description: "Akan otomatis dikirim ke server saat terhubung.",
          tone: "warning",
        });
        setDrawerOpen(false);
        return;
      }

      if (res.status === 409) {
        setConflictInfo({
          message:
            json.error ??
            "Pesanan ini sudah diubah pihak lain. Muat ulang data terbaru sebelum menyimpan.",
          serverVersion: json.current_version ?? selectedOrder.version + 1,
        });
        toast({
          title: "Perlu muat ulang data",
          description: json.error ?? "Data pesanan sudah diperbarui orang lain.",
          tone: "warning",
        });
        return;
      }

      if (!res.ok) {
        toast({
          title: "Gagal memperbarui pesanan",
          description: json.error ?? "Periksa hak akses dan status pesanan.",
          tone: "error",
        });
        return;
      }

      toast({
        title: "Pesanan diperbarui",
        description: `${selectedOrder.order_code} sekarang berstatus ${getOrderStatusLabel(editStatus)}.`,
        tone: "success",
      });
      await loadOrders();
    } catch {
      reportNetworkOffline();
      await enqueueMutation({
        entityType: "order",
        entityId: selectedOrder.id,
        action: "update",
        baseVersion: selectedOrder.version,
        payload,
        label: `Status ${selectedOrder.order_code} -> ${getOrderStatusLabel(editStatus)}`,
      });
      toast({
        title: "Sinyal putus, pembaruan disimpan di perangkat",
        description: "Akan otomatis dikirim ke server saat terhubung.",
        tone: "warning",
      });
      setDrawerOpen(false);
    } finally {
      setSavingOrder(false);
    }
  };

  const handleSubmitQc = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedOrder) return;

    const moisture = Number(qcMoisture);
    if (!Number.isFinite(moisture) || moisture < 4 || moisture > 35) {
      toast({
        title: "Angka kadar air tidak valid",
        description: "Masukkan angka antara 4% sampai 35%.",
        tone: "error",
      });
      return;
    }

    const basePayload = {
      order_id: selectedOrder.id,
      moisture_content_pct: moisture,
      dimension_pass: qcDimPass,
      finishing_pass: qcFinishPass,
      evidence_photo_ref: qcPhotoFile?.filename ?? "",
      notes: qcNotes.trim(),
    };

    try {
      setSubmittingQc(true);
      if (!queue.effectiveOnline) {
        await enqueueMutation({
          entityType: "qc",
          entityId: selectedOrder.id,
          action: "create",
          payload: {
            ...basePayload,
            ...(qcPhotoFile
              ? {
                  media_upload: {
                    kind: "qc_photo",
                    filename: qcPhotoFile.filename,
                    mime_type: qcPhotoFile.mimeType,
                    content_base64: qcPhotoFile.base64,
                  },
                }
              : {}),
          },
          label: `Cek Mutu ${selectedOrder.order_code} (${moisture}%)`,
        });
        toast({
          title: "Cek mutu disimpan di perangkat",
          description: "Foto dan hasil cek mutu otomatis dikirim saat terhubung.",
          tone: "warning",
        });
        setQcPhotoFile(null);
        setQcNotes("");
        return;
      }

      let evidenceMediaId: string | undefined;
      if (qcPhotoFile) {
        const uploaded = await uploadCompressedMedia("qc_photo", qcPhotoFile);
        evidenceMediaId = uploaded.id;
      }

      const res = await fetch("/api/qc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          ...basePayload,
          ...(evidenceMediaId ? { evidence_media_id: evidenceMediaId } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        qc?: { first_pass_result: "PASS" | "FAIL" };
        error?: string;
        offline?: boolean;
      };
      if (isOfflineApiResponse(res, json as Record<string, unknown>)) {
        reportNetworkOffline();
        await enqueueMutation({
          entityType: "qc",
          entityId: selectedOrder.id,
          action: "create",
          payload: {
            ...basePayload,
            ...(qcPhotoFile
              ? {
                  media_upload: {
                    kind: "qc_photo",
                    filename: qcPhotoFile.filename,
                    mime_type: qcPhotoFile.mimeType,
                    content_base64: qcPhotoFile.base64,
                  },
                }
              : {}),
          },
          label: `Cek Mutu ${selectedOrder.order_code} (${moisture}%)`,
        });
        toast({
          title: "Sinyal putus, cek mutu disimpan di perangkat",
          description: "Foto dan hasil cek mutu otomatis dikirim saat terhubung.",
          tone: "warning",
        });
        setQcPhotoFile(null);
        setQcNotes("");
        return;
      }
      if (!res.ok) {
        toast({
          title: "Gagal menyimpan cek mutu",
          description: json.error ?? "Periksa data cek mutu.",
          tone: "error",
        });
        return;
      }

      const passed = json.qc?.first_pass_result === "PASS";
      toast({
        title: passed ? "Hasil cek mutu: Lolos" : "Hasil cek mutu: Perlu Perbaikan",
        description: passed
          ? "Barang siap lanjut ke tahap pengiriman."
          : "Pesanan otomatis ditandai Perlu Perbaikan hingga lulus cek mutu ulang.",
        tone: passed ? "success" : "warning",
      });
      setQcPhotoFile(null);
      setQcNotes("");
      await loadOrders();
    } catch {
      reportNetworkOffline();
      await enqueueMutation({
        entityType: "qc",
        entityId: selectedOrder.id,
        action: "create",
        payload: {
          ...basePayload,
          ...(qcPhotoFile
            ? {
                media_upload: {
                  kind: "qc_photo",
                  filename: qcPhotoFile.filename,
                  mime_type: qcPhotoFile.mimeType,
                  content_base64: qcPhotoFile.base64,
                },
              }
            : {}),
        },
        label: `Cek Mutu ${selectedOrder.order_code} (${moisture}%)`,
      });
      toast({
        title: "Sinyal putus, cek mutu disimpan di perangkat",
        description: "Foto dan hasil cek mutu otomatis dikirim saat terhubung.",
        tone: "warning",
      });
      setQcPhotoFile(null);
      setQcNotes("");
    } finally {
      setSubmittingQc(false);
    }
  };

  const handleProposeRevision = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedOrder) return;
    try {
      setSubmittingRev(true);
      const res = await fetch(`/api/orders/${selectedOrder.id}/revisions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          change_summary: revSummary.trim(),
          proposed_qty: revQty ? Number(revQty) : undefined,
          proposed_delivery_date: revDate || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({
          title: "Gagal mengajukan revisi",
          description: json.error ?? "Periksa ringkasan perubahan.",
          tone: "error",
        });
        return;
      }
      toast({
        title: "Usulan revisi spesifikasi terkirim",
        description: "Menunggu persetujuan pihak lawan agar versi spesifikasi naik.",
        tone: "success",
      });
      setRevSummary("");
      await loadOrders();
    } finally {
      setSubmittingRev(false);
    }
  };

  const handleResolveRevision = async (
    revisionId: string,
    decision: "Disetujui" | "Ditolak"
  ) => {
    if (!selectedOrder) return;
    const res = await fetch(`/api/orders/${selectedOrder.id}/revisions`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ revision_id: revisionId, decision }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      toast({
        title: "Tidak dapat memutuskan revisi",
        description: json.error ?? "Coba lagi.",
        tone: "error",
      });
      return;
    }
    toast({
      title: `Revisi ${decision}`,
      description:
        decision === "Disetujui"
          ? "Versi spesifikasi pesanan resmi naik dan terkunci."
          : "Pesanan tetap mengikuti spesifikasi sebelumnya.",
      tone: decision === "Disetujui" ? "success" : "info",
    });
    await loadOrders();
  };

  const handleCreateSuborder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedOrder) return;
    try {
      setSubmittingSub(true);
      const res = await fetch(`/api/orders/${selectedOrder.id}/suborders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          workshop_id: subWsId,
          allocated_qty: Number(subQty),
          part_scope: subScope.trim(),
          drying_start: subDryStart,
          drying_end: subDryEnd,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({
          title: "Gagal membagi pekerjaan",
          description: json.error ?? "Periksa data bengkel.",
          tone: "error",
        });
        return;
      }
      toast({ title: "Pekerjaan berhasil dibagi ke bengkel", tone: "success" });
      setSubScope("");
      await loadOrders();
    } finally {
      setSubmittingSub(false);
    }
  };

  const handleUpdateSuborderStatus = async (
    subId: string,
    status: SuborderItem["status"]
  ) => {
    if (!selectedOrder) return;
    const res = await fetch(`/api/orders/${selectedOrder.id}/suborders`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ suborder_id: subId, status }),
    });
    if (res.ok) {
      toast({ title: `Progres bagian kerja: ${status}`, tone: "success" });
      await loadOrders();
    }
  };

  const handleLinkBatch = async () => {
    if (!selectedOrder || !linkBatchId) return;
    const res = await fetch(`/api/orders/${selectedOrder.id}/batches`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ batch_id: linkBatchId }),
    });
    if (res.ok) {
      toast({ title: "Asal bahan ditautkan ke pesanan", tone: "success" });
      setLinkBatchId("");
      await loadOrders();
    }
  };

  const pendingQcForSelected = React.useMemo(() => {
    if (!selectedOrder) return [];
    return queue.pending.filter(
      (p) =>
        p.entityType === "qc" &&
        (p.entityId === selectedOrder.id ||
          p.payload.order_id === selectedOrder.id)
    );
  }, [queue.pending, selectedOrder]);

  const allowedStatusOptions = React.useMemo<OrderItem["status"][]>(() => {
    if (!selectedOrder) return [];
    if (user?.role === "koperasi") {
      return ["RFQ", "Dikonfirmasi", "Produksi", "QC", "Siap Kirim", "Selesai"];
    }
    if (selectedOrder.can_update_production) {
      if (selectedOrder.status === "RFQ") return ["RFQ", "Dikonfirmasi"];
      if (selectedOrder.status === "Dikonfirmasi")
        return ["Dikonfirmasi", "Produksi", "QC"];
      if (selectedOrder.status === "Produksi")
        return ["Produksi", "QC", "Siap Kirim"];
      if (selectedOrder.status === "QC") return ["QC", "Produksi", "Siap Kirim"];
      if (selectedOrder.status === "Siap Kirim") return ["Siap Kirim", "Selesai"];
      return ["Selesai"];
    }
    if (selectedOrder.can_complete_order) {
      return ["Siap Kirim", "Selesai"];
    }
    return [selectedOrder.status];
  }, [selectedOrder, user?.role]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-ink">
            Pesanan &amp; Cek Mutu
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            {scopedQc
              ? `${scopedQc.passed} dari ${scopedQc.total} cek mutu pesanan Anda lolos pemeriksaan.`
              : "Pantau konfirmasi pesanan, revisi spesifikasi terkunci, pembagian kerja, dan cek mutu."}
          </p>
        </div>

        <Button
          variant="outline"
          size="md"
          onClick={() => void loadOrders()}
          disabled={loading}
          className="self-start sm:self-auto"
        >
          <RefreshCw
            className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>Muat Ulang</span>
        </Button>
      </div>

      {offlineCachedAt ? (
        <Alert variant="info">
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <AlertDescription>
            Menampilkan pesanan tersimpan di perangkat (mode tanpa sinyal). Anda tetap dapat mengisi cek mutu secara offline.
          </AlertDescription>
        </Alert>
      ) : null}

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

      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : !forbidden && orders.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-ink-muted">
            Belum ada pesanan yang tercatat untuk akun Anda.
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="hidden lg:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Kode &amp; Produk</TableHead>
                  <TableHead>Bengkel &amp; Pembeli</TableHead>
                  <TableHead>Jumlah &amp; Target</TableHead>
                  <TableHead>Status &amp; Mutu</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orders.map((ord) => {
                  const latestQc = ord.qc_history[0];
                  return (
                    <TableRow key={ord.id}>
                      <TableCell>
                        <p className="font-semibold tabular-nums text-ink">
                          {ord.order_code} · Spec v{ord.spec_version}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {ord.catalog_title}
                        </p>
                      </TableCell>
                      <TableCell>
                        <p className="font-medium text-ink">{ord.workshop_name}</p>
                        <p className="text-xs text-ink-muted">
                          Pembeli: {ord.buyer_name}
                        </p>
                      </TableCell>
                      <TableCell className="tabular-nums">
                        <p className="font-semibold text-ink">
                          {ord.qty} unit · {formatIdr(ord.agreed_price_idr)}
                        </p>
                        <p className="text-xs text-ink-muted">
                          Target {formatDateId(ord.target_delivery_date)}
                        </p>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant={getOrderBadgeVariant(ord.status)}>
                            {getOrderStatusLabel(ord.status)}
                          </Badge>
                          {ord.rework_required === 1 ? (
                            <Badge variant="crimson">Perlu Perbaikan</Badge>
                          ) : latestQc ? (
                            <Badge
                              variant={
                                latestQc.first_pass_result === "PASS"
                                  ? "sage"
                                  : "crimson"
                              }
                            >
                              {latestQc.first_pass_result === "PASS"
                                ? "Mutu Lolos"
                                : "Mutu Gagal"}
                            </Badge>
                          ) : null}
                          {ord.suborders.length > 0 ? (
                            <Badge variant="outline">
                              {ord.suborders.length} Bengkel
                            </Badge>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {ord.can_confirm_rfq ? (
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={savingOrder}
                              onClick={() => void handleConfirmRfq(ord)}
                            >
                              Konfirmasi PO
                            </Button>
                          ) : null}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openOrderDrawer(ord, "status")}
                          >
                            Kelola
                          </Button>
                          {ord.can_submit_qc ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openOrderDrawer(ord, "qc")}
                            >
                              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Cek Mutu</span>
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <div className="grid gap-3 lg:hidden">
            {orders.map((ord) => (
              <Card key={ord.id}>
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold tabular-nums text-ink-muted">
                        {ord.order_code} · Spec v{ord.spec_version}
                      </p>
                      <p className="mt-0.5 font-semibold text-ink">
                        {ord.catalog_title}
                      </p>
                      <p className="text-xs text-ink-muted">
                        {ord.workshop_name} · {ord.qty} unit
                      </p>
                    </div>
                    <Badge variant={getOrderBadgeVariant(ord.status)}>
                      {getOrderStatusLabel(ord.status)}
                    </Badge>
                  </div>
                  {ord.rework_required === 1 ? (
                    <Badge variant="crimson">Perlu Perbaikan Mutu</Badge>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    {ord.can_confirm_rfq ? (
                      <Button
                        variant="primary"
                        size="sm"
                        className="flex-1"
                        onClick={() => void handleConfirmRfq(ord)}
                      >
                        Konfirmasi PO
                      </Button>
                    ) : null}
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={() => openOrderDrawer(ord, "status")}
                    >
                      Kelola
                    </Button>
                    {ord.can_submit_qc ? (
                      <Button
                        variant="primary"
                        size="sm"
                        className="flex-1"
                        onClick={() => openOrderDrawer(ord, "qc")}
                      >
                        Cek Mutu
                      </Button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* Order Management Dialog */}
      <Dialog open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          {selectedOrder ? (
            <>
              <DialogHeader>
                <DialogTitle>
                  {selectedOrder.order_code} · {selectedOrder.catalog_title}
                </DialogTitle>
                <DialogDescription>
                  {selectedOrder.workshop_name} · Pembeli: {selectedOrder.buyer_name} ·
                  Spesifikasi terkunci v{selectedOrder.spec_version} (batas kadar air{" "}
                  {selectedOrder.moisture_limit_pct}%)
                </DialogDescription>
              </DialogHeader>

              {selectedOrder.rework_required === 1 ? (
                <Alert variant="error">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <div>
                    <AlertTitle>Perlu Perbaikan Mutu Sebelum Pengiriman</AlertTitle>
                    <AlertDescription>
                      {selectedOrder.rework_notes ||
                        "Hasil cek mutu terakhir gagal. Lakukan perbaikan lalu isi cek mutu ulang hingga lolos."}
                    </AlertDescription>
                  </div>
                </Alert>
              ) : null}

              <Tabs value={activeTab} onValueChange={setActiveTab}>
                <TabsList className="flex flex-wrap">
                  <TabsTrigger value="status">Status &amp; Bahan</TabsTrigger>
                  <TabsTrigger value="qc">
                    Cek Mutu ({selectedOrder.qc_history.length})
                  </TabsTrigger>
                  <TabsTrigger value="revisi">
                    Revisi Spek ({selectedOrder.spec_revisions.length})
                  </TabsTrigger>
                  <TabsTrigger value="suborder">
                    Bagi Kerja ({selectedOrder.suborders.length})
                  </TabsTrigger>
                </TabsList>

                {/* Tab 1: Status, CAD, & Linked Batches */}
                <TabsContent value="status" className="space-y-4">
                  {conflictInfo ? (
                    <Alert variant="error">
                      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <div className="space-y-2">
                        <AlertTitle>Perlu Muat Ulang Data</AlertTitle>
                        <AlertDescription>{conflictInfo.message}</AlertDescription>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            await loadOrders();
                            setConflictInfo(null);
                          }}
                        >
                          Muat Ulang Data Terbaru
                        </Button>
                      </div>
                    </Alert>
                  ) : null}

                  {selectedOrder.cad_download_url ? (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-success-border bg-success-bg px-4 py-3 text-xs text-success-fg">
                      <span>File CAD spesifikasi v{selectedOrder.spec_version} tersedia.</span>
                      <Button asChild size="sm" variant="outline">
                        <a href={selectedOrder.cad_download_url} download>
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Unduh CAD</span>
                        </a>
                      </Button>
                    </div>
                  ) : null}

                  <form
                    onSubmit={(e) => void handleSaveOrder(e)}
                    className="space-y-4"
                  >
                    <div className="grid gap-4 sm:grid-cols-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="ord-status">Status Pesanan</Label>
                        <Select
                          value={editStatus}
                          disabled={allowedStatusOptions.length <= 1}
                          onValueChange={(val) =>
                            setEditStatus(val as OrderItem["status"])
                          }
                        >
                          <SelectTrigger id="ord-status">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {allowedStatusOptions.map((st) => (
                              <SelectItem key={st} value={st}>
                                {getOrderStatusLabel(st)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="ord-qty">Jumlah (unit)</Label>
                        <Input
                          id="ord-qty"
                          type="number"
                          min={1}
                          max={10000}
                          disabled={
                            selectedOrder.status !== "RFQ" &&
                            user?.role !== "koperasi"
                          }
                          value={editQty}
                          onChange={(e) => setEditQty(e.target.value)}
                          required
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="ord-date">Target Kirim</Label>
                        <Input
                          id="ord-date"
                          type="date"
                          disabled={
                            selectedOrder.status !== "RFQ" &&
                            user?.role !== "koperasi"
                          }
                          value={editDate}
                          onChange={(e) => setEditDate(e.target.value)}
                          required
                        />
                      </div>
                    </div>

                    {selectedOrder.status !== "RFQ" && user?.role !== "koperasi" ? (
                      <p className="text-xs text-ink-muted">
                        Jumlah dan tanggal kirim terkunci pada Spec v
                        {selectedOrder.spec_version}. Gunakan tab{" "}
                        <strong>Revisi Spek</strong> untuk mengajukan perubahan resmi.
                      </p>
                    ) : null}

                    {allowedStatusOptions.length > 1 ||
                    selectedOrder.status === "RFQ" ||
                    user?.role === "koperasi" ? (
                      <div className="flex justify-end">
                        <Button type="submit" disabled={savingOrder}>
                          {savingOrder ? "Menyimpan…" : "Simpan Status"}
                        </Button>
                      </div>
                    ) : null}
                  </form>

                  {/* Linked Material Batches for SVLK / EUDR Traceability */}
                  <div className="space-y-3 rounded-xl border border-border bg-canvas p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                      <Link2 className="h-4 w-4 text-accent-fg" aria-hidden="true" />
                      <span>
                        Asal Bahan Baku Tertaut ({selectedOrder.linked_batches.length})
                      </span>
                    </div>
                    {selectedOrder.linked_batches.length === 0 ? (
                      <p className="text-xs text-ink-muted">
                        Belum ada batch kayu/rotan yang ditautkan ke pesanan ini.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {selectedOrder.linked_batches.map((b) => (
                          <div
                            key={b.id}
                            className="flex items-center justify-between rounded-lg border border-border bg-surface px-3 py-2 text-xs"
                          >
                            <span>
                              <strong>{b.batch_code}</strong> · {b.wood_or_material} (
                              {b.legality_scheme})
                            </span>
                            <Badge
                              variant={
                                b.legality_status === "Terverifikasi"
                                  ? "sage"
                                  : "amber"
                              }
                            >
                              {b.legality_status}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    )}

                    {(user?.role === "perajin" ||
                      user?.role === "koperasi" ||
                      user?.role === "eksportir") &&
                    availableBatches.length > 0 ? (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Select value={linkBatchId} onValueChange={setLinkBatchId}>
                          <SelectTrigger className="h-9 flex-1 text-xs">
                            <SelectValue placeholder="Pilih batch bahan baku…" />
                          </SelectTrigger>
                          <SelectContent>
                            {availableBatches.map((b) => (
                              <SelectItem key={b.id} value={b.id}>
                                {b.batch_code} · {b.wood_or_material} ({b.legality_status})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!linkBatchId}
                          onClick={() => void handleLinkBatch()}
                        >
                          Tautkan Bahan
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </TabsContent>

                {/* Tab 2: QC Checklist with Real Compressed Camera/Photo Picker */}
                <TabsContent value="qc" className="space-y-4">
                  {!selectedOrder.can_submit_qc ? (
                    <Alert variant="info">
                      <AlertDescription>
                        Cek mutu dapat diisi setelah pesanan dikonfirmasi bengkel.
                      </AlertDescription>
                    </Alert>
                  ) : (
                    <form
                      onSubmit={(e) => void handleSubmitQc(e)}
                      className="space-y-4 rounded-xl border border-border bg-canvas p-4"
                    >
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label htmlFor="qc-moisture">
                            Kadar Air Kayu (% · Maks {selectedOrder.moisture_limit_pct}%)
                          </Label>
                          <Input
                            id="qc-moisture"
                            type="number"
                            step="0.1"
                            min={4}
                            max={35}
                            inputMode="decimal"
                            disabled={submittingQc}
                            value={qcMoisture}
                            onChange={(e) => setQcMoisture(e.target.value)}
                            required
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="qc-photo-file">
                            Foto Bukti Cek Mutu (Kamera / Galeri)
                          </Label>
                          <Input
                            id="qc-photo-file"
                            type="file"
                            accept="image/*"
                            capture="environment"
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              if (!f) return;
                              try {
                                const c = await compressPhotoFile(f);
                                setQcPhotoFile(c);
                                toast({
                                  title: "Foto cek mutu siap",
                                  description: `${c.filename} (${Math.max(1, Math.round(c.compressedBytes / 1024))} KB).`,
                                  tone: "success",
                                });
                              } catch (err) {
                                toast({
                                  title: "Foto gagal diproses",
                                  description: err instanceof Error ? err.message : "",
                                  tone: "error",
                                });
                              }
                            }}
                          />
                        </div>
                      </div>

                      {qcPhotoFile ? (
                        <div className="flex items-center gap-3 rounded-lg border border-border bg-surface p-2.5 text-xs">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={qcPhotoFile.dataUrl}
                            alt="Pratinjau foto cek mutu"
                            className="h-12 w-12 rounded object-cover"
                          />
                          <span>
                            <Camera className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
                            {qcPhotoFile.filename} (
                            {Math.max(1, Math.round(qcPhotoFile.compressedBytes / 1024))} KB)
                          </span>
                        </div>
                      ) : null}

                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-ink">
                          <input
                            type="checkbox"
                            checked={qcDimPass}
                            onChange={(e) => setQcDimPass(e.target.checked)}
                            className="h-4 w-4 accent-[var(--accent-bg)]"
                          />
                          <span>Ukuran Sesuai</span>
                        </label>
                        <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-ink">
                          <input
                            type="checkbox"
                            checked={qcFinishPass}
                            onChange={(e) => setQcFinishPass(e.target.checked)}
                            className="h-4 w-4 accent-[var(--accent-bg)]"
                          />
                          <span>Finishing Rapi</span>
                        </label>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="qc-notes">Catatan Pemeriksaan</Label>
                        <Textarea
                          id="qc-notes"
                          rows={2}
                          disabled={submittingQc}
                          value={qcNotes}
                          onChange={(e) => setQcNotes(e.target.value)}
                          placeholder="Tulis catatan bila ada bagian yang perlu diperbaiki"
                        />
                      </div>

                      <div className="flex justify-end">
                        <Button type="submit" disabled={submittingQc}>
                          {submittingQc ? "Menyimpan…" : "Simpan Hasil Cek Mutu"}
                        </Button>
                      </div>
                    </form>
                  )}

                  {pendingQcForSelected.length > 0 ? (
                    <Alert variant="warning">
                      <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <AlertDescription>
                        {pendingQcForSelected.length} hasil cek mutu offline menunggu dikirim saat sinyal kembali.
                      </AlertDescription>
                    </Alert>
                  ) : null}

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-ink-muted">
                      Riwayat Cek Mutu ({selectedOrder.qc_history.length})
                    </p>
                    {selectedOrder.qc_history.length === 0 ? (
                      <p className="text-xs text-ink-muted">
                        Belum ada pemeriksaan mutu tercatat.
                      </p>
                    ) : (
                      selectedOrder.qc_history.map((qc) => (
                        <div
                          key={qc.id}
                          className="rounded-xl border border-border bg-surface p-3 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-ink">
                              {qc.inspector_name} · Kadar air {qc.moisture_content_pct}%
                            </span>
                            <div className="flex items-center gap-1.5">
                              {qc.is_first_pass === 1 ? (
                                <Badge variant="outline">Tahap Pertama</Badge>
                              ) : (
                                <Badge variant="outline">Inspeksi Ulang</Badge>
                              )}
                              <Badge
                                variant={
                                  qc.first_pass_result === "PASS"
                                    ? "sage"
                                    : "crimson"
                                }
                              >
                                {qc.first_pass_result === "PASS" ? (
                                  <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden="true" />
                                ) : (
                                  <XCircle className="mr-1 h-3 w-3" aria-hidden="true" />
                                )}
                                {qc.first_pass_result === "PASS" ? "Lolos" : "Perlu Perbaikan"}
                              </Badge>
                            </div>
                          </div>
                          {qc.notes ? (
                            <p className="mt-1.5 text-ink-secondary">{qc.notes}</p>
                          ) : null}
                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-ink-muted">
                            <span>{formatDateTimeId(qc.created_at)}</span>
                            {qc.evidence_media_url ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setPhotoPreview({
                                    title: `Bukti Cek Mutu ${selectedOrder.order_code}`,
                                    url: qc.evidence_media_url!,
                                  })
                                }
                                className="inline-flex items-center gap-1 font-semibold text-accent-fg hover:underline cursor-pointer"
                              >
                                <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Lihat Foto Bukti</span>
                              </button>
                            ) : qc.evidence_photo_ref ? (
                              <span>Lampiran: {qc.evidence_photo_ref}</span>
                            ) : null}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </TabsContent>

                {/* Tab 3: Formal Spec Revisions (Prevents Verbal Spec Creep!) */}
                <TabsContent value="revisi" className="space-y-4">
                  {user ? (
                    <form
                      onSubmit={(e) => void handleProposeRevision(e)}
                      className="space-y-3 rounded-xl border border-border bg-canvas p-4"
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                        <FileEdit className="h-4 w-4 text-accent-fg" aria-hidden="true" />
                        <span>Ajukan Revisi Spesifikasi Resmi</span>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="rev-summary">Ringkasan Perubahan</Label>
                        <Textarea
                          id="rev-summary"
                          rows={2}
                          value={revSummary}
                          onChange={(e) => setRevSummary(e.target.value)}
                          placeholder="Contoh: Tambah ketebalan sandaran +5 mm dan geser tanggal kirim"
                          required
                        />
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label htmlFor="rev-qty">Usulan Jumlah (unit)</Label>
                          <Input
                            id="rev-qty"
                            type="number"
                            min={1}
                            value={revQty}
                            onChange={(e) => setRevQty(e.target.value)}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="rev-date">Usulan Target Kirim</Label>
                          <Input
                            id="rev-date"
                            type="date"
                            value={revDate}
                            onChange={(e) => setRevDate(e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <Button type="submit" size="sm" disabled={submittingRev}>
                          {submittingRev ? "Mengirim…" : "Ajukan Revisi"}
                        </Button>
                      </div>
                    </form>
                  ) : null}

                  <div className="space-y-2">
                    {selectedOrder.spec_revisions.length === 0 ? (
                      <p className="text-xs text-ink-muted">
                        Belum ada usulan revisi spesifikasi. Pesanan terkunci pada Spec v
                        {selectedOrder.spec_version}.
                      </p>
                    ) : (
                      selectedOrder.spec_revisions.map((rev) => {
                        const canDecide =
                          rev.status === "Menunggu Persetujuan" &&
                          (user?.role === "koperasi" ||
                            rev.requested_by !== user?.id);
                        return (
                          <div
                            key={rev.id}
                            className="space-y-2 rounded-xl border border-border bg-surface p-3 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-ink">
                                Usulan v{rev.spec_version} oleh {rev.requested_by_name}
                              </span>
                              <Badge
                                variant={
                                  rev.status === "Disetujui"
                                    ? "sage"
                                    : rev.status === "Ditolak"
                                      ? "crimson"
                                      : "amber"
                                }
                              >
                                {rev.status}
                              </Badge>
                            </div>
                            <p className="text-ink-secondary">{rev.change_summary}</p>
                            {canDecide ? (
                              <div className="flex gap-2 pt-1">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="primary"
                                  onClick={() =>
                                    void handleResolveRevision(rev.id, "Disetujui")
                                  }
                                >
                                  Setujui Revisi
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    void handleResolveRevision(rev.id, "Ditolak")
                                  }
                                >
                                  Tolak
                                </Button>
                              </div>
                            ) : null}
                          </div>
                        );
                      })
                    )}
                  </div>
                </TabsContent>

                {/* Tab 4: Multi-Workshop Job Splitting (FR-07) */}
                <TabsContent value="suborder" className="space-y-4">
                  {user?.role === "koperasi" ? (
                    <form
                      onSubmit={(e) => void handleCreateSuborder(e)}
                      className="space-y-3 rounded-xl border border-border bg-canvas p-4"
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                        <GitBranch className="h-4 w-4 text-accent-fg" aria-hidden="true" />
                        <span>Bagi Pekerjaan ke Bengkel Klaster (Konsolidasi Produksi)</span>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label htmlFor="sub-ws">Bengkel Pelaksana</Label>
                          <Select value={subWsId} onValueChange={setSubWsId}>
                            <SelectTrigger id="sub-ws">
                              <SelectValue placeholder="Pilih bengkel" />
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
                        <div className="space-y-1">
                          <Label htmlFor="sub-qty">Alokasi Jumlah (unit)</Label>
                          <Input
                            id="sub-qty"
                            type="number"
                            min={1}
                            value={subQty}
                            onChange={(e) => setSubQty(e.target.value)}
                            required
                          />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="sub-scope">Bagian Pekerjaan</Label>
                        <Input
                          id="sub-scope"
                          value={subScope}
                          onChange={(e) => setSubScope(e.target.value)}
                          placeholder="Contoh: Rangka utama dan ukiran sandaran"
                          required
                        />
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label htmlFor="sub-dstart">Mulai Pengeringan</Label>
                          <Input
                            id="sub-dstart"
                            type="date"
                            value={subDryStart}
                            onChange={(e) => setSubDryStart(e.target.value)}
                            required
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="sub-dend">Selesai Pengeringan</Label>
                          <Input
                            id="sub-dend"
                            type="date"
                            value={subDryEnd}
                            onChange={(e) => setSubDryEnd(e.target.value)}
                            required
                          />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <Button type="submit" size="sm" disabled={submittingSub}>
                          {submittingSub ? "Menyimpan…" : "Alokasikan Pekerjaan"}
                        </Button>
                      </div>
                    </form>
                  ) : null}

                  <div className="space-y-2">
                    {selectedOrder.suborders.length === 0 ? (
                      <p className="text-xs text-ink-muted">
                        Pesanan ini dikerjakan penuh oleh bengkel utama tanpa pembagian sub-pekerjaan.
                      </p>
                    ) : (
                      selectedOrder.suborders.map((sub) => {
                        const canUpdateSub =
                          user?.role === "koperasi" ||
                          (user?.role === "perajin" &&
                            sub.workshop_id === user.workshopId);
                        return (
                          <div
                            key={sub.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface p-3 text-xs"
                          >
                            <div>
                              <p className="font-semibold text-ink">
                                {sub.workshop_name} ({sub.cluster_city}) ·{" "}
                                {sub.allocated_qty} unit
                              </p>
                              <p className="text-ink-secondary">{sub.part_scope}</p>
                              <p className="text-ink-muted">
                                Kering: {formatDateId(sub.drying_start)} s.d.{" "}
                                {formatDateId(sub.drying_end)}
                              </p>
                            </div>
                            {canUpdateSub ? (
                              <Select
                                value={sub.status}
                                onValueChange={(v) =>
                                  void handleUpdateSuborderStatus(
                                    sub.id,
                                    v as SuborderItem["status"]
                                  )
                                }
                              >
                                <SelectTrigger className="h-8 w-[135px] text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="Dialokasikan">Dialokasikan</SelectItem>
                                  <SelectItem value="Pengeringan">Pengeringan</SelectItem>
                                  <SelectItem value="Produksi">Produksi</SelectItem>
                                  <SelectItem value="Selesai">Selesai</SelectItem>
                                </SelectContent>
                              </Select>
                            ) : (
                              <Badge variant="outline">{sub.status}</Badge>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </TabsContent>
              </Tabs>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDrawerOpen(false)}
                >
                  Tutup
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* QC Photo Lightbox */}
      <Dialog
        open={photoPreview !== null}
        onOpenChange={(open) => {
          if (!open) setPhotoPreview(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{photoPreview?.title}</DialogTitle>
            <DialogDescription>
              Foto bukti pemeriksaan mutu tersimpan di server.
            </DialogDescription>
          </DialogHeader>
          {photoPreview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={photoPreview.url}
              alt={photoPreview.title}
              className="max-h-[420px] w-full rounded-lg border border-border bg-canvas object-contain p-2"
            />
          ) : null}
          <DialogFooter>
            <Button type="button" onClick={() => setPhotoPreview(null)}>
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

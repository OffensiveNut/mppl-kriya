export type ActorRole =
  | "perajin"
  | "pemasok"
  | "desainer"
  | "eksportir"
  | "koperasi"
  | "verifikator"
  | string;

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: ActorRole;
  workshopId?: string | null;
  workshopName?: string | null;
  clusterCity?: string | null;
  phone?: string | null;
  craftSpecialty?: string | null;
  literacyTier?: string | null;
}

export const ROLE_LABELS: Record<string, string> = {
  perajin: "Perajin Bengkel",
  pemasok: "Pemasok Bahan",
  desainer: "Desainer Produk",
  eksportir: "Pembeli / Eksportir",
  koperasi: "Pengurus Koperasi",
  verifikator: "Lembaga Verifikasi (LVLK)",
};

export function getRoleLabel(role?: string | null): string {
  if (!role) return "Pengguna";
  return ROLE_LABELS[role] ?? role;
}

export function formatIdr(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function formatDateTimeId(iso?: string | null): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatDateId(iso?: string | null): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

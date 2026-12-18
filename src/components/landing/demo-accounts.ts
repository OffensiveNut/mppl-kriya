import type { UserRole } from "@/lib/db";

export interface DemoRoleAccount {
  role: UserRole;
  roleLabel: string;
  actorName: string;
  clusterCity: string;
  email: string;
  password: string;
  summary: string;
}

export const IS_DEMO_MODE =
  process.env.NEXT_PUBLIC_DEMO_MODE !== "false";

export const DEMO_ACCOUNT_PASSWORD = IS_DEMO_MODE ? "KriyaEkspor2027!" : "";

export const DEMO_ROLE_ACCOUNTS: readonly DemoRoleAccount[] = IS_DEMO_MODE
  ? [
      {
        role: "perajin",
        roleLabel: "Perajin",
        actorName: "Pak Suryo (Bengkel Jati Rahayu)",
        clusterCity: "Jepara",
        email: "perajin@kriyaekspor.id",
        password: DEMO_ACCOUNT_PASSWORD,
        summary: "Catat jadwal kayu, asal bahan, pesanan, cek mutu, dan hitung modal privat.",
      },
      {
        role: "pemasok",
        roleLabel: "Pemasok",
        actorName: "Ibu Ratna (KTH Gunungkidul)",
        clusterCity: "Yogyakarta",
        email: "pemasok@kriyaekspor.id",
        password: DEMO_ACCOUNT_PASSWORD,
        summary: "Catat asal bahan kayu rakyat dan impor daftar pasok CSV.",
      },
      {
        role: "desainer",
        roleLabel: "Desainer",
        actorName: "Mbak Ayu Lestari (Desainer Produk)",
        clusterCity: "Jepara",
        email: "desainer@kriyaekspor.id",
        password: DEMO_ACCOUNT_PASSWORD,
        summary: "Unggah dan ubah gambar kerja 2D, model 3D, serta revisi spesifikasi.",
      },
      {
        role: "eksportir",
        roleLabel: "Pembeli / Eksportir",
        actorName: "PT Samudra Kriya Eksportindo",
        clusterCity: "Bali",
        email: "eksportir@kriyaekspor.id",
        password: DEMO_ACCOUNT_PASSWORD,
        summary: "Setujui NDA, tinjau katalog 3D/2D ber-watermark, ajukan pesanan, dan pantau kirim.",
      },
      {
        role: "koperasi",
        roleLabel: "Koperasi",
        actorName: "Hendra Wijaya (Pengurus Koperasi)",
        clusterCity: "Jepara",
        email: "koperasi@kriyaekspor.id",
        password: DEMO_ACCOUNT_PASSWORD,
        summary: "Pantau capaian klaster, konsolidasi kontainer, konflik offline, dan ekspor laporan.",
      },
      {
        role: "verifikator",
        roleLabel: "Verifikator (LVLK)",
        actorName: "Dr. Budi Santoso (LVLK Independen)",
        clusterCity: "Yogyakarta",
        email: "verifikator@kriyaekspor.id",
        password: DEMO_ACCOUNT_PASSWORD,
        summary: "Periksa bukti legalitas bahan dan sahkan tanda tangan kode QR resmi.",
      },
    ]
  : [];

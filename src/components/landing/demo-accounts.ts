export interface DemoRoleAccount {
  role: "perajin" | "pemasok" | "koperasi" | "eksportir" | "pembeli";
  roleLabel: string;
  actorName: string;
  clusterCity: string;
  email: string;
  password: string;
  summary: string;
}

export const DEMO_ACCOUNT_PASSWORD = "KriyaEkspor2027!";

export const DEMO_ROLE_ACCOUNTS: readonly DemoRoleAccount[] = [
  {
    role: "perajin",
    roleLabel: "Perajin · Pak Suryo",
    actorName: "Pak Suryo (Bengkel Jati Rahayu)",
    clusterCity: "Jepara",
    email: "perajin@kriyaekspor.id",
    password: DEMO_ACCOUNT_PASSWORD,
    summary: "Catat jadwal kayu, cek pesanan, dan hitung modal bengkel.",
  },
  {
    role: "pemasok",
    roleLabel: "Pemasok",
    actorName: "Ibu Ratna (KTH Gunungkidul)",
    clusterCity: "Yogyakarta",
    email: "pemasok@kriyaekspor.id",
    password: DEMO_ACCOUNT_PASSWORD,
    summary: "Catat asal bahan kayu atau rotan beserta nota rakyat.",
  },
  {
    role: "koperasi",
    roleLabel: "Koperasi",
    actorName: "Hendra Wijaya (Pengurus Koperasi)",
    clusterCity: "Jepara",
    email: "koperasi@kriyaekspor.id",
    password: DEMO_ACCOUNT_PASSWORD,
    summary: "Bantu pemeriksaan berkas klaster dan data offline.",
  },
  {
    role: "eksportir",
    roleLabel: "Eksportir",
    actorName: "PT Samudra Kriya Eksportindo",
    clusterCity: "Bali",
    email: "eksportir@kriyaekspor.id",
    password: DEMO_ACCOUNT_PASSWORD,
    summary: "Lihat katalog desain rahasia dan buat pesanan ekspor.",
  },
  {
    role: "pembeli",
    roleLabel: "Pembeli",
    actorName: "Nordic Living Atelier GmbH",
    clusterCity: "Global",
    email: "pembeli@kriyaekspor.id",
    password: DEMO_ACCOUNT_PASSWORD,
    summary: "Pantau katalog, status pesanan, dan bukti cek mutu.",
  },
];

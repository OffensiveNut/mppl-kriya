import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    openapi: "3.0.3",
    info: {
      title: "KriyaEkspor Indonesia API",
      version: "2.0.0",
      description:
        "Antarmuka terbuka OpenAPI 3.0 untuk ekosistem ekspor kerajinan Jepara, Yogyakarta, dan Bali (NFR-04 portabilitas tanpa ketergantungan vendor).",
    },
    paths: {
      "/api/health": { get: { summary: "Status kesiapan server dan integritas rantai audit" } },
      "/api/auth/login": { post: { summary: "Autentikasi akun 6 peran ekosistem dengan rate limiting" } },
      "/api/auth/register": { post: { summary: "Pendaftaran akun baru (perajin, pemasok, desainer, pembeli/eksportir)" } },
      "/api/auth/logout": { post: { summary: "Keluar dan hapus sesi dari basis data" } },
      "/api/auth/me": { get: { summary: "Profil sesi aktif" } },
      "/api/profile": { get: { summary: "Profil akun dan bengkel" }, patch: { summary: "Perbarui profil, bengkel, dan kata sandi" } },
      "/api/capacities": { get: { summary: "Kapasitas dan jadwal pengeringan 14-21 hari" }, post: { summary: "Catat jadwal <=5 kolom" }, patch: { summary: "Ubah jadwal & status oven" }, delete: { summary: "Hapus jadwal" } },
      "/api/batches": { get: { summary: "Daftar batch asal bahan terisolasi" }, post: { summary: "Catat batch <=5 kolom + foto terkompresi" }, patch: { summary: "Perbarui bukti atau verifikasi LVLK (STK-04)" }, delete: { summary: "Hapus batch belum terverifikasi" } },
      "/api/batches/import": { post: { summary: "Impor massal batch CSV/JSON (US-05)" } },
      "/api/batches/{id}/qr": { get: { summary: "Kode QR (PNG/SVG), tautan verifikasi publik, dan bundel JSON/CSV" } },
      "/api/verify/{code}": { get: { summary: "Verifikasi QR publik tanpa login (validasi tanda tangan HMAC)" } },
      "/api/media": { post: { summary: "Unggah foto terkompresi <=350KB atau file 3D/CAD <=2MB" } },
      "/api/media/{id}": { get: { summary: "Unduh/tampilkan berkas media dengan penegakan RBAC dan NDA" } },
      "/api/catalog": { get: { summary: "Katalog desain terbatas dengan RBAC, NDA, watermark, dan kunci CAD" }, post: { summary: "Unggah desain terbatas" }, patch: { summary: "Perbarui desain" }, delete: { summary: "Hapus desain" } },
      "/api/catalog/{id}/nda": { post: { summary: "Setujui NDA digital (menolak re-aktivasi NDA dicabut)" }, delete: { summary: "Pencabutan akses NDA oleh Komite Etik Koperasi" } },
      "/api/orders": { get: { summary: "Daftar pesanan dengan sub-order, revisi spesifikasi, bahan tertaut, dan cek mutu" }, post: { summary: "Ajukan RFQ (CAD tetap terkunci hingga konfirmasi bengkel)" }, patch: { summary: "Perbarui status pesanan dengan optimistic locking 409" } },
      "/api/orders/{id}/suborders": { get: { summary: "Daftar pembagian pekerjaan antar-bengkel" }, post: { summary: "Alokasikan sub-pekerjaan (FR-07)" }, patch: { summary: "Perbarui progres sub-pekerjaan" }, delete: { summary: "Hapus sub-pekerjaan" } },
      "/api/orders/{id}/revisions": { get: { summary: "Daftar revisi spesifikasi terkunci versi" }, post: { summary: "Ajukan revisi spesifikasi" }, patch: { summary: "Setujui/tolak revisi (menaikkan spec_version)" } },
      "/api/orders/{id}/batches": { post: { summary: "Tautkan batch asal bahan ke pesanan" }, delete: { summary: "Lepas tautan batch" } },
      "/api/qc": { get: { summary: "Daftar hasil cek mutu terisolasi" }, post: { summary: "Catat cek mutu dengan loop perbaikan (rework) dan MOV-1 first-pass" } },
      "/api/shipments": { get: { summary: "Jadwal kontainer konsolidasi (FR-09)" }, post: { summary: "Buat jadwal kontainer" }, patch: { summary: "Perbarui status atau muat pesanan" }, delete: { summary: "Hapus kontainer" } },
      "/api/hpp": { get: { summary: "Kalkulator HPP privat khusus perajin pemilik bengkel" }, post: { summary: "Simpan HPP privat" }, patch: { summary: "Ubah HPP privat" }, delete: { summary: "Hapus HPP privat" } },
      "/api/hpp/survey": { get: { summary: "Agregat survei margin k-anonim (>=2 responden)" }, post: { summary: "Kirim survei margin bulanan anonim tanpa PII" } },
      "/api/audit-logs": { get: { summary: "Jejak audit append-only berantai SHA-256" } },
      "/api/sync": { get: { summary: "Antrean sinkronisasi dan konflik dengan snapshot server" }, post: { summary: "Sinkronisasi antrean offline dengan RBAC per entitas" }, patch: { summary: "Resolusi konflik manual oleh Koperasi" } },
      "/api/reports/export": { get: { summary: "Ekspor laporan terbuka JSON/CSV (MOV, batches, shipments)" } },
    },
  });
}

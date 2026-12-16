# KriyaEkspor Indonesia

Aplikasi web *offline-first* dan portal ekspor untuk klaster Jepara, Yogyakarta, dan Bali. Aplikasi ini dibangun dengan Next.js App Router, TypeScript, Tailwind CSS v4, dan SQLite bawaan Node (`node:sqlite`).

## Prasyarat

- Bun 1.4 atau lebih baru (`bun` untuk manajer paket, runtime, dan `bun test`).
- Node.js 22.5 atau lebih baru tetap didukung bila dibutuhkan untuk menjalankan server produksi.

## Cara Menjalankan Aplikasi

1. Masuk ke direktori aplikasi:
   ```bash
   cd kriyaekspor-app
   ```
2. Pasang dependensi menggunakan Bun:
   ```bash
   bun install
   ```
3. Jalankan server pengembangan:
   ```bash
   bun run dev
   ```
4. Buka `http://localhost:3000` pada peramban.

Untuk menjalankan build produksi:
```bash
bun run build
bun run start -- -p 3100 -H 127.0.0.1
```

## Cara Menjalankan Pengujian dan Pemeriksaan Tipe

1. Jalankan pengujian `bun test` (menggunakan berkas SQLite terisolasi via `KRIYAEKSPOR_DB_PATH`):
   ```bash
   bun test
   ```
2. Periksa tipe TypeScript:
   ```bash
   bun run typecheck
   ```
3. Periksa audit keamanan dependensi:
   ```bash
   bun audit
   ```

## Konfigurasi Basis Data

Secara baku, basis data SQLite disimpan pada `kriyaekspor-app/data/kriyaekspor.db` dengan mode WAL dan *foreign keys* aktif. Anda dapat mengubah lokasi berkas basis data melalui variabel lingkungan `KRIYAEKSPOR_DB_PATH`. Saat tabel `users` kosong, server mengisi data awal secara otomatis untuk seluruh 5 peran.

## Akun Demo (5 Peran)

Semua akun demo menggunakan kata sandi `KriyaEkspor2027!`.

| Peran | Email | Lokasi / Klaster | Hak Akses Utama |
|---|---|---|---|
| `perajin` | `perajin@kriyaekspor.id` | Jepara | Kapasitas kiln 14-21 hari, QC, katalog sendiri, dan HPP privat bengkel |
| `pemasok` | `pemasok@kriyaekspor.id` | Yogyakarta | Pencatatan batch asal bahan <=5 kolom dengan status legalitas bertingkat |
| `koperasi` | `koperasi@kriyaekspor.id` | Jepara | Pemantauan KPI MOV-1 sampai MOV-6, audit, validasi batch, dan resolusi konflik luring |
| `eksportir` | `eksportir@kriyaekspor.id` | Bali | NDA digital katalog ber-watermark, penerbitan PO terkunci versi, dan QC |
| `pembeli` | `pembeli@kriyaekspor.id` | Global | Pratinjau katalog setelah NDA, pelacakan pesanan, dan inspeksi mutu |

Catatan keamanan dan batas kewenangan:
- Verifikasi legalitas bahan tetap menjadi kewenangan lembaga resmi (`SVLK`, `V-Legal`, `Non-Kayu/Rotan`).
- Data HPP hanya dapat dibuka oleh `perajin` pemilik bengkel; setiap akses atau penolakan dicatat pada `audit_logs` yang bersifat *append-only*.
- Agregat margin `MOV-6` hanya dihitung dari survei margin bulanan anonim.

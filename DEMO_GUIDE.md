# Panduan Demo End-to-End KriyaEkspor Indonesia (A sampai Z)

Dokumen ini adalah panduan lengkap untuk mendemonstrasikan seluruh alur aplikasi **KriyaEkspor Indonesia** dari hulu (pemasok bahan baku) hingga hilir (pembeli luar negeri, konsolidasi kontainer koperasi, dan pemantauan Dinas Perindustrian), lengkap dengan langkah per peran, poin presentasi, dan tangkapan layar asli aplikasi.

---

## 1. Persiapan & Menjalankan Aplikasi

### Menjalankan Aplikasi secara Lokal (Bun)

```bash
cd kriyaekspor-app
bun install
bun run build
bun run start
```

Buka browser di `http://localhost:3000`.
Untuk mode pengembangan (hot reload):

```bash
bun run dev
```

### Reset Database Demo (Opsional Sebelum Presentasi)

Jika Anda ingin mengembalikan semua data ke kondisi awal yang bersih sebelum demo:

```bash
rm -f data/kriyaekspor.db data/kriyaekspor.db-wal data/kriyaekspor.db-shm
```

Database SQLite akan otomatis dibuat ulang dan diisi data awal saat halaman pertama kali dibuka.

### Paket File Contoh Siap Pakai (`demo-files/`)

Seluruh file contoh untuk demo unggah dan impor (`.csv` koma/Excel titik koma, `.png` nota & QC, `.pdf` V-Legal, `.svg` blueprint 2D, `.obj` model 3D kustom, dan `.step` CAD produksi) tersedia di folder [`./demo-files/`](./demo-files/README.md).

### Daftar 6 Akun Demo (Semua Memakai Password Sama)

**Password untuk seluruh akun demo:** `KriyaEkspor2027!`

| Urutan Demo | Peran (Role) | Nama Aktor | Klaster | Email | Fokus Utama Demo |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Pemasok** (`pemasok`) | Ibu Ratna (KTH Gunungkidul) | Yogyakarta | `pemasok@kriyaekspor.id` | Catat asal bahan 5 kolom, jalur pendampingan, impor massal CSV |
| **2** | **Verifikator (LVLK)** (`verifikator`) | Dr. Budi Santoso (LVLK Independen) | Yogyakarta | `verifikator@kriyaekspor.id` | Verifikasi legalitas SVLK, tanda tangan kriptografis QR (HMAC), halaman verifikasi publik |
| **3** | **Desainer** (`desainer`) | Mbak Ayu Lestari (Desainer Produk) | Jepara | `desainer@kriyaekspor.id` | Katalog desain, Pratinjau 3D interaktif, Gambar Kerja 2D, ubah file 2D dan 3D (`.obj`/`.step`) |
| **4** | **Perajin** (`perajin`) | Pak Suryo (Bengkel Jati Rahayu) | Jepara | `perajin@kriyaekspor.id` | UX KISS, jadwal oven kayu 14-21 hari, QR bahan, konfirmasi PO, Cek Mutu, HPP privat, mode offline |
| **5** | **Pembeli / Eksportir** (`eksportir`) | PT Samudra Kriya Eksportindo | Bali | `eksportir@kriyaekspor.id` | Gerbang NDA digital, watermark dinamis, CAD terkunci pra-PO, ajukan RFQ, unduh CAD pasca-PO, revisi spesifikasi |
| **6** | **Koperasi** (`koperasi`) | Hendra Wijaya (Pengurus Koperasi) | Jepara | `koperasi@kriyaekspor.id` | Dasbor MOV ekosistem, konsolidasi kontainer, resolusi konflik offline, margin anonim, audit SHA-256, dan ekspor CSV/JSON laporan Dinas |

*Catatan: Tersedia juga akun bengkel pesaing (`perajin2@kriyaekspor.id`, `perajin3@kriyaekspor.id`) dan mitra pembeli kedua (`pembeli@kriyaekspor.id`) untuk uji isolasi lintas bengkel/pembeli, serta tab **Daftar Akun** di `/login` untuk pendaftaran akun baru.*

---

## 2. Peta Alur Besar Ekosistem (A sampai Z)

Urutan demo terbaik mengikuti aliran nyata rantai pasok kriya ekspor:

1. **Halaman Publik, Login & Daftar Akun:** Perkenalan nilai aplikasi, dukungan Mode Gelap (Dark Mode), tab **Daftar Akun** baru, dan gerbang login 6 peran.
2. **Pemasok:** Memasok kayu/rotan rakyat, mencatat asal bahan (5 kolom ringkas) atau impor CSV massal.
3. **Verifikator (LVLK) + Verifikasi Publik:** Lembaga independen memverifikasi legalitas SVLK, menandatangani QR secara kriptografis, lalu membuktikan halaman `/verify/[code]` dapat dipindai tanpa login.
4. **Desainer Produk:** Menampilkan desain di katalog dengan Pratinjau 3D interaktif dan Gambar Kerja 2D, lalu memperbarui file 2D/3D (`.svg`/`.png` dan `.obj`/`.step`).
5. **Perajin Bengkel (Pak Suryo):** Pengalaman sederhana (KISS) untuk jadwal pengeringan kayu 14-21 hari, cetak QR bahan, konfirmasi pesanan + Cek Mutu (PASS/FAIL), kalkulator HPP privat (terisolasi ketat), dan pencatatan tanpa sinyal (offline PWA).
6. **Pembeli / Eksportir (`STK-06`):** Menyetujui NDA digital, melihat pratinjau 3D/2D ber-watermark identitas, mengajukan RFQ saat CAD masih terkunci, mengunduh file CAD `.step` setelah bengkel mengonfirmasi PO, dan mengajukan Revisi Spesifikasi terukur.
7. **Pengurus Koperasi (`STK-07`):** Memantau MOV ekosistem lintas klaster, menjadwalkan konsolidasi kontainer bersama, menyelesaikan konflik data offline dengan perbandingan berdampingan, memantau margin anonim + rantai audit SHA-256 tanpa melihat HPP mentah perajin, dan mengekspor laporan CSV/JSON resmi untuk Dinas Perindustrian.

---

## 3. Panduan Langkah demi Langkah per Peran

### Bagian 0: Halaman Awal, Mode Gelap, dan Halaman Masuk (Login)

1. Buka `http://localhost:3000`. Tunjukkan pesan utama aplikasi yang sederhana dan fokus pada pengguna bengkel di klaster Jepara, Yogyakarta, dan Bali.
2. Klik ikon bulan di kanan atas untuk menunjukkan **Mode Gelap (Dark Mode)** tanpa kedipan layar (*zero FOUC*), lalu klik kembali ke Mode Terang bila diperlukan.
3. Klik tombol **Masuk ke Aplikasi** untuk menuju `/login`. Tunjukkan tab **Masuk** | **Daftar Akun** dan grid seragam 6 peran ekosistem demo.

**Poin Bicara:** Aplikasi dibangun sebagai PWA ringan dengan skor Lighthouse **100/100/100/100** (Mobile dan Desktop) agar tetap cepat dibuka di ponsel kelas menengah perajin dengan jaringan seluler terbatas.

![Halaman Awal Mode Terang](./docs/demo-screenshots/01-landing-light.png)

![Halaman Awal Mode Gelap](./docs/demo-screenshots/02-landing-dark.png)

![Halaman Login 8 Peran Ekosistem](./docs/demo-screenshots/03-login-8-roles.png)

---

### Bagian 1: Role Pemasok Bahan Baku (`pemasok@kriyaekspor.id`)

**Aktor:** Ibu Ratna (KTH Gunungkidul, Yogyakarta)

1. Di `/login`, klik kartu **Pemasok** untuk masuk otomatis ke Beranda Pemasok.
2. Tunjukkan bahwa Beranda Pemasok hanya menampilkan menu yang relevan (**Beranda** dan **Asal Bahan**). Pemasok sengaja diblokir dari Katalog Desain, Pesanan, dan HPP Bengkel oleh RBAC.
3. Klik menu **Asal Bahan** di sidebar kiri.
4. Tunjukkan banner **Jalur Pendampingan Pemasok Kecil** (Klinik Dokumen SVLK) sehingga pemasok kecil tetap bisa masuk sistem sambil didampingi melengkapi dokumen.
5. Klik **Catat Bahan** untuk menunjukkan formulir ringkas maksimal 5 kolom (Jenis Bahan, Nama Pemasok, Volume m3, Skema Legalitas, Bukti Foto Nota terkompresi <= 300 KB).
6. Klik **Impor CSV** untuk menunjukkan unggah file `.csv` langsung dari perangkat (mendukung klik pilih file, seret-lepas, tombol **Unduh Contoh CSV**, format Excel koma/titik koma, serta pratinjau tabel baris sebelum klik **Impor Sekarang**).
7. Klik **Keluar** di kiri bawah sidebar.

**Poin Bicara:** Pemasok kecil tidak langsung ditolak saat dokumen SVLK belum lengkap; sistem memisahkan status *Terverifikasi*, *Dalam Pendampingan*, dan *Perlu Kelengkapan* secara jujur.

![Beranda Pemasok Bahan Baku](./docs/demo-screenshots/04-pemasok-beranda.png)

![Halaman Asal Bahan Pemasok dan Modal Impor CSV](./docs/demo-screenshots/05-pemasok-batch-csv.png)

---

### Bagian 2: Role Verifikator Independen LVLK (`verifikator@kriyaekspor.id`) & Verifikasi Publik QR

**Aktor:** Dr. Budi Santoso (LVLK Independen Indonesia)

1. Di `/login`, klik kartu **Verifikator (LVLK)**.
2. Klik menu **Verifikasi Bahan** di sidebar kiri.
3. Cari baris batch **`BTH-YOG-2027-003`** (Kayu Sungkai Rakyat, KTH Gunungkidul) yang masih berstatus pendampingan.
4. Pada dropdown status di kanan baris tersebut, pilih **Terverifikasi**.
5. Tunjukkan bahwa kolom status langsung berubah menjadi **Terverifikasi** dengan atribusi lembaga resmi **`LVLK Independen Indonesia`** dan tanda tangan HMAC-SHA256 otomatis dibuat di server.
6. Klik tombol **Lihat QR** pada baris `BTH-YOG-2027-003`, lalu salin atau klik tautan **Buka Halaman Verifikasi Publik**.
7. Klik **Keluar** (untuk membuktikan halaman verifikasi tidak butuh login), lalu buka tautan `/verify/BTH-YOG-2027-003?sig=...`.
8. Tunjukkan lencana hijau **Status Legalitas: Terverifikasi · Tanda Tangan QR: SAH**, nama lembaga pengesah (`STK04`), dan **Penafian Kewenangan Hukum** (menegaskan bahwa aplikasi adalah pencatat rantai pasok, bukan penerbit sertifikat SVLK).

**Poin Bicara:** Pembeli di Eropa atau petugas bea cukai cukup memindai QR di kardus pengiriman untuk memvalidasi keaslian tanda tangan batch tanpa perlu membuat akun.

![Halaman Verifikasi Bahan oleh LVLK Independen](./docs/demo-screenshots/06-verifikator-batch.png)

![Halaman Verifikasi Publik Kode QR Tanpa Login](./docs/demo-screenshots/07-public-verify-qr.png)

---

### Bagian 3: Role Desainer Produk (`desainer@kriyaekspor.id`)

**Aktor:** Mbak Ayu Lestari (Desainer Produk, Jepara)

1. Di `/login`, klik kartu **Desainer**.
2. Klik menu **Katalog Desain** di sidebar kiri. Tunjukkan daftar katalog desain terproteksi dari klaster Jepara, Yogyakarta, dan Bali.
3. Pada kartu **`DSN-JPR-001` (Kursi Makan Jati Ukir Kontemporer)**, klik **Lihat Gambar & Pesan**.
4. Tunjukkan **Pratinjau 3D Interaktif**:
   - Geser (drag) mouse atau jari di atas kanvas untuk memutar model kursi 360 derajat.
   - Klik tombol sudut kamera (**Isometrik**, **Depan**, **Samping**, **Atas**), tombol **Rangka** (wireframe), tombol perbesar/perkecil, dan tombol reset.
5. Klik tab **Gambar Kerja 2D** di bagian atas modal untuk menunjukkan blueprint teknis SVG (tampak depan, tampak samping, dimensi, batas kadar air `MC <= 12%`).
6. Klik tombol **Ubah Desain & File 2D/3D** (atau ikon pensil di kartu **`DSN-JPR-002`**).
7. Tunjukkan bahwa Desainer dapat mengubah:
   - **Model 3D & Tipe Blueprint** (Kursi / Meja / Lampu / Sofa / Bufet).
   - **Ganti File 2D** (JPG/PNG/WebP/SVG, lengkap dengan pratinjau thumbnail dan opsi buat ulang blueprint 2D otomatis dari spesifikasi).
   - **Ganti File 3D / CAD** (`.step`, `.obj`, `.stl`, `.glb`, `.dxf`, `.pdf` hingga 2 MB). Bila mengunggah file `.obj`, model 3D kustom tersebut langsung dirender di `Pratinjau 3D`.
   - Setiap perubahan file/spesifikasi otomatis menaikkan versi (`Spec v1` menjadi `Spec v2`) dan dicatat ke jejak audit.
8. Tutup modal lalu klik **Keluar**.

**Poin Bicara:** Desainer memegang kendali penuh atas versi spesifikasi 2D dan 3D sehingga mencegah revisi lisan sepihak di bengkel dan menjaga hak cipta desain.

![Katalog Desain untuk Peran Desainer Produk](./docs/demo-screenshots/08-desainer-katalog.png)

![Pratinjau 3D Interaktif pada Modal Katalog](./docs/demo-screenshots/09-desainer-preview-3d.png)

![Gambar Kerja 2D Blueprint SVG pada Modal Katalog](./docs/demo-screenshots/10-desainer-preview-2d.png)

![Modal Ubah Desain dan Ganti File 2D dan 3D](./docs/demo-screenshots/11-desainer-edit-2d-3d.png)

---

### Bagian 4: Role Perajin Bengkel (`perajin@kriyaekspor.id`)

**Aktor:** Pak Suryo (Bengkel Jati Rahayu Jepara)

1. Di `/login`, klik kartu **Perajin**.
2. **Beranda KISS (Keep It Simple):** Tunjukkan bahwa Pak Suryo tidak dibebani grafik rumit atau istilah teknis (tidak ada istilah MOV, T0, M6, M12, atau RLS). Hanya ada 4 kartu tugas harian yang besar dan jelas.
3. **Jadwal Pengeringan Kayu (`/dashboard/kapasitas`):**
   - Klik **Catat Pengeringan Kayu** (atau menu **Jadwal Kayu**).
   - Klik **Catat Jadwal** untuk menunjukkan formulir ringkas 5 kolom. Bila lama pengeringan diisi di luar rentang **14 sampai 21 hari**, sistem langsung memberi peringatan bahasa sehari-hari untuk mencegah kayu melengkung/retak di negara tujuan ekspor.
4. **Asal Bahan & QR (`/dashboard/batch`):**
   - Klik menu **Asal Bahan**. Tunjukkan Pak Suryo hanya melihat batch miliknya sendiri.
   - Klik **Lihat QR** pada salah satu batch untuk melihat Kode QR PNG/Vektor SVG, tombol **Simpan Data** (bundel JSON), dan penafian hukum resmi.
5. **Pesanan & Cek Mutu (`/dashboard/pesanan`):**
   - Klik menu **Pesanan**. Tunjukkan daftar PO bengkel. Bila ada RFQ baru masuk, Pak Suryo cukup klik **Konfirmasi PO** untuk mengunci jadwal dan membuka akses CAD bagi pembeli.
   - Klik **Kelola** pada **`PO-2027-001`**, lalu pilih tab **Cek Mutu**.
   - Tunjukkan input **Kadar Air Kayu (%)** dengan batas otomatis dari spesifikasi desain (maks 12%), unggah foto bukti terkompresi, serta riwayat inspeksi. Jika kadar air melewati batas (misal 18,5%), sistem otomatis memunculkan banner **Perlu Perbaikan Mutu Sebelum Pengiriman** dan mengembalikan status ke Produksi.
6. **Modal & Untung Privat (`/dashboard/margin`):**
   - Klik menu **Modal & Untung**.
   - Tunjukkan **Kalkulator Modal & Untung** yang menghitung Total Modal, Untung/Rugi Bersih, dan persentase secara langsung (otomatis merah jika rugi). Data HPP mentah ini **hanya dapat dibaca oleh Pak Suryo sendiri**.
   - Di bawahnya, tunjukkan formulir **Kirim Persentase Untung Anonim** (sukarela, hanya mengirim persentase bulanan tanpa nama bengkel dan tanpa angka HPP).
   - Di bagian paling bawah, tunjukkan tabel **Riwayat Akses & Audit Keamanan** yang mencatat setiap pihak yang mencoba mengintip HPP Pak Suryo dengan status **Ditolak**.
7. **Mode Tanpa Sinyal / Offline (`/dashboard/sinkronisasi`):**
   - Klik pil status hijau **Terhubung** di kanan atas header.
   - Aktifkan tombol **Mode Uji Tanpa Sinyal** (status berubah menjadi kuning/oranye).
   - Buka **Jadwal Kayu**, simpan 1 catatan jadwal baru. Catatan tetap tersimpan di perangkat (IndexedDB terisolasi per akun).
   - Kembali klik pil status di header untuk melihat antrean **Menunggu Dikirim (1)** di `/dashboard/sinkronisasi`. Matikan Mode Tanpa Sinyal agar catatan langsung terkirim otomatis ke server.
8. **Pengaturan Akun & Profil Bengkel (`/dashboard/pengaturan`):**
   - Klik tombol **Akun** di kiri bawah sidebar untuk memperbarui nomor HP, kapasitas oven, atau info bengkel, lalu klik **Keluar**.

**Poin Bicara:** Seluruh alur Pak Suryo dirancang agar bengkel dengan literasi digital dasar tetap bisa mencatat jadwal oven, bukti bahan, mutu, dan modal dengan cepat bahkan saat listrik atau sinyal internet di desa terputus.

![Beranda KISS Perajin Pak Suryo](./docs/demo-screenshots/12-perajin-beranda-kiss.png)

![Jadwal Pengeringan Kayu 14 sampai 21 Hari](./docs/demo-screenshots/13-perajin-kapasitas.png)

![Modal Kode QR Asal Bahan Perajin](./docs/demo-screenshots/14-perajin-batch-qr.png)

![Modal Pesanan Tab Cek Mutu Perajin](./docs/demo-screenshots/15-perajin-pesanan-qc.png)

![Kalkulator HPP Privat Survei Anonim dan Audit Penolakan](./docs/demo-screenshots/16-perajin-hpp-privat.png)

![Antrean Offline Mode Tanpa Sinyal di Perangkat Perajin](./docs/demo-screenshots/17-perajin-offline-sync.png)

![Halaman Akun Saya dan Pengaturan Profil Bengkel](./docs/demo-screenshots/18-perajin-pengaturan.png)

---

### Bagian 5: Role Pembeli / Eksportir (`eksportir@kriyaekspor.id`)

**Aktor:** PT Samudra Kriya Eksportindo (Bali, `STK-06`)

1. Di `/login`, klik kartu **Pembeli / Eksportir**.
2. Klik menu **Katalog Desain** di sidebar kiri.
3. **Gerbang NDA Digital:** Pada desain **`DSN-JPR-002` (Meja Konsol Jati Lengkung Minimalis)**, klik **Buka dengan NDA**. Tunjukkan tombol **Setujui NDA & Buka Gambar** masih terkunci sampai kotak persetujuan `NDA-KRIYA-v1.0` dicentang.
4. Centang persetujuan NDA lalu klik **Setujui NDA & Buka Gambar**.
5. **Watermark Dinamis + Kunci CAD Pra-PO + RFQ:**
   - Tunjukkan 4 stempel diagonal **Watermark Identitas** berisi email pembeli/eksportir, kode watermark, dan waktu akses di atas Pratinjau 3D maupun Gambar Kerja 2D.
   - Tunjukkan catatan jujur mengenai ***analog hole*** (watermark melacak kebocoran, sedangkan pencegahan bertumpu pada seleksi pembeli, NDA, dan sanksi pencabutan akses oleh koperasi).
   - Tunjukkan kotak peringatan bahwa **File CAD (.step) masih terkunci** hingga bengkel mengonfirmasi pesanan.
   - Isi formulir **Ajukan Permintaan Pesanan (RFQ)** bila ingin mendemonstrasikan pembuatan PO baru (setelah RFQ dikirim, CAD tetap terkunci sampai Pak Suryo menekan **Konfirmasi PO**).
6. **File CAD Terbuka Pasca-PO:** Tutup modal, lalu klik **Lihat Gambar & Pesan** pada **`DSN-JPR-001` (Kursi Makan Jati Ukir Kontemporer)** yang PO-nya sudah dikonfirmasi (`PO-2027-001`). Tunjukkan lencana hijau **File gambar kerja CAD sudah terbuka** dan tombol **Unduh File CAD (`dsn-jpr-001-v1.step`)** yang mengunduh berkas ISO-10303-21 STEP asli dan mencatat unduhan ke log audit.
7. **Revisi Spesifikasi Formal:** Buka menu **Pesanan**, klik **Kelola** pada pesanan aktif, lalu buka tab **Revisi Spek** untuk menunjukkan bahwa perubahan jumlah, jadwal, atau teknis tercatat formal dengan versi (tidak lagi lewat pesan WhatsApp informal).
8. Klik **Keluar**.

**Poin Bicara:** Peran Pembeli dan Eksportir digabung menjadi satu peran terpadu (`STK-06`) dengan alur dua lapis (NDA untuk pratinjau ber-watermark, konfirmasi PO bengkel untuk membuka CAD) serta revisi spesifikasi berversi.

![Gerbang Persetujuan NDA Digital Pembeli dan Eksportir](./docs/demo-screenshots/19-eksportir-nda-gate.png)

![Pratinjau 3D Ber-Watermark Kunci CAD Pra-PO dan Form RFQ](./docs/demo-screenshots/20-eksportir-watermark-rfq.png)

![File CAD Terbuka Setelah Pesanan Dikonfirmasi Bengkel](./docs/demo-screenshots/21-eksportir-cad-unlocked.png)

![Halaman Pesanan Pembeli dan Eksportir Tab Revisi Spesifikasi](./docs/demo-screenshots/22-pembeli-pesanan-revisi.png)

---

### Bagian 6: Role Pengurus Koperasi (`koperasi@kriyaekspor.id`) & Ekspor Laporan Dinas

**Aktor:** Hendra Wijaya (Pengurus Koperasi KriyaEkspor Nusantara, Jepara)

1. Di `/login`, klik kartu **Koperasi**.
2. **Beranda Ekosistem (MOV-1 s.d. MOV-6) & Laporan Dinas Perindustrian:** Tunjukkan ringkasan capaian nyata seluruh 6 indikator MOV lintas 3 klaster (Jepara, Yogyakarta, Bali), serta tombol **Ekspor CSV** dan **Ekspor JSON** di pojok kanan atas untuk mengekspor laporan evaluasi resmi bagi Dinas Perindustrian (`/api/reports/export`) serta dokumentasi API terbuka (`/api/openapi.json` & `/api/health`).
3. **Konsolidasi Pengiriman Kontainer (`/dashboard/pengiriman`):**
   - Klik menu **Pengiriman**.
   - Tunjukkan jadwal kontainer bersama (misalnya **`CONT-JPR-2027-01`**, ukuran 40ft HC, pelabuhan muat Tanjung Emas Semarang, dan kapasitas terpakai) yang menggabungkan pesanan beberapa bengkel kecil ke satu kontainer ekspor.
   - Klik **Jadwal Kontainer Baru** bila ingin mendemonstrasikan pembuatan jadwal konsolidasi baru.
4. **Bagi Kerja Lintas Bengkel & Pencabutan NDA:**
   - Di menu **Pesanan**, tab **Bagi Kerja** memungkinkan koperasi memecah satu PO besar menjadi suborder ke beberapa bengkel.
   - Di menu **Katalog & NDA**, koperasi dapat melihat daftar pembeli penandatangan NDA pada setiap desain dan menekan **Cabut Akses NDA** (Komite Etik) bila terjadi pelanggaran.
5. **Resolusi Konflik Data Offline (`/dashboard/sinkronisasi`):**
   - Klik menu **Data Tanpa Sinyal**.
   - Tunjukkan kartu **Perlu Dicocokkan** dengan tampilan perbandingan berdampingan (**Catatan dari HP Perajin** di kiri vs **Data Server Saat Ini** di kanan) lengkap dengan tombol **Pakai Catatan HP** atau **Pertahankan Data Server**.
6. **Ringkasan Margin Anonim & Audit Keamanan (`/dashboard/margin`):**
   - Klik menu **Ringkasan Margin**.
   - Tegaskan kepada audiens: Koperasi hanya melihat **rata-rata persentase untung anonim** (dilindungi aturan k-anonimitas minimal 2 responden per klaster) dan **tidak pernah melihat rincian biaya HPP mentah bengkel**.
   - Tunjukkan lencana hijau **Rantai Audit SHA-256 Utuh** yang memverifikasi bahwa tabel `audit_logs` belum pernah dimanipulasi.
7. Klik **Keluar**.

**Poin Bicara:** Koperasi bertindak sebagai konsolidator logistik, penjaga etika NDA, sekaligus penyedia laporan ekspor CSV/JSON untuk Dinas Perindustrian, namun secara teknis tetap dibatasi agar tidak bisa melihat rahasia struktur biaya HPP milik masing-masing bengkel.

![Beranda Ekosistem Koperasi dengan Indikator MOV dan Ekspor Laporan](./docs/demo-screenshots/23-koperasi-beranda-mov.png)

![Halaman Konsolidasi Pengiriman Kontainer Koperasi](./docs/demo-screenshots/24-koperasi-pengiriman.png)

![Resolusi Konflik Data Offline Perbandingan Berdampingan](./docs/demo-screenshots/25-koperasi-sync-conflict.png)

![Ringkasan Margin Anonim dan Rantai Audit SHA-256 Koperasi](./docs/demo-screenshots/26-koperasi-margin-audit.png)

---

### Bagian 7: Tampilan Mobile PWA Responsif (390 x 844)

Buka DevTools browser (mode perangkat seluler `390x844`) saat masuk sebagai **Perajin** untuk menunjukkan:
- Navigasi bawah (**Bottom Navigation Bar**: Beranda, Kayu, Pesanan, Modal, Menu) yang mudah dijangkau ibu jari.
- Nol gulir menyamping (*zero horizontal overflow*), ukuran tombol minimal 44px, serta pil status koneksi online/offline yang selalu terlihat di bagian atas.

![Tampilan Mobile PWA Responsif Beranda Perajin](./docs/demo-screenshots/28-mobile-perajin-beranda.png)

---

## 4. Naskah Demo Cepat 5 Menit (Express Script)

Jika waktu presentasi terbatas 5 menit, cukup jalankan 5 langkah kunci ini:

1. **Menit 0:00 - 0:45 (Desainer):** Login **Desainer**, buka `DSN-JPR-001`, putar **Pratinjau 3D**, pindah ke **Gambar Kerja 2D**, lalu buka **Ubah Desain & File 2D/3D** untuk menunjukkan kemampuan revisi file 2D dan `.obj`/`.step`.
2. **Menit 0:45 - 1:45 (Pembeli / Eksportir):** Login **Pembeli / Eksportir**, buka `DSN-JPR-002`, setujui **NDA**, tunjukkan **Watermark Identitas** + **CAD Terkunci**, lalu buka `DSN-JPR-001` untuk menunjukkan **Unduh File CAD (.step)** yang sudah terbuka pasca-PO.
3. **Menit 1:45 - 3:00 (Perajin Pak Suryo):** Login **Perajin**, tunjukkan Beranda KISS (bebas jargon), cek **Modal & Untung Privat** (termasuk log audit akses **Ditolak**), dan aktifkan sebentar **Mode Uji Tanpa Sinyal**.
4. **Menit 3:00 - 4:00 (Verifikator LVLK + QR Publik):** Login **Verifikator (LVLK)**, sahkan batch `BTH-YOG-2027-003` menjadi **Terverifikasi**, logout, lalu buka halaman publik `/verify/BTH-YOG-2027-003?sig=...` untuk membuktikan tanda tangan QR **SAH** tanpa login.
5. **Menit 4:00 - 5:00 (Koperasi & Laporan Dinas):** Login **Koperasi**, tunjukkan **Beranda MOV** plus tombol **Ekspor CSV/JSON** (laporan evaluasi Dinas Perindustrian), **Pengiriman Kontainer**, **Resolusi Konflik Offline (side-by-side)**, dan **Ringkasan Margin Anonim + Rantai Audit SHA-256 Utuh** (tanpa angka HPP mentah).

---

## 5. Contekan Tanya Jawab (Q&A Teknis & Keamanan)

| Pertanyaan yang Sering Muncul | Jawaban Singkat & Bukti di Aplikasi |
| :--- | :--- |
| **Apakah Koperasi atau Eksportir bisa melihat HPP / modal perajin?** | **Tidak bisa.** `GET /api/hpp` menolak semua peran selain pemilik bengkel dengan HTTP `403`, mencatat percobaan ke `audit_logs`, dan halaman `Ringkasan Margin` hanya menampilkan agregat survei sukarela anonim dengan syarat **k-anonimitas >= 2 responden** per klaster. |
| **Bagaimana jika pembeli memotret layar desain dengan HP (*analog hole*)?** | Sistem secara jujur menampilkan penafian *analog hole* di setiap pratinjau. Watermark dinamis berisi email, kode unik, dan timestamp berfungsi sebagai jejak pelacakan, file CAD `.step` dikunci hingga bengkel mengonfirmasi PO, dan Koperasi memiliki tombol **Cabut Akses NDA** (Komite Etik). |
| **Apakah aplikasi benar-benar bisa jalan saat sinyal bengkel mati?** | **Ya.** Service Worker v3 meng-cache shell halaman, data baca disimpan di cache lokal terisolasi per akun, dan input baru (jadwal kayu, batch, QC, HPP) masuk antrean IndexedDB lokal lalu tersinkron otomatis ke `/api/sync` saat sinyal kembali. Jika ada bentrok versi, Koperasi menyelesaikan konflik melalui tampilan *side-by-side diff*. |
| **Bagaimana mencegah dua orang menimpa pesanan bersamaan?** | Setiap pesanan memakai *optimistic concurrency control* (`expected_version`) dalam transaksi atomik SQLite (`BEGIN IMMEDIATE`). Jika versi sudah berubah di server, API mengembalikan HTTP `409 Conflict` dan layar menampilkan peringatan muat ulang data terbaru. |
| **Apakah aplikasi ini menerbitkan sertifikat SVLK?** | **Tidak.** Sesuai batasan kewenangan hukum, hanya lembaga resmi (LVLK) yang memverifikasi legalitas; aplikasi mencatat rantai pasok administratif, memberi tanda tangan HMAC pada QR batch, dan menampilkan penafian hukum di modal QR maupun halaman `/verify/[code]`. |
| **Bagaimana kualitas performa, keamanan paket, dan pengujiannya?** | Terverifikasi: `bun audit` **0 kerentanan**, **25/25 unit & security test** lulus, **17/17 Playwright E2E test** lulus lintas 6 peran tanpa galat konsol/jaringan, dan skor **Lighthouse 100/100/100/100** untuk Mobile & Desktop. |

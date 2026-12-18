# Paket File Contoh Demo KriyaEkspor Indonesia

Folder ini berisi seluruh berkas contoh siap pakai untuk mendemonstrasikan semua fitur unggah dan impor di aplikasi **KriyaEkspor Indonesia** tanpa perlu membuat file sendiri saat presentasi.

| No | Nama File | Peran (Role) | Halaman & Tombol | Kegunaan Saat Demo |
| :--- | :--- | :--- | :--- | :--- |
| **01** | `01-pemasok-daftar-bahan-koma.csv` | Pemasok / Perajin / Koperasi | `/dashboard/batch` -> **Impor CSV** | Impor massal 3 baris bahan baku (format standar koma). Semua baris valid dan langsung masuk tabel. |
| **02** | `02-pemasok-daftar-bahan-excel-titik-koma.csv` | Pemasok / Perajin / Koperasi | `/dashboard/batch` -> **Impor CSV** | Bukti kompatibilitas Excel Indonesia (memakai UTF-8 BOM dan pemisah titik koma `;`). |
| **03** | `03-pemasok-contoh-baris-error.csv` | Pemasok / Perajin / Koperasi | `/dashboard/batch` -> **Impor CSV** | Demo validasi parsial: 2 baris valid berhasil diimpor, 1 baris volume negatif (`-4.5`) ditolak dengan laporan nomor baris. |
| **04** | `04-nota-pembelian-kayu-svlk.png` | Pemasok / Perajin | `/dashboard/batch` -> **Catat Bahan** atau **Foto Nota** | Contoh foto nota pembelian kayu rakyat SVLK (PNG ringan <= 300 KB). |
| **05** | `05-dokumen-vlegal-svlk.pdf` | Pemasok / Perajin | `/dashboard/batch` -> **Catat Bahan** atau **Foto Nota** | Contoh unggah lampiran dokumen legalitas dalam format PDF (`%PDF-1.4`). |
| **06** | `06-desain-2d-kursi-ukir-jepara.svg` | Desainer / Perajin | `/dashboard/katalog` -> **Unggah Desain** atau **Ubah Desain & File 2D/3D** (Ganti File 2D) | Blueprint teknis 2D vektor (SVG) revisi kursi lengan Jepara (`Spec v2`, `MC <= 12%`). |
| **07** | `07-desain-2d-foto-meja-konsol.png` | Desainer / Perajin | `/dashboard/katalog` -> **Unggah Desain** atau **Ubah Desain & File 2D/3D** (Ganti File 2D) | Contoh foto/render 2D raster meja konsol jati (PNG <= 300 KB). |
| **08** | `08-model-3d-kursi-kustom.obj` | Desainer / Perajin | `/dashboard/katalog` -> **Ubah Desain & File 2D/3D** (Ganti File 3D / CAD) | Mesh 3D Wavefront `.obj` kursi lengan jati kustom. Setelah diunggah, **Pratinjau 3D** langsung menampilkan **Model 3D Kustom (.obj)** ini dan bisa diputar 360 derajat. |
| **09** | `09-model-3d-meja-konsol-kustom.obj` | Desainer / Perajin | `/dashboard/katalog` -> **Ubah Desain & File 2D/3D** (Ganti File 3D / CAD) | Mesh 3D Wavefront `.obj` meja konsol jati dengan 2 laci dan rak bawah. |
| **10** | `10-cad-produksi-kursi-jati-v2.step` | Desainer / Perajin | `/dashboard/katalog` -> **Unggah Desain** atau **Ubah Desain & File 2D/3D** (Ganti File 3D / CAD) | Berkas CAD industri ISO-10303-21 (`.step`) yang dikunci pra-PO dan otomatis terbuka untuk diunduh Eksportir setelah PO dikonfirmasi bengkel. |
| **11** | `11-foto-qc-kadar-air-lolos.png` | Perajin | `/dashboard/pesanan` -> **Kelola** -> Tab **Cek Mutu** | Bukti foto alat ukur kadar air `11.2%` untuk demo hasil Cek Mutu **Lolos (PASS)**. |
| **12** | `12-foto-qc-perlu-perbaikan.png` | Perajin | `/dashboard/pesanan` -> **Kelola** -> Tab **Cek Mutu** | Bukti foto alat ukur kadar air `18.5%` untuk demo hasil Cek Mutu **Perlu Perbaikan (FAIL)** yang otomatis memicu alur perbaikan mutu. |

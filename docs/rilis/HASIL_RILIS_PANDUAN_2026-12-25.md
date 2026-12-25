# Hasil rilis situs panduan: gambar contoh mengikuti tampilan C101, 25 Desember 2026

Lanjutan `HASIL_RILIS_C98_C101_2026-12-24.md`. Semua waktu dalam UTC (WIB = UTC+7). Rilis berlangsung 25 Desember sekitar 10:32–10:37 WIB (03:32–03:37 UTC).

Rilis ini hanya memperbarui **situs panduan** (`simsa-atrbpn`, `https://simsa-atrbpn.vercel.app`) dari `main` `80a7cb01`, yaitu PR #330. PR itu mengganti 44 berkas gambar di `docs-site/static/img/panduan/`; tidak ada teks panduan, kode, atau konfigurasi yang berubah. Backend (C98), frontend (C101), basis data (62 migrasi, terakhir `0061_dosir_rangkaian_arsip`), variabel environment, dan keadaan modul tidak berubah.

Rilis ini menutup batasan "gambar contoh di panduan masih memakai nama lama" yang dicatat pada laporan C98/C101.

## Yang berubah

| Bagian | Perubahan | Catatan |
|---|---|---|
| Gambar contoh | 44 dari 52 PNG diambil ulang dengan nama berkas yang sama | Halaman panduan tidak diubah dan tautan gambarnya tetap. Ukuran folder gambar turun dari 5,62 MB menjadi 4,96 MB |
| Sumber gambar | Instance lokal yang menjalankan kode `main` `63e0eed9`; kode aplikasinya sama dengan backend C98 dan frontend C101 | Seluruh isi gambar adalah data contoh rekaan. Tidak ada data produksi yang dipakai |
| Tampilan menu pada gambar | Gambar mengikuti tampilan awal Admin Unit Kerja, yaitu Mode ringkas | Hanya `sidebar.png` yang menampilkan semua menu |
| `dosir-detail.png` | Diambil pada lebar 1.720 px (gambar 2.580 px) supaya kelima tab Map Perkara (Dosir) terlihat | Pada lebar 1.366 px deretan tab itu tidak muat dan harus digeser |
| Tidak diganti | 8 gambar. Enam layarnya tidak berubah: `login`, `impor-google-sheets`, `arsip-tambah`, `manajemen-pengguna-tambah`, `peminjaman-catat`, dan `impor-csv`. Dua adalah potongan khusus dari rilis 6 Desember: `impor-srikandi-pratinjau` dan `isian-dari-pdf-scan-tip` | Keenam layar itu dibandingkan dengan gambar lamanya sebelum diputuskan tidak diganti |

## Langkah

| Langkah | Hasil | Waktu (UTC) |
|---|---|---|
| Pemeriksaan lokal sebelum PR | Situs panduan dibangun lokal dengan Node 24 (`docusaurus build` sukses). Penjelajahan hasil build dengan peramban: 41 halaman, 80 gambar pada 29 halaman termuat, 0 masalah | sekitar 00:14 |
| Merge #330 | Dibuka 03:01, disetujui 03:04, lalu digabung lewat auto-merge sebagai `80a7cb01`; 14/14 check PR lulus | 03:16 |
| CI `main` | Run `51715633732` lulus 9/9 job pada `80a7cb01`, termasuk Documentation Build | 03:16–03:29 |
| Sumber rilis | `release-source.mjs prepare` + `verify` pada `80a7cb01`: 2.097 berkas, manifest `55f0b5b9747df3b3c3559c63d1daa962b2e5e0fc416b6bdf2ca57bb1e33357b1`, 62 migrasi | 03:32 |
| Target rollback | Deployment situs panduan `dpl_CUannvc6YJ1jBJ2B5Y5YCLgNWtdE` (dari `f583afd7`) dipastikan sedang melayani alias produksi, lalu dicatat di `rollback.md` sebelum build | 03:32 |
| Keadaan sebelum promosi | Hash setiap gambar yang tayang di produksi dibandingkan dengan sumber rilis: 8 sama dan 44 berbeda, sesuai jumlah gambar yang diganti | 03:33 |
| Kandidat situs panduan | `dpl_EEcpkKxkdN2i4ztpBEMYJmi8TG74` Ready (Server 17,19 s, Client 26,70 s, `Generated static files in "build"`). Build 1 menit | 03:33–03:35 |
| Promosi situs panduan | Sukses dalam 3 detik, alias `https://simsa-atrbpn.vercel.app` menunjuk kandidat | 03:35 |
| Verifikasi produksi | Ke-52 gambar di `/img/panduan/` yang tayang sama persis (SHA-256) dengan berkas di sumber rilis. Halaman `/`, `/mulai-cepat`, `/manajemen-surat/surat-masuk`, `/manajemen-surat/rangkaian-surat`, `/tutorial-dasar/navigasi-sidebar`, dan `/pemecahan-masalah` menjawab 200 dengan header `Content-Security-Policy`. Penjelajahan dengan peramban: 41 halaman, 80 gambar pada 29 halaman termuat, 0 masalah. Tautan ke gambar ukuran penuh menjawab 200. Halaman Surat Masuk tidak melebar pada lebar 390 px | 03:35–03:37 |

Yang tidak diperiksa:

- Isi kandidat sebelum promosi. Alamat kandidat dilindungi dan menjawab 302, sehingga kandidat dinilai dari status Ready dan log build. Isinya diperiksa pada alias produksi segera setelah promosi.
- Tampilan ponsel selain halaman Surat Masuk.
- Backend dan frontend. Keduanya tidak disentuh rilis ini.

## Yang masih diketahui

- Rilis ini hanya mengganti gambar yang sudah ada. Tampilan baru dari PR #328 yang belum punya gambar sendiri antara lain dialog **Arsipkan Berkas**, tab **Berkas Alur Surat** pada Lacak Surat, serta isi tab **Alur Surat** dan **Berkas Arsip** pada Map Perkara (Dosir). `surat-masuk-arsipkan.png` menampilkan dialog **Arsipkan Surat** untuk surat tunggal.
- Langkah pembuka pada halaman Surat Masuk dan Surat Keluar masih berbunyi "klik menu **Surat**, sub-menu akan terbuka". Pada Mode ringkas, yang kini terlihat di gambar, **Surat Masuk**, **Surat Keluar**, dan **Lacak Surat** tampil langsung di sidebar tanpa menu induk.
- `lacak-surat.png` memperlihatkan tombol **Buka rangkaian** dan status **Diberkaskan**. Itu teks aplikasi C101 yang belum ikut berganti nama, bukan gambar lama. Judul halaman panduannya juga masih "Rangkaian Surat".
- Pemeriksaan dengan sesi masuk untuk rilis C98/C101 dan rilis-rilis sebelumnya belum dilakukan; daftarnya ada di laporan masing-masing.

## Deployment

| Komponen | Deployment aktif | Sumber | Rollback |
|---|---|---|---|
| Situs panduan | `dpl_EEcpkKxkdN2i4ztpBEMYJmi8TG74` | `main` `80a7cb01` | `dpl_CUannvc6YJ1jBJ2B5Y5YCLgNWtdE` (dari `f583afd7`, gambar lama) |
| Backend | `dpl_3qWWMP2jC6jxoAgFL1vp5zKYSV2i` (C98, *tetap*) | `main` `f583afd7`, modul isi dari PDF menyala | C97 `dpl_3JkbUm7312RRpZ3XPrEg1vNGRmEe` |
| Frontend | `dpl_D3FsyET1AJMoHehfxuAEormtxERi` (C101, *tetap*) | `main` `f583afd7` | C100 `dpl_7wE8RTzMo4i36a7fq7Zp6rg4BavA` |

Bila situs panduan perlu dikembalikan, promosikan ulang `dpl_CUannvc6YJ1jBJ2B5Y5YCLgNWtdE` pada proyek `simsa-atrbpn`; gambar lama akan tayang kembali. Tidak ada perubahan backend, frontend, maupun basis data pada rilis ini. Antara `f583afd7` dan `80a7cb01`, `main` hanya bertambah laporan rilis (PR #329) dan gambar panduan (PR #330), sehingga kode backend dan frontend di `main` sama dengan yang berjalan di produksi.

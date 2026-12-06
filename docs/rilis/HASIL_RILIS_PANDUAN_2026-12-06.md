# Hasil rilis situs panduan: Panduan ramah awam, pencarian lokal & contoh gambar C97, 6 Desember 2026

Lanjutan `HASIL_RILIS_C95_C97_2026-12-06.md`. Semua waktu dalam UTC (WIB = UTC+7). Rilis situs panduan dilakukan dalam dua tahap beruntun pada 6 Desember 2026 sekitar 16:30–18:15 WIB (09:30–11:15 UTC): pembaruan struktur & pencarian lokal (PR #289, `b46a349f`), lalu pembaruan 8 tangkapan layar contoh C97 dan perapian halaman (PR #291, `6e1d4fbe`).

Rilis ini hanya memperbarui **situs panduan** (`simsa-atrbpn`, `https://simsa-atrbpn.vercel.app`). Backend (C95), frontend (C97), basis data (60 migrasi, terakhir `0059_optimasi_indeks_performa`), variabel environment, dan keadaan modul tidak berubah.

## Yang berubah

| Bagian | Perubahan | Catatan |
|---|---|---|
| Pencarian lokal | Plugin indeks lokal tanpa dependensi eksternal (`docs-site/plugins/local-search/`) + komponen `SearchBar` (`Ctrl+K` / `/`) dengan sinonim istilah awam Bahasa Indonesia dan saran topik awal | 0 dependensi npm baru; audit `docs-site` lulus 0 advisori; 100% patuh CSP `vercel.json`; indeks dimuat malas (`simsa-search-index`) |
| Pintu masuk & struktur | Penambahan halaman **[Mulai Cepat 5 Menit](/mulai-cepat)** (4 menu harian TU, alur 1 pandangan, tabel Beda Menu Arsip, status modul aktif vs nonaktif), penataan ulang beranda (`index.md`) dengan badge status (`Harian`, `Super Admin`, `Opsional / Nonaktif`), serta navbar cepat | Halaman FAQ (`pemecahan-masalah.md`) dan Kamus Istilah (`glosarium.md`) dipisah agar langsung terlihat di sidebar; halaman `perubahan-desember-2026` dihapus dari situs panduan publik agar tampilan tetap ringkas bagi pengguna awam |
| Sinkronisasi fitur C95/C97 | Pembaruan panduan Beranda, Sidebar, Surat Masuk, Surat Keluar, Arsip Aktif, Mulai Inventaris, dan Panduan Pengguna Lengkap untuk kartu **Mulai Cepat**, tombol **Disposisi Masuk** & **Lacak Surat**, **Mode ringkas (4 menu)**, **Simpan & Arsipkan**, **Simpan & Ajukan Persetujuan**, pemetaan otomatis kolom ekspor **SRIKANDI**, **Unduh Template CSV**, dan tips scanner **Searchable PDF / OCR** | Uji kontrak tautan in-app (`UserGuide.test.jsx`) lulus 12/12; `onBrokenLinks: 'throw'` lulus 0 tautan rusak |
| Contoh gambar terbaru C97 | Pembaruan 5 gambar lama (`dashboard.png`, `sidebar.png`, `surat-masuk-tambah.png`, `surat-keluar-tambah.png`, `impor-csv.png`) dan penambahan 3 gambar baru (`sidebar-mode-ringkas.png`, `isian-dari-pdf-scan-tip.png`, `impor-srikandi-pratinjau.png`) dengan data contoh rekaan | Disisipkan pada Mulai Cepat 5 Menit, Navigasi Sidebar, Mengenal Dashboard, Surat Masuk, Surat Keluar, Mulai Inventaris Internal, dan FAQ & Pemecahan Masalah |
| Bahasa & kejelasan | Penyeragaman sapaan menjadi **Anda** (0 sisa `kamu`), penyederhanaan istilah *RBAC* pada `wajib-baca.md`, pemisahan bagian teknis operator pada `integrasi-srikandi.md`, dan pembersihan label versi lama | — |

## Langkah

| Langkah | Hasil | Waktu (UTC) |
|---|---|---|
| Tahap 1 — PR #289 & promosi awal | Digabung (`b46a349f`), CI `main` run `47633442366` lulus 9/9, kandidat `dpl_2mdXQagzdzdkGZoK3984FVYkeWvj` dipromosikan dan lulus cek HTTP 200 | 09:30–09:46 |
| Tahap 2 — Merge #291 | Disetujui dan digabung (`6e1d4fbe`); seluruh 14/14 check PR lulus (run `47637850019`) | 10:58 |
| CI `main` final | Run `47641302295` lulus 9/9 job pada `6e1d4fbe` (termasuk Documentation Build, Frontend Tests, Backend Tests PG 16/17/18, Security Audit, dan ClamAV Smoke) | 10:58–11:14 |
| Sumber rilis final | `release-source.mjs prepare` + `verify` pada `6e1d4fbe`: 2.055 berkas, manifest `86976daf16054053b059966d6e9b240c7ed9be025d9ecc140ade418d99618524`, 60 migrasi | 10:59 |
| Target rollback | Deployment situs panduan sebelumnya (`dpl_2mdXQagzdzdkGZoK3984FVYkeWvj`, dari `b46a349f`) dicatat di `rollback.md` sebelum build | 10:59 |
| Kandidat situs panduan final | `dpl_5jvfeLjtfVEAzLZ9fyvUo9ZQyrkG` Ready (Server 11,94s, Client 17,00s, `Generated static files in "build"`) | 11:00–11:01 |
| Promosi situs panduan final | Sukses dalam 3 detik, alias `https://simsa-atrbpn.vercel.app` menunjuk kandidat `dpl_5jvfeLjtfVEAzLZ9fyvUo9ZQyrkG` | 11:14 |
| Verifikasi produksi final | Halaman `/`, `/mulai-cepat`, `/pemecahan-masalah` menjawab HTTP 200 dengan header `Content-Security-Policy`; seluruh 8 gambar terbaru (`dashboard.png`, `sidebar.png`, `sidebar-mode-ringkas.png`, `surat-masuk-tambah.png`, `surat-keluar-tambah.png`, `isian-dari-pdf-scan-tip.png`, `impor-csv.png`, `impor-srikandi-pratinjau.png`) dan seluruh tag `<img>` ter-render menjawab HTTP 200 (`image/png`); `/perubahan-desember-2026` menjawab HTTP 404 | 11:14–11:15 |

## Deployment

| Komponen | Deployment aktif | Sumber | Rollback |
|---|---|---|---|
| Situs panduan | `dpl_5jvfeLjtfVEAzLZ9fyvUo9ZQyrkG` | `main` `6e1d4fbe` | `dpl_2mdXQagzdzdkGZoK3984FVYkeWvj` *(atau `dpl_7WyoZMHYbcctHexoNuBqXxfHA3XJ` sebelum PR #289)* |
| Backend | `dpl_5H5QRvF4hAFe8wsoW3Kzaxk8qjsF` (C95, *tetap*) | `main` `3d1ab36e`, modul isi dari PDF menyala | C94 `dpl_Ex3uQZMs8QZVJjkNZXns8EwZBUtu` |
| Frontend | `dpl_CQwwkXasfeat2C6dsMiAtA7DY921` (C97, *tetap*) | `main` `3d1ab36e` | C96 `dpl_GqbuwAeWQ4o8PquqcMsGgcgMqTbL` |

Bila situs panduan perlu dikembalikan, promosikan ulang `dpl_2mdXQagzdzdkGZoK3984FVYkeWvj` (atau `dpl_7WyoZMHYbcctHexoNuBqXxfHA3XJ`) pada proyek `simsa-atrbpn`. Tidak ada perubahan backend, frontend, maupun basis data pada rilis ini.

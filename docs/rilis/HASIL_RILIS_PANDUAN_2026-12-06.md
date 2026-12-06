# Hasil rilis situs panduan: Panduan ramah awam, pencarian lokal & sinkronisasi C95/C97, 6 Desember 2026

Lanjutan `HASIL_RILIS_C95_C97_2026-12-06.md`. Semua waktu dalam UTC (WIB = UTC+7). Rilis berlangsung 6 Desember sekitar 16:30–16:46 WIB (09:30–09:46 UTC).

Rilis ini hanya memperbarui **situs panduan** (`simsa-atrbpn`, `https://simsa-atrbpn.vercel.app`) dari `main` `b46a349f` (PR #289). Backend (C95), frontend (C97), basis data (60 migrasi, terakhir `0059_optimasi_indeks_performa`), variabel environment, dan keadaan modul tidak berubah.

## Yang berubah

| Bagian | Perubahan | Catatan |
|---|---|---|
| Pencarian lokal | Plugin indeks lokal tanpa dependensi eksternal (`docs-site/plugins/local-search/`) + komponen `SearchBar` (`Ctrl+K` / `/`) dengan sinonim istilah awam Bahasa Indonesia dan saran topik awal | 0 dependensi npm baru; audit `docs-site` lulus 0 advisori; 100% patuh CSP `vercel.json`; indeks dimuat malas (`simsa-search-index`) |
| Pintu masuk & struktur | Penambahan halaman **[Mulai Cepat 5 Menit](/mulai-cepat)** (4 menu harian TU, alur 1 pandangan, tabel Beda Menu Arsip, status modul aktif vs nonaktif), penataan ulang beranda (`index.md`) dengan badge status (`Harian`, `Super Admin`, `Opsional / Nonaktif`), serta navbar cepat | Halaman FAQ (`pemecahan-masalah.md`), Kamus Istilah (`glosarium.md`), dan `perubahan-desember-2026.md` dipisah agar langsung terlihat di sidebar |
| Sinkronisasi fitur C95/C97 | Pembaruan panduan Beranda, Sidebar, Surat Masuk, Surat Keluar, Arsip Aktif, Mulai Inventaris, dan Panduan Pengguna Lengkap untuk kartu **Mulai Cepat**, tombol **Disposisi Masuk** & **Lacak Surat**, **Mode ringkas (4 menu)**, **Simpan & Arsipkan**, **Simpan & Ajukan Persetujuan**, pemetaan otomatis kolom ekspor **SRIKANDI**, **Unduh Template CSV**, dan tips scanner **Searchable PDF / OCR** | Uji kontrak tautan in-app (`UserGuide.test.jsx`) lulus 12/12; `onBrokenLinks: 'throw'` lulus 0 tautan rusak |
| Bahasa & kejelasan | Penyeragaman sapaan menjadi **Anda** (0 sisa `kamu`), penyederhanaan istilah *RBAC* pada `wajib-baca.md`, pemisahan bagian teknis operator pada `integrasi-srikandi.md`, dan pembersihan label versi lama | — |

## Langkah

| Langkah | Hasil | Waktu (UTC) |
|---|---|---|
| Merge #289 | Disetujui dan digabung (`b46a349f`); seluruh 14/14 check PR lulus (run `47631304950`) | 09:30 |
| CI `main` | Run `47633442366` lulus 9/9 job pada `b46a349f` (termasuk Documentation Build, Frontend Tests, Backend Tests PG 16/17/18, Security Audit, dan ClamAV Smoke) | 09:30–09:45 |
| Sumber rilis | `release-source.mjs prepare` + `verify` pada `b46a349f`: 2.053 berkas, manifest `81e67df0819975dd8b42de4cba0a4e8171cb641abc28497efdc02cbec73ad6f0`, 60 migrasi | 09:32 |
| Target rollback | Situs panduan sebelumnya (`dpl_7WyoZMHYbcctHexoNuBqXxfHA3XJ`, dari `8a279b5d`) dicatat di `rollback.md` sebelum build | 09:32 |
| Kandidat situs panduan | `dpl_2mdXQagzdzdkGZoK3984FVYkeWvj` Ready (Server 11,37s, Client 15,99s, `Generated static files in "build"`) | 09:32–09:34 |
| Promosi situs panduan | Sukses dalam 3 detik, alias `https://simsa-atrbpn.vercel.app` menunjuk kandidat | 09:45 |
| Verifikasi halaman produksi | 6/6 rute (`/`, `/mulai-cepat`, `/pemecahan-masalah`, `/glosarium`, `/perubahan-desember-2026`, `/manajemen-surat/surat-masuk`) menjawab HTTP 200 dengan header `Content-Security-Policy` aktif dan seluruh penanda konten baru terverifikasi | 09:45 |

## Deployment

| Komponen | Deployment aktif | Sumber | Rollback |
|---|---|---|---|
| Situs panduan | `dpl_2mdXQagzdzdkGZoK3984FVYkeWvj` | `main` `b46a349f` | `dpl_7WyoZMHYbcctHexoNuBqXxfHA3XJ` |
| Backend | `dpl_5H5QRvF4hAFe8wsoW3Kzaxk8qjsF` (C95, *tetap*) | `main` `3d1ab36e`, modul isi dari PDF menyala | C94 `dpl_Ex3uQZMs8QZVJjkNZXns8EwZBUtu` |
| Frontend | `dpl_CQwwkXasfeat2C6dsMiAtA7DY921` (C97, *tetap*) | `main` `3d1ab36e` | C96 `dpl_GqbuwAeWQ4o8PquqcMsGgcgMqTbL` |

Bila situs panduan perlu dikembalikan, promosikan ulang `dpl_7WyoZMHYbcctHexoNuBqXxfHA3XJ` pada proyek `simsa-atrbpn`. Tidak ada perubahan backend, frontend, maupun basis data pada rilis ini.

# Hasil rilis frontend C99: penanda warna status tindak lanjut surat masuk, 20 Desember 2026

Lanjutan `HASIL_RILIS_C96_C98_2026-12-20.md`. Semua waktu dalam UTC (WIB = UTC+7). Rilis berlangsung 20 Desember sekitar 21:44–22:00 WIB (14:44–15:00 UTC).

Rilis ini membawa frontend dari `main` `47ab88e5`, yaitu PR #309. Backend tetap C96: di antara `f649d690` dan `47ab88e5` tidak ada berkas di `backend/` yang berubah. Tidak ada migrasi database baru (journal tetap 60 entri, terakhir `0059_optimasi_indeks_performa`), tidak ada perubahan variabel environment atau kredensial, dan keadaan modul tidak berubah.

Situs panduan tidak dirilis ulang (tetap pada rilis `6e1d4fbe`). PR #309 mengubah satu kalimat di halaman Surat Masuk pada `docs-site`; kalimat itu, dan gambar contoh yang masih menampilkan lencana kuning, baru berubah di situs pada rilis panduan berikutnya.

## Isi rilis

Surat masuk yang belum ditindaklanjuti kini bertanda merah, yang sudah ditindaklanjuti bertanda hijau. Sebelumnya surat yang belum diproses bertanda kuning atau oranye.

| Bagian | Sebelum | Sesudah |
|---|---|---|
| Daftar Surat Masuk, lencana status | **Belum Diproses** kuning, **Sudah Dibalas** hijau | **Belum Diproses** merah, **Sudah Dibalas** tetap hijau |
| Daftar Surat Masuk, baris | Tanpa penanda di baris | Garis 4 px di tepi kiri baris, berwarna sama dengan lencananya. Pada layar di bawah 640 px (baris menjadi kartu) garisnya berada di tepi kiri kartu |
| Kartu ringkasan **Perlu Tindakan** | Oranye | Merah |
| Detail surat masuk, kartu **Status** | **Belum Dibalas** oranye | **Belum Dibalas** merah |
| Laporan | Lencana **Belum Diproses** kuning; angka "belum diproses" pada ringkasan berwarna kuning tua | Keduanya merah |
| Panduan di repositori | Belum menyebut warna | Tiga salinan halaman Surat Masuk menyebut warna dan garis tepi |

Yang tidak berubah:

- Teks status. Warna tidak pernah menjadi satu-satunya penanda, sehingga status tetap terbaca tanpa membedakan warna.
- Penentu status. Surat menjadi hijau bila balasannya disetujui, disposisinya diselesaikan, atau surat ditandai selesai. Surat yang sudah didisposisikan tetapi belum selesai tetap merah.
- Ekspor Excel dan PDF, daftar Surat Keluar, dan halaman Disposisi.

## Langkah

| Langkah | Hasil | Waktu (UTC) |
|---|---|---|
| Merge #309 | Disetujui (14:38:32) dan digabung lewat auto-merge sebagai `47ab88e5` setelah pemeriksaan wajib lulus | 14:43:31 |
| CI `main` | Run `50639110590` lulus 9/9 job pada `47ab88e5` (termasuk PostgreSQL 16/17/18, Security Audit, ClamAV Smoke, dan Documentation Build). Selesai sebelum promosi | 14:43–14:58 |
| Sumber rilis | `release-source.mjs prepare` + `verify` pada `47ab88e5`: 2.057 berkas, manifest `b09312a4e44ef671f22eac7a2f9666dacb857e80d87d4e3e524ac26dbe40fb33`, 60 migrasi | ±14:45 |
| Target rollback | Frontend C98 (`dpl_2SheA7JuLXhWEyc8ik5fBDHh3Uu2`) dipastikan sedang melayani alias produksi, lalu dicatat di `rollback.md` sebelum build. Backend C96 tidak dirilis ulang | ±14:45 |
| Kandidat frontend C99 | `dpl_EpKD98wsiAbLdyAdZxUaYbDQkky3` Ready. Verifikasi sumber lulus: lint dan 355 berkas uji (2.446 uji lulus). Precache 26 entri (1069,60 KiB); bundel `index-QsNT43zf.js` | 14:47:30–14:58:50 |
| Promosi frontend C99 | Sukses dalam 3 detik, alias produksi menunjuk kandidat | 14:59:25–14:59:31 |
| Uji asap | `release-smoke.mjs frontend` 7/7 dan `release-smoke.mjs backend` 7/7; `/ready` 200 `ready` | 14:59:46–14:59:53 |
| Aset produksi | `/assets/index-QsNT43zf.js` dijawab `200` dengan `Cache-Control: public, max-age=31536000, immutable`; lembar gaya `index-DXJaVrlg.css` memuat aturan `data-tindak-lanjut`; `sw.js` merujuk kedua berkas baru | 14:59:53 |
| Operations Monitor | Run manual `50640818744` sukses | 15:00:06–15:00:24 |
| Log produksi | Tidak diperiksa; perintah pengambilan log tidak mengembalikan entri | — |

## Yang perlu diperiksa dengan sesi masuk

Sebelum rilis, tampilan baru hanya diperiksa lewat halaman pratinjau komponen dengan surat contoh fiktif (tema terang, tema gelap, dan lebar 375 px), bukan di aplikasi dengan data nyata. Pemeriksaan awal yang disarankan:

- buka **Surat Masuk**: surat **Belum Diproses** berlencana merah dengan garis merah di tepi kiri, surat **Sudah Dibalas** hijau; angka **Perlu Tindakan** merah;
- buka halaman yang sama di ponsel atau jendela sempit: garis berada di tepi kiri kartu;
- buka satu surat masuk yang belum dibalas: kartu **Status** merah;
- buka **Laporan**: lencana dan angka "belum diproses" merah;
- muat ulang aplikasi sekali untuk memastikan service worker mengambil bundel baru.

Pemeriksaan dengan sesi masuk untuk rilis C96/C98 (login, grafik, impor dan ekspor) juga belum dilakukan; daftarnya ada di `HASIL_RILIS_C96_C98_2026-12-20.md`.

## Deployment

| Komponen | Deployment aktif | Sumber | Rollback |
|---|---|---|---|
| Backend | `dpl_42YMab5cngYqrioDUD5swMuQkScb` (C96) *(tetap)* | `main` `f649d690`, modul isi dari PDF menyala | C95 `dpl_5H5QRvF4hAFe8wsoW3Kzaxk8qjsF` |
| Frontend | `dpl_EpKD98wsiAbLdyAdZxUaYbDQkky3` (C99) | `main` `47ab88e5` | C98 `dpl_2SheA7JuLXhWEyc8ik5fBDHh3Uu2` |
| Situs panduan | `dpl_5jvfeLjtfVEAzLZ9fyvUo9ZQyrkG` *(tetap)* | `main` `6e1d4fbe` | `dpl_2mdXQagzdzdkGZoK3984FVYkeWvj` |

Bila tampilan perlu dikembalikan, cukup rollback frontend ke C98. Backend tidak perlu disentuh, dan tidak ada perubahan skema basis data pada rilis ini.

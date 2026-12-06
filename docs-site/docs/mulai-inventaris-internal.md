---
title: Mulai Inventaris Internal
description: Langkah pertama mencatat dan menemukan arsip fisik pada SIMSA
---

# Mulai inventaris internal

Mulai dari daftar surat dan arsip fisik yang memang menjadi tanggung jawab unit Anda. SIMSA mengelola surat dan arsip secara mandiri, tanpa memerlukan koneksi atau akun SRIKANDI. Metadata dapat disimpan tanpa lampiran hasil pindai; fitur digital digunakan setelah penyimpanan privat dan pemeriksaan berkas siap.

## 1. Buka aplikasi dan masuk

Buka `https://simsa-frontend.vercel.app` di browser.

Masukkan **Email kedinasan** dan **Kata sandi**, lalu klik **Masuk**. Google hanya digunakan bila sudah dikonfigurasi. Gunakan akun pribadi; akun uji tidak dipakai bersama untuk pekerjaan resmi. Setelah masuk pertama kali, ganti kata sandi awal di **Pengaturan › Profil** (menu akun di kanan atas). SIMSA keluar otomatis setelah 30 menit tanpa aktivitas; isian surat yang belum disimpan dapat dipulihkan di tab yang sama setelah masuk kembali.

Super Admin menyiapkan akun melalui **Administrasi → Manajemen Pengguna → Tambah Pengguna**, termasuk kata sandi, peran, unit kerja, dan status aktif. **Admin Unit Kerja** mencatat dan mengelola surat serta arsip pada unit yang ditetapkan; **Super Admin** bekerja lintas unit. Lihat [pengelolaan akun](./administrasi/user-management.md).

## 2. Catat surat atau impor daftar yang sudah ada

Admin membuka **Manajemen Surat → Surat → Surat Masuk** atau **Surat Keluar**. Cari nomor surat terlebih dahulu agar tidak dicatat dua kali. Klik **Surat Baru** pada daftar Surat Masuk, atau **Buat Surat Inisiatif** pada daftar Surat Keluar, isi metadata sesuai sumber, lalu simpan. Link dokumen dan berkas tidak wajib diisi; hasil pindai surat masuk dapat ditambahkan nanti lewat **Edit Surat**, sedangkan untuk surat keluar hanya selama surat masih draf atau ditolak.

[![Dialog Impor Surat Masuk dari CSV/XLSX](/img/panduan/impor-csv.png)](/img/panduan/impor-csv.png)

*Contoh tampilan: dialog Impor CSV/XLSX dengan keterangan pemetaan SRIKANDI dan tombol Unduh Template CSV.*

[![Pratinjau pemetaan otomatis kolom ekspor SRIKANDI](/img/panduan/impor-srikandi-pratinjau.png)](/img/panduan/impor-srikandi-pratinjau.png)

*Contoh tampilan: layar Pratinjau otomatis memetakan judul kolom ekspor SRIKANDI ke data SIMSA.*

[![Dialog Impor Surat Masuk dari Google Sheets](/img/panduan/impor-google-sheets.png)](/img/panduan/impor-google-sheets.png)

*Contoh tampilan: dialog Impor dari Google Sheets meminta tautan lembar kerja.*

Jika sudah memiliki daftar dalam CSV, Excel (`.xlsx`), atau **berkas ekspor register dari SRIKANDI**:

1. Buka daftar surat yang sesuai. Super Admin memilih **satu unit kerja**, bukan Semua Unit Kerja (selama Semua Unit Kerja terpilih, tombol impor nonaktif).
2. Klik **Impor CSV/XLSX**. Jika belum punya contoh format, klik **Unduh Template CSV** di dalam dialog untuk mendapatkan berkas contoh siap isi.
3. Pilih **Berkas CSV atau XLSX**, lalu klik **Pratinjau**. Untuk XLSX dengan beberapa lembar, pilih lembar kerja lalu **Pratinjau** lagi.
4. Periksa pemetaan kolom, contoh baris, dan kotak peringatan bila ada. SIMSA **otomatis mengenali judul kolom ekspor SRIKANDI** (seperti *Nomor Naskah*, *Tanggal Naskah*, *Tanggal Registrasi*, *Jenis Naskah Dinas*, *Sifat Naskah*, *Instansi Pengirim*, *Tujuan Naskah*, *Hal Naskah*, dan *Kode Klasifikasi Arsip*) maupun judul standar Google Sheets. Pratinjau memeriksa setiap baris seperti impor dan menyebut baris yang akan ditolak beserta alasannya.
5. Klik **Impor**. Berkas panjang diimpor per bagian; periksa hasil sebelum mengulang. Baris yang berhasil tetap tersimpan walaupun baris lain gagal, dan baris yang sudah tersimpan dikenali sebagai duplikat saat impor ulang.
6. Periksa **Rincian hasil impor per baris** (filter "Perlu dicek" menampilkan baris yang ganda di sumber, cocok dengan surat yang sudah dihapus, atau ditolak, beserta alasannya) atau simpan dengan **Unduh laporan (CSV)**, lalu perbaiki baris yang ditolak pada sumbernya.

Pada surat masuk, kolom Sifat Surat sekaligus menjadi klasifikasi keamanan. Baris bersifat **Rahasia** atau **Sangat Rahasia** hanya dapat diimpor oleh Super Admin. Bila Admin Unit Kerja, Admin Dirjen, atau Admin Sesditjen mengimpornya, baris itu ditolak dengan keterangan "Klasifikasi keamanan melebihi kewenangan pengguna…" dan baris lain tetap tersimpan. Minta Super Admin mengimpor atau mencatat surat tersebut.

Bila sumber diubah setelah diimpor (misalnya perihal diperbaiki), centang **Sinkronkan surat yang sudah tercatat** sebelum mengimpor ulang. Perihal, tanggal, sifat, tautan dokumen, dan jenis naskah surat keluar (surat masuk: perihal, tanggal, jenis surat) yang berbeda diperbarui dan dicatat di log audit; sel kosong tidak menghapus data, dan surat yang sedang menunggu persetujuan atau sudah disetujui, diarsipkan, atau dihapus tidak diubah.

Kolom wajib surat: nomor surat, tanggal surat, perihal (`Hal` juga dikenali), dan pengirim untuk surat masuk. Maksimal 1.000 baris data dan 4 MiB per berkas. Jangan mengganti tanggal yang belum diketahui dengan tanggal hari ini.

Kolom **No**, **No. Agenda**, atau **Nomor Agenda** pada register disimpan sebagai nomor agenda (surat masuk) atau nomor urut (surat keluar) bila nomor itu belum dipakai di unit dan tahun yang sama. **Impor register lama lebih dahulu, sebelum mencatat surat baru untuk tahun itu.** Bila tidak, baris yang nomornya sudah terpakai mendapat nomor berikutnya, dan keterangannya menyebut, misalnya, *Nomor agenda sumber 12 sudah dipakai; diberi nomor 57.* Surat masuk bernomor dianggap sama bila nomor, tahun, dan pengirimnya sama.

Untuk impor dari Google Sheets, aktifkan berbagi link hanya selama impor, lalu matikan kembali. Register yang memuat surat Terbatas atau lebih tinggi jangan dibagikan lewat link: unduh sebagai Microsoft Excel (.xlsx), lalu gunakan **Impor CSV/XLSX**.

Tanggal selalu dibaca dengan urutan **hari, bulan, tahun**: `03/11/2026`, `3-11-2026`, `3.11.2026`, `03/11/26`, `3 November 2026`, `3 Nov 2026`, atau `03-Nov-26`. Penulisan `2026-11-03` dan sel tanggal Excel juga diterima. Tahun dua angka 00–69 dibaca 2000-an dan 70–99 dibaca 1900-an. Baris yang tanggalnya tidak dapat dibaca **ditolak, tidak ditebak**: tanggal yang jelas ditulis bulan lebih dulu (misalnya `11/25/2026`), tanggal yang tidak ada di kalender (misalnya `31/02/2026`), tahun di luar 1920 sampai 2199, dan angka tanpa pemisah seperti `031126`. Bila ada baris seperti itu, pratinjau menampilkan kotak peringatan *n dari total baris akan ditolak* beserta daftar *Baris data ke-…* dan alasannya. Baris lain tetap dapat diimpor; perbaiki tanggal di sumber data, lalu buat pratinjau lagi agar baris itu ikut tersimpan.

## 3. Buat inventaris arsip fisik

Pilih alur sesuai sumber data:

- **Surat yang sudah tercatat:** buka detail surat yang selesai diproses, lalu **Arsipkan**. Isi Nomor Berkas, uraian, klasifikasi/JRA yang sesuai, item, jumlah, serta **No. Filing Cabinet**, **No. Laci**, dan **No. Folder** sesuai lokasi fisik. Bila daftar lokasi sudah dibuat, pilih juga **Lokasi Simpan** (gedung, ruang, rak, atau boks). Surat keluar harus disetujui admin lain sebelum dapat diarsipkan. Pengarsipan bersifat permanen: surat terkunci, berkas PDF tidak dapat lagi ditambahkan dari halaman surat, dan arsip tidak dapat dihapus, sehingga lengkapi hasil pindai sebelum mengarsipkan dan centang pernyataan di dialog sebelum **Simpan Arsip**.
- **Daftar arsip yang sudah ada:** buka **Siklus Hidup Arsip → Arsip Aktif → Arsip Surat Masuk** atau **Arsip Surat Keluar**, pilih unit kerja, lalu **Impor CSV** (tombol **Unduh Template CSV** tersedia langsung di dalam dialog). Kolom utama: `Nomor Berkas`, `Tanggal`, `Uraian`, `Jenis Arsip`; isi jenis dengan `masuk` atau `keluar`. Tanggal ditulis dengan urutan hari, bulan, tahun seperti pada impor surat. Pemisah kolom boleh koma, titik koma, atau tab, dan CSV biasa dari Excel dapat dibaca; maksimal 1.000 rekod dan 4 MiB per berkas. Klik **Pratinjau**, perbaiki baris yang ditolak pada CSV sumber, centang pernyataan bahwa impor ini permanen, lalu **Impor data valid**. Arsip yang diimpor tidak dapat dihapus dari aplikasi dan impor tidak dapat dibatalkan.

Isi `Jenis Arsip` dengan `lainnya` untuk dokumen yang bukan surat (SK, laporan, notula, berkas kegiatan). Lokasi fisik ikut diimpor dari kolom **No. Filing Cabinet**, **No. Laci**, **No. Folder**, dan **Kode Lokasi Simpan** bila ada. Buat lokasinya lebih dahulu di **Layanan & Fisik → Lokasi Simpan**: kode yang tidak ditemukan di unit itu membuat barisnya ditolak. Kolom lain yang tidak dikenali tidak disimpan; catatan tambahan dapat ditaruh di `Keterangan`.

- **Satu-dua arsip tanpa daftar:** klik **Tambah Arsip** pada daftar arsip, pilih jenisnya, isi nomor berkas, tanggal, uraian, dan lokasi, lalu simpan.

Arsip hasil impor dapat dicari dan diperiksa meskipun klasifikasi/JRA belum terverifikasi. Pengelola kemudian mencocokkan aturan melalui rekonsiliasi pada detail arsip. Status ini tidak memberi izin pemusnahan atau penyerahan; tahapan retensi dan penyusutan tetap mengikuti bukti serta kewenangan yang dipersyaratkan aplikasi.

## 4. Temukan kembali dan cocokkan dengan fisiknya

Di **Arsip Aktif**, cari nomor atau uraian dan gunakan filter tahun/unit. Buka detail untuk memeriksa item, jumlah, catatan, dan tab **Retensi & Lokasi**. Cocokkan lokasi dengan label pada lemari/laci/folder. Pencarian di header (`Ctrl+K`) juga membantu menemukan surat atau arsip dalam cakupan akses Anda.

Admin dapat menggunakan **Layanan & Fisik → Lokasi Simpan** untuk mengelola daftar gedung, ruang, rak, dan boks. Membuat lokasi tidak otomatis memindahkan arsip atau memperbarui lokasi hasil impor; tautkan arsip ke lokasinya lewat pilihan **Lokasi Simpan** saat mengarsipkan atau lewat **Ubah Metadata** pada detail arsip. Setelah ditautkan, halaman Lokasi Simpan menampilkan jumlah arsip di tiap lokasi dan tombol untuk melihat daftarnya.

## 5. Tambahkan berkas digital ketika fasilitasnya siap

Apabila menu unggah tidak tersedia, lanjutkan pencatatan metadata dan inventaris fisik. Lampiran, unggah massal, OCR, serta proses berbukti file memerlukan penyimpanan privat dan pemeriksaan file yang dikonfigurasi operator; unggah massal dan OCR juga hanya tersedia bila modul Unggah Massal & OCR diaktifkan operator. Jangan membuat berkas kosong atau tautan publik untuk melewati kebutuhan bukti. Berkas yang dikarantina belum dapat dipakai sampai pemeriksaannya lulus.

## Instrumen kearsipan dan SRIKANDI

Gunakan tata naskah dinas, klasifikasi arsip, JRA, serta klasifikasi keamanan dan akses ATR/BPN yang sudah berlaku. Pengaturan dan pemetaan di SIMSA perlu sesuai instrumen tersebut; memasang aplikasi tidak dengan sendirinya memerlukan penerbitan ulang seluruh instrumen.

Kewajiban instansi menerapkan SRIKANDI tetap berlaku dalam lingkup [Peraturan ANRI Nomor 4 Tahun 2021, Pasal 2–3](https://jdih.anri.go.id/storage/rules/January2024/GfOD5OlHAJWvwmMcHY4O.pdf). Hal itu dibedakan dari aktivasi konektor API di SIMSA. SIMSA membantu inventaris internal dan tidak dinyatakan menggantikan SRIKANDI. Integrasi atau migrasi mengikuti mekanisme resmi instansi; status konektor nonaktif bukan pembebasan kewajiban instansi.

Untuk ringkasan 4 menu harian tata usaha, baca [Mulai Cepat 5 Menit](./mulai-cepat.md). Untuk langkah lanjutan, buka menu **Panduan** di aplikasi atau [Panduan Pengguna Lengkap](./panduan-pengguna.md).

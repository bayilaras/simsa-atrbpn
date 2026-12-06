---
slug: /pemecahan-masalah
title: ❓ FAQ & Pemecahan Masalah
description: Jawaban cepat untuk kendala login, PDF hasil scan, impor SRIKANDI/Excel, persetujuan surat, dan pesan error di SIMSA
---

# ❓ FAQ & Pemecahan Masalah

Halaman ini merangkum pertanyaan yang paling sering diajukan pegawai beserta solusi cepatnya. Gunakan kotak pencarian (`Ctrl+K`) di kanan atas untuk mencari pesan error tertentu.

---

## 🔐 Login, Kata Sandi, dan Sesi

### Lupa kata sandi SIMSA — bagaimana cara meresetnya?
SIMSA tidak mengirim email reset kata sandi otomatis.
1. Hubungi **Super Admin** unit/direktorat Anda dan minta bantuan [Atur Ulang Kata Sandi](/administrasi/user-management#atur-ulang-kata-sandi).
2. Setelah menerima kata sandi sementara dan berhasil masuk, segera ganti kata sandi Anda di menu akun kanan atas → **Pengaturan → Profil → Ubah Kata Sandi**.
3. Kata sandi baru minimal **12 karakter**, tidak memuat nama atau bagian depan email Anda, dan bukan kata sandi yang umum.

### Muncul pesan "Origin tidak diizinkan" saat login
Pastikan alamat di bilah peramban persis `https://simsa-frontend.vercel.app` (bukan alamat pratinjau atau tautan lama). Mengganti kata sandi tidak menyelesaikan pesan ini.

### Tombol "Masuk dengan Google" gagal atau kembali ke halaman login
Baca pesan keterangan di halaman masuk:
- *Akun Anda tidak aktif atau belum disetujui* → Akun baru perlu disetujui Super Admin terlebih dahulu.
- *Email akun Google Anda belum terverifikasi* → Verifikasi email di pengaturan akun Google, lalu coba lagi.
- *Akun Google ini belum terdaftar di SIMSA* → Minta Super Admin mendaftarkan email Anda di Manajemen Pengguna.
- Pastikan cookie dan pengalihan halaman diizinkan di peramban, lalu coba kembali.

### Sesi tiba-tiba keluar saat sedang mengisi formulir — apakah ketikan saya hilang?
**Tidak.** SIMSA keluar otomatis setelah **30 menit** tanpa aktivitas (dengan peringatan 5 menit sebelumnya).
1. **Jangan tutup tab peramban.**
2. Masuk kembali dengan akun yang sama di tab tersebut — SIMSA akan membuka halaman terakhir Anda dan menawarkan **Pulihkan isian**.
3. Khusus berkas PDF yang sebelumnya dipilih, pilih ulang berkasnya sebelum menyimpan.

### Peramban menampilkan "Peramban ini tidak didukung SIMSA"
Perbarui peramban Anda ke versi minimal yang didukung: **Chrome/Edge 111+**, **Firefox 128+**, atau **Safari 16.4+**. Lihat [Browser yang Kompatibel](/tutorial-dasar/browser-kompatibel).

### Berhasil masuk tetapi menu sangat sedikit atau menu tertentu tidak ada
- Jika Anda menggunakan **Mode ringkas (4 menu)** di sidebar, klik **Tampilkan semua menu** di bagian atas sidebar.
- Jika menu khusus admin/pengaturan tetap tidak muncul, artinya peran akun Anda belum ditetapkan atau modul tersebut memang nonaktif di produksi (lihat [status modul di Mulai Cepat](/mulai-cepat#6-menu-mana-yang-aktif--mana-yang-nonaktif-saat-ini)).

---

## 📨 Surat, PDF, dan Pengarsipan

### Formulir surat tidak terisi otomatis saat memilih berkas PDF hasil scan
Fitur **Punya PDF suratnya?** membaca lapisan teks di dalam PDF. Jika PDF dibuat dari fotokopi/scanner sebagai gambar biasa tanpa teks, muncul keterangan *Berkas ini tidak memuat teks yang dapat dibaca*.
- **Untuk surat saat ini:** tetap lanjutkan pengisian formulir secara manual (berkas PDF tetap bisa dilampirkan).
- **Untuk surat berikutnya agar otomatis terisi:** aktifkan opsi **Searchable PDF** atau **OCR** pada pengaturan mesin scanner/fotokopi kantor.

[![Petunjuk Searchable PDF / OCR pada formulir surat](/img/panduan/isian-dari-pdf-scan-tip.png)](/img/panduan/isian-dari-pdf-scan-tip.png)

*Contoh tampilan: petunjuk yang muncul di formulir surat saat PDF hasil scan belum memuat lapisan teks.*

### Kenapa tombol "Arsipkan" tidak muncul di Surat Keluar?
Surat keluar **wajib disetujui oleh administrator aktif lain** terlebih dahulu sebelum dapat diarsipkan.
- Jika surat masih berstatus **Draft**, klik **Ajukan Persetujuan** (atau saat membuat surat baru, langsung klik **Simpan & Ajukan Persetujuan**) dan pilih penyetuju.
- Pembuat surat tidak dapat menyetujui suratnya sendiri.

### Sudah terlanjur mengarsipkan surat, tetapi lupa melampirkan PDF — bisa ditambahkan?
Pengarsipan bersifat **permanen**, sehingga surat yang sudah diarsipkan terkunci dan lampiran tidak bisa ditambahkan lagi dari halaman surat. Selalu unggah hasil pindai sebelum menekan **Simpan Arsip**. Untuk memperbaiki kesalahan pengetikan metadata arsip (seperti uraian atau lokasi lemari), buka detail arsip lalu gunakan **Ubah Metadata**.

### Muncul pesan "Data ini sudah diubah pengguna lain sejak Anda membukanya"
Artinya ada rekan kerja lain yang baru saja menyimpan perubahan pada surat atau arsip yang sama. Klik **Muat ulang**, periksa perubahan terbaru, lalu ulangi pembaruan Anda agar tidak saling menimpa.

### Muncul pesan "No. Agenda … sudah dipakai surat lain di unit ini"
Kosongkan kolom **No. Agenda** (surat masuk) atau **No. Urut** (surat keluar) agar SIMSA memberi nomor otomatis berikutnya, atau isi nomor lain yang belum terpakai. Nomor milik surat yang sudah dihapus boleh dipakai kembali.

### Unggah berkas PDF lama, gagal, atau melewati batas waktu
- Pastikan ukuran PDF tidak melebihi **10 MiB** (hanya format `.pdf` yang diterima di form surat).
- Jika file besar atau koneksi lambat, kompres ukuran PDF terlebih dahulu, pilih ulang berkasnya, lalu klik **Simpan** lagi (isian formulir Anda tidak hilang).

### Berkas lampiran ada tetapi tidak dapat dibuka
Berkas yang baru diunggah melewati pemindaian antivirus otomatis.
- Tunggu beberapa saat lalu muat ulang halaman.
- Jika tetap tidak dapat dibuka, kemungkinan pemindaian gagal, berkas terdeteksi bermasalah, atau surat berstatus **Terbatas/Rahasia** sehingga perlu persetujuan akses. Hubungi Super Admin dengan menyebutkan nomor surat dan waktu unggah.

### Salah menghapus surat — bisakah dikembalikan?
Ya, khusus oleh **Super Admin**. Minta Super Admin membuka tab **Surat Terhapus** di halaman Surat Masuk atau Surat Keluar, lalu klik **Pulihkan** dengan menyertakan alasan pemulihan (minimal 10 karakter).

---

## 📥 Impor Excel/CSV & Data dari SRIKANDI

### Bagaimana cara memindahkan daftar surat dari SRIKANDI ke SIMSA tanpa ketik ulang?
1. Ekspor daftar naskah masuk atau keluar dari SRIKANDI ke format **CSV** atau **Excel (.xlsx)**.
2. Di SIMSA, buka **Surat Masuk** atau **Surat Keluar**, pilih satu unit kerja (bila Super Admin), lalu klik **Impor CSV/XLSX**.
3. Unggah berkas ekspor tersebut lalu klik **Pratinjau**. SIMSA otomatis mengenali kolom ekspor SRIKANDI (*Nomor Naskah*, *Tanggal Naskah*, *Tanggal Registrasi*, *Jenis Naskah Dinas*, *Sifat Naskah*, *Instansi Pengirim*, *Tujuan Naskah*, *Hal Naskah*, *Kode Klasifikasi Arsip*).
4. Jika ingin membuat daftar manual di Excel, klik **Unduh Template CSV** langsung dari dialog impor.

[![Contoh pratinjau pemetaan otomatis kolom ekspor SRIKANDI](/img/panduan/impor-srikandi-pratinjau.png)](/img/panduan/impor-srikandi-pratinjau.png)

*Contoh tampilan: pratinjau pemetaan otomatis kolom ekspor SRIKANDI ke data SIMSA.*

### Baris impor ditolak karena tanggal tidak valid
SIMSA membaca tanggal dengan urutan **hari-bulan-tahun** (contoh benar: `03/11/2026`, `3 November 2026`, atau `2026-11-03`). Tanggal bergaya Amerika seperti `11/25/2026` atau angka tanpa pemisah seperti `031126` akan ditolak saat pratinjau. Perbaiki di berkas sumber lalu klik **Pratinjau** lagi.

### Baris impor surat masuk ditolak karena "Klasifikasi keamanan melebihi kewenangan pengguna"
Baris yang sifatnya **Rahasia** atau **Sangat Rahasia** hanya boleh diimpor oleh **Super Admin**. Jangan menurunkan sifat surat menjadi *Biasa* hanya agar lolos impor; minta Super Admin mengimpor berkas yang sama atau mencatat surat tersebut.

### Nomor agenda hasil impor berbeda dari kolom "No" di file Excel
Artinya nomor tersebut sudah terpakai surat lain di unit dan tahun yang sama (biasanya karena surat baru dicatat sebelum register lama diimpor). SIMSA otomatis memberi nomor berikutnya dan mencantumkannya di **Rincian hasil impor**. Biasakan mengimpor register lama terlebih dahulu sebelum mencatat surat baru pada tahun yang sama.

---

## 🗂️ Arsip, Dosir, dan Akses Terkendali

### Apa beda Arsip Aktif, Dosir, Lokasi Simpan, dan Tunjuk Silang?
Ringkasnya: **Arsip Aktif** adalah daftar arsip harian; **Dosir** adalah folder pengelompokan beberapa surat dalam satu kegiatan/perkara; **Lokasi Simpan** adalah alamat fisik lemari/rak/boks; **Tunjuk Silang** adalah tautan antar-dokumen yang berkaitan. Lihat tabel lengkap di [Mulai Cepat 5 Menit](/mulai-cepat#4-beda-menu-arsip-agar-tidak-tertukar).

### Muncul layar "Perlu persetujuan akses" saat membuka surat atau arsip
Dokumen tersebut berklasifikasi **Terbatas**, **Rahasia**, atau **Sangat Rahasia**. Klik tombol **Minta Akses**, pilih mode yang diperlukan (*Tayang saja*, *Tayang dan unduh*, atau *Tayang dan kelola*), tulis tujuan kedinasan, lalu tunggu keputusan Super Admin di menu **Persetujuan Akses Arsip**.

### Muncul pemberitahuan "Versi baru SIMSA tersedia"
Simpan dahulu isian yang sedang Anda kerjakan, lalu klik **Muat ulang**. SIMSA tidak akan memuat ulang otomatis selama masih ada formulir yang belum disimpan.

---

## 🆘 Cara Melapor Kendala ke Super Admin

Jika kendala belum teratasi, hubungi **Super Admin** atau pengelola arsip unit kerja Anda melalui saluran internal kantor dengan menyertakan:
1. Halaman/menu yang sedang dibuka dan peran/unit kerja Anda.
2. Waktu kejadian (jam WIB) dan nomor surat/berkas terkait (bila ada).
3. Langkah singkat yang dilakukan sebelum kendala muncul dan teks pesan error di layar.

:::warning Jangan kirim data sensitif
Jangan pernah mengirim kata sandi, kode OTP, atau isi dokumen Rahasia melalui pesan chat/tangkapan layar bantuan umum.
:::

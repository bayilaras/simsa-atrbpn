---
slug: /perubahan-desember-2026
title: ✨ Perubahan Desember 2026
description: Ringkasan pembaruan kemudahan pengguna awam, pengurangan kerja ganda, dan perbaikan keandalan SIMSA pada Desember 2026
---

# ✨ Perubahan Desember 2026

Halaman ini merangkum pembaruan SIMSA pada **6 Desember 2026** (rilis Backend C94–C95, Frontend C96–C97, dan pembaruan situs panduan) yang langsung terasa saat bekerja sehari-hari.

---

## Kemudahan Pengguna Awam & Pengurangan Kerja Ganda

- **Panel Mulai Cepat & Pintasan Harian di Beranda:** halaman Beranda kini menampilkan kartu **Mulai Cepat** berisi 4 langkah kerja harian beserta dua tombol pintasan baru (**Disposisi Masuk** dan **Lacak Surat**). Kartu Mulai Cepat dapat disembunyikan setelah Anda terbiasa dan ditampilkan lagi kapan saja.
- **Mode Ringkas (4 Menu) di Sidebar:** tombol 1-klik **Mode ringkas (4 menu)** di bagian atas sidebar menyederhanakan tampilan menu bagi admin/TU agar langsung fokus ke Beranda, Surat, Distribusi, dan Arsip Aktif. Klik **Tampilkan semua menu** kapan saja untuk membuka menu lainnya.
- **Alur 1-Langkah Simpan & Lanjut:**
  - Di **Tambah Surat Masuk**, tersedia tombol **Simpan & Arsipkan** yang menyimpan surat lalu langsung membuka dialog **Arsipkan Surat** di halaman detail.
  - Di **Tambah Surat Keluar**, tersedia tombol **Simpan & Ajukan Persetujuan** yang menyimpan draf lalu langsung membuka dialog **Ajukan Persetujuan** di halaman detail.
- **Impor Ekspor SRIKANDI Otomatis & Template CSV:**
  - Dialog **Impor CSV/XLSX** pada Surat Masuk dan Surat Keluar kini otomatis mengenali nama kolom standar ekspor SRIKANDI (*Nomor Naskah*, *Tanggal Naskah*, *Tanggal Registrasi*, *Jenis Naskah Dinas*, *Sifat Naskah*, *Instansi Pengirim*, *Tujuan Naskah*, *Hal Naskah*, *Kode Klasifikasi Arsip*, dan lainnya).
  - Tersedia tombol **Unduh Template CSV** langsung di dalam dialog impor surat dan impor arsip.
- **Tips Scanner Searchable PDF / OCR:** saat berkas PDF hasil pindai tidak memuat teks untuk pengisian formulir otomatis, SIMSA kini menampilkan petunjuk praktis mengaktifkan **Searchable PDF / OCR** di pengaturan scanner kantor.
- **Panduan di Dalam Aplikasi & Situs Panduan Diperbarui:** panduan in-app kini dilengkapi ringkasan **4 Menu Harian TU** dan **Beda Menu Arsip**, sementara situs panduan ini kini memiliki **kotak pencarian lokal (`Ctrl+K`)**, halaman **[Mulai Cepat 5 Menit](/mulai-cepat)**, **[FAQ & Pemecahan Masalah](/pemecahan-masalah)**, dan **[Kamus Istilah](/glosarium)**.

---

## Keandalan, Keamanan, dan Aksesibilitas

- **Pencarian & Daftar Lebih Responsif:** peningkatan indeks pencarian dan daftar surat/arsip di basis data (migrasi 0058–0059) termasuk proteksi otomatis terhadap peminjaman ganda arsip aktif.
- **Pesan Galat & Aksesibilitas Lebih Jelas:** layar yang gagal dimuat kini konsisten menyediakan pemberitahuan yang mudah dibaca dan tombol **Coba lagi**, serta perbaikan navigasi keyboard dan tampilan tabel di layar kecil.

Untuk riwayat pembaruan sebelumnya, lihat [Perubahan November 2026](/perubahan-november-2026).

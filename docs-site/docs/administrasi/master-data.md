# 📂 Master Data

Panduan mengelola data master di SIMSA.

> 🔒 Master aktif dapat dibaca pengguna berwenang. **Hanya Super Admin** yang dapat mengubah draft dan menerbitkan versi baru.

---

## Apa Itu Master Data?

Master data adalah **data dasar/referensi** yang digunakan oleh seluruh sistem SIMSA. Menu **Master Data** di sidebar berisi dua halaman: **Klasifikasi Arsip** dan **Versi Aturan**.

---

## 1. Klasifikasi Arsip

Daftar kode klasifikasi yang digunakan untuk **mengelompokkan arsip** berdasarkan jenis dan fungsinya.

### Melihat Daftar Klasifikasi

[![Halaman Klasifikasi Arsip](/img/panduan/master-klasifikasi.png)](/img/panduan/master-klasifikasi.png)

*Contoh tampilan: halaman Klasifikasi Arsip.*

1. Di sidebar, klik **Master Data** > **Klasifikasi Arsip**.
2. Lihat tabel klasifikasi:

| Kolom | Keterangan |
|-------|------------|
| Kode | Kode klasifikasi (e.g., KL.01, KL.02) |
| Nama | Nama/uraian klasifikasi |
| Deskripsi | Penjelasan lengkap |
| Masa Aktif | Lama penyimpanan masa aktif (tahun) |
| Masa Inaktif | Lama penyimpanan masa inaktif (tahun) |

### Mengubah Klasifikasi

Versi aktif tidak dapat diedit atau dihapus. Buka **Versi Aturan**, buat draft dari versi aktif, lalu ubah butir pada draft. Setelah validasi berhasil, aktifkan draft pada tanggal berlakunya. Lihat [Versi Aturan Klasifikasi dan JRA](versi-aturan.md).

---

## 2. Versi Aturan

[![Halaman Versi Aturan Kearsipan](/img/panduan/versi-aturan.png)](/img/panduan/versi-aturan.png)

*Contoh tampilan: halaman Versi Aturan Kearsipan.*

Klasifikasi arsip dan Jadwal Retensi Arsip (JRA) disimpan sebagai edisi aturan berversi. Di sidebar, klik **Master Data** > **Versi Aturan** untuk membuat draft, memvalidasi, dan mengaktifkan edisi baru. Langkah lengkapnya ada di [Versi Aturan Klasifikasi dan JRA](versi-aturan.md).

> ℹ️ Format nomor surat otomatis tidak diatur di Master Data. Atur format itu di **Pengaturan** > tab **Template**; lihat [Pengaturan](settings.md).

---

[⬅️ Sebelumnya: Manajemen Pengguna](user-management.md)

---

> 🎉 **Selamat!** Anda sudah selesai membaca seluruh panduan SIMSA.\
> Jika ada pertanyaan, buka [FAQ & Pemecahan Masalah](../pemecahan-masalah.md) atau hubungi **Super Admin** di unit kerja Anda.

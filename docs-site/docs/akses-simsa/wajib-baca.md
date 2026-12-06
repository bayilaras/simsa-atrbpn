# ⚠️ Wajib BACA!

Sebelum mulai menggunakan **SIMSA**, ada beberapa hal penting yang perlu Anda ketahui. Jika baru pertama kali masuk, Anda juga bisa langsung membaca [Mulai Cepat 5 Menit](/mulai-cepat).

---

## 1️⃣ Satu Akun = Satu Email

Di SIMSA, akun Anda **terhubung ke email pribadi**. Artinya:

- Gunakan email yang didaftarkan oleh **Super Admin**. Login Google hanya digunakan jika integrasinya aktif dan email Google Anda sudah disetujui; selain itu gunakan email dan kata sandi yang disiapkan Super Admin.
- Akun dibuat melalui menu **Manajemen Pengguna** oleh Super Admin (jangan memakai akun uji bersama untuk pekerjaan resmi).

---

## 2️⃣ Menu dan Akses Mengikuti Peran

SIMSA mengatur menu dan tombol secara otomatis sesuai peran akun (**pembatasan akses berbasis peran**):

| Peran | Cakupan Akses |
|---|---|
| **Admin Unit Kerja** | Mengelola surat, arsip, distribusi, layanan, dan lokasi simpan pada unit kerja yang ditetapkan, sesuai izin, status proses, serta kesiapan fitur |
| **Super Admin** | Administrasi lintas unit, Manajemen Pengguna, pengaturan, master data, Audit Log, dan pengawasan; akses dokumen Rahasia/Terbatas tetap diperiksa |

Akun lama dengan peran **Admin Dirjen**, **Admin Sesditjen**, **Staff**, atau **Auditor** tetap memakai hak aksesnya sampai Super Admin menetapkan peran baru. Akun Staff dan Auditor lama tidak bisa mengubah surat atau arsip.

> 💡 Kalau ada menu yang tidak muncul di sidebar Anda, pastikan **Mode ringkas (4 menu)** tidak sedang aktif; bila tetap tidak tampil, kemungkinan peran Anda tidak memiliki akses ke menu tersebut atau modulnya sedang nonaktif di produksi.

---

## 3️⃣ Data Dipisahkan per Unit Kerja

- Anda **hanya bisa mengubah data** unit kerja Anda sendiri.
- Surat unit lain hanya bisa **dibaca, tanpa diubah**, bila unit Anda ikut dalam rangkaian surat tersebut. Unit pengawas (Ditjen dan Sesditjen) juga bisa membaca surat Ditjen, Sesditjen, dan seluruh direktorat. Surat Terbatas atau lebih tinggi dari unit lain tetap memerlukan persetujuan akses.
- **Super Admin** dapat memilih cakupan lintas unit; akses dokumen berklasifikasi Terbatas/Rahasia tetap mengikuti persetujuan akses.

---

## 4️⃣ Alamat Resmi Akses SIMSA

Buka SIMSA melalui peramban pada alamat resmi berikut:

```text
https://simsa-frontend.vercel.app
```

Gunakan Chrome atau Edge versi 111 ke atas, Firefox 128 ke atas, atau Safari 16.4 ke atas. Lihat [Browser yang Kompatibel](../tutorial-dasar/browser-kompatibel.md).

---

## 5️⃣ Belum Punya Akun?

SIMSA **tidak menyediakan pendaftaran mandiri dengan email & kata sandi**. Jika belum punya akun:

1. Hubungi **Super Admin** di unit kerja Anda.
2. Berikan nama lengkap, email kedinasan, dan unit kerja Anda.
3. Super Admin akan membuatkan akun dan mengatur peran Anda.

---

## 6️⃣ Sesi Berakhir Otomatis Setelah 30 Menit

- SIMSA keluar otomatis setelah **30 menit tanpa aktivitas**. Lima menit sebelumnya muncul peringatan; klik **Tetap Masuk** bila masih bekerja.
- Isian formulir surat atau dialog **Arsipkan Surat** yang belum disimpan dapat dipulihkan setelah masuk kembali, asalkan tab peramban belum ditutup. Lihat [Sesi berakhir](login-email-password.md#sesi-berakhir).
- Tetap simpan pekerjaan sebelum meninggalkan komputer, dan klik **Keluar** setelah selesai, terutama di komputer bersama.

---

[⬅️ Sebelumnya: Selamat Datang](../index.md) | [Selanjutnya: Login dengan Email & Password ➡️](login-email-password.md)

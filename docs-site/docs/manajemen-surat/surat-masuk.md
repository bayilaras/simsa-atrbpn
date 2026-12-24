# 📨 Surat Masuk

Panduan lengkap cara mengelola surat masuk di SIMSA.

---

## Melihat Daftar Surat Masuk

### Langkah 1: Buka Menu Surat Masuk

1. Di sidebar, klik menu **Surat** (ada ikon ▼).
2. Sub-menu akan terbuka, klik **Surat Masuk**.

### Langkah 2: Lihat Daftar Surat

Anda akan melihat tabel daftar surat masuk:

[![Halaman daftar Surat Masuk](/img/panduan/surat-masuk-daftar.png)](/img/panduan/surat-masuk-daftar.png)

*Contoh tampilan: daftar Surat Masuk dengan tombol di kanan atas, empat kartu ringkasan, kotak pencarian, dan tabel surat.*

:::tip Tampilan Halaman Surat Masuk
Halaman ini menampilkan:
- **Header** dengan judul "Surat Masuk" dan deretan tombol: **Refresh**, **Impor dari Google Sheets**, **Impor CSV/XLSX**, **Export**, dan **Surat Baru**. Tombol impor dan **Surat Baru** hanya tampil bagi admin; Super Admin juga melihat pilihan **Unit kerja**
- **Empat kartu ringkasan**: Total Surat, Perlu Tindakan (dengan rincian belum diproses dan sedang diproses), Sudah Dibalas, dan Diarsipkan
- **Kotak pencarian** dan tombol **Filter**
- **Tabel data** dengan kolom: No., Tanggal, Nomor Surat, Perihal & Pengirim, Status, dan Aksi
- **Pagination** di bagian bawah tabel
:::

Kolom **Status** berisi **Belum Diproses** (merah), **Sedang Diproses** (kuning), atau **Sudah Dibalas** (hijau). Surat menjadi **Sedang Diproses** setelah didisposisikan atau setelah ada balasan maupun tindak lanjut yang belum selesai; disposisi yang ditolak tidak dihitung. Warna yang sama tampil sebagai garis di tepi kiri baris, sehingga surat yang belum ditindaklanjuti langsung terlihat. Pada surat yang belum selesai (merah atau kuning), di bawah statusnya tertulis sudah berapa lama surat menunggu, misalnya **Sudah 12 hari**, dihitung dari tanggal diterima atau dari tanggal surat bila tanggal diterima kosong. Surat yang sudah diarsipkan mendapat tanda tambahan **Arsip**. Di bawah tanggal surat tampil **Diterima …** bila tanggal diterima surat itu dicatat.

Super Admin yang memilih **Semua Unit Kerja** melihat kolom tambahan **Unit Kerja** berisi nama unit. Super Admin juga melihat tab **Daftar Surat** dan **Surat Terhapus** di atas tabel; lihat [Memulihkan Surat yang Terhapus](#memulihkan-surat-yang-terhapus).

### Fitur di Halaman Ini:

[![Panel Filter pada daftar Surat Masuk](/img/panduan/surat-masuk-filter.png)](/img/panduan/surat-masuk-filter.png)

*Contoh tampilan: tombol Filter membuka pilihan tahun, jenis, status, sifat, rentang tanggal, dan tujuan disposisi.*

| Fitur | Keterangan |
|-------|------------|
| **Pencarian** 🔍 | Ketik kata kunci untuk mencari berdasarkan nomor surat, perihal, atau pengirim. Frasa tetap ditemukan walaupun teks aslinya terpotong baris baru |
| **Urutkan** | **Terakhir dicatat** (bawaan), **Tanggal surat (terbaru)**, **Tanggal surat (terlama)**, **Tanggal diterima (terbaru)**, **Tanggal diterima (terlama)**, atau **Paling lama belum diproses** (surat merah dulu, lalu kuning, lalu yang sudah dibalas; di tiap kelompok yang paling lama menunggu di atas). Urutan ini juga dipakai saat **Export** |
| **Filter** | Klik **Filter** untuk menyaring menurut Tahun, Jenis Surat (daftar lengkap jenis naskah dinas), Status (Belum Diproses / Sedang Diproses / Sudah Dibalas), Sifat Surat, Rentang Tanggal, dan Disposisi Ke. Rentang Tanggal dapat dihitung **Menurut** tanggal surat (bawaan) atau tanggal diterima. **Disposisi Ke** memuat nama unit kerja tujuan disposisi serta **Kabag Program dan Hukum** dan **Kabag Kepegawaian Keuangan dan Umum**; disposisi yang ditolak unit tujuan tidak ikut tersaring |
| **Menu tiga titik** (⋯) | Tindakan untuk satu surat: **Detail & File**, **Edit Surat**, **Distribusi**, **Arsipkan**, dan **Hapus Surat**. Selain **Detail & File**, pilihan hanya tampil bagi admin |
| **Pagination** | Navigasi halaman jika data lebih dari 10 |

---

## Menambah Surat Masuk Baru

### Langkah 1: Klik Tombol Tambah

Klik tombol **"Surat Baru"** di pojok kanan atas. Halaman **Tambah Surat Masuk** terbuka.

### Langkah 2: Isi Form Surat Masuk

Form terbagi menjadi beberapa bagian:

| Kolom | Keterangan | Wajib |
|-------|-----------|:-----:|
| **Jenis Surat** | Jenis naskah dinas surat yang diterima | ✅ |
| **Sifat Surat** | Biasa / Segera / Sangat Segera / Terbatas / Rahasia / Sangat Rahasia / Undangan / Penting. Terbatas, Rahasia, dan Sangat Rahasia adalah kelas keamanan surat. Admin Unit Kerja dapat memilih Terbatas; Rahasia dan Sangat Rahasia hanya dapat ditetapkan oleh Super Admin, dan Admin Unit Kerja tidak melihat kedua pilihan itu kecuali sifat itu sudah tersimpan pada surat. Surat Terbatas, Rahasia, atau Sangat Rahasia hanya dapat dibuka atau diubah dengan persetujuan akses berjangka, juga oleh pencatatnya; ajukan persetujuan akses setelah menyimpan. | ✅ |
| **Nomor Surat** | Nomor sesuai tertera di surat. Bila dikosongkan, nomor dibuat otomatis dari template unit. Bila nomor yang diketik sudah tercatat, tampil peringatan **Nomor sudah terdaftar** (tidak menghalangi penyimpanan) | ❌ |
| **Tanggal Surat** | Tanggal yang tertulis di surat. Tahun harus antara 2000 dan 2100 | ✅ |
| **Tanggal Diterima** | Tanggal surat sampai di kantor. Saat menambah surat terisi tanggal hari ini; ubah bila surat diterima di hari lain. Tidak boleh setelah hari ini atau sebelum Tanggal Surat. Boleh dikosongkan; surat yang dicatat sebelum isian ini ada belum punya tanggal diterima | ❌ |
| **No. Agenda** | Hanya saat menambah surat. Kosongkan (tertulis *Otomatis*) untuk nomor agenda otomatis; di bawahnya tampil *Nomor otomatis berikutnya: N*. Isi bila ingin melanjutkan nomor dari buku agenda kantor. Nomor milik surat yang sudah dihapus boleh dipakai lagi | ❌ |
| **Perihal** | Subjek / topik surat | ✅ |
| **Nomor Referensi (surat kita)** | Diisi bila surat ini membalas surat keluar unit Anda. Hanya ada saat menambah surat | ❌ |
| **Dari (Pengirim)** | Nama instansi / perorangan pengirim | ✅ |
| **Kepada (Penerima)** | Unit kerja / pejabat penerima | ✅ |
| **Keterangan** | Pilihan keterangan, misalnya Tembusan | ❌ |
| **Disposisi ke** | Unit tujuan disposisi. Setelah unit dipilih, tampil pilihan **Penanggung jawab (Unit Pengolah)**, **Batas waktu**, dan **Instruksi disposisi** (paling banyak 2000 karakter) | ❌ |
| **Klasifikasi** | Pasangan klasifikasi arsip dan JRA. Pilihan ini diteruskan saat surat diarsipkan | ❌ |
| **Link Dokumen** | Alamat lengkap dokumen, misalnya `https://contoh.go.id/berkas` | ❌ |
| **Upload Berkas** | Hasil pindai surat dalam bentuk PDF, paling besar 10 MiB | ❌ |

[![Form Tambah Surat Masuk yang sudah diisi](/img/panduan/surat-masuk-tambah.png)](/img/panduan/surat-masuk-tambah.png)

*Contoh tampilan: form Tambah Surat Masuk yang sudah diisi. Tombol Batal, Simpan, dan Simpan & Arsipkan ada di bagian bawah.*

:::tip Tampilan Form Tambah Surat Masuk
Form ini berisi lima bagian bernomor:
1. **Jenis & Sifat Surat**
2. **Identitas Surat** (Nomor Surat, Tanggal Surat, Perihal)
3. **Pengirim & Penerima** (termasuk Keterangan dan Disposisi ke)
4. **Klasifikasi Arsip**
5. **Lampiran Dokumen** (Link Dokumen dan Upload Berkas)

Tombol **"Batal"**, **"Simpan"**, dan **"Simpan & Arsipkan"** ada di bagian bawah. Bagian Lampiran Dokumen hanya tampil bila penyimpanan berkas sudah disiapkan operator.
:::

### Mengisi Form dari Berkas PDF (Bila Tersedia)

Bila operator mengaktifkan fitur ini, di atas form tampil kotak **Punya PDF suratnya?**. Dengan fitur ini isian tidak perlu diketik ulang dari surat:

1. Klik **Pilih berkas PDF**, lalu pilih PDF surat. Berkas yang sama menjadi lampiran surat.
2. Tunggu tulisan *Membaca isian dari berkas…* selesai. Kotak itu lalu menampilkan **Isian terbaca dari berkas**: Jenis Surat, Nomor Surat, Tanggal Surat, Perihal, Dari (Pengirim), dan Kepada (Penerima) yang ditemukan.
3. Periksa isinya, lalu klik **Isi formulir**. Hanya isian yang masih kosong yang diisi; isian yang sudah Anda ketik tidak diubah.
4. Periksa kembali form, lengkapi isian lain, lalu simpan seperti biasa.

Hal yang perlu diketahui:

- **Sifat Surat tidak pernah diisi dari berkas.** Sifat menentukan siapa yang boleh membuka surat, jadi tetap Anda pilih sendiri.
- Hasil baca adalah usulan. Nomor, tanggal, atau nama yang terbaca bisa keliru; cocokkan dengan suratnya sebelum menyimpan.
- **PDF hasil pindai (foto atau scan tanpa teks)** tidak dapat dibaca otomatis. Tampil keterangan bahwa berkas tidak memuat teks beserta **tips mengaktifkan Searchable PDF / OCR** di pengaturan scanner kantor agar pindaian berikutnya langsung terbaca otomatis. Untuk berkas sekarang, tetap isi formulir seperti biasa dan lampirkan berkasnya.
- Fitur ini hanya ada saat menambah surat, tidak saat mengedit.

[![Petunjuk Searchable PDF / OCR saat PDF hasil pindai tidak memuat teks](/img/panduan/isian-dari-pdf-scan-tip.png)](/img/panduan/isian-dari-pdf-scan-tip.png)

*Contoh tampilan: keterangan dan tips Searchable PDF / OCR yang muncul bila berkas PDF belum memuat lapisan teks.*

### Langkah 3: Lampiran (Opsional)

1. Isi **Link Dokumen**, atau klik area **Upload Berkas** lalu pilih berkas. Berkas juga dapat diseret ke area tersebut.
2. Berkas yang didukung hanya **PDF**, satu berkas per surat. Saat menyimpan, kemajuan unggah tampil di bilah tombol, misalnya *Mengunggah berkas: 45%*, lalu *Berkas terunggah. Menyimpan surat…*. Bila unggahan melewati batas waktu, periksa koneksi, kecilkan ukuran PDF (misalnya dengan fitur kompres PDF), pilih ulang berkasnya, lalu simpan kembali.
3. Di bagian ini tertulis *Catatan: Link dokumen dan berkas tidak wajib diisi.* Selama keduanya masih kosong, tampil juga petunjuk *Surat dapat disimpan tanpa lampiran; hasil pindai dapat ditambahkan nanti lewat menu Edit Surat.*

### Langkah 4: Simpan (atau Simpan & Arsipkan dalam 1 Langkah)

1. Periksa kembali semua data yang sudah diisi.
2. Pilih tombol simpan sesuai kebutuhan:
   - **Simpan** — menyimpan surat masuk lalu kembali ke daftar surat.
   - **Simpan & Arsipkan** *(hemat klik)* — menyimpan surat masuk lalu **langsung membuka halaman detail beserta dialog Arsipkan Surat** sehingga Anda bisa langsung mengarsipkannya dalam satu alur tanpa harus mencari surat itu lagi di daftar.
3. Bila **Disposisi ke** belum diisi, SIMSA bertanya **Simpan tanpa disposisi?**. Pilih **Simpan tanpa disposisi** untuk tetap menyimpan, atau **Kembali ke formulir** untuk mengisi disposisi.
4. Bila **No. Agenda** yang diisi lebih dari 100 di atas nomor otomatis berikutnya, SIMSA bertanya **Simpan dengan nomor ini?**, karena nomor otomatis berikutnya akan melanjutkan dari angka itu dan tidak dapat diturunkan lagi. Pilih **Ubah nomor** bila salah ketik.
5. Jika berhasil, tampil pesan *Berhasil! Surat masuk telah disimpan ke sistem.* dan surat baru tersimpan.

Isian boleh memuat tanda kurung sudut, misalnya `Luas < 5 ha` atau alamat email di dalam tanda kurung sudut; teks disimpan seperti diketik dan hanya tag HTML yang dibuang. Baris baru pada perihal tetap tampil di halaman detail.

Selama formulir belum disimpan, isiannya disimpan sementara di tab peramban ini (tertulis *Isian tersimpan sementara di tab ini*). Bila sesi berakhir atau halaman dimuat ulang, buka lagi formulir di tab yang sama dan pilih **Pulihkan isian**; berkas PDF perlu dipilih ulang.

### Jika Surat Belum Dapat Disimpan

Isian yang ditolak ditandai langsung di bawah isiannya, dan di bagian atas form tampil ringkasan *Surat belum dapat disimpan. Periksa isian berikut: ...*. Contoh pesannya:

| Pesan | Yang perlu diperbaiki |
|-------|------------------------|
| Perihal wajib diisi / Pengirim wajib diisi / Tanggal surat wajib diisi | Lengkapi isian tersebut |
| Tanggal tidak valid | Pilih ulang tanggal surat |
| Penerima maksimal 255 karakter / Keterangan maksimal 2000 karakter | Persingkat isian |
| Link dokumen harus berupa alamat lengkap, misalnya https://contoh.go.id/berkas | Tulis alamat lengkap, atau kosongkan Link Dokumen |
| Unit tujuan disposisi wajib diisi / Unit tujuan disposisi tidak valid | Pilih ulang unit tujuan disposisi |
| Instruksi disposisi maksimal 2000 karakter | Persingkat instruksi |
| Tahun harus antara 2000 dan 2100 | Periksa tahun pada Tanggal Surat |
| No. Agenda harus berupa angka 1 sampai 999999 | Isi angka saja, atau kosongkan untuk nomor otomatis |
| No. Agenda … tahun … sudah dipakai surat lain di unit ini. … | Kosongkan No. Agenda untuk nomor otomatis atau isi nomor lain |
| Tanggal diterima tidak boleh sebelum tanggal surat / Tanggal diterima tidak boleh setelah hari ini | Periksa Tanggal Diterima dan Tanggal Surat |
| Disposisi tidak valid. Periksa unit tujuan dan batas waktunya. | Pilih paling banyak 10 unit tujuan dan periksa batas waktunya |

---

## Melihat Detail Surat Masuk

### Langkah 1: Buka Surat

Pada baris surat, klik **menu tiga titik** (⋯) di kolom Aksi, lalu pilih **Detail & File**.

### Langkah 2: Lihat Detail

[![Halaman Detail Surat Masuk](/img/panduan/surat-masuk-detail.png)](/img/panduan/surat-masuk-detail.png)

*Contoh tampilan: detail surat masuk. Tombol aksi ada di pita atas dan di kotak Aksi Cepat sebelah kanan.*

Halaman **Detail Surat Masuk** menampilkan informasi surat, pratinjau berkas, panel **Alur Surat**, kartu **Tunjuk Silang**, serta kartu **Status** (Belum Dibalas / Sedang Diproses / Sudah Dibalas dan Sudah Diarsipkan / Belum Diarsipkan).

### Tombol Aksi di Detail:

| Tombol | Fungsi | Akses |
|--------|--------|-------|
| **Edit** | Ubah data surat | Super Admin, Admin Unit Kerja |
| **Tindak Lanjut** | Menu berisi **Saya Balas**, **Buat Nota Dinas**, **Buat ND Penjelas**, **Disposisi ke Direktorat**, **Terima Disposisi**, **Penyelesaian**, dan **Tautkan ke Alur Surat**. Pilihan yang tampil mengikuti kewenangan Anda atas surat itu | Sesuai kewenangan |
| **Arsipkan** | Pindahkan ke arsip | Super Admin, Admin Unit Kerja |
| **Cetak Disposisi** | Buka Lembar Disposisi di tab baru untuk dicetak dan dilampirkan pada surat fisik | Semua yang dapat membuka surat |

Tombol yang sama juga ada di kartu **Aksi Cepat** di sisi kanan. Menghapus surat dilakukan dari daftar, bukan dari halaman detail.

Pada menu **Tindak Lanjut**, **Buat Nota Dinas** bekerja seperti **Saya Balas**: form **Tambah Surat Keluar** terbuka dengan **Nomor Referensi** surat asal sudah terisi, tetapi naskahnya berjenis Nota Dinas. **Buat ND Penjelas** hanya tampil pada surat keluar berjenis Keputusan. **Tautkan ke Alur Surat** dijelaskan di [Rangkaian Surat](rangkaian-surat.md#menautkan-surat-ke-rangkaian).

### Lembar Disposisi

**Cetak Disposisi** membuka Lembar Disposisi di tab baru: identitas surat (No. Agenda, tanggal diterima, nomor dan tanggal surat, asal, perihal, sifat), daftar unit tujuan disposisi yang sudah dikirim lewat SIMSA beserta instruksi, batas waktu, tembusan, dan statusnya, ditambah baris kosong, kotak **Catatan / instruksi pimpinan**, dan kotak paraf untuk diisi tangan. Klik **Cetak** lalu pilih printer atau *Simpan sebagai PDF*. Surat Terbatas ke atas hanya dapat dicetak setelah akses disetujui.

### Jika Tampil "Perlu persetujuan akses"

Surat berkelas Terbatas tetap tampil di daftar, tetapi isinya baru dapat dibuka setelah permohonan akses Anda disetujui Super Admin. Surat Rahasia atau Sangat Rahasia tidak tampil bagi Admin Unit Kerja, Admin Dirjen, atau Admin Sesditjen tanpa persetujuan akses rekod. Halaman detail lalu menampilkan judul **Perlu persetujuan akses** beserta nomor dan perihal surat.

1. Klik **Minta Akses**. Halaman permohonan terbuka dengan surat itu sudah terpilih.
2. Pilih mode akses, tulis tujuan kedinasan, lalu kirim.
3. Pantau statusnya di menu **Persetujuan Akses Arsip**.

Memilih **Edit Surat** pada surat seperti ini juga membawa Anda ke halaman yang sama. Bila yang tampil **Surat Tidak Ditemukan**, surat itu milik unit lain, berada di atas kewenangan kelas peran Anda, atau memang tidak ada. Langkah lengkapnya ada di [Persetujuan Akses](../administrasi/persetujuan-akses.md).

---

## Membalas Surat Masuk

[![Menu Tindak Lanjut pada detail surat masuk](/img/panduan/surat-masuk-tindak-lanjut.png)](/img/panduan/surat-masuk-tindak-lanjut.png)

*Contoh tampilan: menu Tindak Lanjut berisi Saya Balas, Buat Nota Dinas, Disposisi ke Direktorat, dan Tautkan ke Alur Surat.*

:::tip Tindak Lanjut
Menu **Tindak Lanjut** tersedia di header halaman detail dan di kartu **Aksi Cepat** di sisi kanan.
:::

### Langkah 1: Buka Detail Surat

Buka surat yang ingin dibalas lewat **Detail & File** pada daftar Surat Masuk.

### Langkah 2: Pilih Saya Balas

Klik **Tindak Lanjut**, lalu pilih **Saya Balas**.

### Langkah 3: Form Otomatis Terisi

Anda akan diarahkan ke form **Tambah Surat Keluar** dengan data otomatis terisi:

| Kolom | Isi Otomatis |
|-------|-------------|
| **Perihal** | "Balasan: [Perihal Surat Masuk]" |
| **Kepada** | Nama pengirim surat masuk asal |
| **Nomor Referensi** | Surat masuk asal, sudah terpilih dan terkunci |

### Langkah 4: Lengkapi & Simpan

1. Isi kolom lainnya: **Naskah Dinas**, **Nomor Surat**, **Tanggal Surat**, dan lampiran bila ada.
2. Klik **"Simpan"** untuk menyimpan surat keluar balasan.

:::info
Setelah disimpan, status surat masuk otomatis berubah menjadi **"Sudah Dibalas"**.
:::

---

## Mengedit Surat Masuk

1. Pilih **Edit Surat** dari menu tiga titik (⋯) di daftar, atau klik **"Edit"** di halaman detail.
2. Ubah data yang diperlukan. Hasil pindai yang belum ada dapat ditambahkan di sini.
3. Klik **"Perbarui"** untuk menyimpan perubahan.

Bila tanggal surat diubah ke tahun lain, formulir menulis *Tahun berubah. Surat akan mendapat nomor agenda baru di tahun …; nomor surat yang dibuat otomatis ikut diperbarui.* Nomor surat yang diketik sendiri tidak berubah.

Bila surat sudah diubah orang lain sejak Anda membukanya, penyimpanan ditolak dengan pesan *Data ini sudah diubah pengguna lain sejak Anda membukanya. Muat ulang halaman untuk melihat perubahan terbaru, lalu ulangi perubahan Anda.* Klik **Muat ulang**, lalu ulangi perubahan.

Sifat Rahasia atau Sangat Rahasia yang sudah tersimpan boleh dipertahankan. Bila diganti lalu disimpan, sifat itu hanya dapat dipilih kembali oleh Super Admin.

Bila surat sudah menjadi bagian dari rangkaian, perubahan nomor, perihal, atau sifat meminta **Alasan koreksi** dan dicatat.

---

## Menghapus Surat Masuk

1. Pilih **Hapus Surat** dari menu tiga titik (⋯) di kolom Aksi.
2. Pada dialog **Hapus Surat Masuk?**, baca keterangan *Surat akan hilang dari semua daftar. Hanya Super Admin yang dapat memulihkannya.*, lalu isi **Alasan penghapusan** (minimal 10 karakter).
3. Klik **"Hapus"** untuk mengonfirmasi.

Bila surat ternyata sudah dihapus orang lain, tampil *Surat tidak ditemukan atau sudah dihapus. Muat ulang daftar.*

> ⚠️ **Perhatian:** Surat yang dihapus hilang dari semua daftar dan hanya dapat dipulihkan oleh Super Admin. Pastikan Anda yakin sebelum menghapus.

---

## Memulihkan Surat yang Terhapus

Hanya **Super Admin** yang dapat melihat dan memulihkan surat yang dihapus. Admin lain meminta bantuan Super Admin.

1. Di halaman Surat Masuk, pilih tab **Surat Terhapus** di atas daftar.
2. Cari surat pada kotak **Cari surat terhapus**. Tabel **Surat Masuk Terhapus** memuat Nomor Surat, Perihal, Unit Kerja, Dihapus oleh, Waktu hapus, dan Alasan hapus.
3. Klik **Pulihkan**, isi **Alasan pemulihan** (minimal 10 karakter) pada dialog **Pulihkan surat?**, lalu klik **Pulihkan**.

Surat kembali ke daftar dengan nomor agenda dan nomor surat semula, dan pemulihannya dicatat di log audit. Bila nomor surat yang sama juga dipakai surat aktif lain di unit itu, pemberitahuan setelah pemulihan menyebut *Nomor surat ini juga dipakai oleh N surat lain yang masih aktif di unit ini. Periksa apakah surat itu sama.* Surat yang rangkaiannya sudah diberkaskan tidak dapat dipulihkan.

No. Agenda surat yang dihapus boleh dipakai surat lain. Bila nomor itu sudah dipakai lagi, surat terhapus tidak dapat dipulihkan dan tampil pesan *No. Agenda … sudah dipakai surat lain di unit ini, sehingga surat ini tidak dapat dipulihkan dengan nomor semula.* Bila surat yang memakai nomor itu ternyata salah catat, hapus surat itu lebih dulu, lalu pulihkan.

---

[⬅️ Sebelumnya: Role & Hak Akses](../tutorial-dasar/role-hak-akses.md) | [Selanjutnya: Surat Keluar ➡️](surat-keluar.md)

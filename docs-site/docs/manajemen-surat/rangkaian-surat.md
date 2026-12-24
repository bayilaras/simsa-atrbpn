# 🧵 Rangkaian Surat

Rangkaian Surat menyatukan surat masuk, disposisi, tindak lanjut, dan surat keluar dalam satu berkas naskah berkode `RS-YYYY-NNNNNN`.

## Melacak Rangkaian

[![Halaman Lacak Surat dengan hasil pencarian](/img/panduan/lacak-surat.png)](/img/panduan/lacak-surat.png)

*Contoh tampilan: hasil Lacak Surat dikelompokkan per rangkaian.*

1. Buka **Surat ▸ Lacak Surat**. Halaman terbuka pada tab **Lacak**.
2. Ketik nomor surat (misalnya `B-12/PTPP.1/IX/2024`) atau kata dalam perihal (minimal 3 karakter). Hasil memuat surat masuk dan surat keluar yang boleh Anda lihat beserta rangkaian tindak lanjutnya.
3. Klik kartu rangkaian untuk melihat panel **Alur Surat**.

Halaman Lacak Surat punya tiga tab:

| Tab | Isi |
|-----|-----|
| **Lacak** | Pencarian surat masuk dan surat keluar beserta rangkaiannya |
| **Berkas Alur Surat** | Daftar rangkaian surat yang dapat Anda lihat |
| **Perlu Dilengkapi** | Surat dan rangkaian dalam jangkauan Anda yang rantainya belum lengkap, misalnya surat masuk yang belum ditindaklanjuti atau disposisi yang belum selesai. Bagi admin, angka pada menu **Lacak Surat** di sidebar dan pada judul tab ini menunjukkan jumlahnya; selama angkanya ada, mengeklik menu itu langsung membuka tab ini |

## Daftar Perlu Dilengkapi

Tab **Perlu Dilengkapi** adalah daftar kerja. Setiap baris punya tombol untuk langkah berikutnya, misalnya **Tindak Lanjut**, **Disposisi**, **Arsipkan Berkas**, **Tandai Inisiatif**, atau **Tautkan**. Tombol hanya tampil bila Anda berwenang atas surat itu. Surat yang tidak boleh Anda baca tampil sebagai "Dikecualikan".

### Menandai surat masuk selesai tanpa balasan

Sebagian surat masuk tidak perlu didisposisikan atau dibalas, misalnya undangan yang sudah dihadiri, tembusan, atau surat edaran. Agar surat seperti itu keluar dari kelompok **Surat masuk belum ditindaklanjuti**:

1. Buka **Surat ▸ Lacak Surat**, lalu tab **Perlu Dilengkapi**.
2. Pada baris suratnya, klik **Tandai Selesai**.
3. Isi **Catatan penyelesaian** (minimal 10 karakter), misalnya "Undangan sudah dihadiri, tidak perlu dibalas", lalu klik **Tandai Selesai**.

Tombol **Tandai Selesai** yang sama tampil di halaman detail surat masuk, selama surat itu belum didisposisikan, belum dibalas, dan belum menjadi bagian dari rangkaian.

Yang terjadi setelah itu:

- Surat pindah ke kelompok **Siap diarsipkan**. Dari sana klik **Arsipkan Berkas** bila berkasnya sudah lengkap.
- Status surat masuk menjadi **Selesai (Tanpa Balasan)**, karena surat ditangani tanpa surat balasan.
- Surat mendapat kode rangkaian `RS-YYYY-NNNNNN`. Catatan Anda tersimpan dan tindakan ini tercatat di Audit Log.
- Bila ternyata surat perlu ditindaklanjuti, buka rangkaiannya dan klik **Buka Kembali**; surat tampil lagi di **Surat masuk belum ditindaklanjuti**. Mengirim disposisi atau membuat tindak lanjut juga membuka rangkaiannya kembali. Tulisan status **Selesai (Tanpa Balasan)** pada daftar surat tidak ikut berubah saat rangkaian dibuka kembali.

Tombol **Tandai Selesai** pada baris hanya tampil bagi admin unit pemilik surat (atau Super Admin) dan hanya untuk surat yang belum punya rangkaian. Surat yang sudah punya rangkaian, misalnya karena disposisinya ditolak, ditandai selesai dari panel **Alur Surat** rangkaian itu. Mengarsipkan surat tidak mengeluarkannya dari daftar ini; surat yang sudah diarsipkan tetap dapat ditandai selesai.

### Surat hasil impor dan data lama

Surat yang masuk lewat **Impor dari Google Sheets** atau **Impor CSV/XLSX** biasanya register lama, jadi tidak ditampilkan di Perlu Dilengkapi dan tidak dihitung pada angka di sidebar. Hal yang sama berlaku untuk surat dari aplikasi lama.

- Centang **Tampilkan data lama** untuk melihatnya. Barisnya berlabel **Data lama** dan tombol aksinya tetap berfungsi.
- Begitu surat impor didisposisikan, ditindaklanjuti, ditautkan, atau ditandai selesai, surat itu masuk ke sebuah rangkaian dan diperlakukan seperti surat lain: tampil tanpa perlu mencentang.
- Surat yang dicatat lewat tombol **Surat Baru** tidak terpengaruh.
- Surat yang diimpor sebelum akhir November 2026 baru ikut tersembunyi setelah administrator sistem menandainya sebagai hasil impor.

## Menautkan Surat ke Rangkaian

Bila sebuah surat berkaitan dengan surat lain tetapi belum berada dalam satu rangkaian, tautkan dari halaman detailnya agar alurnya dapat dilacak:

1. Buka detail surat masuk atau surat keluar, klik **Tindak Lanjut**, lalu pilih **Tautkan ke Alur Surat**.
2. Pada dialog **Tautkan ke Alur Surat**, pilih surat yang dirujuk surat ini, lalu klik **Tautkan**.

Pilihan ini hanya tampil bila Anda berwenang atas surat itu.

## Mengarsipkan Berkas Alur Surat

Setelah alur surat selesai, satu tombol menutup alurnya sekaligus membuat berkas arsipnya:

1. Pastikan tidak ada disposisi terbuka dan tidak ada surat keluar draf/menunggu/ditolak di rangkaian. Kartu tahap di halaman detail surat menampilkan daftar periksa kesiapannya.
2. Klik **Arsipkan Berkas**. Dialognya berisi tiga langkah: **Cek Kelengkapan** (daftar surat yang ikut diarsipkan), **Unit Pengolah & Klasifikasi** (masa simpan menurut JRA ikut tampil), lalu **Lokasi & Konfirmasi** (Nomor Berkas, Uraian Berkas, dan Lokasi Simpan).
3. Klik **Simpan ke Arsip Aktif**.

Yang terjadi setelah itu:

- Alur surat dikunci dan menjadi satu berkas di **Arsip Aktif** milik unit pengolah. Setiap surat di dalamnya menjadi satu butir berkas. Surat milik unit lain dicatat tanpa nomor dan perihal; rinciannya tetap dapat dibuka dari tab **Alur Surat** oleh yang berhak.
- Kelas keamanan berkas mengikuti kelas tertinggi di antara surat-suratnya. Berkas berkelas Terbatas, Rahasia, atau Sangat Rahasia hanya dapat dibuka oleh pemegang izin akses.
- **Lokasi Simpan** boleh diisi belakangan. Berkas tanpa lokasi tampil di kelompok **Berkas tanpa Lokasi Simpan** pada tab Perlu Dilengkapi, dengan tombol **Lengkapi Lokasi**.
- Unit pengolah dapat mencentang pilihan untuk mencatat tanggal berkas ditutup sebagai usulan **Tanggal Mulai Hitung Retensi**. Usulan itu tetap harus diverifikasi petugas lain di **Tata Kelola Retensi**.
- Panel **Alur Surat** menampilkan bagian **Status Arsip & Lokasi Fisik**, dan halaman detail arsip punya tab **Alur Surat** untuk kembali ke surat-suratnya.

Surat yang menjadi anggota alur surat yang masih berjalan tidak diarsipkan satu per satu; surat itu diarsipkan bersama alurnya. Tombol **Arsipkan** per surat tetap dipakai untuk surat tunggal yang tidak punya alur.

Alur surat yang ditutup sebelum fitur ini ada belum punya berkas arsip. Pada tab Perlu Dilengkapi, centang **Tampilkan data lama**, buka kelompok **Berkas lama tanpa arsip**, lalu klik **Buat Berkas Arsip** bila berkasnya ingin dimasukkan ke Arsip Aktif.

## Koreksi Berkas
Super admin mengajukan koreksi unit pengolah/klasifikasi dengan alasan minimal 10 karakter; super admin **lain** menyetujui atau menolak. Status diberkaskan sendiri tidak dapat dibuka kembali.

## Surat data lama
Surat dari aplikasi lama dirangkai sebagai data lama berstatus selesai. Label Kabag tetap label saja. Super admin atau admin unit pengawas dapat memakai **Tutup massal data lama** di tab Berkas Alur Surat setelah melihat pratinjau. Rangkaian yang tidak memiliki pengolah diberkaskan ke unit pencatat.

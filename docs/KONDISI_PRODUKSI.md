# Kondisi produksi saat ini

Halaman ini adalah titik awal bagi siapa pun yang mengoperasikan SIMSA: apa yang berjalan di mana, jadwal pekerjaan otomatis, apa yang dipantau, di mana bukti tersimpan, dan peran siapa yang dapat bertindak. Bila terjadi gangguan, buka [buku saku insiden](BUKU_SAKU_INSIDEN.md).

Perbarui halaman ini setiap kali ada rilis, perubahan jadwal, atau perubahan akun. Bila isinya berbeda dengan berkas konfigurasi di repositori (`.github/workflows/`, `backend/vercel.json`, `frontend/vercel.mjs`), berkas konfigurasi yang berlaku; perbaiki halaman ini. Repositori bersifat publik: jangan menulis nama host database, ID project atau deployment, nilai rahasia, maupun nama orang di sini.

**Per 28 Desember 2026 siang (WIB):** produksi menjalankan backend C99 dan frontend C102 dari `main` `0efe90be` (jam disposisi pada panel **Alur Surat** di detail surat tidak lagi tampil 7 jam lebih awal, PR #333; pembaruan paket backend dan frontend tanpa perubahan tampilan, PR #340; serta kode ringkasan tenggat harian lewat email yang modulnya mati, PR #332), di atas fitur rilis C98/C101 (alur surat yang selesai diarsipkan sebagai satu berkas lewat **Arsipkan Berkas**, kartu enam tahap pada detail surat, Meja Kerja di Dashboard, Mode ringkas sebagai tampilan awal Admin Unit Kerja, tautan Map Perkara (Dosir) ke alur surat dan berkas arsip, serta kartu Kinerja Alur Surat dan Arsip), serta situs panduan dari `main` `80a7cb01` (halaman-halamannya mengikuti alur dan nama baru; 44 gambar contohnya diperbarui lewat PR #330; tidak dirilis ulang pada 28 Desember). Modul isi formulir surat dari PDF menyala (`SIMSA_LETTER_PDF_PREFILL_ENABLED=true` di backend); modul Unggah Massal & OCR, alur arsip lanjutan, dan ringkasan tenggat lewat email (`SIMSA_DEADLINE_DIGEST_ENABLED` tidak diisi) tetap mati. Journal database berisi 62 migrasi, terakhir `0061_dosir_rangkaian_arsip`. Laporan rilis disimpan di [`docs/rilis/`](rilis/README.md); laporan terbaru `HASIL_RILIS_C99_C102_2026-12-28.md` (melanjutkan `HASIL_RILIS_PANDUAN_2026-12-25.md`). Selain artefak GitHub, backup harian juga disalin ke Google Drive (lihat [backup Google Drive](BACKUP_GOOGLE_DRIVE.md)).

## Apa yang berjalan di mana

| Bagian | Tempat | Keterangan |
|---|---|---|
| Aplikasi web | Vercel (paket Pro), proyek `simsa-frontend`, https://simsa-frontend.vercel.app | Meneruskan `/api`, `/health`, dan `/ready` ke backend. Staf hanya memakai alamat ini. |
| API | Vercel, proyek `simsa-backend`, region `sin1`, https://simsa-backend.vercel.app | Fungsi utama `api/index.js`. Merge ke `main` tidak men-deploy otomatis; rilis selalu berupa kandidat tanpa domain yang lalu dipromosikan. |
| Pemindai antivirus | ClamAV native di fungsi `api/internal-malware-scan.js` pada proyek backend (batas 300 detik per pemanggilan) | Berjalan sesuai permintaan (`MALWARE_SCAN_WORKER_RUNTIME=on-demand`), tidak ada server pemindai yang selalu hidup. Lihat [operasi antivirus](OPERASI_ANTIVIRUS_BITSTREAM.md). |
| Database | Neon PostgreSQL 18, endpoint langsung (bukan `-pooler`), TLS `verify-full` | Login aplikasi: `simsa_api` (API), `simsa_worker` (pemindai dan pemeriksaan integritas), `simsa_backup` (baca saja, untuk backup), `simsa_migration` (migrasi). `neondb_owner` hanya untuk operator. Rinciannya di [runbook kredensial](RUNBOOK_KREDENSIAL_DATABASE.md#peran-database). |
| Berkas digital | Vercel Blob, store privat yang tersambung ke proyek backend | Berkas hanya dibuka lewat backend setelah izin, pemindaian, dan hash diperiksa. Status backup juga disimpan di store ini. |
| Login | Better Auth: email dan kata sandi, serta Google | Email tidak dikirim di produksi. Kata sandi yang lupa diatur ulang oleh Super Admin. |
| Situs panduan | Vercel, proyek `simsa-atrbpn`, https://simsa-atrbpn.vercel.app | Dipublikasikan manual dari sumber rilis yang sama. |
| Pekerjaan terjadwal | GitHub Actions di repositori ini dan Vercel Cron | Lihat [jadwal](#jadwal-pekerjaan-otomatis). |
| Rilis | Jalur manual dari workstation operator, sesuai [prosedur rilis](RUNBOOK_KREDENSIAL_DATABASE.md#prosedur-rilis) | Workflow `release-vercel.yml` (dengan persetujuan peninjau dan rollback otomatis) sudah tersedia, tetapi rilis sejauh ini memakai jalur manual (celah 5 di runbook). Uji keringnya dijelaskan di [serah terima operator](SERAH_TERIMA_OPERATOR.md#menjalankan-rilis-uji-kering). |

## Jadwal pekerjaan otomatis

WIB = UTC+7. Jadwal GitHub Actions bersifat *best-effort*: run sering dimulai terlambat beberapa jam, dan sesekali dilewati.

| Pekerjaan | Jadwal | Dijalankan oleh | Hasil dan bukti |
|---|---|---|---|
| Backup database dan dokumen, lalu uji pulih ke cluster terpisah (`operations-recovery.yml`) | Sekali sehari, sekitar 22:30 WIB | GitHub Actions, environment `production-recovery` | Artefak terenkripsi `simsa-recovery-*` (14 hari), salinan `.tar` terenkripsi di Google Drive bila backup dan uji pulih berhasil, status di Blob privat, kartu backup di panel |
| Pemeriksaan integritas berkas (`operations-fixity.yml`) | Terjadwal di workflow; batch dan jadwal persisnya tercantum di berkas itu | GitHub Actions, environment `production-integrity`; hanya bila variabel `OPERATIONS_FIXITY_ENABLED` = `true` | Artefak `simsa-file-integrity-*` (90 hari), kartu integritas di panel |
| Monitor operasional (`operations-monitor.yml`) | Tiap jam pada menit ke-17, *best-effort*: tidak setiap jam benar-benar berjalan | GitHub Actions, environment `production-monitor` | Run hijau atau merah; isu GitHub bila gagal |
| Membangunkan pemindai | 03:07, 07:07, 11:07, 15:07, 19:07, 23:07 UTC (10:07, 14:07, 18:07, 22:07, 02:07, 06:07 WIB) | Vercel Cron di `backend/vercel.json` | Status pemindai di panel |
| Membersihkan unggahan langsung yang tidak jadi disimpan | Terjadwal otomatis; jadwalnya di berkas konfigurasi cron | Cron produksi | Lease kedaluwarsa dibersihkan; lihat [rekonsiliasi unggahan](BLOB_UPLOAD_RECONCILIATION.md) |
| Pembaruan dependensi | Mingguan, Senin 02:00 WIB | Dependabot (`.github/dependabot.yml`) | Pull request |
| Pemeriksaan kode | Setiap pull request dan push | `ci.yml` | Status check pada PR |

Selain jadwal, pemindai juga dibangunkan oleh setiap unggahan, tombol **Lanjutkan pemeriksaan** pada berkas yang menunggu, dan run monitor. Cron dan monitor membangunkan pemindai bila verifikasi definisinya hilang atau tersisa kurang dari 13 jam, atau bila ada berkas yang sudah menunggu pemindaian lebih dari 10 menit.

## Apa yang dipantau

Super Admin membuka **Administrasi → Monitoring Operasional**. Halaman itu memperbarui status setiap menit selama dibuka. Super Admin juga melihat penanda status operasi di aplikasi tanpa harus membuka halaman tersebut. Probe untuk monitor (`/api/operations/probe`) memakai pemeriksaan yang sama dan menjawab 503 bila ada pemeriksaan yang tidak sehat; pemeriksaan berstatus **Tidak diaktifkan** tidak dihitung.

| Kartu di panel | Sehat bila | Perlu perhatian atau Gagal bila |
|---|---|---|
| Database | Koneksi dan struktur database siap | Pemeriksaan database gagal |
| Penyimpanan dokumen | Store privat dapat diakses. Hasil probe yang lulus dipakai ulang paling lama 10 menit. | Store privat tidak dapat diakses atau belum dikonfigurasi |
| Pemindai keamanan dokumen | Verifikasi mesin dan definisi virus masih berlaku | Siaga (perlu perhatian) atau verifikasi hilang/gagal (gagal) |
| Antrean pemindaian | Tidak ada berkas yang menunggu lebih dari 30 menit, gagal dipindai, atau terdeteksi berbahaya | Ada salah satunya |
| Integritas dokumen berkala | Tidak ada berkas rusak, pemeriksaan gagal, pemeriksaan ulang yang terlambat lebih dari 28 jam, atau berkas bersih yang belum terjadwal lebih dari 28 jam | Berkas rusak (gagal); hal lain (perlu perhatian) |
| Backup database dan dokumen | Backup terakhir berhasil, berumur kurang dari 36 jam, database dan dokumen terverifikasi | Gagal, lebih tua dari 36 jam, atau belum ada bukti |
| Uji pemulihan backup | Uji pulih terakhir berhasil dan berumur kurang dari 90 hari | Gagal, kedaluwarsa, atau belum ada bukti |

Label status di panel: **Sehat**, **Perlu perhatian**, **Gagal**, **Belum terverifikasi**, dan **Tidak diaktifkan**.

Bila run monitor atau run backup gagal (termasuk terhenti karena batas waktu), workflow membuka isu GitHub berjudul **Pemeriksaan operasional gagal**, atau menambah komentar pada isu yang masih terbuka. GitHub mengirim email kepada orang yang memantau repositori (*Watch → All Activity*, atau *Custom → Issues*). Workflow pemeriksaan integritas tidak membuka isu; kegagalannya terlihat di tab Actions dan di kartu integritas panel.

## Titik pulih dan jendela pemulihan

| Ukuran | Nilai | Dasar |
|---|---|---|
| Titik pulih dari backup (RPO) | **Sekitar 24 jam.** Bila satu run terlewat, bisa sampai sekitar 48 jam. | Backup berjalan sekali sehari. Surat dan PDF yang dicatat sesudah snapshot terakhir hanya dilindungi Neon dan Blob sampai snapshot berikutnya. Waktu snapshot terakhir tertera sebagai **Bukti terakhir** pada kartu backup di panel, dan di `BACA-SAYA.txt` hasil membuka backup. |
| Backup saat `main` memuat migrasi yang belum diterapkan | Backup tetap berjalan | Backup menerima database produksi yang tertinggal dari `main`, sehingga merge PR bermigrasi tidak lagi menghentikan backup sampai migrasinya diterapkan. |
| Jendela pemulihan titik waktu Neon (PITR) | **6 jam** (retensi riwayat 21.600 detik, paket Neon Free). Dibaca 21 November 2026 dari akun pemilik project Neon. | Dibaca dari pengaturan project produksi di Neon Console (nilai `history_retention_seconds`). Kejadian yang baru diketahui lebih dari 6 jam kemudian hanya bisa dipulihkan dari backup harian. Periksa ulang bila paket Neon berubah. |
| Waktu pemulihan layanan (RTO) | **[ISI SETELAH LATIHAN LENGKAP: … jam]** | Latihan 22 November 2026 memulihkan database ke project Neon terpisah dan 19 dokumen ke store Blob privat terpisah: unduh artefak 300 detik, buka backup 1,5 detik, bagian 4.2–4.4 sekitar 29 detik, unggah ulang dokumen 139 detik. Jumlahnya sekitar 8 menit waktu alat, belum termasuk waktu operator menyiapkan project, store, dan berkas environment. Pemindahan layanan dan verifikasi (bagian 6 dan 7) belum dilatih, sehingga angka total belum ada. Latihan memerlukan pemilik project Neon, pengelola Vercel, dan pemegang passphrase sekaligus. Langkah dan catatan waktunya ada di [runbook pemulihan produksi](RUNBOOK_PEMULIHAN_PRODUKSI.md#catatan-waktu). |
| Backup tertua yang dapat dibuka | **Run `45035177225`, snapshot 22 November 2026 14:53 UTC.** | Passphrase backup diganti pada 22 November 2026 14:52 UTC karena salinan passphrase sebelumnya tidak tersedia. Artefak GitHub dan salinan Drive yang dibuat sebelum run itu tidak dapat dibuka. Passphrase baru dibuktikan dengan membuka run tersebut dari salinan yang disimpan. Lihat [passphrase backup hilang](RUNBOOK_PEMULIHAN_PRODUKSI.md#passphrase-backup-hilang). |
| Passphrase terakhir terbukti dipegang | **26 November 2026 23:02 UTC**, pada run `45723458399` (snapshot 25 November 2026 23:43 UTC). | Pemegang passphrase mengetiknya dari salinan yang disimpan. Kunci backup terbuka, lalu arsip database (56 migrasi) dan 20 dokumen dibuka di memori dan hash-nya cocok; tidak ada plaintext yang ditulis ke disk. Disarankan diulang sebulan sekali dan setiap kali pemegangnya berganti, karena kehilangan passphrase tidak terlihat di panel monitoring. |
| Masa simpan artefak backup di GitHub | 14 hari | `retention-days` di `operations-recovery.yml`. Salinan jangka panjang ada di Google Drive (baris berikut); lihat juga [masa simpan artefak](OPERATIONS_RECOVERY.md#masa-simpan-artefak). |
| Salinan backup offsite | Folder **SIMSA Backup** di Google Drive akun pemilik aplikasi, dibagikan (hanya lihat) ke Super Admin kedua. Semua salinan 30 hari terakhir, ditambah salinan terbaru setiap bulan selama 12 bulan kalender. Aktif sejak 16 November 2026. | Variabel `OPERATIONS_OFFSITE_DRIVE_ENABLED` = `true`; langkah *Copy the encrypted delivery to Google Drive* di `operations-recovery.yml`. Isinya terenkripsi dan hanya dapat dibuka dengan passphrase backup. Lihat [backup Google Drive](BACKUP_GOOGLE_DRIVE.md). |
| Salinan bulanan di media kantor | **[ISI OLEH PENGELOLA bila ada: media dan tempat penyimpanan]** | Opsional sejak salinan Drive aktif. Bila kantor tetap menyimpan salinan sendiri, unduh dari Drive atau artefak GitHub setiap bulan. Tidak dapat diperiksa dari repositori. |

## Di mana bukti tersimpan

| Bukti | Tempat | Masa simpan |
|---|---|---|
| Status terkini semua pemeriksaan | Panel **Monitoring Operasional** | Selalu terbaru |
| Hasil setiap run backup, integritas, dan monitor | Tab Actions repositori: halaman run dan artefaknya | Artefak backup 14 hari, integritas 90 hari |
| Status backup dan uji pulih terakhir | Blob privat: `operations/recovery-status-v1.json` | Ditimpa setiap run |
| Bukti setiap percobaan backup | Blob privat: `operations/recovery-runs/<runId>.json` | Tidak ditimpa |
| Pemberitahuan kegagalan | Isu GitHub **Pemeriksaan operasional gagal** | Sampai isu ditutup |
| Laporan rilis | [`docs/rilis/`](rilis/README.md) | Permanen |
| Jejak tindakan pengguna dan alat operator | Menu **Audit Log** di aplikasi (tabel `audit_log`) | Permanen |
| Log permintaan | Vercel → proyek → Logs, dicari dengan `X-Request-ID` | Mengikuti paket Vercel |

## Siapa yang dapat bertindak

Halaman ini sengaja tidak memuat nama. Daftar nama dan nomor kontak untuk setiap peran disimpan di dokumen internal kantor. Setiap peran sebaiknya dipegang minimal dua orang; caranya ada di [serah terima operator](SERAH_TERIMA_OPERATOR.md).

| Peran | Dapat melakukan | Akses yang diperlukan |
|---|---|---|
| Super Admin aplikasi | Membaca panel monitoring, mengantre ulang berkas yang gagal dipindai, mengelola akun, mengatur ulang kata sandi | Akun SIMSA berperan Super Admin |
| Admin repositori GitHub | Mengubah secret, variabel, dan environment; mengaktifkan workflow | Peran Admin pada repositori |
| Operator workflow | Menjalankan workflow secara manual, mengunduh artefak, menutup isu | Minimal peran Write pada repositori |
| Peninjau rilis | Menyetujui environment `production` pada workflow rilis | Terdaftar sebagai *required reviewer* environment `production` |
| Pengelola Vercel | Mengubah Environment Variables Production, membuat kandidat, promosi dan rollback, membaca log, mengelola store Blob | Anggota tim Vercel dengan hak tersebut |
| Pemilik project Neon | Membuka Console, membuat branch atau pemulihan titik waktu, me-reset password `neondb_owner` | Akses ke project Neon produksi |
| Pemegang passphrase backup | Membuka artefak backup | Salinan `BACKUP_ENCRYPTION_PASSPHRASE` |
| Kasubbag TU (pemilik data) | Memutuskan pemulihan yang menghilangkan data, mengumumkan gangguan kepada staf | Tidak memerlukan akses teknis |

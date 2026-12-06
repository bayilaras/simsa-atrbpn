# Pemeriksaan backend SIMSA

## Menelusuri permintaan

Server memberi setiap permintaan nomor `X-Request-ID` yang dibuat server.
Nomor ini tersedia pada header respons, log terstruktur, dan respons dari handler
error global. Nomor dari klien tidak digunakan sebagai identitas permintaan.
Ketika melaporkan gangguan, sertakan nomor tersebut, waktu kejadian, dan tindakan
yang dicoba. Jangan menyertakan cookie, token, kata sandi, atau isi arsip.

Log penyelesaian API berisi `event`, `requestId`, kelompok API, metode, status,
`durationMs`, dan `aborted`. Log ini tidak memuat URL rekod, parameter pencarian,
body, atau header autentikasi. Log Pino dalam permintaan mendapatkan konteks
`requestId` secara otomatis. Pembungkus Better Auth dan handler error global tidak mencetak
pesan exception mentah. Pelindungan field kredensial berlaku juga pada mode
pengembangan. Ini tidak menggantikan audit akses arsip yang sudah ada di database.

Untuk error terstruktur (`err`/`error`), logger hanya menyimpan jenis error dan
kode operasional yang dikenali. Pesan exception, stack, cause, serta payload
provider tidak disalin. Pemanggilan Pino tanpa teks juga memakai pesan tetap agar
pesan exception tidak otomatis masuk ke `msg`. Teks log langsung dan keluaran
`console` lama tetap perlu menggunakan pesan aman di lokasi pemanggilannya;
pelindung ini bukan penyaring semua data sensitif secara umum.

Di Vercel, API dimuat dari satu bundel `dist-vercel/app.js` (tidak di-minify)
agar cold start tidak membaca ribuan modul. Baris stack pada log Runtime menunjuk
ke berkas bundel tersebut. Paket yang membaca berkasnya sendiri atau memuat
library dokumen (PDF, Excel, QR, email, OCR, logger) tetap eksternal; daftarnya
ada di `backend/scripts/build-vercel.mjs`. Ekspor, impor, QR, cetak PDF, dan
pengiriman email pertama pada setiap instance memuat library-nya saat itu juga.

## Membaca metrik

Setelah login sebagai **Super Admin**, buka `/api/operations/metrics` pada alamat
aplikasi yang sama. Endpoint menggunakan autentikasi dan pemeriksaan role server;
hasil tidak boleh di-cache. Staf, auditor, serta administrator unit tidak dapat
membacanya.

| Field | Arti |
| --- | --- |
| `scope`, `startedAt` | Penghitungan hanya pada proses API saat ini, sejak proses dimulai |
| `activeRequests` | Permintaan yang belum selesai; termasuk pembacaan metrik yang sedang dilakukan |
| `requests[].count` | Jumlah permintaan selesai atau terputus untuk kelompok API dan metode |
| `statusClasses` | Respons selesai dalam kelompok 1xx sampai 5xx |
| `aborted` | Koneksi terputus sebelum respons selesai; dihitung terpisah dari status sukses |
| `latencyMs` | Histogram kumulatif waktu respons; `upperBound: null` adalah batas tak terhingga |
| `memoryBytes` | Memori proses dan heap saat pembacaan |
| `databasePool` | Jumlah koneksi pool, koneksi menganggur, dan permintaan menunggu koneksi |

Kelompok API dan metode dibatasi untuk mencegah pertumbuhan memori oleh URL atau
ID yang berbeda-beda. Metrik tidak mengandung identitas pengguna atau isi rekod.
Penghitungan kembali dari awal saat proses diulang. Pada beberapa instance,
gabungkan log/metrik dari setiap instance melalui sistem pemantauan yang dikelola
instansi; endpoint ini tidak mengklaim memberikan riwayat atau agregat lintas
instance.

## Menangani gangguan

1. **Respons 400/413:** periksa format dan ukuran input. JSON rusak menghasilkan
   400; batas parser menghasilkan 413. Keduanya tidak dianggap kegagalan server.
2. **Banyak 5xx atau koneksi terputus:** cocokkan `X-Request-ID` dengan log, lalu
   periksa `/ready` dan panel operasional Super Admin. Jangan mengulang operasi tulis tanpa
   memeriksa hasil atau status pekerjaan sebelumnya.
3. **Permintaan lambat:** periksa histogram dan `databasePool.waiting`, lalu
   cocokkan dengan kesehatan database, worker, serta penyimpanan. `/health`
   menunjukkan proses HTTP hidup; `/ready` memeriksa ketergantungan dan dapat
   menunjukkan layanan berkas belum tersedia.
4. **Pemulihan data:** gunakan prosedur backup dan verifikasi terpisah, serta
   [runbook pemulihan produksi](RUNBOOK_PEMULIHAN_PRODUKSI.md) bila layanan
   harus dihidupkan dari backup. Jangan melakukan reset atau menjalankan
   bootstrap untuk menangani masalah runtime. Pegangan singkat per gejala ada di
   [buku saku insiden](BUKU_SAKU_INSIDEN.md).

## Unggahan terputus dan pemrosesan OCR

Batch unggahan dicatat di database sebelum penyimpanan objek dimulai. Setiap
batch memiliki nama objek yang ditentukan server dan tidak boleh menimpa objek
yang sudah ada. Jika provider menerima berkas tetapi respons hilang, intent
batch tetap tersedia untuk rekonsiliasi. Cleanup batch kedaluwarsa membaca
maksimal 50 nama objek yang sudah dicadangkan, memeriksa referensi arsip, lalu
menghapus generation yang tepat. Proses ini mengikuti worker pembersihan dan
retensi yang dikonfigurasi; kegagalan tidak dianggap sudah bersih.

Pada bulk OCR, parent memeriksa berkas dan memegang lease kapasitas global di
database. Ekstraksi PDF/render/Tesseract dijalankan di child
`dist/workers/ocr-process.js`, tanpa kredensial database, autentikasi, atau object
storage. PDF dikirim lewat stdin, tidak ditulis ke direktori kerja. Child memakai
direktori sementara sendiri untuk cache model. Parent yang masih hidup
membersihkannya setelah child tertutup; jika parent mati mendadak, cache model
dapat tertinggal di direktori sementara OS, tanpa PDF sumber.
`OCR_TESSDATA_PATH` tetap menunjuk model bahasa yang disiapkan pengelola;
path relatif dinormalisasi sebelum direktori kerja berubah.

Batas pengawas child OCR adalah 200 detik sejak parent memulai proses; batas
luar parent adalah 225 detik sejak child dimulai. Input dibatasi 50 MiB dan heap V8
512 MiB. Batas heap
bukan batas seluruh memori native; gunakan pembatasan memori/CPU pada deployment.
Batas halaman/piksel/teks yang sudah ada tetap berlaku. Timeout atau kehilangan
lease menghentikan child dan menunggu `close` sebelum slot kapasitas dilepas.
Hasil dari klaim lama tidak boleh menimpa hasil klaim baru.

Pengawas berjalan pada thread tersendiri sebelum mesin OCR dimuat. Ia tetap
dapat menghentikan child saat thread OCR sibuk dan parent mati. Pengawas memeriksa
kehidupan parent serta deadline monotonic yang tidak diperpanjang. Penggunaan
ulang PID dapat menunda deteksi parent yang mati, tetapi deadline tetap membatasi
proses agar tidak melewati anggaran lease minimum setelah download.

Kontrak saat ini tetap `POST /api/bulk-upload/:batchId/process` untuk memproses
satu item dan mengembalikan HTTP 200 beserta status aktual. `GET` hanya membaca
status. Pemisahan child menjaga CPU utama tetap tersedia, tetapi permintaan
POST masih menunggu hasil; ini belum antrean daemon yang mengembalikan 202.
Pastikan batas request/proxy lingkungan file cukup untuk pekerjaan tersebut.
Untuk penyebaran yang membutuhkan pekerjaan terus berjalan setelah request
berakhir, diperlukan worker OCR persisten dan kontrak enqueue/polling tersendiri.

Isolasi environment child bukan sandbox sistem operasi. Jalankan layanan dengan
akun dan izin filesystem minimum pada lingkungan tujuan. Konfigurasi lokal
saat ini tetap menonaktifkan unggahan/OCR karena storage dan antivirus belum
disiapkan.

## Backup aktual

Backup terjadwal database Neon dan dokumen privat dijalankan workflow
`.github/workflows/operations-recovery.yml`, termasuk pemulihan ke cluster baru;
lihat [cadangan dan pemulihan](OPERATIONS_RECOVERY.md). Backup manual database
oleh operator mengikuti [backup Neon](BACKUP_NEON.md). Status backup dan restore
terbaru tampil pada panel operasional Super Admin.

Kegagalan run backup dan monitor dilaporkan sebagai isu GitHub kepada pemantau
repositori ([monitoring operasional](OPERASI_MONITORING.md#pemberitahuan-kegagalan)).
Toleransi kehilangan data dari backup (RPO) sekitar 24 jam karena backup berjalan
sekali sehari. Jendela pemulihan titik waktu Neon dan waktu pemulihan layanan
(RTO) dicatat di [kondisi produksi](KONDISI_PRODUKSI.md#titik-pulih-dan-jendela-pemulihan).
Batas waktu respons dan jumlah pengguna bersamaan masih perlu ditetapkan bersama
pengelola berdasarkan pengukuran lingkungan tujuan.

Acuan: [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)
dan [PostgreSQL 18 Backup and Restore](https://www.postgresql.org/docs/18/backup.html).

## Integrasi Surat P5: pengerasan skema dan backfill data lama

Untuk migrasi `0048_rangkaian_pengerasan` (pengerasan `rangkaian_id NOT NULL`)
dan backfill data lama produksi (`backend/scripts/backfill-rangkaian-lama.mjs`),
ikuti runbook operator khusus: [`docs/RUNBOOK_INTEGRASI_SURAT_P5.md`](RUNBOOK_INTEGRASI_SURAT_P5.md).
Runbook itu mencakup backup, pre-flight `dilewati`, migrasi, dry-run,
sign-off, `--apply`, dan penyalaan `RANGKAIAN_DISPOSISI_LAMA_READ` sebagai
langkah terpisah.

## Penanda surat hasil impor (migrasi 0055)

Migrasi `0055_surat_diimpor_at` menambah kolom `diimpor_at` (timestamptz,
nullable, tanpa default) pada `surat_masuk` dan `surat_keluar`. Impor Google
Sheets, CSV/XLSX, dan CSV lama mengisinya saat membuat surat; pencatatan lewat
formulir membiarkannya NULL. Daftar kerja Perlu Dilengkapi memperlakukan surat
berpenanda yang belum menjadi anggota rangkaian sebagai data lama, sehingga
register lama yang baru diimpor tidak memenuhi daftar. Kolom ini tidak dikirim
pada daftar dan detail surat.

**Urutan rilis:** terapkan migrasi 0055 sebelum backend dipromosikan. Kode baru
membaca dan menulis `diimpor_at`; tanpa kolom itu, daftar Perlu Dilengkapi dan
pembuatan surat gagal. Kode lama tidak terpengaruh oleh kolom baru, jadi
migrasi aman diterapkan selagi versi sebelumnya masih berjalan. Pembatalan:
kembalikan backend ke versi sebelumnya, lalu `ALTER TABLE ... DROP COLUMN
diimpor_at` pada kedua tabel.

### Menandai surat yang diimpor sebelum 0055

Surat yang diimpor sebelum migrasi tidak berpenanda. Impor tidak menulis
catatan audit tingkat pekerjaan; setiap baris impor menulis audit `create` yang
sama dengan pencatatan formulir. Karena itu
`backend/scripts/tandai-surat-impor.mjs` mengenali impor dari iramanya: deretan
surat satu unit dan satu pembuat (`created_by`) yang jarak `created_at`
antarbarisnya paling lama `--jeda-detik` (bawaan 30) dan berisi sedikitnya
`--minimal-baris` (bawaan 5) surat. Skrip ini tidak dijalankan otomatis oleh
rilis, cron, maupun CI.

Jalankan dari `backend/` sebagai role runtime `simsa_api`, dengan pola koneksi
yang sama dengan runbook P5 (`DATABASE_URL` hanya dari shell):

```bash
read -rs NEON_RUNTIME_DATABASE_URL && export NEON_RUNTIME_DATABASE_URL
export DATABASE_URL="$NEON_RUNTIME_DATABASE_URL"
npm run surat:tandai-impor                      # dry-run: tidak menulis apa pun
```

Dry-run mencetak tiap gelombang (unit, pembuat, rentang waktu, jumlah baris,
dan beberapa contoh surat), jumlah per unit, total, dan SHA-256 rencana.
Periksa contoh itu: tanggal surat lama dengan waktu pembuatan yang berdekatan
adalah ciri impor. Persempit dengan `--unit=<id>`, `--pengguna=<uuid>`,
`--jenis=masuk|keluar`, `--sejak=<ISO berzona>`, `--sampai=<ISO berzona>`, atau
ubah ambang, sampai rencana hanya memuat impor. Setelah yakin, ulangi dengan
argumen yang sama ditambah SHA-256 yang dicetak:

```bash
npm run surat:tandai-impor -- --unit=ditjen --jenis=keluar --apply --approved-sha256=<sha256 dry-run>
unset DATABASE_URL NEON_RUNTIME_DATABASE_URL
```

`--apply` menolak bila rencana berubah sejak dry-run (data atau argumen
berbeda). Yang ditulis hanya `diimpor_at = created_at` pada surat yang
penandanya masih NULL dan yang bukan anggota rangkaian mana pun, ditambah satu
baris audit per surat (`user_email = system:tandai-surat-impor`). Surat anggota
rangkaian tidak pernah disentuh dan `updated_at` tidak berubah. Menjalankan
ulang aman: surat yang sudah berpenanda dilewati. Untuk membatalkan penandaan
satu gelombang, set `diimpor_at = NULL` pada surat yang entitasnya tercatat di
audit tersebut.

## Pengerasan integritas & optimasi indeks (migrasi 0058–0059)

Dua migrasi terbaru (`0058_indeks_audit_dan_imutabilitas.sql` dan
`0059_optimasi_indeks_performa.sql`) menegakkan integritas data dan menghilangkan
full table scan pada kueri operasional utama:

- **Pra-pemeriksaan migrasi 0058**: sebelum membuat indeks unik parsial/ekspresi
  (`archive_lending_active_arsip_uidx`, `archive_lending_active_box_uidx`,
  `users_email_lower_uidx`), blok `DO $$ ... $$` memeriksa duplikat peminjaman
  aktif dan duplikat surel tanpa beda kapitalisasi. Jika migrasi 0058 gagal
  dengan pesan pengecualian duplikat, selesaikan baris duplikat di database
  terlebih dahulu lalu ulangi `npm run db:migrate`.
- **Imutabilitas rekaman final (0058)**: trigger database memblokir `UPDATE` dan
  `DELETE` (SQLSTATE `55000`) pada `penyusutan_items` milik batch berstatus
  `executed` dan pada `autentikasi` yang telah memiliki `file_lampiran`.
- **Optimasi indeks & HOT updates (0059)**: mengatur `fillfactor = 70` pada
  `shared_rate_limits`, menambahkan indeks komposit/parsial (persetujuan,
  distribusi, rangkaian, daftar surat/arsip/dosir, antrean pemindaian malware),
  serta melengkapi indeks `pg_trgm` dan GIN `to_tsvector('simple', ...)` pada
  tabel `arsip`.
- **Catatan jendela rilis**: karena migrasi dijalankan terkelola oleh Drizzle
  dalam transaksi, `CREATE INDEX` tidak memakai `CONCURRENTLY`. Terapkan pada
  jendela pemeliharaan bertrafik rendah dan pastikan snapshot/branch Neon siap
  sebelum migrasi dijalankan.

## Kontrak API & pengujian E2E staging

- **Kontrak OpenAPI 3.1**: spesifikasi kontrak HTTP backend dipelihara di
  `docs/openapi.yaml` dan divalidasi otomatis terhadap seluruh mount `/api/*` di
  `backend/src/app.ts` lewat `npm run test:ops` (`scripts/ops/openapi-contract.test.mjs`).
- **Workflow E2E Staging**: skenario Playwright Golden Path di `e2e/` dapat
  dijalankan manual lewat GitHub Actions `.github/workflows/e2e-staging.yml`
  (hanya untuk target HTTPS non-produksi dengan guard host produksi aktif).


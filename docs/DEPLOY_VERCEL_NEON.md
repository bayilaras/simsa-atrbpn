# Kompatibilitas Vercel dan Neon

Jalur ini memakai dua proyek Vercel yang sudah ada: `simsa-frontend` dengan Root Directory `frontend`, serta `simsa-backend` dengan Root Directory `backend`. Frontend meneruskan `/api`, `/health`, dan `/ready` melalui origin yang sama. Root `vercel.json` tetap menerbitkan dokumentasi; jangan memilih root tersebut sebagai aplikasi SIMSA. Pilih revisi yang memuat perubahan ini, bukan Production lama, dan pertahankan proses verifikasi sebelum promosi domain.

Halaman ini mencatat konfigurasi Vercel dan Neon untuk SIMSA. Produksi berjalan di Vercel paket Pro dan Neon; layanan yang aktif, jadwal, dan pemantauan saat ini dirangkum di [kondisi produksi](KONDISI_PRODUKSI.md). Kapasitas, pemantauan, backup/restore, penyimpanan privat, dan pemindai berkas tetap dibuktikan pada lingkungan tujuan setiap kali konfigurasinya berubah. Kuota dan riwayat pemulihan penyedia bukan SLA.

## Build dan runtime

- Gunakan Node.js `24.x` pada kedua proyek. Backend memakai `node scripts/build-vercel.mjs`; aktifkan **Include source files outside of the Root Directory in the Build Step** agar validator bersama dari `scripts/` tersedia saat build. Validator dibundel ke `backend/dist-vercel/vercel-runtime.js`; runtime tidak memerlukan berkas di luar proyek backend.
- Backend tetap memakai handler Express `backend/api/index.js`, bukan menjalankan listener dari `src/index.ts`. Build menghasilkan `backend/dist-vercel` sehingga `backend/dist` milik runtime lokal tetap utuh. Tidak ada migrasi, seed, pembuatan pengguna, atau import data pada build/start.
- Tanpa `SIMSA_VERCEL_METADATA_ENABLED=true`, jalur lama tetap tersedia untuk konfigurasi penuh dengan penyimpanan privat dan worker yang benar. Kontrak Preview lama juga tetap berlaku. Menghapus flag metadata bukan pengganti konfigurasi dan verifikasi antivirus/penyimpanan.
- Database runtime menggunakan akun `simsa_api`, endpoint Neon **direct**, dan `sslmode=verify-full`. Jangan memakai endpoint `-pooler`: aplikasi memakai lease koneksi dan session advisory lock. Siapkan schema, grants, serta admin awal secara terpisah mengikuti [panduan Neon](PENYIAPAN_DATABASE_NEON.md); gunakan jalur ini hanya setelah target eksplisit lolos verifikasi.
- Pool tetap dibagi per instance, maksimum bawaan Vercel tiga koneksi; `@vercel/functions` menangani idle pool sebelum suspension. Release koneksi dan transaksi aplikasi tetap wajib. Jumlah instance platform dapat menaikkan jumlah koneksi total; ukuran ini bukan jaminan kapasitas Neon.

## Peluncuran awal surat dan arsip manual

Rencana awal menargetkan 1–3 pengguna. Angka itu bukan batas aplikasi; produksi kini dipakai dengan akun per unit kerja. Dokumen PDF maksimum **10 MiB (10.485.760 byte)**. Backend memeriksa ekstensi `.pdf`, MIME `application/pdf`, signature `%PDF-`, dan ukuran byte sebenarnya. Surat masuk/keluar, lampiran arsip elektronik, bukti pelaporan, serta lampiran preservasi menggunakan unggah langsung privat dan finalisasi JSON pada Vercel; multipart arsip ditolak sebelum storage I/O. Finalisasi mengulang pemeriksaan akun, unit/grant, legal hold dan status arsip setelah verifikasi byte, lalu mencatat lease, lampiran dan audit dalam satu transaksi.

Untuk menutup modul opsional yang belum selesai diuji, gunakan dua flag **backend** berikut; tidak perlu variabel `VITE_*`:

```dotenv
SIMSA_BULK_OCR_ENABLED=false
SIMSA_ADVANCED_ARCHIVE_WORKFLOWS_ENABLED=false
```

Backend menerbitkan `bulkOcr` dan `advancedArchiveWorkflows` melalui `/api/capabilities`; sidebar, URL langsung, dan tombol aksi mengikuti nilai itu. API menolak modul yang nonaktif sebelum body parser/upload. Flag advanced menutup penyusutan, pelaporan arsip terjaga dan tindakan preservasi; surat/arsip manual, pencarian, klasifikasi/JRA, legal hold dan aturan retensi tetap berlaku. Tanpa flag, perilaku instalasi lama dipertahankan; nilai kosong/salah eja tidak mengaktifkan modul.

Pengisian formulir surat dari berkas PDF memakai flag backend ketiga, `SIMSA_LETTER_PDF_PREFILL_ENABLED`, yang diterbitkan sebagai `letterPdfPrefill`. Berbeda dengan dua flag di atas, modul ini **mati bila flag tidak ada** dan hanya menyala bila nilainya persis `true`. Saat menyala, formulir Tambah Surat Masuk dan Tambah Surat Keluar menawarkan membaca isian dari PDF yang dipilih: teks PDF diambil di peramban, lalu `POST /api/letter-prefill` membacanya di memori menjadi usulan isian (paling banyak 20.000 karakter). Berkasnya tidak dikirim ke rute ini, teksnya tidak disimpan, tidak dicatat di log, dan tidak masuk audit. Modul ini tidak memakai OCR, `OCR_TESSDATA_PATH`, atau penyimpanan berkas, jadi PDF hasil pindai tanpa teks tidak terbaca. Sifat surat dan kelas keamanan tidak pernah diisi. Setelah mengaktifkan, uji dengan satu PDF berteks pada deployment kandidat: pekerja PDF.js dimuat dari `/assets/pdf.worker.min-*.js` di origin frontend (CSP `worker-src 'self'`).

Pengingat tenggat harian memakai flag backend `SIMSA_DEADLINE_DIGEST_ENABLED`, yang juga **mati bila flag tidak ada** dan hanya menyala bila nilainya persis `true`. Cron `GET /api/operations/deadline-digest` (`30 0 * * *`, yaitu 07.30 WIB; pada paket Hobby dijalankan dalam jam yang sama) memakai `Authorization: Bearer $CRON_SECRET` seperti cron lain. Rute itu menjawab `disabled` selama flag mati dan `not_configured` selama `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, atau `SMTP_FROM` belum terisi, tanpa membaca data. Saat menyala, pada hari Senin sampai Jumat (WIB) setiap admin unit aktif yang menyalakan "Notifikasi email" di Pengaturan menerima satu email berisi jumlah saja: surat masuk belum diproses dan umur yang terlama, disposisi masuk yang terlambat atau jatuh tempo dalam dua hari, dan disposisi kiriman unit yang terlambat di unit tujuan. Jumlah dihitung dengan batas unit dan kelas keamanan peran penerima; nomor, perihal, dan isi surat tidak pernah dikirim. Penerima tanpa tenggat tidak dikirimi email. Paling banyak satu pengiriman per tanggal WIB: klaim hari ditulis ke Audit Log sebelum email pertama (aksi "Mengirim Pengingat Tenggat", tanpa alamat penerima), sehingga panggilan cron yang terulang menjawab `already_sent` dan pengiriman yang gagal tidak diulang pada hari yang sama. Jawaban `incomplete` (HTTP 503) berarti ada email yang gagal atau belum sempat dikirim. Tautan di email memakai `FRONTEND_URL`. Menyalakannya di produksi berarti mengisi `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, dan `SMTP_FROM` di Vercel backend, lalu merilis ulang backend; kotak surat pengirim sebaiknya akun dinas khusus aplikasi.

Unggah langsung arsip memerlukan `0038_arsip_direct_upload`; pembatasan request bersama memerlukan `0039_shared_rate_limits`. Perintah Neon/grant/backup memeriksa **seluruh journal checkout** beserta urutan, timestamp, dan hash SQL yang sama. Jumlah migrasi tidak diketik ulang pada gate rilis. Ini tidak menerapkan migrasi saat build. Cadangan dari rantai terdahulu membutuhkan checkout/helper asalnya.

Konfigurasi manual tersebut **masih memerlukan private Blob, database Production yang benar, serta antivirus cloud yang telah diuji**. Flag opsional tidak membuka berkas karantina dan bukan pengganti scanner. POC ClamAV terpisah hanya memvalidasi kelayakan runtime; tidak memperbarui status berkas aplikasi. Jangan mengaktifkan `SIMSA_VERCEL_METADATA_ENABLED` untuk mengklaim arsip digital aktif.

## Antivirus native sesuai permintaan

Implementasi ini memakai satu fungsi Vercel terpisah untuk satu pekerjaan pemindaian. Jalur ini aktif di produksi: pemindai berjalan sesuai permintaan, tanpa server pemindai yang selalu hidup. Setiap perubahan konfigurasinya tetap diuji di cloud sebelum dipromosikan. Konfigurasi backend Production untuk jalur ini:

```dotenv
NODE_ENV=production
APP_PROFILE=internal
SIMSA_APP_MODE=full
SIMSA_CLOUD_PLATFORM=local
AUTH_PROVIDER=better-auth
OBJECT_STORAGE_PROVIDER=vercel-blob
MALWARE_SCANNER_MODE=clamav
TRUST_PROXY_HOPS=1
CLAMAV_TRANSPORT=native
MALWARE_SCAN_WORKER_ENABLED=true
MALWARE_SCAN_WORKER_RUNTIME=on-demand
MALWARE_SCAN_BATCH_SIZE=1
MALWARE_SCAN_STALE_AFTER_MS=300000
MALWARE_SCAN_DOWNLOAD_TIMEOUT_MS=30000
CLAMAV_SCAN_TIMEOUT_MS=200000
CLAMAV_MAX_STREAM_BYTES=10485760
SIMSA_BULK_OCR_ENABLED=false
SIMSA_ADVANCED_ARCHIVE_WORKFLOWS_ENABLED=false
SIMSA_LETTER_PDF_PREFILL_ENABLED=true
SIMSA_DEADLINE_DIGEST_ENABLED=false
SRIKANDI_ENABLED=false
GOOGLE_OAUTH_ENABLED=true
GOOGLE_PENDING_SIGNUP_ENABLED=true
```

Flag `SIMSA_VERCEL_METADATA_ENABLED` harus tidak aktif. Simpan `DATABASE_URL` untuk `simsa_api`, `BETTER_AUTH_SECRET`, token **store Blob privat**, `MALWARE_WORKER_DATABASE_URL` untuk `simsa_worker`, dan `MALWARE_SCAN_DISPATCH_TOKEN` acak minimal 43 karakter base64url hanya pada environment Production backend. Akun API dan worker harus menunjuk database serta endpoint Neon direct yang sama. Jangan memberikan kredensial migrator/owner kepada runtime. `FRONTEND_URL` dan `BETTER_AUTH_URL` menunjuk origin frontend HTTPS yang sama; frontend memproksi API ke backend dan tidak menerima rahasia database/worker melalui `VITE_*`.

Login Google tetap menggunakan **Better Auth**. Pertahankan `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET` yang valid pada backend, lalu aktifkan `GOOGLE_OAUTH_ENABLED=true` dan redeploy Production. Daftarkan **`https://simsa-frontend.vercel.app/api/auth/callback/google`** sebagai Authorized redirect URI pada klien OAuth Google yang sama; `FRONTEND_URL` dan `BETTER_AUTH_URL` tetap `https://simsa-frontend.vercel.app`. Tidak diperlukan kredensial Google pada frontend. Tombol mengikuti `/api/capabilities` saat halaman dimuat, sehingga halaman lama perlu dimuat ulang setelah aktivasi. Ikuti [konfigurasi Google Better Auth](https://better-auth.com/docs/authentication/google) ketika mengganti domain.

Dengan `GOOGLE_PENDING_SIGNUP_ENABLED=true` (nilai Production), login Google pertama dengan email terverifikasi yang belum terdaftar membuat akun pending: peran `user`, tanpa unit kerja, dan tanpa akses arsip, surat, atau API bisnis lain. Super Admin menyetujuinya di **Manajemen Pengguna** (filter **Menunggu persetujuan**) dengan menetapkan peran dan unit secara eksplisit; klien tidak dapat memilih peran atau unit sendiri. Akun yang sudah dibuat administrator dengan email yang sama tetap memakai peran dan unitnya. Bila flag bernilai `false` (bawaan), Google hanya mengautentikasi akun yang sudah dibuat administrator. Pendaftaran email publik dan penggabungan akun dengan email berbeda tetap ditolak. Uji pengalihan ke Google serta callback sampai sesi SIMSA terbentuk; tampilnya tombol atau halaman pemilihan akun Google saja belum membuktikan login selesai. Konfigurasi tahap metadata tanpa OAuth di bawah adalah pilihan terpisah dan tidak menggantikan konfigurasi Production ini.

Daftar periksa klien OAuth di Google Cloud Console, pada proyek pemilik `GOOGLE_CLIENT_ID`:

- **User type**: **External**, agar akun Google di luar satu organisasi Workspace dapat masuk.
- **Publishing status**: **In production**. Status *Testing* hanya menerima akun yang terdaftar sebagai test user, sehingga pengguna lain gagal di halaman Google sebelum mencapai SIMSA.
- **Authorized domains**: memuat domain origin frontend.
- **Authorized redirect URI** pada klien OAuth jenis Web application: tepat `https://<origin frontend>/api/auth/callback/google`, dengan origin yang sama seperti `FRONTEND_URL` dan `BETTER_AUTH_URL` serta tanpa garis miring di akhir.
- Scope yang dipakai hanya `openid`, `email`, dan `profile`.

Email tidak dikirim di Production, jadi tidak ada tautan reset kata sandi. Pengguna yang lupa kata sandi meminta Super Admin memakai **Atur Ulang Kata Sandi** di Manajemen Pengguna; pengguna yang masih dapat masuk mengganti kata sandi sendiri di **Pengaturan → Profil → Ubah Kata Sandi**.

Jika proyek masih memiliki `BLOB_READ_WRITE_TOKEN` dari store lama, sambungkan store privat dengan prefix `SIMSA_PRIVATE_BLOB`, khusus Production, dan aktifkan read/write token pada koneksi. Handler API dan worker memilih `SIMSA_PRIVATE_BLOB_READ_WRITE_TOKEN` sebelum mengimpor storage; alias yang kosong atau rusak ditolak tanpa memakai token lama sebagai pengganti. Preview membuang alias tanpa membaca nilainya. Store lama dan variabelnya tetap tersedia di pengaturan Vercel; penyesuaian hanya berlaku pada environment proses rilis baru.

Login Neon worker bersifat opsional dan tidak mengubah grant tabel yang sudah ditinjau. `scripts/neon-worker.mjs provision --apply` memerlukan env privat dengan pin target, admin terpisah dan `NEON_WORKER_DATABASE_URL`; perintah menolak akun worker yang sudah ada dan tidak mereset password. `verify` menggunakan akun worker untuk memeriksa identitas dan batas akses. Setelah pemulihan database pada target baru, provision kembali akun ini memakai kredensial baru sebelum mengaktifkan worker; kredensial runtime tidak disalin ke backup database.

Fungsi `/api/internal-malware-scan` menolak Preview sebelum membaca rahasia, memeriksa token internal sebelum mengimpor database/engine, lalu memakai koneksi `simsa_worker`. Handler API biasa menghapus variabel koneksi worker sebelum memuat aplikasi. Request worker menggunakan OIDC **Trusted Sources** untuk proyek dan environment yang sama serta token internal terpisah; jangan menonaktifkan Deployment Protection. Konfigurasi self-project `simsa-backend` telah diperiksa di dashboard pada 12 September 2026 tanpa perubahan akses.

Upload yang telah commit membangunkan worker melalui `waitUntil`. Antrean tetap disimpan dalam database; `waitUntil` bukan antrean persisten. Advisory lock membatasi pemindaian menjadi satu pekerjaan lintas instance dan hasil hanya diterapkan bila lease, locator, generation, hash, ukuran serta bukti definisi masih cocok. Respons penjadwalan tidak membuat berkas bersih. Bila wake gagal atau semua retry selesai, pengguna berwenang dapat memilih **Lanjutkan pemeriksaan**; endpoint recovery menjalankan auth, role, ACL dan rate limit lagi.

Build Production native memasukkan paket ClamAV yang dipatok dan diverifikasi, sertifikat serta tiga definisi resmi. Proses terisolasi membatasi waktu, memori, output dan environment. Definisi diverifikasi ulang oleh Freshclam setelah 24 jam; kegagalan pembaruan mempertahankan karantina. Bukti readiness memakai verifikasi engine/definisi nyata, sehingga idle worker tidak diwajibkan mengirim heartbeat setiap menit. Uji sintetis terpisah tidak mengubah status berkas aplikasi dan tidak menggantikan uji login–unggah–pindai–unduh privat di Production.

Untuk kegagalan startup atau pemindaian, log menjawab dua pertanyaan: tahap mana yang gagal, dan apakah penyebabnya konfigurasi, impor paket, koneksi database, atau engine. Buka Runtime Logs pada deployment yang melayani request, lalu pilih Request ID dari respons gagal. Log bootstrap memuat `stage` serta tipe/kode/alasan yang berasal dari daftar tetap; pesan error, stack lengkap, URL database, token, dan isi dokumen tidak dicatat. Respons publik tetap generik.

Jika `/health` mengembalikan `application_initialization_failed`, periksa log `application_import` dan konfigurasi atau paket yang ditunjuk kode terkontrol. Jika worker mengembalikan `unavailable`, periksa tahap `environment_validation`, `dependency_import`, `database_connect`, `role_check`, `queue_process`, `engine_health`, atau `heartbeat`. Koreksi penyebab lalu jalankan ulang pemeriksaan; jangan mengubah status karantina secara manual atau menonaktifkan perlindungan akses untuk mengatasi error.

Backend tidak lagi memuat `firebase-admin`, alasan awal pengaturan `NODE_OPTIONS=--experimental-require-module` pada backend Production. Nilai yang sudah terpasang tidak berbahaya; hapus hanya setelah kandidat deployment tanpa opsi tersebut lolos uji asap login, unggah, dan ekspor.

## Tahap metadata dengan login nyata

Tahap terbatas ini menyimpan data nyata melalui Better Auth/PostgreSQL dan tetap memakai mode `full/internal`. Unggah/unduh berkas, OCR, dan integrasi SRIKANDI tidak dinyatakan aktif. Ini tidak memenuhi permintaan arsip digital lengkap hingga infrastrukturnya tersedia.

Pada **backend**, tetapkan nilai nonrahasia berikut secara eksplisit:

```dotenv
SIMSA_VERCEL_METADATA_ENABLED=true
NODE_ENV=production
TRUST_PROXY_HOPS=1
APP_PROFILE=internal
SIMSA_APP_MODE=full
SIMSA_CLOUD_PLATFORM=local
AUTH_PROVIDER=better-auth
OBJECT_STORAGE_PROVIDER=disabled
GOOGLE_OAUTH_ENABLED=false
MALWARE_SCANNER_MODE=disabled
MALWARE_SCAN_WORKER_ENABLED=false
MALWARE_SCAN_WORKER_RUNTIME=external
SRIKANDI_ENABLED=false
DB_POOL_MAX=3
DB_CONNECT_TIMEOUT_MS=15000
```

`VERCEL=1` dan `VERCEL_ENV` berasal dari platform. Untuk Production, masukkan `DATABASE_URL`, `BETTER_AUTH_SECRET` (acak kriptografis, minimal 32 karakter), `FRONTEND_URL`, dan `BETTER_AUTH_URL` lewat pengaturan rahasia platform. Kedua URL aplikasi harus sama persis, berupa origin HTTPS tanpa path/trailing slash. Jangan mencetak atau menaruh nilai rahasia dalam Git, URL browser, maupun argumen CLI. Kosongkan `COOKIE_DOMAIN`, `ADDITIONAL_TRUSTED_ORIGINS`, `PGOPTIONS`, `SIMSA_FRONTEND_DIST`, `DB_HOST`, `CLOUD_SQL_UNIX_SOCKET`, serta konfigurasi penyimpanan lama. Backend menolak kombinasi yang bertentangan sebelum impor aplikasi/database.

Pada **frontend**, tetapkan `SIMSA_VERCEL_METADATA_ENABLED=true` dan `API_PROXY_ORIGIN` ke backend lingkungan yang tepat. Build otomatis mematok mode full, profil internal, Better Auth, storage disabled, SRIKANDI false, serta API same-origin; hasilnya `frontend/dist-vercel-metadata`. Jangan meletakkan database/secret pada variabel `VITE_*`.

Preview memerlukan `SIMSA_PREVIEW_ENABLED=true` serta empat sumber tersendiri: `PREVIEW_DATABASE_URL`, `PREVIEW_BETTER_AUTH_SECRET`, `PREVIEW_FRONTEND_URL`, `PREVIEW_BETTER_AUTH_URL`. Database, secret, dan origin tidak boleh memakai nilai Production yang diwarisi. SMTP dikosongkan pada Preview metadata agar tindakan uji tidak mengirim email melalui kredensial Production. Frontend Preview tetap memerlukan API proxy ke alias branch backend yang sesuai dan `BACKEND_VERCEL_PROTECTION_BYPASS` bila dilindungi Vercel. Tidak adanya sumber Preview menghasilkan respons tidak tersedia; flag metadata tidak melewati isolasi.

## Verifikasi dan batas yang tersisa

Jalankan tes terarah `node --test scripts/vercel-deployment.test.mjs`, tes backend `database-pool-config`, `vercel-preview-runtime`, dan `cloud-platform.config`, serta tes frontend `vercel-config`. Verifikasi artefak `simsa-build.json` menunjukkan `mode=full`, `syntheticDataOnly=false`, `authProvider=better-auth`, `storageProvider=disabled`, dan `api=same-origin`. Kemudian gunakan pemeriksaan HTTP terautentikasi terhadap domain tujuan: session cookie, penolakan tanpa izin, create/read/update metadata, audit, logout, dan penolakan file ketika storage disabled. Tes lokal/build tidak membuktikan deployment cloud berhasil.

Menurut [dokumentasi Node Vercel](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions), Node 24 tersedia. Handler Express default didukung tanpa adapter tambahan dan respons Node dapat di-stream ([panduan Express](https://vercel.com/kb/guide/ship-a-express-app-on-vercel)). Handler API dan fungsi pemindai memakai batas 300 detik per invocation (`maxDuration` di `backend/api/index.js`, `backend/api/internal-malware-scan.js`, dan `backend/vercel.json`); angka itu dipilih saat produksi masih memakai paket Hobby dengan Fluid Compute dan tetap dipakai di paket Pro. Batas payload request dan response biasa adalah 4,5 MB, tetapi **respons streaming tidak terkena batas ukuran tersebut**; batas durasi tetap berlaku ([panduan ukuran payload](https://vercel.com/kb/guide/how-to-bypass-vercel-body-size-limit-serverless-functions)).

Ukuran paket fungsi standar tidak terkompresi adalah 250 MB untuk Node. Vercel juga menyediakan Large Functions beta hingga 5 GB pada runtime/proyek yang memenuhi syarat dengan Fluid Compute dan Active CPU; proyek lama mungkin perlu opt-in. Jadi 250 MB bukan batas universal setiap konfigurasi. Build aktual platform tetap harus membuktikan dukungan, ukuran paket dan dependensi PDF/native; build lokal tidak membuktikan tracing Linux ([batas Functions](https://vercel.com/docs/functions/limitations)).

JSON aplikasi dan hasil ekspor yang dikirim sekaligus tetap bisa melewati batas platform walaupun jumlah baris sudah dibatasi. Gunakan filter ekspor dan CSV berukuran kecil. Jalur surat yang ada menggunakan SDK client Blob dengan `access: 'private'`, multipart untuk berkas di atas 4 MiB, serta token server dengan batas 10 MiB: isi berkas dikirim langsung dari browser ke Blob, sehingga tidak melewati batas request fungsi. Callback dan registrasi tetap harus berhasil. Unduhan/pratinjau menggunakan streaming melalui API setelah pemeriksaan izin, status karantina/integritas, dan audit; pembatalan koneksi browser menutup permintaan/stream penyimpanan. Ini tidak memerlukan URL publik, signed URL, atau Range untuk mengatasi batas 4,5 MB. Tes server lokal membuktikan transfer utuh 10 MiB, tetapi penerimaan di deployment nyata masih harus menguji unggah, callback, pemindaian, pratinjau, dan unduh. Profil metadata di atas tetap menonaktifkan berkas; infrastruktur penyimpanan privat dan worker antivirus harus tersedia sebelum fitur ini diaktifkan. Pool lifecycle mengikuti [panduan koneksi Vercel](https://vercel.com/kb/guide/connection-pooling-with-functions), tanpa mengubah password hashing, transaksi, atau advisory lock.

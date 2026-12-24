import {
    Archive,
    Clock3,
    FileCheck2,
    FolderTree,
    KeyRound,
    Mail,
    Reply,
    Rocket,
    RotateCcw,
    Scale,
    Search,
    Send,
    ShieldCheck,
} from 'lucide-react'
import { PASSWORD_MIN_LENGTH } from '@/lib/password-policy'
import { ADMIN_AND_AUDITOR_ROLES, ADMIN_ROLES, ROLE_LABELS as BASE_ROLE_LABELS } from '@/lib/role-access'

// Situs panduan lengkap (docs-site/, docusaurus.config.js `url`).
export const ALAMAT_PANDUAN_LENGKAP = 'https://simsa-atrbpn.vercel.app'

export const ALL_ROLES = ['super_admin', 'admin_unit', 'admin_dirjen', 'admin_sesditjen', 'staff', 'auditor']
const STAFF_AND_ADMIN = ADMIN_ROLES
const ADMIN_AND_AUDITOR = ADMIN_AND_AUDITOR_ROLES

export const ROLE_LABELS = {
    semua: 'Semua peran',
    ...BASE_ROLE_LABELS,
}

export const CATEGORIES = [
    { value: 'semua', label: 'Semua topik' },
    { value: 'dasar', label: 'Mulai' },
    { value: 'surat', label: 'Surat' },
    { value: 'arsip', label: 'Arsip' },
    { value: 'retensi', label: 'Retensi & JRA' },
    { value: 'layanan', label: 'Layanan' },
    { value: 'pengawasan', label: 'Pengawasan' },
]

// Setiap topik hanya memuat ringkasan. Langkah lengkap beserta gambar ada di
// situs panduan (docs-site/); `docs` menunjuk halamannya dan diperiksa oleh
// UserGuide.test.jsx terhadap berkas di docs-site/docs.
export const GUIDE_SECTIONS = [
    {
        id: 'mulai-inventaris-internal',
        category: 'dasar',
        title: 'Mulai inventaris arsip internal',
        summary: 'Catat metadata dan lokasi arsip fisik, lalu temukan kembali tanpa harus mengunggah hasil pindai.',
        icon: Archive,
        roles: ALL_ROLES,
        keywords: ['mulai', 'inventaris', 'fisik', 'csv', 'xlsx', 'excel', 'impor', 'tambah arsip', 'filing cabinet', 'laci', 'folder', 'lokasi', 'akun', 'unit kerja', 'srikandi'],
        points: [
            'Admin mencatat surat melalui formulir atau Impor CSV/XLSX, dan arsip yang sudah ada melalui Tambah Arsip atau Impor CSV di Arsip Aktif.',
            'No. Filing Cabinet, No. Laci, dan No. Folder diisi saat mengarsipkan atau ikut diimpor, sehingga berkas fisik dapat ditemukan kembali.',
            'Inventaris dapat dicatat tanpa lampiran digital. Akun atau koneksi SRIKANDI tidak diperlukan.',
        ],
        docs: [
            { label: 'Mulai Inventaris Internal', path: '/mulai-inventaris-internal' },
            { label: 'Menambah arsip tanpa surat', path: '/siklus-arsip/arsip-aktif#menambah-arsip-tanpa-surat' },
        ],
        action: { label: 'Buka Arsip Aktif', to: '/arsip/masuk' },
    },
    {
        id: 'masuk-dan-navigasi',
        category: 'dasar',
        title: 'Masuk dan mengenali aplikasi',
        summary: 'Login, membaca Dashboard, memakai sidebar, breadcrumb, dan pencarian.',
        icon: Rocket,
        roles: ALL_ROLES,
        keywords: ['login', 'google', 'dashboard', 'sidebar', 'menu', 'navigasi', 'pencarian', 'breadcrumb'],
        points: [
            'Buka SIMSA di https://simsa-frontend.vercel.app dan masuk dengan email serta kata sandi akun pribadi. Login Google digunakan hanya jika telah diaktifkan administrator.',
            'Dashboard menampilkan ringkasan pekerjaan sesuai unit kerja dan kewenangan Anda. Sidebar dipakai untuk berpindah fitur; di layar kecil, buka lewat tombol menu di bagian atas.',
            'Jika suatu menu tidak terlihat, periksa peran akun Anda atau hubungi administrator.',
        ],
        docs: [
            { label: 'Login email dan kata sandi', path: '/akses-simsa/login-email-password' },
            { label: 'Mengenal Dashboard', path: '/tutorial-dasar/mengenal-dashboard' },
            { label: 'Navigasi sidebar', path: '/tutorial-dasar/navigasi-sidebar' },
        ],
        action: { label: 'Buka Dashboard', to: '/' },
    },
    {
        id: 'ganti-kata-sandi',
        category: 'dasar',
        title: 'Mengganti kata sandi',
        summary: 'Ganti kata sandi awal dari administrator melalui Pengaturan › Profil.',
        icon: KeyRound,
        roles: ALL_ROLES,
        keywords: ['kata sandi', 'password', 'ganti kata sandi', 'ubah kata sandi', 'profil', 'pengaturan', 'akun', 'google'],
        points: [
            'Buka menu akun di kanan atas, pilih Pengaturan, lalu isi kartu Ubah Kata Sandi pada tab Profil.',
            `Kata sandi baru minimal ${PASSWORD_MIN_LENGTH} karakter. Setelah diubah, sesi SIMSA di perangkat lain ditutup.`,
            'Akun yang masuk dengan Google tidak memiliki kata sandi SIMSA.',
        ],
        docs: [
            { label: 'Ubah kata sandi', path: '/administrasi/settings#ubah-kata-sandi' },
        ],
        action: { label: 'Buka Pengaturan', to: '/settings' },
    },
    {
        id: 'surat-masuk-keluar',
        category: 'surat',
        title: 'Mengelola surat masuk dan keluar',
        summary: 'Admin mencatat metadata surat melalui formulir atau impor CSV dan menelusurinya kembali.',
        icon: Mail,
        roles: ADMIN_ROLES,
        keywords: ['surat masuk', 'surat keluar', 'distribusi', 'metadata', 'lampiran', 'csv', 'xlsx', 'excel', 'google sheets', 'impor', 'pratinjau', 'sinkron', 'tanggal diterima', 'sifat', 'klasifikasi keamanan', 'terbatas', 'rahasia'],
        points: [
            'Cari dahulu nomor atau perihalnya agar surat tidak tercatat ganda, lalu catat melalui formulir atau Impor CSV/XLSX: pilih satu unit kerja, periksa Pratinjau, lalu Impor.',
            'Sifat surat masuk sekaligus menjadi klasifikasi keamanannya. Rahasia dan Sangat Rahasia hanya dapat ditetapkan atau diimpor oleh Super Admin.',
            'Surat Terbatas, Rahasia, atau Sangat Rahasia hanya dapat dibuka atau diubah dengan persetujuan akses berjangka, juga oleh pencatatnya.',
        ],
        docs: [
            { label: 'Surat Masuk', path: '/manajemen-surat/surat-masuk' },
            { label: 'Surat Keluar', path: '/manajemen-surat/surat-keluar' },
            { label: 'Aturan impor CSV/XLSX', path: '/panduan-pengguna#impor-daftar-csv-atau-xlsx' },
        ],
        action: { label: 'Buka Surat Masuk', to: '/surat/masuk' },
    },
    {
        id: 'persetujuan-surat-keluar',
        category: 'surat',
        title: 'Persetujuan surat keluar sebelum diarsipkan',
        summary: 'Surat keluar diajukan, disetujui, lalu baru dapat diarsipkan; beberapa surat dapat diproses sekaligus.',
        icon: Send,
        roles: ADMIN_ROLES,
        keywords: ['persetujuan', 'ajukan persetujuan', 'setujui', 'tolak', 'penyetuju', 'arsipkan', 'surat keluar', 'massal', 'perlu perbaikan', 'draft'],
        points: [
            'Surat keluar yang baru dicatat berstatus Draft. Pembuat menekan Ajukan Persetujuan dan memilih penyetuju; penyetuju memilih Setujui atau Tolak, dan penolakan wajib disertai catatan.',
            'Tombol Arsipkan baru muncul setelah surat berstatus Disetujui. Beberapa surat dapat diajukan atau disetujui sekaligus dari daftar Surat Keluar.',
        ],
        docs: [
            { label: 'Persetujuan internal surat keluar', path: '/manajemen-surat/surat-keluar#persetujuan-internal-surat-keluar' },
        ],
        action: { label: 'Buka Surat Keluar', to: '/surat/keluar' },
    },
    {
        id: 'tindak-lanjut-surat',
        category: 'surat',
        title: 'Menu Tindak Lanjut',
        summary: 'Membalas, membuat nota dinas, mendisposisikan, atau menautkan surat langsung dari halaman detailnya.',
        icon: Reply,
        roles: ADMIN_ROLES,
        keywords: ['tindak lanjut', 'balas', 'saya balas', 'nota dinas', 'nd penjelas', 'disposisi', 'terima disposisi', 'penyelesaian', 'rangkaian', 'tautkan', 'cetak disposisi', 'lembar disposisi'],
        points: [
            'Tombol Tindak Lanjut ada di detail surat masuk dan surat keluar. Pilihan yang tampil mengikuti kewenangan Anda atas surat itu.',
            'Saya Balas dan Buat Nota Dinas membuka formulir Tambah Surat Keluar dengan Nomor Referensi surat asal yang sudah terisi. Disposisi ke Direktorat mengirim surat masuk ke unit tujuan.',
        ],
        docs: [
            { label: 'Membalas surat masuk', path: '/manajemen-surat/surat-masuk#membalas-surat-masuk' },
            { label: 'Distribusi dan disposisi', path: '/manajemen-surat/distribusi' },
        ],
        action: { label: 'Buka Surat Masuk', to: '/surat/masuk' },
    },
    {
        id: 'lacak-surat',
        category: 'surat',
        title: 'Lacak Surat',
        summary: 'Menelusuri surat masuk dan keluar beserta alur tindak lanjutnya dalam satu pencarian.',
        icon: Search,
        roles: ALL_ROLES,
        keywords: ['lacak', 'lacak surat', 'telusur', 'rangkaian', 'berkas rangkaian', 'berkas alur surat', 'meja kerja', 'perlu dilengkapi', 'nomor surat', 'alur surat'],
        points: [
            'Buka Surat › Lacak Surat di sidebar, lalu ketik nomor surat atau kata dalam perihal.',
            'Tab Berkas Alur Surat menampilkan alur surat yang dapat Anda lihat. Tab Perlu Dilengkapi menampilkan surat, alur surat, dan berkas arsip yang belum lengkap.',
        ],
        docs: [
            { label: 'Alur Surat dan Lacak Surat', path: '/manajemen-surat/rangkaian-surat#melacak-rangkaian' },
        ],
        action: { label: 'Buka Lacak Surat', to: '/surat/lacak' },
    },
    {
        id: 'surat-terhapus',
        category: 'surat',
        title: 'Menemukan surat yang terhapus',
        summary: 'Super Admin dapat melihat dan memulihkan surat yang sudah dihapus.',
        icon: RotateCcw,
        roles: ['super_admin'],
        keywords: ['terhapus', 'surat terhapus', 'hapus', 'pulihkan', 'kembalikan surat', 'super admin', 'nomor agenda', 'nomor urut'],
        points: [
            'Hanya Super Admin yang dapat melihat dan memulihkannya: buka Surat Masuk atau Surat Keluar, lalu pilih tab Surat Terhapus di atas daftar.',
            'Tekan Pulihkan dan isi alasannya. Surat kembali dengan nomor semula; pemulihan tidak dapat dilakukan selama nomor agenda atau nomor urutnya dipakai surat lain.',
        ],
        docs: [
            { label: 'Memulihkan surat yang terhapus', path: '/manajemen-surat/surat-masuk#memulihkan-surat-yang-terhapus' },
        ],
        action: { label: 'Buka Surat Masuk', to: '/surat/masuk' },
    },
    {
        id: 'arsip-aktif',
        category: 'arsip',
        title: 'Menemukan dan memeriksa arsip aktif',
        summary: 'Menelusuri arsip, membaca detail, klasifikasi, lokasi, dan status siklus hidup.',
        icon: Archive,
        roles: STAFF_AND_ADMIN,
        keywords: ['arsip aktif', 'detail arsip', 'klasifikasi', 'lokasi', 'status', 'ubah metadata'],
        points: [
            'Buka Arsip Aktif, lalu cari dengan nomor atau perihal dan filter yang spesifik.',
            'Halaman detail memuat metadata, klasifikasi, berkas, lokasi simpan, dan informasi retensi arsip.',
        ],
        docs: [
            { label: 'Arsip Aktif', path: '/siklus-arsip/arsip-aktif' },
        ],
        action: { label: 'Buka Arsip Aktif', to: '/arsip/keluar' },
    },
    {
        id: 'pemberkasan-dosir',
        category: 'arsip',
        title: 'Map Perkara (Dosir) dan lokasi simpan',
        summary: 'Mengelompokkan arsip dalam dosir dan mencatat lokasi penyimpanan fisik.',
        icon: FolderTree,
        roles: ADMIN_ROLES,
        keywords: ['dosir', 'map perkara', 'pemberkasan', 'berkas', 'lokasi simpan', 'fisik', 'filing cabinet', 'laci', 'folder'],
        points: [
            'Dosir mengelompokkan arsip dari urusan atau kegiatan yang sama, bukan hanya karena judulnya mirip.',
            'Catat lokasi simpan fisik secara konsisten agar rekod digital dapat ditelusuri ke medianya.',
        ],
        docs: [
            { label: 'Dosir', path: '/siklus-arsip/dosir' },
            { label: 'Lokasi simpan', path: '/layanan-fisik/lokasi-simpan' },
        ],
        action: { label: 'Buka Dosir', to: '/dosir' },
    },
    {
        id: 'klasifikasi-jra',
        category: 'retensi',
        title: 'Klasifikasi Arsip dan Jadwal Retensi Arsip (JRA)',
        summary: 'Memilih aturan yang berlaku dan menjaga histori ketika pedoman berubah.',
        icon: Clock3,
        roles: ADMIN_ROLES,
        keywords: ['jra', 'jadwal retensi', 'klasifikasi', 'aktif', 'inaktif', 'nasib akhir', 'versi aturan', 'katalog'],
        points: [
            'Pilih klasifikasi menurut fungsi atau kegiatan yang menghasilkan arsip, lalu cocokkan uraian JRA-nya; jangan menentukan retensi hanya dari judul dokumen.',
            'Katalog berlaku untuk seluruh unit. Versi baru disiapkan dan diaktifkan oleh Super Admin, dan histori aturan lama tidak diubah.',
        ],
        docs: [
            { label: 'Klasifikasi arsip dan JRA', path: '/panduan-pengguna#8-klasifikasi-arsip-dan-jra' },
            { label: 'Versi aturan', path: '/administrasi/versi-aturan' },
        ],
        actionByRole: {
            super_admin: { label: 'Kelola Katalog Aturan', to: '/master/regulatory-rules' },
            admin_unit: { label: 'Buka Surat Masuk', to: '/surat/masuk' },
            admin_dirjen: { label: 'Buka Surat Masuk', to: '/surat/masuk' },
            admin_sesditjen: { label: 'Buka Surat Masuk', to: '/surat/masuk' },
        },
    },
    {
        id: 'tata-kelola-retensi',
        category: 'retensi',
        title: 'Tata kelola retensi dan penilaian',
        summary: 'Verifikasi pemicu, appraisal, legal hold, dan keputusan akhir yang dapat diaudit.',
        icon: Scale,
        roles: ADMIN_AND_AUDITOR,
        keywords: ['pemicu retensi', 'verifikasi', 'appraisal', 'legal hold', 'musnah', 'permanen', 'review'],
        points: [
            'Verifikasi pemicu retensi berdasarkan bukti, dan catat appraisal menurut JRA yang berlaku. Pengusul dan pemeriksa harus petugas berbeda bila alur meminta pemeriksaan independen.',
            'Arsip yang terkena legal hold tidak boleh dilanjutkan ke pemusnahan.',
        ],
        docs: [
            { label: 'Retensi, appraisal, pemicu, dan legal hold', path: '/panduan-pengguna#9-retensi-appraisal-pemicu-dan-legal-hold' },
            { label: 'Manajemen Retensi', path: '/siklus-arsip/manajemen-retensi' },
        ],
        action: { label: 'Buka Tata Kelola Retensi', to: '/retention-governance' },
    },
    {
        id: 'penyusutan-penyerahan',
        category: 'retensi',
        title: 'Penyusutan dan penyerahan arsip permanen',
        summary: 'Menindaklanjuti keputusan retensi dengan bukti dan pemisahan kewenangan.',
        icon: FileCheck2,
        roles: ADMIN_ROLES,
        keywords: ['penyusutan', 'pemusnahan', 'penyerahan', 'permanen', 'manifest', 'bukti', 'legal hold', 'berita acara'],
        points: [
            'Mulai hanya dari arsip yang keputusan akhirnya sudah sah dan tidak sedang terkena legal hold.',
            'Serah-terima dan penerimaan dilakukan oleh pejabat berbeda. Bila proses harus dibatalkan, gunakan alur pembatalan agar alasan dan riwayatnya tetap tercatat.',
        ],
        docs: [
            { label: 'Penyusutan', path: '/siklus-arsip/penyusutan' },
            { label: 'Manifest penyerahan permanen', path: '/panduan-pengguna#manifest-penyerahan-permanen' },
        ],
        action: { label: 'Buka Penyusutan', to: '/penyusutan' },
        optionalModule: 'advancedArchiveWorkflows',
        moduleOff: {
            summary: 'Modul Penyusutan belum diaktifkan. Pemindahan dan pemusnahan arsip dilakukan di luar SIMSA.',
            points: [
                'Ikuti prosedur penyusutan yang berlaku di unit Anda; SIMSA hanya menyediakan data pendukungnya, misalnya daftar arsip yang masa retensinya sudah atau hampir habis di Manajemen Retensi.',
                'Draf berita acara pemusnahan tanpa nomor (nomor diisi manual) dapat dicetak dari Manajemen Retensi melalui tombol Generate Berita Acara.',
                'Penyerahan arsip permanen tetap dicatat di Tata Kelola Retensi, tab Penyerahan Permanen.',
            ],
            docs: [
                { label: 'Manajemen Retensi', path: '/siklus-arsip/manajemen-retensi#tindakan-pada-halaman-ini' },
                { label: 'Penyusutan', path: '/siklus-arsip/penyusutan' },
            ],
            action: { label: 'Buka Manajemen Retensi', to: '/retention' },
        },
    },
    {
        id: 'akses-dan-layanan',
        category: 'layanan',
        title: 'Permintaan akses dan layanan arsip',
        summary: 'Menggunakan arsip secara terkendali tanpa mengubah rekod sumber.',
        icon: KeyRound,
        roles: ALL_ROLES,
        keywords: ['akses', 'persetujuan akses', 'minta akses', 'layanan', 'peminjaman', 'izin', 'rekod'],
        points: [
            'Ajukan permohonan di menu Persetujuan Akses Arsip bila arsip yang dibutuhkan tidak tersedia bagi akun Anda, dan jelaskan tujuan penggunaannya.',
            'Pengelola yang memiliki menu layanan atau peminjaman mencatat penyerahan dan pengembalian arsip pada proses terkait.',
        ],
        docs: [
            { label: 'Persetujuan Akses', path: '/administrasi/persetujuan-akses' },
            { label: 'Peminjaman', path: '/layanan-fisik/peminjaman' },
        ],
        action: { label: 'Buka Persetujuan Akses', to: '/record-access-grants' },
    },
    {
        id: 'audit-dan-laporan',
        category: 'pengawasan',
        title: 'Laporan dan jejak audit',
        summary: 'Mengawasi kegiatan, membaca histori, dan menindaklanjuti ketidaksesuaian.',
        icon: ShieldCheck,
        roles: ALL_ROLES,
        keywords: ['laporan', 'audit log', 'histori', 'pengawasan', 'akuntabilitas'],
        points: [
            'Laporan menampilkan data dan pekerjaan unit sesuai peran Anda.',
            'Audit Log hanya dapat dibuka Super Admin.',
        ],
        docs: [
            { label: 'Laporan', path: '/administrasi/laporan' },
            { label: 'Audit Log', path: '/administrasi/audit-log' },
        ],
        actionByRole: {
            super_admin: { label: 'Buka Audit Log', to: '/audit-log' },
            auditor: { label: 'Buka Tata Kelola Retensi', to: '/retention-governance' },
            admin_unit: { label: 'Buka Laporan', to: '/laporan' },
            admin_dirjen: { label: 'Buka Laporan', to: '/laporan' },
            admin_sesditjen: { label: 'Buka Laporan', to: '/laporan' },
            staff: { label: 'Buka Laporan', to: '/laporan' },
        },
    },
]

export const MENU_HARIAN_TU = [
    {
        menu: 'Surat Masuk',
        tujuan: '/surat/masuk',
        kapanDipakai: 'Setiap kali menerima surat baru. Gunakan PDF berteks agar formulir terisi otomatis, atau klik "Simpan & Arsipkan" bila surat langsung selesai.',
    },
    {
        menu: 'Distribusi',
        tujuan: '/distribusi',
        kapanDipakai: 'Saat mengirim, menerima, atau menandai disposisi antar unit kerja telah ditindaklanjuti.',
    },
    {
        menu: 'Surat Keluar',
        tujuan: '/surat/keluar',
        kapanDipakai: 'Saat membuat draf surat keluar, mengajukan persetujuan, atau menyetujui surat keluar unit.',
    },
    {
        menu: 'Arsip Aktif & Lacak Surat',
        tujuan: '/surat/lacak',
        kapanDipakai: 'Saat mencari nomor surat, melihat riwayat alur surat, atau mengecek lokasi ordner/boks fisik arsip.',
    },
]

export const BEDA_MENU_ARSIP = [
    ['Arsip Aktif', 'Daftar utama berkas arsip harian yang masih sering dipakai unit kerja (asal Surat Masuk, Surat Keluar, atau input manual).'],
    ['Dosir', 'Folder/map pengelompokan beberapa surat atau arsip yang membahas satu perkara/kegiatan yang sama.'],
    ['Arsip Elektronik', 'Pengelolaan khusus integritas file digital (checksum/hash) dan tindakan preservasi jangka panjang — dipakai berkala, bukan tiap surat.'],
    ['Layanan Arsip', 'Permohonan salinan atau permintaan akses arsip yang diajukan staf/unit lain.'],
    ['Peminjaman Arsip', 'Catatan serah-terima fisik berkas atau boks arsip yang dipinjam keluar dari ruang simpan beserta tanggal jatuh temponya.'],
]

export const ROLE_FLOWS = [
    {
        role: 'super_admin',
        title: 'Super Admin',
        description: 'Mengelola seluruh unit, pengguna, konfigurasi, katalog aturan, dan pengawasan aplikasi.',
        flow: ['Kelola pengguna dan unit', 'Siapkan sumber dan manifest aturan', 'Validasi dan aktifkan katalog', 'Pantau seluruh unit dan audit'],
    },
    {
        role: 'admin_unit',
        title: 'Admin Unit Kerja',
        description: 'Mengelola surat, arsip, retensi, penyimpanan, template, dan layanan pada unit yang ditetapkan Super Admin.',
        flow: ['Kelola surat unit', 'Klasifikasikan dan berkas-kan', 'Kelola retensi dan layanan', 'Pantau laporan unit'],
    },
]

export const GLOSSARY = [
    ['Klasifikasi Arsip', 'Kode dan struktur fungsi/kegiatan untuk mengelompokkan arsip secara konsisten.'],
    ['JRA', 'Jadwal Retensi Arsip: jangka simpan aktif dan inaktif beserta keterangan nasib akhirnya.'],
    ['Tanggal Mulai Hitung Retensi', 'Peristiwa yang menjadi awal perhitungan masa retensi dan perlu dasar yang dapat diverifikasi.'],
    ['Appraisal', 'Penilaian arsip sebelum keputusan tindak lanjut ditetapkan.'],
    ['Legal hold', 'Penahanan sementara tindakan penyusutan karena kebutuhan hukum, audit, atau pemeriksaan.'],
    ['Dosir', 'Himpunan arsip yang berkaitan dengan urusan, kegiatan, atau perkara yang sama.'],
    ['Penyusutan', 'Tindak lanjut terkendali berdasarkan JRA dan keputusan berwenang, termasuk pemindahan, pemusnahan, atau penyerahan.'],
    ['Manifest penyerahan', 'Daftar dan bukti terstruktur untuk proses penyerahan arsip permanen.'],
    ['Checksum / fixity', 'Nilai pemeriksaan untuk mendeteksi apakah isi berkas elektronik berubah.'],
    ['Tunjuk silang', 'Hubungan antarsatu arsip dengan arsip lain agar konteks dan penelusurannya terjaga.'],
]

export const TROUBLESHOOTING = [
    {
        problem: 'Tidak dapat login dengan email dan kata sandi',
        answer: 'Buka SIMSA dari alamat resmi https://simsa-frontend.vercel.app dan gunakan akun yang aktif. Periksa ejaan email serta kata sandi. Jika tertulis Origin tidak diizinkan, pastikan alamat di peramban persis https://simsa-frontend.vercel.app atau laporkan alamat halaman kepada operator; mengganti kata sandi tidak memperbaiki kesalahan alamat tersebut.',
    },
    {
        problem: 'Tidak dapat login dengan Google',
        answer: 'Pastikan memakai akun dinas yang aksesnya sudah diaktifkan, buka dari alamat resmi aplikasi, lalu coba kembali. Jika tetap gagal, kirimkan alamat email dan waktu kejadian kepada administrator—jangan mengirim kata sandi.',
    },
    {
        problem: 'Menu yang dibutuhkan tidak terlihat',
        answer: 'Menu mengikuti peran dan fitur yang diaktifkan. Pastikan Anda masuk dengan akun yang benar, lalu minta administrator memeriksa peran tanpa meminta perluasan akses yang tidak diperlukan.',
    },
    {
        problem: 'Menu unggah tidak tersedia',
        answer: 'Penyimpanan privat dan pemeriksaan file mungkin belum tersedia. Admin tetap dapat mencatat metadata atau mengimpor CSV untuk inventaris fisik. Jangan memasukkan tautan publik atau berkas kosong sebagai pengganti lampiran.',
    },
    {
        problem: 'Unggahan masih dikarantina atau tidak dapat dipilih',
        answer: 'Berkas baru dapat menunggu pemeriksaan keamanan dan integritas. Jangan mengunggah ulang berkali-kali; tunggu proses selesai atau hubungi administrator bila status tidak berubah.',
    },
    {
        problem: 'Data tidak muncul setelah disimpan',
        answer: 'Periksa notifikasi hasil simpan dan koneksi, lalu muat ulang halaman. Cari kembali dengan filter yang lebih luas sebelum membuat rekod baru agar tidak terjadi duplikasi.',
    },
    {
        problem: 'Baris impor surat masuk ditolak karena sifat atau klasifikasi keamanan',
        answer: 'Keterangan “Klasifikasi keamanan melebihi kewenangan pengguna…” berarti baris bersifat Rahasia atau Sangat Rahasia diimpor oleh Admin Unit Kerja, Admin Dirjen, atau Admin Sesditjen; baris seperti itu hanya dapat diimpor oleh Super Admin. Jangan menurunkan sifat pada sumber agar baris lolos; minta Super Admin mengimpor lembar yang sama atau mencatat surat itu melalui formulir surat masuk. Keterangan “Sifat surat tidak dikenal…” berlaku untuk semua pengguna, termasuk Super Admin: perbaiki penulisan sifat pada sumber sesuai dokumen aslinya, lalu impor ulang.',
        docs: { label: 'Aturan impor CSV/XLSX', path: '/panduan-pengguna#impor-daftar-csv-atau-xlsx' },
    },
    {
        problem: 'Sesi berakhir saat bekerja',
        answer: 'Aplikasi mengakhiri sesi yang tidak aktif selama 30 menit untuk keamanan. Masuk kembali, lalu buka lagi formulir surat atau dialog Arsipkan yang sedang diisi di tab yang sama: isian yang belum disimpan ditawarkan untuk dipulihkan. Isian tidak dapat dipulihkan bila tab sudah ditutup atau Anda menekan Keluar, dan berkas PDF yang sudah dipilih perlu dipilih ulang.',
    },
    {
        problem: 'Muncul pemberitahuan versi baru SIMSA',
        answer: 'Simpan dahulu pekerjaan yang sedang diisi, lalu tekan Muat ulang pada pemberitahuan. Halaman tidak dimuat ulang sendiri selama formulir surat atau dialog Arsipkan masih memuat isian yang belum disimpan.',
    },
    {
        problem: 'Unggah berkas PDF lama atau gagal',
        answer: 'Persentase unggahan tampil di bilah tombol di bagian bawah formulir surat selama berkas diunggah. Bila unggahan melewati batas waktu, periksa koneksi internet, kecilkan ukuran PDF (misalnya dengan fitur kompres PDF), pilih berkas yang sudah dikecilkan, lalu simpan kembali; isian formulir tetap ada.',
    },
    {
        problem: 'Formulir surat tidak terisi otomatis saat memilih berkas PDF hasil scan',
        answer: 'Fitur pengisian otomatis membaca lapisan teks di dalam PDF. Jika surat berasal dari mesin fotokopi/scanner sebagai gambar biasa tanpa teks, aktifkan opsi “Searchable PDF” atau “OCR” di pengaturan scanner kantor agar pindaian berikutnya langsung terisi otomatis. Untuk berkas yang sekarang, lanjutkan pengisian manual seperti biasa.',
    },
    {
        problem: 'Ingin memindahkan data register dari SRIKANDI tanpa mengetik ulang',
        answer: 'Ekspor register naskah masuk atau keluar dari SRIKANDI sebagai CSV atau Excel (.xlsx), lalu buka tombol Impor CSV/XLSX di halaman Surat Masuk atau Surat Keluar. SIMSA otomatis mengenali nama kolom ekspor SRIKANDI seperti Nomor Naskah, Tanggal Naskah, Hal, Instansi Pengirim, dan Sifat Naskah; Anda juga dapat mengunduh contoh template CSV langsung dari dialog impor.',
        docs: { label: 'Aturan impor CSV/XLSX', path: '/panduan-pengguna#impor-daftar-csv-atau-xlsx' },
    },
]

export const normalizeSearch = (value) => value.trim().toLocaleLowerCase('id-ID')

export const alamatPanduan = (path) => `${ALAMAT_PANDUAN_LENGKAP}${path}`

// Sama dengan sidebar: hanya nilai false eksplisit yang menandai modul mati.
export function resolveGuideSections(capabilities = {}) {
    return GUIDE_SECTIONS.map((section) => (
        section.optionalModule && capabilities[section.optionalModule] === false
            ? { ...section, ...section.moduleOff }
            : section
    ))
}

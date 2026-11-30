import { useEffect } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { ChevronRight, Home } from 'lucide-react';
import appConfig from '@/lib/app-config';

const routeNameMap = {
    'surat': 'Surat',
    'masuk': 'Masuk',
    'keluar': 'Keluar',
    'lainnya': 'Lainnya',
    'lacak': 'Lacak Surat',
    'tambah': 'Tambah',
    'arsip': 'Arsip',
    'laporan': 'Laporan',
    'audit-log': 'Audit Log',
    'record-access-grants': 'Persetujuan Akses Rekod',
    'integrations': 'Integrasi',
    'srikandi': 'SRIKANDI',
    'users': 'Manajemen Pengguna',
    'master': 'Master Data',
    'klasifikasi': 'Klasifikasi Arsip',
    'jra': 'Jadwal Retensi',
    'regulatory-rules': 'Versi Aturan',
    'retention-governance': 'Tata Kelola Retensi',
    'storage-locations': 'Lokasi Penyimpanan',
    'archive-lending': 'Peminjaman Arsip',
    'dosir': 'Pemberkasan (Dosir)',
    'retention': 'Manajemen Retensi',
    'bulk-upload': 'Unggah Massal',
    'panduan': 'Panduan Pengguna',
    'settings': 'Pengaturan',
    // Without an entry the fallback below turns the path segment into the label,
    // which gave "Not found", "Create" and "Monitoring operasional".
    'not-found': 'Halaman tidak tersedia',
    'create': 'Buat Baru',
    'monitoring-operasional': 'Monitoring Operasional',
    'layanan-arsip': 'Layanan Arsip',
    'arsip-vital': 'Arsip Vital',
    'arsip-terjaga': 'Arsip Terjaga',
    'arsip-elektronik': 'Arsip Elektronik',
    'tunjuk-silang': 'Tunjuk Silang',
};

// These prefixes organize routes; they do not have a page of their own.
const groupingPaths = new Set([
    '/surat', '/master', '/integrations', '/arsip/detail',
    '/surat/masuk/edit', '/surat/keluar/edit', '/formulir/cetak',
]);

// Helper to check if string is a UUID-like or numeric ID
const isId = (str) => {
    const uuidRegex = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
    const numericRegex = /^\d+$/;
    return uuidRegex.test(str) || (numericRegex.test(str) && str.length > 5);
};

// Nama satu ruas alamat, sama untuk remah roti dan judul tab.
function namaRuas(value) {
    if (routeNameMap[value]) return routeNameMap[value];
    if (isId(value)) return 'Detail';
    if (value === 'edit') return 'Edit';
    // Fallback: Capitalize first letter
    return value.charAt(0).toUpperCase() + value.slice(1).replace(/-/g, ' ');
}

export function Breadcrumbs() {
    const location = useLocation();
    const pathnames = location.pathname.split('/').filter((x) => x);

    // /arsip/detail/<id> dan /surat/masuk/edit/<id>: kata "Detail"/"Edit" sudah menamai halamannya,
    // jadi id di belakangnya tidak ditampilkan lagi sebagai "Detail" kedua.
    const crumbs = pathnames
        .map((value, index) => ({ value, to: `/${pathnames.slice(0, index + 1).join('/')}`, sebelum: pathnames[index - 1] }))
        .filter(({ value, sebelum }) => !(isId(value) && (sebelum === 'detail' || sebelum === 'edit')));

    // Judul tab mengikuti halaman, sehingga tab, riwayat peramban, dan pembaca
    // layar dapat membedakannya. Kembali ke nama aplikasi saat kerangka dilepas.
    const judulHalaman = crumbs.length === 0 ? 'Dashboard' : crumbs.map(({ value }) => namaRuas(value)).join(' \u203a ');
    useEffect(() => {
        document.title = `${judulHalaman} \u00b7 ${appConfig.name}`;
    }, [judulHalaman]);
    useEffect(() => () => { document.title = appConfig.name; }, []);

    if (pathnames.length === 0) {
        return null;
    }

    return (
        <nav aria-label="Breadcrumb" data-print-hidden="true" className="flex items-center space-x-2 text-sm text-muted-foreground mb-4 overflow-x-auto whitespace-nowrap pb-1">
            <Link to="/" className="hover:text-foreground transition-colors flex items-center gap-1">
                <Home className="h-4 w-4" />
                <span className="sr-only md:not-sr-only">Dashboard</span>
            </Link>

            {crumbs.map(({ value, to }, index) => {
                const isLast = index === crumbs.length - 1;

                const name = namaRuas(value);

                return (
                    <div key={to} className="flex items-center space-x-2">
                        <ChevronRight className="h-4 w-4 text-muted-foreground/50 flex-shrink-0" />
                        {isLast || groupingPaths.has(to) ? (
                            <span className={isLast ? 'font-medium text-foreground' : undefined} aria-current={isLast ? 'page' : undefined}>{name}</span>
                        ) : (
                            <Link to={to} className="hover:text-foreground transition-colors">
                                {name}
                            </Link>
                        )}
                    </div>
                );
            })}
        </nav>
    );
}

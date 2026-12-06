import { useEffect } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { ChevronRight, Home } from 'lucide-react';
import appConfig from '@/lib/app-config';
import { NAMA_HALAMAN } from '@/lib/nama-halaman';

// Nama halaman diambil dari peta yang sama dengan menu samping
// (lib/nama-halaman.js). Peta ini hanya untuk ruas yang bukan halaman menu,
// misalnya "tambah" pada /surat/masuk/tambah.
const routeNameMap = {
    'tambah': 'Tambah',
    // Without an entry the fallback below turns the path segment into the label,
    // which gave "Create".
    'create': 'Buat Baru',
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
function namaRuas(value, to) {
    if (Object.hasOwn(NAMA_HALAMAN, to)) return NAMA_HALAMAN[to];
    if (Object.hasOwn(routeNameMap, value)) return routeNameMap[value];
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
    const judulHalaman = crumbs.length === 0 ? NAMA_HALAMAN['/'] : crumbs.map(({ value, to }) => namaRuas(value, to)).join(' \u203a ');
    useEffect(() => {
        document.title = `${judulHalaman} \u00b7 ${appConfig.name}`;
    }, [judulHalaman]);
    useEffect(() => () => { document.title = appConfig.name; }, []);

    if (pathnames.length === 0) {
        return null;
    }

    return (
        <nav aria-label="Breadcrumb" data-print-hidden="true" className="flex items-center space-x-2 text-sm text-muted-foreground mb-4 overflow-x-auto whitespace-nowrap pb-1">
            <Link to="/" className="hover:text-foreground transition-colors flex items-center gap-1 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Home className="h-4 w-4" aria-hidden="true" />
                <span className="sr-only md:not-sr-only">{NAMA_HALAMAN['/']}</span>
            </Link>

            {crumbs.map(({ value, to }, index) => {
                const isLast = index === crumbs.length - 1;

                const name = namaRuas(value, to);

                return (
                    <div key={to} className="flex items-center space-x-2">
                        <ChevronRight className="h-4 w-4 text-muted-foreground/50 shrink-0" aria-hidden="true" />
                        {isLast || groupingPaths.has(to) ? (
                            <span className={isLast ? 'font-medium text-foreground' : undefined} aria-current={isLast ? 'page' : undefined}>{name}</span>
                        ) : (
                            <Link to={to} className="hover:text-foreground transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                {name}
                            </Link>
                        )}
                    </div>
                );
            })}
        </nav>
    );
}

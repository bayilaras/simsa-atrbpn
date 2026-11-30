import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '@/context/AuthContext';
import { resolveEffectiveUnitKerjaId } from '@/lib/unit-kerja-scope';
import { Link, useNavigate } from 'react-router-dom';
import { MailOpen, Plus, Search, Eye, Edit, Archive, Filter, ChevronDown, ChevronUp, X, FolderArchive, ArrowUpDown, Send, RefreshCw, Trash2, AlertCircle, Inbox, Calendar, MoreHorizontal, CheckCircle2, Building2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { DatePicker } from '@/components/ui/date-picker';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ExportButton } from '@/components/ExportButton';
import { canExportReports } from '@/lib/provisioning-access';
import { kunciSifatSuratMasuk, labelSifatSuratMasuk } from '@/lib/sifat-surat-masuk';
import { pesanGalat } from '@/lib/pesan-galat';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DaftarSuratTerhapus } from '@/components/surat/DaftarSuratTerhapus';
import { KABAG_LABELS } from '@/lib/disposisi-labels';
import { JENIS_NASKAH_DINAS } from '@/lib/jenis-naskah';
import { ACUAN_TANGGAL_BAWAAN, PILIHAN_URUTAN_SURAT_MASUK, URUTAN_BAWAAN, parameterAcuanTanggal, parameterUrutan } from '@/lib/urutan-daftar-surat';
import { useKeadaanDaftarAwal, useSimpanKeadaanDaftar } from '@/hooks/use-keadaan-daftar';
import { bilanganTersimpan, pilihanTersimpan, tanggalTersimpan, tanggalUntukDisimpan, teksTersimpan } from '@/lib/keadaan-daftar';
import { ImportFileDialog, ImportFromGDrive } from '@/components/surat/ImporSuratTertunda';
import { ArchiveDialog } from '@/components/ArchiveDialog';
import { DistributeDialog } from '@/components/DistributeDialog';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import {
    Pagination,
    PaginationContent,
    PaginationItem,
} from "@/components/ui/pagination";
import { TableSkeleton } from '@/components/skeletons';
import suratMasukService from '@/services/surat-masuk.service';
import { useDaftarUnitKerja } from '@/hooks/use-daftar-unit-kerja';
import { GagalMuatUnitKerja } from '@/components/GagalMuatUnitKerja';
import { format } from 'date-fns';
import { id as localeId } from 'date-fns/locale';
import { ambilDaftarTerakhir, simpanDaftarTerakhir } from '@/lib/daftar-terakhir';
import { KELAS_BARIS_LAMA, MemperbaruiDaftar } from '@/components/surat/MemperbaruiDaftar';
import { PageHeader } from '@/components/PageHeader'

// Generate year options
const currentYear = new Date().getFullYear();
const yearOptions = Array.from({ length: 10 }, (_, i) => currentYear - i);

// Pilihan "Disposisi Ke": unit tujuan disaring server lewat tabel disposisi,
// label tanpa unit (Kabag) lewat teks disposisi yang tersimpan.
function parameterDisposisi(nilai) {
    if (nilai?.startsWith('unit:')) return { disposisiUnitId: nilai.slice('unit:'.length) };
    if (nilai?.startsWith('label:')) return { disposisi: nilai.slice('label:'.length) };
    return {};
}

// Warna lencana sifat di daftar; Rahasia dan Sangat Rahasia sama-sama merah.
function warnaLencanaSifat(sifatSurat) {
    const kunci = kunciSifatSuratMasuk(sifatSurat);
    if (kunci === 'penting') return 'bg-yellow-50 dark:bg-yellow-500/15 text-yellow-700 dark:text-yellow-300 border-yellow-200';
    if (kunci === 'rahasia' || kunci === 'sangat_rahasia') return 'bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 border-red-200';
    if (kunci === 'terbatas') return 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-200';
    return 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-200';
}

export default function SuratMasuk() {
    const navigate = useNavigate();
    const { toast } = useToast();
    const { user, canWrite } = useAuth();
    const isAdmin = canWrite();
    const isSuperAdmin = user?.role === 'super_admin';
    // Filter, pencarian, dan halaman terakhir; hanya terisi saat pengguna
    // kembali ke daftar ini (mis. dari halaman detail), bukan saat membukanya dari menu.
    const awal = useKeadaanDaftarAwal(user?.id, 'surat-masuk') || {};

    // Data state. Kembali ke daftar menampilkan baris terakhir sambil memuat
    // ulang; kerangka tabel hanya tampil pada pemuatan pertama.
    const idPengguna = user?.id;
    const [tersimpan] = useState(() => ambilDaftarTerakhir('surat-masuk', { userId: idPengguna, keadaan: JSON.stringify(awal) }));
    const [data, setData] = useState(() => tersimpan?.data ?? []);
    const [sudahDimuat, setSudahDimuat] = useState(Boolean(tersimpan));
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [pagination, setPagination] = useState({ page: bilanganTersimpan(awal.page, 1), limit: 10, total: tersimpan?.total ?? 0, totalPages: tersimpan?.totalPages ?? 1 });
    const [statsSnapshot, setStatsSnapshot] = useState({ scope: null, status: 'loading', data: null });
    const statsSeqRef = useRef(0);

    // Unit kerja filter for super admin
    const [selectedUnitKerja, setSelectedUnitKerja] = useState(isSuperAdmin ? teksTersimpan(awal.unit, 'all') : (resolveEffectiveUnitKerjaId(user) || undefined));

    // Filter states
    const [searchTerm, setSearchTerm] = useState(() => teksTersimpan(awal.cari, ''));
    const [debouncedSearchTerm, setDebouncedSearchTerm] = useState(searchTerm);
    const [isAdvancedOpen, setIsAdvancedOpen] = useState(awal.lanjutan === true);
    const [tahun, setTahun] = useState(() => teksTersimpan(awal.tahun, 'all'));
    const [jenisSurat, setJenisSurat] = useState(() => teksTersimpan(awal.jenisSurat, 'all'));
    const [status, setStatus] = useState(() => teksTersimpan(awal.status, 'all'));
    const [sifatSurat, setSifatSurat] = useState(() => teksTersimpan(awal.sifatSurat, 'all'));
    const [disposisiKe, setDisposisiKe] = useState(() => teksTersimpan(awal.disposisiKe, 'all'));
    const [tanggalDari, setTanggalDari] = useState(() => tanggalTersimpan(awal.tanggalDari));
    const [tanggalSampai, setTanggalSampai] = useState(() => tanggalTersimpan(awal.tanggalSampai));
    // Rentang tanggal menurut tanggal surat atau tanggal diterima.
    const [acuanTanggal, setAcuanTanggal] = useState(() => teksTersimpan(awal.acuanTanggal, ACUAN_TANGGAL_BAWAAN));
    const [urutan, setUrutan] = useState(() => pilihanTersimpan(awal.urutan, PILIHAN_URUTAN_SURAT_MASUK.map(pilihan => pilihan.value), URUTAN_BAWAAN));
    const keadaanDaftar = {
        page: pagination.page,
        unit: isSuperAdmin ? selectedUnitKerja : undefined,
        cari: searchTerm,
        lanjutan: isAdvancedOpen,
        tahun, jenisSurat, status, sifatSurat, disposisiKe, acuanTanggal, urutan,
        tanggalDari: tanggalUntukDisimpan(tanggalDari),
        tanggalSampai: tanggalUntukDisimpan(tanggalSampai),
    };
    useSimpanKeadaanDaftar(user?.id, 'surat-masuk', keadaanDaftar);
    // Dibaca saat jawaban tiba, sama dengan yang ditulis useSimpanKeadaanDaftar.
    const kunciKeadaan = JSON.stringify(keadaanDaftar);
    const kunciKeadaanRef = useRef(kunciKeadaan);
    useEffect(() => { kunciKeadaanRef.current = kunciKeadaan; }, [kunciKeadaan]);

    // Dialog states
    const [archiveDialogOpen, setArchiveDialogOpen] = useState(false);
    const [distributeDialogOpen, setDistributeDialogOpen] = useState(false);
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [selectedSurat, setSelectedSurat] = useState(null);
    const [alasanHapus, setAlasanHapus] = useState('');
    const [sedangMenghapus, setSedangMenghapus] = useState(false);
    // Super Admin: 'daftar' atau 'terhapus' (surat yang dihapus dan dapat dipulihkan).
    const [tampilan, setTampilan] = useState('daftar');

    // Daftar unit: pemilih unit Super Admin, dan pilihan "Disposisi Ke" yang
    // bagi peran lain baru dimuat saat panel filter pertama kali dibuka.
    const [daftarUnitDiminta, setDaftarUnitDiminta] = useState(false);
    const perluDaftarUnit = isSuperAdmin || daftarUnitDiminta;
    const { daftar: unitKerjaList, gagal: unitKerjaGagal, cobaLagi: muatUlangUnitKerja } = useDaftarUnitKerja(perluDaftarUnit);

    // Resolve effective unitKerjaId
    const resolvedUnitKerjaId = isSuperAdmin
        ? (selectedUnitKerja === 'all' ? undefined : selectedUnitKerja)
        : (resolveEffectiveUnitKerjaId(user) || undefined);
    // Pada tampilan semua unit, Super Admin perlu tahu unit pemilik tiap baris.
    const tampilkanKolomUnit = isSuperAdmin && !resolvedUnitKerjaId;
    const statsScope = JSON.stringify([user?.id, user?.role, resolvedUnitKerjaId]);
    const statsLoading = statsSnapshot.scope !== statsScope || statsSnapshot.status === 'loading';
    const stats = !statsLoading && statsSnapshot.status === 'success' ? statsSnapshot.data : null;

    // Guards against out-of-order responses overwriting newer results
    const fetchSeqRef = useRef(0);

    // Fetch data from API
    const fetchData = useCallback(async () => {
        const seq = ++fetchSeqRef.current;
        let changingPage = false;
        setLoading(true);
        setLoadError(false);
        try {
            const params = {
                page: pagination.page,
                limit: pagination.limit,
                search: debouncedSearchTerm || undefined,
                unitKerjaId: resolvedUnitKerjaId,
                tahun: tahun !== 'all' ? tahun : undefined,
                jenisSurat: jenisSurat !== 'all' ? jenisSurat : undefined,
                status: status !== 'all' ? status : undefined,
                sifatSurat: sifatSurat !== 'all' ? sifatSurat : undefined,
                ...parameterDisposisi(disposisiKe),
                tanggalDari: tanggalDari ? format(tanggalDari, 'yyyy-MM-dd') : undefined,
                tanggalSampai: tanggalSampai ? format(tanggalSampai, 'yyyy-MM-dd') : undefined,
                acuanTanggal: parameterAcuanTanggal(acuanTanggal),
                urutan: parameterUrutan(urutan),
            };

            const response = await suratMasukService.getAll(params);
            if (seq !== fetchSeqRef.current) return;
            if (!response.success) throw new Error('Daftar surat masuk tidak dapat dimuat.');
            if (response.success) {
                const totalPages = Math.max(1, response.pagination?.totalPages || 1);
                if (pagination.page > totalPages) {
                    changingPage = true;
                    setPagination(prev => ({ ...prev, page: totalPages }));
                    return; // The page effect fetches the last remaining page.
                }
                setData(response.data || []);
                setSudahDimuat(true);
                setPagination(prev => ({
                    ...prev,
                    total: response.pagination?.total || 0,
                    totalPages,
                }));
                simpanDaftarTerakhir('surat-masuk', {
                    userId: idPengguna, keadaan: kunciKeadaanRef.current,
                    data: response.data || [], total: response.pagination?.total || 0, totalPages,
                });
            }
        } catch (error) {
            if (seq !== fetchSeqRef.current) return;
            setLoadError(true);
            console.error('Error fetching surat masuk:', error);
            toast({
                title: 'Gagal',
                description: 'Gagal memuat data surat masuk',
                variant: 'destructive',
            });
        } finally {
            if (seq === fetchSeqRef.current && !changingPage) setLoading(false);
        }
    }, [pagination.page, pagination.limit, debouncedSearchTerm, resolvedUnitKerjaId, tahun, jenisSurat, status, sifatSurat, disposisiKe, tanggalDari, tanggalSampai, acuanTanggal, urutan, toast, idPengguna]);

    // Fetch stats from API
    const fetchStats = useCallback(async () => {
        const seq = ++statsSeqRef.current;
        setStatsSnapshot({ scope: statsScope, status: 'loading', data: null });
        try {
            const result = await suratMasukService.getStats({ unitKerjaId: resolvedUnitKerjaId });
            if (seq !== statsSeqRef.current) return;
            if (!['total', 'belumDibalas', 'sudahDibalas', 'diarsipkan'].every(key => Number.isSafeInteger(result?.[key]) && result[key] >= 0)) {
                throw new Error('Statistik surat masuk tidak lengkap.');
            }
            setStatsSnapshot({ scope: statsScope, status: 'success', data: result });
        } catch (error) {
            if (seq !== statsSeqRef.current) return;
            console.error('Error fetching stats:', error);
            setStatsSnapshot({ scope: statsScope, status: 'error', data: null });
        }
    }, [resolvedUnitKerjaId, statsScope]);

    useEffect(() => {
        fetchData();
        return () => { fetchSeqRef.current += 1; };
    }, [fetchData]);

    useEffect(() => {
        fetchStats();
        return () => { statsSeqRef.current += 1; };
    }, [fetchStats]);

    const refreshAll = () => { fetchData(); fetchStats(); };

    // Debounced search. Hanya kata pencarian yang berubah yang mengembalikan
    // daftar ke halaman 1; keadaan yang dipulihkan tetap di halamannya.
    useEffect(() => {
        if (searchTerm === debouncedSearchTerm) return undefined;
        const timer = setTimeout(() => {
            setDebouncedSearchTerm(searchTerm);
            setPagination(prev => ({ ...prev, page: 1 }));
        }, 500);
        return () => clearTimeout(timer);
    }, [searchTerm, debouncedSearchTerm]);

    // Unit bagian tidak pernah menjadi tujuan disposisi (hanya label), begitu pula unit pencatat sendiri.
    const opsiDisposisi = [
        { value: 'all', label: 'Semua Disposisi' },
        ...unitKerjaList
            .filter(uk => uk.unitType !== 'bagian' && uk.id !== resolvedUnitKerjaId)
            .map(uk => ({ value: `unit:${uk.id}`, label: uk.name })),
        ...KABAG_LABELS.map(label => ({ value: `label:${label}`, label })),
    ];

    const hasActiveFilters = tahun !== 'all' || jenisSurat !== 'all' || status !== 'all' ||
        sifatSurat !== 'all' || disposisiKe !== 'all' || tanggalDari || tanggalSampai || searchTerm;

    // Applying a filter must restart from the first page
    const applyFilter = (setter) => (value) => {
        setter(value);
        setPagination(prev => ({ ...prev, page: 1 }));
    };

    const clearAllFilters = () => {
        setSearchTerm('');
        setTahun('all');
        setJenisSurat('all');
        setStatus('all');
        setSifatSurat('all');
        setDisposisiKe('all');
        setTanggalDari(null);
        setTanggalSampai(null);
        setAcuanTanggal(ACUAN_TANGGAL_BAWAAN);
        setPagination(prev => ({ ...prev, page: 1 }));
    };

    // Action handlers
    const handleViewDetail = (surat) => navigate(`/surat/masuk/${surat.id}`);
    const handleEdit = (surat) => navigate(`/surat/masuk/edit/${surat.id}`);

    const handleOpenArchiveDialog = (surat) => {
        setSelectedSurat(surat);
        setArchiveDialogOpen(true);
    };

    const handleOpenDistributeDialog = (surat) => {
        setSelectedSurat({
            id: surat.id,
            nomorSurat: surat.nomorSurat,
            perihal: surat.perihal,
            sifatSurat: surat.sifatSurat,
            unitKerjaId: surat.unitKerjaId || resolvedUnitKerjaId,
        });
        setDistributeDialogOpen(true);
    };

    const handleOpenDeleteDialog = (surat) => {
        setSelectedSurat(surat);
        setDeleteDialogOpen(true);
    };

    const handleArchive = async (metadata) => {
        try {
            await suratMasukService.archive(selectedSurat.id, metadata);
            toast({
                title: 'Berhasil Diarsipkan',
                description: `Surat ${selectedSurat.nomorSurat} telah diarsipkan`,
            });
            refreshAll();
        } catch (error) {
            toast({
                title: 'Gagal',
                description: error.message || 'Gagal mengarsipkan surat',
                variant: 'destructive',
            });
            throw error;
        }
    };

    // Dialog hapus hanya ditutup setelah server berhasil menghapus; saat gagal
    // dialog tetap terbuka dan alasan yang sudah diketik tidak hilang.
    const handleDelete = async (event) => {
        event?.preventDefault?.();
        if (sedangMenghapus) return;
        setSedangMenghapus(true);
        try {
            await suratMasukService.delete(selectedSurat.id, { alasan: alasanHapus.trim() });
            toast({
                title: 'Berhasil Dihapus',
                description: `Surat ${selectedSurat.nomorSurat} telah dihapus`,
            });
            setDeleteDialogOpen(false);
            setAlasanHapus('');
            refreshAll();
        } catch (error) {
            toast({
                title: 'Gagal',
                description: pesanGalat(error, 'Gagal menghapus surat'),
                variant: 'destructive',
            });
        } finally {
            setSedangMenghapus(false);
        }
    };

    const formatDate = (dateString) => {
        if (!dateString) return '-';
        try {
            return format(new Date(dateString), 'dd MMM yyyy', { locale: localeId });
        } catch {
            return dateString;
        }
    };

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <PageHeader
                icon={MailOpen}
                title="Surat Masuk"
                description="Kelola dan pantau surat masuk unit kerja Anda"
                actions={<>
                {/* Unit Kerja Selector for Super Admin */}
                {isSuperAdmin && unitKerjaGagal && unitKerjaList.length === 0 && <GagalMuatUnitKerja onCobaLagi={muatUlangUnitKerja} />}
                {isSuperAdmin && unitKerjaList.length > 0 && (
                    <div className="w-full space-y-1.5 sm:w-auto">
                        <label htmlFor="surat-masuk-unit-kerja" className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                            <Building2 className="h-4 w-4" aria-hidden="true" /> Unit kerja
                        </label>
                        <Select value={selectedUnitKerja} onValueChange={(val) => { setSelectedUnitKerja(val); setPagination(prev => ({ ...prev, page: 1 })); }}>
                            <SelectTrigger id="surat-masuk-unit-kerja" className="h-9 w-full sm:w-[220px]">
                                <SelectValue placeholder="Pilih Unit Kerja" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">Semua Unit Kerja</SelectItem>
                                {unitKerjaList.map(uk => (
                                    <SelectItem key={uk.id} value={uk.id}>{uk.name}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                    <Button variant="outline" onClick={refreshAll} disabled={loading} size="sm" className="h-9">
                        <RefreshCw className={`h-3.5 w-3.5 mr-2 ${loading ? 'animate-spin' : ''}`} />
                        Refresh
                    </Button>

                    {isAdmin && (
                        <ImportFromGDrive
                            type="surat-masuk"
                            unitKerjaId={resolvedUnitKerjaId}
                            onImportComplete={refreshAll}
                        />
                    )}

                    {isAdmin && <ImportFileDialog type="surat-masuk" unitKerjaId={resolvedUnitKerjaId} onImportComplete={refreshAll} />}

                    {canExportReports(user?.role) && (
                        <ExportButton
                            type="surat-masuk"
                            filters={{
                                unitKerjaId: resolvedUnitKerjaId,
                                search: debouncedSearchTerm || undefined,
                                tahun: tahun !== 'all' ? tahun : undefined,
                                jenisSurat: jenisSurat !== 'all' ? jenisSurat : undefined,
                                status: status !== 'all' ? status : undefined,
                                sifatSurat: sifatSurat !== 'all' ? sifatSurat : undefined,
                                ...parameterDisposisi(disposisiKe),
                                tanggalDari: tanggalDari ? format(tanggalDari, 'yyyy-MM-dd') : undefined,
                                tanggalSampai: tanggalSampai ? format(tanggalSampai, 'yyyy-MM-dd') : undefined,
                                acuanTanggal: parameterAcuanTanggal(acuanTanggal),
                                urutan: parameterUrutan(urutan),
                            }}
                        />
                    )}

                    {isAdmin && (
                        <Button asChild size="sm" className="h-9">
                            <Link to="/surat/masuk/tambah">
                                <Plus className="mr-2 h-3.5 w-3.5" />
                                Surat Baru
                            </Link>
                        </Button>
                    )}
                </div>
                </>}
            />

            {/* Quick Stats */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
                <Card className="shadow-sm border-l-4 border-l-primary card-hover">
                    <CardContent className="p-4 flex items-center justify-between">
                        <div className="space-y-0.5">
                            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Total Surat</p>
                            <p className="text-2xl font-bold">{stats?.total ?? '—'}</p>
                        </div>
                        <div className="p-2.5 bg-primary/10 rounded-full text-primary">
                            <MailOpen className="h-5 w-5" />
                        </div>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-orange-500 card-hover">
                    <CardContent className="p-4 flex items-center justify-between">
                        <div className="space-y-0.5">
                            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Perlu Tindakan</p>
                            <p className="text-2xl font-bold text-orange-600">{stats?.belumDibalas ?? '—'}</p>
                        </div>
                        <div className="p-2.5 bg-orange-100 dark:bg-orange-500/15 rounded-full text-orange-600">
                            <AlertCircle className="h-5 w-5" />
                        </div>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-green-500 card-hover">
                    <CardContent className="p-4 flex items-center justify-between">
                        <div className="space-y-0.5">
                            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Sudah Dibalas</p>
                            <p className="text-2xl font-bold text-green-600">{stats?.sudahDibalas ?? '—'}</p>
                        </div>
                        <div className="p-2.5 bg-green-100 dark:bg-green-500/15 rounded-full text-green-600">
                            <CheckCircle2 className="h-5 w-5" />
                        </div>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-blue-500 card-hover">
                    <CardContent className="p-4 flex items-center justify-between">
                        <div className="space-y-0.5">
                            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Diarsipkan</p>
                            <p className="text-2xl font-bold text-blue-600">{stats?.diarsipkan ?? '—'}</p>
                        </div>
                        <div className="p-2.5 bg-blue-100 dark:bg-blue-500/15 rounded-full text-blue-600">
                            <FolderArchive className="h-5 w-5" />
                        </div>
                    </CardContent>
                </Card>
            </div>

            {statsLoading ? <p role="status" className="text-sm text-muted-foreground">Memuat statistik…</p> : !stats && (
                <div role="alert" className="rounded-lg border border-destructive/40 p-3">
                    <p className="text-sm">Statistik belum tersedia. Periksa koneksi dan coba lagi.</p>
                    <Button variant="outline" size="sm" className="mt-2" onClick={fetchStats}>Coba lagi statistik</Button>
                </div>
            )}

            {isSuperAdmin && (
                <Tabs value={tampilan} onValueChange={setTampilan}>
                    <TabsList>
                        <TabsTrigger value="daftar">Daftar Surat</TabsTrigger>
                        <TabsTrigger value="terhapus">Surat Terhapus</TabsTrigger>
                    </TabsList>
                </Tabs>
            )}
            {isSuperAdmin && tampilan === 'terhapus' && (
                <DaftarSuratTerhapus jenis="masuk" unitKerjaId={resolvedUnitKerjaId} onDipulihkan={refreshAll} />
            )}

            {/* Main Content Area */}
            <Card className={`shadow-sm border-border/60 ${tampilan === 'terhapus' ? 'hidden' : ''}`}>
                <CardHeader className="pb-4">
                    <div className="flex flex-col space-y-4">
                        {/* Search & Filter Controls */}
                        <div className="flex flex-col md:flex-row gap-3 md:items-end">
                            <div className="min-w-0 flex-1 space-y-1.5">
                                <label htmlFor="surat-masuk-search" className="text-sm font-medium">Cari surat masuk</label>
                                <div className="relative">
                                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                                    <Input
                                        id="surat-masuk-search"
                                        placeholder="Cari nomor surat, perihal, atau pengirim..."
                                        className="pl-9 bg-background/50 border-input/60 focus:bg-background transition-colors"
                                        value={searchTerm}
                                        onChange={(e) => setSearchTerm(e.target.value)}
                                    />
                                </div>
                            </div>
                            <div className="w-full space-y-1.5 md:w-[220px]">
                                <label htmlFor="surat-masuk-urutan" className="text-sm font-medium">Urutkan</label>
                                <Select value={urutan} onValueChange={applyFilter(setUrutan)}>
                                    <SelectTrigger id="surat-masuk-urutan" className="h-9 bg-background">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {PILIHAN_URUTAN_SURAT_MASUK.map(pilihan => (
                                            <SelectItem key={pilihan.value} value={pilihan.value}>{pilihan.label}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <Collapsible open={isAdvancedOpen} onOpenChange={(buka) => { setIsAdvancedOpen(buka); if (buka) setDaftarUnitDiminta(true); }} className="flex-none">
                                <CollapsibleTrigger asChild>
                                    <Button variant="outline" className={`gap-2 w-full md:w-auto ${isAdvancedOpen ? 'bg-muted' : ''}`}>
                                        <Filter className="h-4 w-4" />
                                        <span className="sr-only sm:not-sr-only">Filter</span>
                                        {hasActiveFilters && (
                                            <Badge variant="secondary" className="ml-0.5 h-5 w-5 p-0 justify-center bg-primary/10 text-primary">
                                                !
                                            </Badge>
                                        )}
                                        {isAdvancedOpen ? <ChevronUp className="h-3 w-3 opacity-50" /> : <ChevronDown className="h-3 w-3 opacity-50" />}
                                    </Button>
                                </CollapsibleTrigger>
                            </Collapsible>
                            {hasActiveFilters && (
                                <Button variant="ghost" size="icon" onClick={clearAllFilters} className="text-muted-foreground hover:text-destructive shrink-0" aria-label="Hapus semua filter" title="Hapus semua filter">
                                    <X className="h-4 w-4" />
                                </Button>
                            )}
                        </div>

                        {/* Advanced Filters Panel */}
                        <Collapsible open={isAdvancedOpen}>
                            <CollapsibleContent className="pt-2">
                                <div className="bg-muted/30 p-4 rounded-lg border border-border/50 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                                    {/* Tahun */}
                                    <div className="space-y-1.5">
                                        <label htmlFor="surat-masuk-tahun" className="text-xs font-semibold text-muted-foreground uppercase">Tahun</label>
                                        <Select value={tahun} onValueChange={applyFilter(setTahun)}>
                                            <SelectTrigger id="surat-masuk-tahun" className="h-9 bg-background">
                                                <SelectValue placeholder="Semua Tahun" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="all">Semua Tahun</SelectItem>
                                                {yearOptions.map(year => (
                                                    <SelectItem key={year} value={String(year)}>{year}</SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>

                                    {/* Jenis Surat */}
                                    <div className="space-y-1.5">
                                        <label htmlFor="surat-masuk-jenis" className="text-xs font-semibold text-muted-foreground uppercase">Jenis Surat</label>
                                        <SearchableSelect
                                            id="surat-masuk-jenis"
                                            ariaLabel="Jenis Surat"
                                            options={[{ value: 'all', label: 'Semua Jenis' }, ...JENIS_NASKAH_DINAS]}
                                            value={jenisSurat}
                                            onValueChange={applyFilter(setJenisSurat)}
                                            placeholder="Pilih Jenis"
                                            searchPlaceholder=" Cari..."
                                            className="h-9"
                                        />
                                    </div>

                                    {/* Status */}
                                    <div className="space-y-1.5">
                                        <label htmlFor="surat-masuk-status" className="text-xs font-semibold text-muted-foreground uppercase">Status</label>
                                        <Select value={status} onValueChange={applyFilter(setStatus)}>
                                            <SelectTrigger id="surat-masuk-status" className="h-9 bg-background">
                                                <SelectValue placeholder="Semua Status" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="all">Semua Status</SelectItem>
                                                <SelectItem value="belum_dibalas">Belum Diproses</SelectItem>
                                                <SelectItem value="sudah_dibalas">Sudah Dibalas</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </div>

                                    {/* Sifat Surat */}
                                    <div className="space-y-1.5">
                                        <label htmlFor="surat-masuk-sifat" className="text-xs font-semibold text-muted-foreground uppercase">Sifat Surat</label>
                                        <Select value={sifatSurat} onValueChange={applyFilter(setSifatSurat)}>
                                            <SelectTrigger id="surat-masuk-sifat" className="h-9 bg-background">
                                                <SelectValue placeholder="Semua Sifat" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="all">Semua Sifat</SelectItem>
                                                <SelectItem value="biasa">Biasa</SelectItem>
                                                <SelectItem value="segera">Segera</SelectItem>
                                                <SelectItem value="sangat_segera">Sangat Segera</SelectItem>
                                                <SelectItem value="terbatas">Terbatas</SelectItem>
                                                <SelectItem value="rahasia">Rahasia</SelectItem>
                                                <SelectItem value="sangat_rahasia">Sangat Rahasia</SelectItem>
                                                <SelectItem value="undangan">Undangan</SelectItem>
                                                <SelectItem value="penting">Penting</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </div>

                                    {/* Filter Tanggal */}
                                    <fieldset className="min-w-0 space-y-1.5 sm:col-span-2">
                                        <legend className="text-xs font-semibold text-muted-foreground uppercase">Rentang Tanggal</legend>
                                        <label className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                            <span>Menurut</span>
                                            <Select value={acuanTanggal} onValueChange={applyFilter(setAcuanTanggal)}>
                                                <SelectTrigger id="surat-masuk-acuan-tanggal" aria-label="Rentang tanggal menurut" className="h-8 w-auto min-w-[160px] bg-background">
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="surat">Tanggal surat</SelectItem>
                                                    <SelectItem value="diterima">Tanggal diterima</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </label>
                                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                            <label className="min-w-0 space-y-1.5">
                                                <span className="text-xs text-muted-foreground">Tanggal dari</span>
                                                <DatePicker
                                                    date={tanggalDari}
                                                    onDateChange={applyFilter(setTanggalDari)}
                                                    placeholder="Pilih tanggal awal"
                                                    className="h-9 bg-background"
                                                />
                                            </label>
                                            <label className="min-w-0 space-y-1.5">
                                                <span className="text-xs text-muted-foreground">Tanggal sampai</span>
                                                <DatePicker
                                                    date={tanggalSampai}
                                                    onDateChange={applyFilter(setTanggalSampai)}
                                                    placeholder="Pilih tanggal akhir"
                                                    className="h-9 bg-background"
                                                />
                                            </label>
                                        </div>
                                    </fieldset>

                                    {/* Disposisi Ke */}
                                    <div className="space-y-1.5 sm:col-span-2">
                                        <label htmlFor="surat-masuk-disposisi" className="text-xs font-semibold text-muted-foreground uppercase">Disposisi Ke</label>
                                        <SearchableSelect
                                            id="surat-masuk-disposisi"
                                            ariaLabel="Disposisi Ke"
                                            options={opsiDisposisi}
                                            value={disposisiKe}
                                            onValueChange={applyFilter(setDisposisiKe)}
                                            placeholder="Pilih Disposisi"
                                            searchPlaceholder=" Cari disposisi..."
                                            className="h-9"
                                        />
                                    </div>
                                </div>
                            </CollapsibleContent>
                        </Collapsible>
                    </div>
                </CardHeader>

                <CardContent className="p-0">
                    <div className="border-t border-border/60">
                        {loading && sudahDimuat && <MemperbaruiDaftar />}
                        {loading && !sudahDimuat ? (
                            <div className="p-4">
                                <TableSkeleton columns={7} rows={5} />
                            </div>
                        ) : loadError && !loading ? (
                            <div role="alert" className="flex flex-col items-center gap-3 px-4 py-12 text-center">
                                <AlertCircle className="h-8 w-8 text-destructive" aria-hidden="true" />
                                <p className="font-medium">Gagal memuat daftar surat masuk</p>
                                <p className="text-sm text-muted-foreground">Periksa koneksi Anda lalu coba lagi.</p>
                                <Button variant="outline" onClick={refreshAll}>
                                    <RefreshCw className="h-4 w-4" aria-hidden="true" /> Coba lagi
                                </Button>
                            </div>
                        ) : (
                            <Table responsive aria-busy={loading || undefined} className={loading ? KELAS_BARIS_LAMA : undefined}>
                                <TableHeader className="bg-muted/30">
                                    <TableRow className="hover:bg-transparent">
                                        <TableHead className="w-[50px] text-center">No.</TableHead>
                                        <TableHead className="w-[120px]">Tanggal</TableHead>
                                        <TableHead className="w-[160px]">Nomor Surat</TableHead>
                                        {tampilkanKolomUnit && <TableHead className="w-[180px]">Unit Kerja</TableHead>}
                                        <TableHead>Perihal & Pengirim</TableHead>
                                        <TableHead className="w-[180px]">Status</TableHead>
                                        <TableHead className="w-[100px] text-right">Aksi</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {data.length === 0 ? (
                                        <TableRow>
                                            <TableCell colSpan={tampilkanKolomUnit ? 7 : 6} className="text-center py-16 text-muted-foreground">
                                                <div className="flex flex-col items-center justify-center gap-2">
                                                    <div className="p-3 bg-muted rounded-full">
                                                        <Inbox className="h-8 w-8 opacity-50" />
                                                    </div>
                                                    <p className="font-medium">Tidak ada surat masuk ditemukan</p>
                                                    <p className="text-sm text-muted-foreground">
                                                        {searchTerm || hasActiveFilters ? 'Coba sesuaikan filter pencarian Anda' : 'Belum ada data surat di sistem'}
                                                    </p>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ) : (
                                        data.map((row, index) => (
                                            <TableRow key={row.id} className="group hover:bg-muted/30 transition-colors">
                                                <TableCell data-label="No." className="text-center font-medium text-muted-foreground text-xs">
                                                    {(pagination.page - 1) * pagination.limit + index + 1}
                                                </TableCell>
                                                <TableCell data-label="Tanggal" className="text-sm">
                                                    <div className="flex flex-col sm:items-start items-end">
                                                        <span className="font-medium">{formatDate(row.tanggalSurat)}</span>
                                                        {row.tanggalDiterima && (
                                                            <span className="text-xs text-muted-foreground">Diterima {formatDate(row.tanggalDiterima)}</span>
                                                        )}
                                                    </div>
                                                </TableCell>
                                                <TableCell data-label="Nomor Surat">
                                                    <span className="inline-block max-w-full rounded-md border bg-background px-2 py-0.5 font-mono text-xs" style={{ overflowWrap: 'anywhere' }}>
                                                        {row.nomorSurat}
                                                    </span>
                                                </TableCell>
                                                {tampilkanKolomUnit && (
                                                    <TableCell data-label="Unit Kerja" className="text-sm sm:min-w-[160px]">{row.unitKerjaNama || '-'}</TableCell>
                                                )}
                                                <TableCell data-label="Perihal">
                                                    <div className="flex flex-col gap-1 sm:min-w-[220px] sm:max-w-[400px] items-end sm:items-start">
                                                        <Link
                                                            to={`/surat/masuk/${row.id}`}
                                                            className="rounded-sm font-semibold sm:line-clamp-2 group-hover:text-primary hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
                                                            title={row.perihal}
                                                        >
                                                            {row.perihal}
                                                        </Link>
                                                        <div className="flex flex-wrap items-center justify-end gap-2 text-xs text-muted-foreground sm:justify-start">
                                                            <span className="sm:max-w-[150px] sm:truncate" title={row.dari}>Oleh: {row.dari}</span>
                                                            {row.jenisSurat && <span className="px-1.5 py-0.5 rounded-full bg-muted/50 border border-border/50 text-[10px]">{row.jenisSurat}</span>}
                                                            {kunciSifatSuratMasuk(row.sifatSurat) !== 'biasa' && (
                                                                <span data-badge="sifat-surat" className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium border ${warnaLencanaSifat(row.sifatSurat)}`}>
                                                                    {labelSifatSuratMasuk(row.sifatSurat)}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                </TableCell>
                                                <TableCell data-label="Status">
                                                    <div className="flex flex-wrap justify-end gap-1.5 sm:justify-start">
                                                        <Badge className={`shadow-none ${row.status === 'sudah_dibalas' ? 'bg-green-100 dark:bg-green-500/15 text-green-700 dark:text-green-300 hover:bg-green-200 border-green-200' : 'bg-orange-100 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300 hover:bg-orange-200 border-orange-200'}`}>
                                                            {row.status === 'sudah_dibalas' ? 'Sudah Dibalas' : 'Belum Diproses'}
                                                        </Badge>
                                                        {row.isArchived && (
                                                            <Badge variant="outline" className="text-blue-700 dark:text-blue-300 border-blue-200 bg-blue-50 dark:bg-blue-500/15">
                                                                <FolderArchive className="h-3 w-3 mr-1" />
                                                                Arsip
                                                            </Badge>
                                                        )}
                                                    </div>
                                                </TableCell>
                                                <TableCell className="text-right">
                                                    <DropdownMenu>
                                                        <DropdownMenuTrigger asChild>
                                                            <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-muted" aria-label="Buka menu tindakan surat masuk">
                                                                <MoreHorizontal className="h-4 w-4" />
                                                            </Button>
                                                        </DropdownMenuTrigger>
                                                        <DropdownMenuContent align="end" className="w-48">
                                                            <DropdownMenuItem onClick={() => handleViewDetail(row)}>
                                                                <Eye className="h-4 w-4 mr-2" /> Detail & File
                                                            </DropdownMenuItem>
                                                            {isAdmin && (
                                                                <>
                                                                    <DropdownMenuItem onClick={() => handleEdit(row)}>
                                                                        <Edit className="h-4 w-4 mr-2" /> Edit Surat
                                                                    </DropdownMenuItem>
                                                                    <DropdownMenuItem onClick={() => handleOpenDistributeDialog(row)}>
                                                                        <Send className="h-4 w-4 mr-2" /> Distribusi
                                                                    </DropdownMenuItem>
                                                                    <DropdownMenuSeparator />
                                                                    {!row.isArchived && (
                                                                        <DropdownMenuItem onClick={() => handleOpenArchiveDialog(row)}>
                                                                            <Archive className="h-4 w-4 mr-2" /> Arsipkan
                                                                        </DropdownMenuItem>
                                                                    )}
                                                                    <DropdownMenuItem onClick={() => handleOpenDeleteDialog(row)} className="text-destructive focus:text-destructive focus:bg-destructive/10">
                                                                        <Trash2 className="h-4 w-4 mr-2" /> Hapus Surat
                                                                    </DropdownMenuItem>
                                                                </>
                                                            )}
                                                        </DropdownMenuContent>
                                                    </DropdownMenu>
                                                </TableCell>
                                            </TableRow>
                                        ))
                                    )}
                                </TableBody>
                            </Table>
                        )}
                    </div>

                    {/* Footer Pagination */}
                    {!loading && !loadError && pagination.totalPages > 1 && (
                        <div className="border-t border-border/60 p-4 flex flex-col items-center gap-3 sm:flex-row sm:justify-between">
                            <p className="text-sm text-muted-foreground order-2 sm:order-1">
                                Menampilkan <span className="font-medium text-foreground">{data.length}</span> dari <span className="font-medium text-foreground">{pagination.total}</span> surat
                            </p>
                            <div className="order-1 sm:order-2">
                                <Pagination>
                                    <PaginationContent>
                                        <PaginationItem>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                aria-label="Halaman sebelumnya"
                                                onClick={() => setPagination(prev => ({ ...prev, page: prev.page - 1 }))}
                                                disabled={pagination.page <= 1}
                                                className="h-8 w-8 p-0 lg:w-auto lg:px-4 lg:gap-2"
                                            >
                                                <span className="hidden lg:inline">Sebelumnya</span>
                                                <span aria-hidden="true" className="lg:hidden">{'<'}</span>
                                            </Button>
                                        </PaginationItem>
                                        <div className="flex items-center gap-1 mx-2 text-sm font-medium">
                                            Halaman {pagination.page} dari {pagination.totalPages}
                                        </div>
                                        <PaginationItem>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                aria-label="Halaman berikutnya"
                                                onClick={() => setPagination(prev => ({ ...prev, page: prev.page + 1 }))}
                                                disabled={pagination.page >= pagination.totalPages}
                                                className="h-8 w-8 p-0 lg:w-auto lg:px-4 lg:gap-2"
                                            >
                                                <span className="hidden lg:inline">Berikutnya</span>
                                                <span aria-hidden="true" className="lg:hidden">{'>'}</span>
                                            </Button>
                                        </PaginationItem>
                                    </PaginationContent>
                                </Pagination>
                            </div>
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* Archive Dialog */}
            <ArchiveDialog
                open={archiveDialogOpen}
                onOpenChange={setArchiveDialogOpen}
                suratType="masuk"
                suratData={selectedSurat}
                onArchive={handleArchive}
            />

            {/* Distribute Dialog */}
            <DistributeDialog
                open={distributeDialogOpen}
                onOpenChange={setDistributeDialogOpen}
                suratData={selectedSurat}
                sourceUnitId={selectedSurat?.unitKerjaId || resolvedUnitKerjaId || ''}
                onSuccess={() => {
                    setDistributeDialogOpen(false);
                    fetchData();
                }}
            />

            {/* Delete Confirmation Dialog */}
            <AlertDialog open={deleteDialogOpen} onOpenChange={(open) => { if (sedangMenghapus) return; setDeleteDialogOpen(open); if (!open) setAlasanHapus(''); }}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Hapus Surat Masuk?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Apakah Anda yakin ingin menghapus surat <strong>{selectedSurat?.nomorSurat}</strong>?
                            Surat akan hilang dari semua daftar. Hanya Super Admin yang dapat memulihkannya.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <div className="space-y-1">
                        <Label htmlFor="alasan-hapus-surat-masuk">Alasan penghapusan <span className="text-destructive">*</span></Label>
                        <Textarea
                            id="alasan-hapus-surat-masuk"
                            value={alasanHapus}
                            onChange={(event) => setAlasanHapus(event.target.value)}
                            placeholder="Jelaskan alasan penghapusan surat ini (minimal 10 karakter)..."
                            rows={3}
                        />
                    </div>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={sedangMenghapus}>Batal</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={handleDelete}
                            disabled={sedangMenghapus || alasanHapus.trim().length < 10}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        >
                            {sedangMenghapus ? 'Menghapus...' : 'Hapus'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAuth } from '@/context/AuthContext';
import { resolveEffectiveUnitKerjaId } from '@/lib/unit-kerja-scope';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { MailOpen, Plus, RefreshCw, AlertCircle, Inbox, Building2 } from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ExportButton } from '@/components/ExportButton';
import { canExportReports } from '@/lib/provisioning-access';
import { pesanGalat } from '@/lib/pesan-galat';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { KABAG_LABELS } from '@/lib/disposisi-labels';
import { ACUAN_TANGGAL_BAWAAN, PILIHAN_URUTAN_SURAT_MASUK, URUTAN_BAWAAN, parameterAcuanTanggal, parameterUrutan } from '@/lib/urutan-daftar-surat';
import { useKeadaanDaftarAwal, useSimpanKeadaanDaftar } from '@/hooks/use-keadaan-daftar';
import { bilanganTersimpan, pilihanTersimpan, tanggalTersimpan, tanggalUntukDisimpan, teksTersimpan } from '@/lib/keadaan-daftar';
import { keadaanAwalSuratMasuk, tulisSaringanSuratMasuk } from '@/lib/saringan-surat-masuk-alamat';
import { ImportFileDialog, ImportFromGDrive } from '@/components/surat/ImporSuratTertunda';
import { ArchiveDialog, DaftarSuratTerhapus, DistributeDialog } from '@/components/surat/DialogSuratTertunda';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { useToast } from '@/hooks/use-toast';
import { TableSkeleton } from '@/components/skeletons';
import suratMasukService from '@/services/surat-masuk.service';
import { useDaftarUnitKerja } from '@/hooks/use-daftar-unit-kerja';
import { GagalMuatUnitKerja } from '@/components/GagalMuatUnitKerja';
import { format } from 'date-fns';
import { ambilDaftarTerakhir, simpanDaftarTerakhir } from '@/lib/daftar-terakhir';
import { KELAS_BARIS_LAMA, MemperbaruiDaftar } from '@/components/surat/MemperbaruiDaftar';
import { PageHeader } from '@/components/PageHeader';
import {
    BarisSuratMasuk,
    SuratMasukDeleteDialog,
    SuratMasukFilterPanel,
    SuratMasukPaginationFooter,
    SuratMasukStatsSection,
} from '@/components/surat-masuk/SuratMasukListComponents';

// Pilihan "Disposisi Ke": unit tujuan disaring server lewat tabel disposisi,
// label tanpa unit (Kabag) lewat teks disposisi yang tersimpan.
function parameterDisposisi(nilai) {
    if (nilai?.startsWith('unit:')) return { disposisiUnitId: nilai.slice('unit:'.length) };
    if (nilai?.startsWith('label:')) return { disposisi: nilai.slice('label:'.length) };
    return {};
}

export default function SuratMasuk() {
    const navigate = useNavigate();
    const { toast } = useToast();
    const { user, canWrite } = useAuth();
    const isAdmin = canWrite();
    const isSuperAdmin = user?.role === 'super_admin';
    // Filter, pencarian, dan halaman terakhir; hanya terisi saat pengguna
    // kembali ke daftar ini (mis. dari halaman detail), bukan saat membukanya dari menu.
    // Saringan yang tertulis di alamat (tautan dari halaman lain) didahulukan
    // bila berbeda dari keadaan tersimpan itu.
    const awalTersimpan = useKeadaanDaftarAwal(user?.id, 'surat-masuk');
    const [searchParams, setSearchParams] = useSearchParams();
    const [awal] = useState(() => keadaanAwalSuratMasuk(awalTersimpan, searchParams));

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
    // Pilihan lama "Belum Diproses" tersimpan sebagai belum_dibalas; kini berarti merah saja.
    const [status, setStatus] = useState(() => pilihanTersimpan(
        awal.status === 'belum_dibalas' ? 'belum_diproses' : awal.status,
        ['all', 'belum_diproses', 'sedang_diproses', 'sudah_dibalas'], 'all',
    ));
    const [sifatSurat, setSifatSurat] = useState(() => teksTersimpan(awal.sifatSurat, 'all'));
    const [disposisiKe, setDisposisiKe] = useState(() => teksTersimpan(awal.disposisiKe, 'all'));
    const [tanggalDari, setTanggalDari] = useState(() => tanggalTersimpan(awal.tanggalDari));
    const [tanggalSampai, setTanggalSampai] = useState(() => tanggalTersimpan(awal.tanggalSampai));
    // Rentang tanggal menurut tanggal surat atau tanggal diterima.
    const [acuanTanggal, setAcuanTanggal] = useState(() => teksTersimpan(awal.acuanTanggal, ACUAN_TANGGAL_BAWAAN));
    const [urutan, setUrutan] = useState(() => pilihanTersimpan(awal.urutan, PILIHAN_URUTAN_SURAT_MASUK.map(pilihan => pilihan.value), URUTAN_BAWAAN));
    const keadaanDaftar = useMemo(() => ({
        page: pagination.page,
        unit: isSuperAdmin ? selectedUnitKerja : undefined,
        cari: searchTerm,
        lanjutan: isAdvancedOpen,
        tahun, jenisSurat, status, sifatSurat, disposisiKe, acuanTanggal, urutan,
        tanggalDari: tanggalUntukDisimpan(tanggalDari),
        tanggalSampai: tanggalUntukDisimpan(tanggalSampai),
    }), [pagination.page, isSuperAdmin, selectedUnitKerja, searchTerm, isAdvancedOpen, tahun, jenisSurat, status, sifatSurat, disposisiKe, acuanTanggal, urutan, tanggalDari, tanggalSampai]);
    useSimpanKeadaanDaftar(user?.id, 'surat-masuk', keadaanDaftar);
    // Dibaca saat jawaban tiba, sama dengan yang ditulis useSimpanKeadaanDaftar.
    const kunciKeadaan = useMemo(() => JSON.stringify(keadaanDaftar), [keadaanDaftar]);
    const kunciKeadaanRef = useRef(kunciKeadaan);
    useEffect(() => { kunciKeadaanRef.current = kunciKeadaan; }, [kunciKeadaan]);

    // Alamat halaman mengikuti pilihan saringan, sehingga dapat disalin atau
    // ditautkan dari halaman lain. Selama halaman terbuka, pilihan di halaman
    // inilah yang menentukan alamat; alamat hanya dibaca saat halaman dipasang.
    // replace: mengganti saringan tidak menambah riwayat peramban.
    const alamatSaringan = tulisSaringanSuratMasuk(searchParams, { status, sifatSurat, tahun, jenisSurat, urutan }).toString();
    const alamatSekarang = searchParams.toString();
    useEffect(() => {
        if (alamatSaringan !== alamatSekarang) setSearchParams(new URLSearchParams(alamatSaringan), { replace: true });
    }, [alamatSaringan, alamatSekarang, setSearchParams]);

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
        async function runFetchData() {
            await fetchData();
        }
        void runFetchData();
        return () => { fetchSeqRef.current += 1; };
    }, [fetchData]);

    useEffect(() => {
        async function runFetchStats() {
            await fetchStats();
        }
        void runFetchStats();
        return () => { statsSeqRef.current += 1; };
    }, [fetchStats]);

    const refreshAll = () => { void fetchData(); void fetchStats(); };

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

    // Action handlers (stabil untuk BarisSuratMasuk ber-memo)
    const aksiBaris = useCallback((jenis, surat) => {
        if (jenis === 'detail') {
            navigate(`/surat/masuk/${surat.id}`);
            return;
        }
        if (jenis === 'edit') {
            navigate(`/surat/masuk/edit/${surat.id}`);
            return;
        }
        if (jenis === 'distribusi') {
            setSelectedSurat({
                id: surat.id,
                nomorSurat: surat.nomorSurat,
                perihal: surat.perihal,
                sifatSurat: surat.sifatSurat,
                unitKerjaId: surat.unitKerjaId || resolvedUnitKerjaId,
            });
            setDistributeDialogOpen(true);
            return;
        }
        setSelectedSurat(surat);
        if (jenis === 'arsip') setArchiveDialogOpen(true);
        if (jenis === 'hapus') setDeleteDialogOpen(true);
    }, [navigate, resolvedUnitKerjaId]);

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

            <SuratMasukStatsSection
                stats={stats}
                statsLoading={statsLoading}
                onRetryStats={fetchStats}
            />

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
                    <SuratMasukFilterPanel
                        searchTerm={searchTerm}
                        onSearchChange={setSearchTerm}
                        urutan={urutan}
                        onUrutanChange={applyFilter(setUrutan)}
                        isAdvancedOpen={isAdvancedOpen}
                        onAdvancedOpenChange={(buka) => { setIsAdvancedOpen(buka); if (buka) setDaftarUnitDiminta(true); }}
                        hasActiveFilters={Boolean(hasActiveFilters)}
                        onClearAllFilters={clearAllFilters}
                        tahun={tahun}
                        onTahunChange={applyFilter(setTahun)}
                        jenisSurat={jenisSurat}
                        onJenisSuratChange={applyFilter(setJenisSurat)}
                        status={status}
                        onStatusChange={applyFilter(setStatus)}
                        sifatSurat={sifatSurat}
                        onSifatSuratChange={applyFilter(setSifatSurat)}
                        acuanTanggal={acuanTanggal}
                        onAcuanTanggalChange={applyFilter(setAcuanTanggal)}
                        tanggalDari={tanggalDari}
                        onTanggalDariChange={applyFilter(setTanggalDari)}
                        tanggalSampai={tanggalSampai}
                        onTanggalSampaiChange={applyFilter(setTanggalSampai)}
                        opsiDisposisi={opsiDisposisi}
                        disposisiKe={disposisiKe}
                        onDisposisiKeChange={applyFilter(setDisposisiKe)}
                    />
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
                                            <BarisSuratMasuk
                                                key={row.id}
                                                row={row}
                                                nomor={(pagination.page - 1) * pagination.limit + index + 1}
                                                isAdmin={isAdmin}
                                                tampilkanKolomUnit={tampilkanKolomUnit}
                                                onAksi={aksiBaris}
                                            />
                                        ))
                                    )}
                                </TableBody>
                            </Table>
                        )}
                    </div>

                    {/* Footer Pagination */}
                    {!loading && !loadError && pagination.totalPages > 1 && (
                        <SuratMasukPaginationFooter
                            count={data.length}
                            pagination={pagination}
                            onPageChange={(nextPage) => setPagination(prev => ({ ...prev, page: nextPage }))}
                        />
                    )}
                </CardContent>
            </Card>

            <ArchiveDialog
                open={archiveDialogOpen}
                onOpenChange={setArchiveDialogOpen}
                suratType="masuk"
                suratData={selectedSurat}
                onArchive={handleArchive}
            />

            <DistributeDialog
                open={distributeDialogOpen}
                onOpenChange={setDistributeDialogOpen}
                suratData={selectedSurat}
                sourceUnitId={selectedSurat?.unitKerjaId || resolvedUnitKerjaId || ''}
                onSuccess={() => {
                    setDistributeDialogOpen(false);
                    void fetchData();
                }}
            />

            <SuratMasukDeleteDialog
                open={deleteDialogOpen}
                onOpenChange={setDeleteDialogOpen}
                selectedSurat={selectedSurat}
                alasanHapus={alasanHapus}
                setAlasanHapus={setAlasanHapus}
                sedangMenghapus={sedangMenghapus}
                onConfirm={handleDelete}
            />
        </div>
    );
}

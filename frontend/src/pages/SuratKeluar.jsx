import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useAppConfig } from '@/context/app-config-context';
import { resolveEffectiveUnitKerjaId } from '@/lib/unit-kerja-scope';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { RefreshCw, AlertCircle, Inbox } from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { pesanGalat } from '@/lib/pesan-galat';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PILIHAN_URUTAN_SURAT, URUTAN_BAWAAN, parameterUrutan } from '@/lib/urutan-daftar-surat';
import { useKeadaanDaftarAwal, useSimpanKeadaanDaftar } from '@/hooks/use-keadaan-daftar';
import { bilanganTersimpan, pilihanTersimpan, tanggalTersimpan, tanggalUntukDisimpan, teksTersimpan } from '@/lib/keadaan-daftar';
import { ArchiveDialog, DaftarSuratTerhapus } from '@/components/surat/DialogSuratTertunda';
import { ImportFileDialog, ImportFromGDrive } from '@/components/surat/ImporSuratTertunda';
import { Checkbox } from '@/components/ui/checkbox';
import PersetujuanMassal from '@/components/surat/PersetujuanMassal';
import { saringPersetujuanDari, umumkanPersetujuanMenunggu } from '@/lib/persetujuan-menunggu';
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
import suratKeluarService from '@/services/surat-keluar.service';
import { useDaftarUnitKerja } from '@/hooks/use-daftar-unit-kerja';
import approvalService from '@/services/approval.service';
import { format } from 'date-fns';
import { ambilDaftarTerakhir, simpanDaftarTerakhir } from '@/lib/daftar-terakhir';
import { KELAS_BARIS_LAMA, MemperbaruiDaftar } from '@/components/surat/MemperbaruiDaftar';
import {
    BarisSuratKeluar,
    SuratKeluarDeleteDialog,
    SuratKeluarFilterPanel,
    SuratKeluarHeaderSection,
    SuratKeluarPaginationFooter,
    SuratKeluarPendingBanner,
    SuratKeluarStatsSection,
} from '@/components/surat-keluar/SuratKeluarListComponents';

const PILIHAN_BARIS_PER_HALAMAN = [10, 25, 50, 100];

export default function SuratKeluar() {
    const navigate = useNavigate();
    const { toast } = useToast();
    const { user, canWrite } = useAuth();
    const { capabilities } = useAppConfig();
    const isAdmin = canWrite();
    const isSuperAdmin = user?.role === 'super_admin';
    // Filter, pencarian, dan halaman terakhir; hanya terisi saat pengguna
    // kembali ke daftar ini (mis. dari halaman detail), bukan saat membukanya dari menu.
    const awal = useKeadaanDaftarAwal(user?.id, 'surat-keluar') || {};

    // Penyaring kerja persetujuan tersimpan di alamat halaman agar tautan dari
    // Dashboard dan sidebar langsung membuka daftar yang sudah tersaring.
    const [searchParams, setSearchParams] = useSearchParams();
    const saringPersetujuan = saringPersetujuanDari(searchParams.get('persetujuan'));

    // Data state. Kembali ke daftar menampilkan baris terakhir sambil memuat
    // ulang; kerangka tabel hanya tampil pada pemuatan pertama.
    const idPengguna = user?.id;
    const [tersimpan] = useState(() => ambilDaftarTerakhir('surat-keluar', { userId: idPengguna, keadaan: JSON.stringify([awal, saringPersetujuan]) }));
    const [data, setData] = useState(() => tersimpan?.data ?? []);
    const [sudahDimuat, setSudahDimuat] = useState(Boolean(tersimpan));
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [pagination, setPagination] = useState({
        page: bilanganTersimpan(awal.page, 1),
        // Halaman tersimpan hanya bermakna bersama jumlah baris per halamannya.
        limit: pilihanTersimpan(awal.baris, PILIHAN_BARIS_PER_HALAMAN, PILIHAN_BARIS_PER_HALAMAN[0]),
        total: tersimpan?.total ?? 0,
        totalPages: tersimpan?.totalPages ?? 1,
    });
    const [statsSnapshot, setStatsSnapshot] = useState({ scope: null, status: 'loading', data: null });
    const statsSeqRef = useRef(0);
    const [loadedPendingApprovals, setLoadedPendingApprovals] = useState([]);
    const pendingApprovals = useMemo(() => (isAdmin ? loadedPendingApprovals : []), [isAdmin, loadedPendingApprovals]);
    const [selectedIds, setSelectedIds] = useState(() => new Set());

    // Unit kerja filter for super admin
    const [selectedUnitKerja, setSelectedUnitKerja] = useState(isSuperAdmin ? teksTersimpan(awal.unit, 'all') : (resolveEffectiveUnitKerjaId(user) || undefined));

    // Filter states
    const [searchTerm, setSearchTerm] = useState(() => teksTersimpan(awal.cari, ''));
    const [debouncedSearchTerm, setDebouncedSearchTerm] = useState(searchTerm);
    const [isAdvancedOpen, setIsAdvancedOpen] = useState(saringPersetujuan !== 'all' || awal.lanjutan === true);
    const [tahun, setTahun] = useState(() => teksTersimpan(awal.tahun, 'all'));
    const [naskahDinas, setNaskahDinas] = useState(() => teksTersimpan(awal.naskahDinas, 'all'));
    const [tanggalDari, setTanggalDari] = useState(() => tanggalTersimpan(awal.tanggalDari));
    const [tanggalSampai, setTanggalSampai] = useState(() => tanggalTersimpan(awal.tanggalSampai));
    const [urutan, setUrutan] = useState(() => pilihanTersimpan(awal.urutan, PILIHAN_URUTAN_SURAT.map(pilihan => pilihan.value), URUTAN_BAWAAN));
    const keadaanDaftar = {
        page: pagination.page,
        baris: pagination.limit,
        unit: isSuperAdmin ? selectedUnitKerja : undefined,
        cari: searchTerm,
        lanjutan: isAdvancedOpen,
        tahun, naskahDinas, urutan,
        tanggalDari: tanggalUntukDisimpan(tanggalDari),
        tanggalSampai: tanggalUntukDisimpan(tanggalSampai),
    };
    useSimpanKeadaanDaftar(user?.id, 'surat-keluar', keadaanDaftar);
    // Dibaca saat jawaban tiba, sama dengan yang ditulis useSimpanKeadaanDaftar.
    const kunciKeadaan = JSON.stringify([keadaanDaftar, saringPersetujuan]);
    const kunciKeadaanRef = useRef(kunciKeadaan);
    useEffect(() => { kunciKeadaanRef.current = kunciKeadaan; }, [kunciKeadaan]);

    // Dialog states
    const [archiveDialogOpen, setArchiveDialogOpen] = useState(false);
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [selectedSurat, setSelectedSurat] = useState(null);
    const [alasanHapus, setAlasanHapus] = useState('');
    const [sedangMenghapus, setSedangMenghapus] = useState(false);
    // Super Admin: 'daftar' atau 'terhapus' (surat yang dihapus dan dapat dipulihkan).
    const [tampilan, setTampilan] = useState('daftar');

    // Load unit kerja list for super admin
    const { daftar: unitKerjaList, gagal: unitKerjaGagal, cobaLagi: muatUlangUnitKerja } = useDaftarUnitKerja(isSuperAdmin);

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
                naskahDinas: naskahDinas !== 'all' ? naskahDinas : undefined,
                persetujuan: saringPersetujuan !== 'all' ? saringPersetujuan : undefined,
                tanggalDari: tanggalDari ? format(tanggalDari, 'yyyy-MM-dd') : undefined,
                tanggalSampai: tanggalSampai ? format(tanggalSampai, 'yyyy-MM-dd') : undefined,
                urutan: parameterUrutan(urutan),
            };

            const response = await suratKeluarService.getAll(params);
            if (seq !== fetchSeqRef.current) return;
            if (!response.success) throw new Error('Daftar surat keluar tidak dapat dimuat.');
            if (response.success) {
                const totalPages = Math.max(1, response.pagination?.totalPages || 1);
                if (pagination.page > totalPages) {
                    changingPage = true;
                    setPagination(prev => ({ ...prev, page: totalPages }));
                    return; // The page effect fetches the last remaining page.
                }
                setData(response.data || []);
                setSudahDimuat(true);
                // Pilihan hanya berlaku untuk baris yang sedang tampil.
                setSelectedIds(new Set());
                setPagination(prev => ({
                    ...prev,
                    total: response.pagination?.total || 0,
                    totalPages,
                }));
                simpanDaftarTerakhir('surat-keluar', {
                    userId: idPengguna, keadaan: kunciKeadaanRef.current,
                    data: response.data || [], total: response.pagination?.total || 0, totalPages,
                });
            }
        } catch (error) {
            if (seq !== fetchSeqRef.current) return;
            setLoadError(true);
            console.error('Error fetching surat keluar:', error);
            toast({
                title: 'Gagal',
                description: 'Gagal memuat data surat keluar',
                variant: 'destructive',
            });
        } finally {
            if (seq === fetchSeqRef.current && !changingPage) setLoading(false);
        }
    }, [pagination.page, pagination.limit, debouncedSearchTerm, resolvedUnitKerjaId, tahun, naskahDinas, saringPersetujuan, tanggalDari, tanggalSampai, urutan, toast, idPengguna]);

    // Fetch stats from API
    const fetchStats = useCallback(async () => {
        const seq = ++statsSeqRef.current;
        setStatsSnapshot({ scope: statsScope, status: 'loading', data: null });
        try {
            const result = await suratKeluarService.getStats({ unitKerjaId: resolvedUnitKerjaId });
            if (seq !== statsSeqRef.current) return;
            if (!['total', 'diarsipkan'].every(key => Number.isSafeInteger(result?.[key]) && result[key] >= 0)
                || result.diarsipkan > result.total) {
                throw new Error('Statistik surat keluar tidak lengkap.');
            }
            setStatsSnapshot({ scope: statsScope, status: 'success', data: result });
        } catch (error) {
            if (seq !== statsSeqRef.current) return;
            console.error('Error fetching stats:', error);
            setStatsSnapshot({ scope: statsScope, status: 'error', data: null });
        }
    }, [resolvedUnitKerjaId, statsScope]);

    const fetchPendingApprovals = useCallback(async () => {
        if (!isAdmin) return;
        try {
            const menunggu = await approvalService.getPending();
            setLoadedPendingApprovals(menunggu);
            umumkanPersetujuanMenunggu(Array.isArray(menunggu) ? menunggu.length : 0);
        } catch (error) {
            console.error('Error fetching pending approvals:', error);
            setLoadedPendingApprovals([]);
        }
    }, [isAdmin]);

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

    const refreshAll = () => { void fetchData(); void fetchStats(); void fetchPendingApprovals(); };

    useEffect(() => {
        async function runFetchPending() {
            await fetchPendingApprovals();
        }
        void runFetchPending();
    }, [fetchPendingApprovals]);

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

    const hasActiveFilters = tahun !== 'all' || naskahDinas !== 'all' || saringPersetujuan !== 'all' ||
        tanggalDari || tanggalSampai || searchTerm;

    const setSaringPersetujuan = (nilai) => {
        setSearchParams(prev => {
            const next = new URLSearchParams(prev);
            if (nilai === 'all') next.delete('persetujuan');
            else next.set('persetujuan', nilai);
            return next;
        }, { replace: true });
        setPagination(prev => ({ ...prev, page: 1 }));
    };

    // Jumlah menunggu dihitung dari antrean persetujuan, sedangkan daftar
    // mengikuti kewenangan baca daftar. Bila daftar tersaring memuat lebih
    // sedikit surat, sisanya tetap dapat dibuka dari kartu di atas tabel.
    const tanpaPenyaringLain = !debouncedSearchTerm && tahun === 'all' && naskahDinas === 'all'
        && !tanggalDari && !tanggalSampai && (!isSuperAdmin || selectedUnitKerja === 'all');
    const menungguTakTampil = saringPersetujuan === 'menunggu_saya' && tanpaPenyaringLain && !loading && !loadError
        ? Math.max(0, pendingApprovals.length - pagination.total)
        : 0;
    const menungguUntukKartu = useMemo(() => {
        if (menungguTakTampil === 0 || pagination.totalPages > 1) return pendingApprovals;
        const idTampil = new Set(data.map(row => row.id));
        return [
            ...pendingApprovals.filter(item => !idTampil.has(item.suratId)),
            ...pendingApprovals.filter(item => idTampil.has(item.suratId)),
        ];
    }, [menungguTakTampil, pagination.totalPages, pendingApprovals, data]);
    const idMenungguSaya = useMemo(() => new Set(pendingApprovals.map(item => item.suratId)), [pendingApprovals]);
    const bisaDiajukan = (row) => isAdmin && !row.isArchived
        && ['draft', 'rejected'].includes(row.approvalStatus || 'draft')
        && Boolean(user?.id) && row.createdBy === user.id;
    const bisaDisetujui = (row) => isAdmin && !row.isArchived && row.approvalStatus === 'pending'
        && (row.currentApproverId === user?.id || idMenungguSaya.has(row.id));
    const bisaDipilih = (row) => bisaDiajukan(row) || bisaDisetujui(row);
    const barisBisaDipilih = data.filter(bisaDipilih);
    const barisTerpilih = data.filter(row => selectedIds.has(row.id));
    const semuaTerpilih = barisBisaDipilih.length > 0 && barisBisaDipilih.every(row => selectedIds.has(row.id));
    const togglePilih = useCallback((id, pilih) => setSelectedIds(prev => {
        const next = new Set(prev);
        if (pilih) next.add(id); else next.delete(id);
        return next;
    }), []);
    const togglePilihSemua = (pilih) => setSelectedIds(pilih ? new Set(barisBisaDipilih.map(row => row.id)) : new Set());
    const jumlahKolom = (isAdmin ? 7 : 6) + (tampilkanKolomUnit ? 1 : 0);

    // Applying a filter must restart from the first page
    const applyFilter = (setter) => (value) => {
        setter(value);
        setPagination(prev => ({ ...prev, page: 1 }));
    };

    const clearAllFilters = () => {
        setSearchTerm('');
        setTahun('all');
        setNaskahDinas('all');
        setTanggalDari(null);
        setTanggalSampai(null);
        setSaringPersetujuan('all');
    };

    // Action handlers: satu fungsi tetap untuk menu tindakan setiap baris
    // (BarisSuratKeluar), agar baris ber-memo tidak dirender ulang.
    const aksiBaris = useCallback((jenis, surat) => {
        if (jenis === 'detail') navigate(`/surat/keluar/${surat.id}`);
        else if (jenis === 'edit') navigate(`/surat/keluar/edit/${surat.id}`);
        else if (jenis === 'arsip') { setSelectedSurat(surat); setArchiveDialogOpen(true); }
        else if (jenis === 'hapus') { setSelectedSurat(surat); setDeleteDialogOpen(true); }
    }, [navigate]);

    const handleArchive = async (metadata) => {
        try {
            await suratKeluarService.archive(selectedSurat.id, metadata);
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
            await suratKeluarService.delete(selectedSurat.id, { alasan: alasanHapus.trim() });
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
            <SuratKeluarHeaderSection
                isSuperAdmin={isSuperAdmin}
                unitKerjaGagal={unitKerjaGagal}
                unitKerjaList={unitKerjaList}
                onRetryUnitKerja={muatUlangUnitKerja}
                selectedUnitKerja={selectedUnitKerja}
                onSelectUnitKerja={(val) => { setSelectedUnitKerja(val); setPagination(prev => ({ ...prev, page: 1 })); }}
                loading={loading}
                onRefresh={refreshAll}
                isAdmin={isAdmin}
                userRole={user?.role}
                importActions={isAdmin ? (
                    <>
                        <ImportFromGDrive
                            type="surat-keluar"
                            unitKerjaId={resolvedUnitKerjaId}
                            onImportComplete={refreshAll}
                        />
                        <ImportFileDialog
                            type="surat-keluar"
                            unitKerjaId={resolvedUnitKerjaId}
                            onImportComplete={refreshAll}
                        />
                    </>
                ) : null}
                exportFilters={{
                    unitKerjaId: resolvedUnitKerjaId,
                    search: debouncedSearchTerm || undefined,
                    tahun: tahun !== 'all' ? tahun : undefined,
                    naskahDinas: naskahDinas !== 'all' ? naskahDinas : undefined,
                    // Berkas ekspor harus sama dengan daftar di layar.
                    persetujuan: saringPersetujuan !== 'all' ? saringPersetujuan : undefined,
                    tanggalDari: tanggalDari ? format(tanggalDari, 'yyyy-MM-dd') : undefined,
                    tanggalSampai: tanggalSampai ? format(tanggalSampai, 'yyyy-MM-dd') : undefined,
                    urutan: parameterUrutan(urutan),
                }}
                onNavigate={navigate}
            />

            <SuratKeluarPendingBanner
                pendingCount={pendingApprovals.length}
                menungguTakTampil={menungguTakTampil}
                menungguUntukKartu={menungguUntukKartu}
                saringPersetujuan={saringPersetujuan}
                onShowAllPending={() => setSaringPersetujuan('menunggu_saya')}
            />

            <SuratKeluarStatsSection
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
                <DaftarSuratTerhapus jenis="keluar" unitKerjaId={resolvedUnitKerjaId} onDipulihkan={refreshAll} />
            )}

            {/* Main Content Area */}
            <Card className={`shadow-sm border-border/60 ${tampilan === 'terhapus' ? 'hidden' : ''}`}>
                <CardHeader className="pb-4">
                    <SuratKeluarFilterPanel
                        searchTerm={searchTerm}
                        onSearchChange={setSearchTerm}
                        urutan={urutan}
                        onUrutanChange={applyFilter(setUrutan)}
                        isAdvancedOpen={isAdvancedOpen}
                        onAdvancedOpenChange={setIsAdvancedOpen}
                        hasActiveFilters={Boolean(hasActiveFilters)}
                        onClearAllFilters={clearAllFilters}
                        tahun={tahun}
                        onTahunChange={applyFilter(setTahun)}
                        naskahDinas={naskahDinas}
                        onNaskahDinasChange={applyFilter(setNaskahDinas)}
                        isAdmin={isAdmin}
                        saringPersetujuan={saringPersetujuan}
                        onSaringPersetujuanChange={setSaringPersetujuan}
                        tanggalDari={tanggalDari}
                        onTanggalDariChange={applyFilter(setTanggalDari)}
                        tanggalSampai={tanggalSampai}
                        onTanggalSampaiChange={applyFilter(setTanggalSampai)}
                    />
                </CardHeader>

                <CardContent className="p-0">
                    <div className="border-t border-border/60">
                        {isAdmin && (
                            <PersetujuanMassal
                                jumlahDipilih={loading || loadError ? 0 : barisTerpilih.length}
                                dapatDiajukan={barisTerpilih.filter(bisaDiajukan)}
                                dapatDisetujui={barisTerpilih.filter(bisaDisetujui)}
                                onBatalPilih={() => setSelectedIds(new Set())}
                                onSelesai={refreshAll}
                            />
                        )}
                        {loading && sudahDimuat && <MemperbaruiDaftar />}
                        {loading && !sudahDimuat ? (
                            <div className="p-4">
                                <TableSkeleton columns={7} rows={5} />
                            </div>
                        ) : loadError && !loading ? (
                            <div role="alert" className="flex flex-col items-center gap-3 px-4 py-12 text-center">
                                <AlertCircle className="h-8 w-8 text-destructive" aria-hidden="true" />
                                <p className="font-medium">Gagal memuat daftar surat keluar</p>
                                <p className="text-sm text-muted-foreground">Periksa koneksi Anda lalu coba lagi.</p>
                                <Button variant="outline" onClick={refreshAll}>
                                    <RefreshCw className="h-4 w-4" aria-hidden="true" /> Coba lagi
                                </Button>
                            </div>
                        ) : (
                            <Table responsive aria-busy={loading || undefined} className={loading ? KELAS_BARIS_LAMA : undefined}>
                                <TableHeader className="bg-muted/30">
                                    <TableRow className="hover:bg-transparent">
                                        {isAdmin && (
                                            <TableHead className="w-[40px]">
                                                <Checkbox
                                                    aria-label="Pilih semua di halaman ini"
                                                    checked={semuaTerpilih}
                                                    disabled={barisBisaDipilih.length === 0}
                                                    onCheckedChange={(nilai) => togglePilihSemua(nilai === true)}
                                                />
                                            </TableHead>
                                        )}
                                        <TableHead className="w-[50px] text-center">No.</TableHead>
                                        <TableHead className="w-[120px]">Tanggal</TableHead>
                                        <TableHead className="w-[160px]">Nomor Surat</TableHead>
                                        {tampilkanKolomUnit && <TableHead className="w-[180px]">Unit Kerja</TableHead>}
                                        <TableHead>Perihal & Tujuan</TableHead>
                                        <TableHead className="w-[180px]">Status</TableHead>
                                        <TableHead className="w-[100px] text-right">Aksi</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {data.length === 0 ? (
                                        <TableRow>
                                            <TableCell colSpan={jumlahKolom} className="text-center py-16 text-muted-foreground">
                                                <div className="flex flex-col items-center justify-center gap-2">
                                                    <div className="p-3 bg-muted rounded-full">
                                                        <Inbox className="h-8 w-8 opacity-50" />
                                                    </div>
                                                    <p className="font-medium">Tidak ada surat keluar ditemukan</p>
                                                    <p className="text-sm text-muted-foreground">
                                                        {searchTerm || hasActiveFilters ? 'Coba sesuaikan filter pencarian Anda' : 'Belum ada data surat di sistem'}
                                                    </p>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ) : (
                                        data.map((row, index) => (
                                            <BarisSuratKeluar
                                                key={row.id}
                                                row={row}
                                                nomor={(pagination.page - 1) * pagination.limit + index + 1}
                                                isAdmin={isAdmin}
                                                dapatDipilih={bisaDipilih(row)}
                                                terpilih={selectedIds.has(row.id)}
                                                onPilih={togglePilih}
                                                tampilkanKolomUnit={tampilkanKolomUnit}
                                                tampilkanBerkas={Boolean(capabilities.files)}
                                                onAksi={aksiBaris}
                                            />
                                        ))
                                    )}
                                </TableBody>
                            </Table>
                        )}
                    </div>

                    {/* Footer Pagination */}
                    {!loading && !loadError && (pagination.total > PILIHAN_BARIS_PER_HALAMAN[0] || pagination.totalPages > 1) && (
                        <SuratKeluarPaginationFooter
                            count={data.length}
                            pagination={pagination}
                            onLimitChange={(nextLimit) => setPagination(prev => ({ ...prev, limit: nextLimit, page: 1 }))}
                            onPageChange={(nextPage) => setPagination(prev => ({ ...prev, page: nextPage }))}
                        />
                    )}
                </CardContent>
            </Card>

            <ArchiveDialog
                open={archiveDialogOpen}
                onOpenChange={setArchiveDialogOpen}
                suratType="keluar"
                suratData={selectedSurat}
                onArchive={handleArchive}
            />

            <SuratKeluarDeleteDialog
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

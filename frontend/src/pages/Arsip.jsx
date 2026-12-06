import { useState, useEffect, useCallback, useRef } from 'react'
import { useAuth } from '@/context/AuthContext'
import { useAppConfig } from '@/context/app-config-context'
import { resolveEffectiveUnitKerjaId } from '@/lib/unit-kerja-scope'
import { Link, useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { Archive, RefreshCw, Search, Eye, Clock, Upload, ChevronUp, ExternalLink, Inbox, Filter, ChevronDown, CheckCircle2, AlertCircle, FileText, MoreHorizontal, FolderArchive, Building2, X, Files, Plus } from 'lucide-react'
import { format, isValid, parseISO } from 'date-fns'
import { id as localeId } from 'date-fns/locale'
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card'
import { Button, buttonVariants } from '@/components/ui/button'
import ImportUnitRequiredButton from '@/components/ImportUnitRequiredButton'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { ExportButton } from '@/components/ExportButton'
import { canExportReports } from '@/lib/provisioning-access'
import ImportCsvDialog from '@/components/ImportCsvDialog'
import { TambahArsipDialog } from '@/components/arsip/TambahArsipDialog'
import { ArchiveLifecycleWidget } from '@/components/ArchiveLifecycleWidget'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table'
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '@/components/ui/tooltip'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
    Tabs,
    TabsContent,
    TabsList,
    TabsTrigger,
} from "@/components/ui/tabs"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useArchiveList } from '@/hooks/use-archive-list'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { readArchiveListQuery, TAB_ARSIP_BAWAAN, writeArchiveListQuery } from '@/lib/archive-list-query'
import { ArchivePreviewPanel } from '@/components/archives/ArchivePreviewPanel'
import { SavedArchiveFilters } from '@/components/archives/SavedArchiveFilters'
import {
    Pagination,
    PaginationContent,
    PaginationItem,
} from "@/components/ui/pagination"
import { arsipService } from '@/services/arsip.service'
import { useDaftarUnitKerja } from '@/hooks/use-daftar-unit-kerja'
import { GagalMuatUnitKerja } from '@/components/GagalMuatUnitKerja'
import storageLocationService from '@/services/storage-location.service'
import { tautanArsipLokasi } from '@/components/arsip/lokasi-simpan'
import { keteranganRetensiKosong, keteranganRetensiSingkat } from '@/components/arsip/retensi-arsip'
import { TableSkeleton } from '@/components/skeletons'

const VALID_TABS = ['keluar', 'masuk', 'lainnya', 'retensi']
const TAB_DAFTAR = ['keluar', 'masuk', 'lainnya']

// Tab daftar arsip: jumlah per lokasi simpan dan label untuk tautan antartab.
const JENIS_TAB = Object.freeze({
    masuk: { hitungan: 'arsipMasukCount', label: 'arsip surat masuk' },
    keluar: { hitungan: 'arsipKeluarCount', label: 'arsip surat keluar' },
    lainnya: { hitungan: 'arsipLainnyaCount', label: 'arsip lainnya' },
})

// Tanggal di daftar ditulis seperti di halaman detail arsip ("3 November 2026").
// Nilai yang bukan tanggal ditampilkan apa adanya.
function formatTanggal(nilai) {
    if (!nilai) return '—'
    const tanggal = nilai instanceof Date ? nilai : parseISO(String(nilai))
    return isValid(tanggal) ? format(tanggal, 'd MMMM yyyy', { locale: localeId }) : String(nilai)
}

// Server baru mengisi nasib akhir setelah pemicu retensi terverifikasi; sampai
// itu kolom memakai keterangan yang sama dengan halaman detail, dipendekkan.
function NasibAkhir({ arsip }) {
    const keterangan = arsip.hasilAkhir ? null : keteranganRetensiKosong(arsip)
    if (keterangan) {
        return <span className="text-xs italic leading-tight text-muted-foreground" title={keterangan}>{keteranganRetensiSingkat(keterangan)}</span>
    }
    return (
        <Badge variant={arsip.hasilAkhir === 'Permanen' ? 'default' : arsip.hasilAkhir === 'Musnah' ? 'destructive' : 'secondary'} className="text-xs px-2">
            {arsip.hasilAkhir || '-'}
        </Badge>
    )
}

export default function Arsip() {
    const { tab } = useParams()
    const navigate = useNavigate()
    const { user, canWrite } = useAuth()
    const { capabilities } = useAppConfig()
    const isAdmin = canWrite()
    const isSuperAdmin = user?.role === 'super_admin'
    const [searchParams, setSearchParams] = useSearchParams()
    const query = readArchiveListQuery(searchParams)
    const { search: searchTerm, tahun: tahunFilter, lokasi: lokasiFilter, page: currentPage, pageSize } = query
    const selectedUnitKerja = isSuperAdmin ? query.unitKerjaId : (resolveEffectiveUnitKerjaId(user) || 'all')
    const updateQuery = (changes, replace = true) => setSearchParams(
        writeArchiveListQuery({ ...query, ...changes }), { replace },
    )
    const setSearchTerm = search => updateQuery({ search, page: 1 })
    // The box keeps what the user is typing; only a settled value reaches the
    // URL and the list request. Any change of the URL search (the draft's own
    // commit, a chip, saved filter or reset) restarts the draft from the URL, so
    // a cleared search is not written back by the stale draft.
    const [searchDraft, setSearchDraft] = useState({ base: searchTerm, value: searchTerm })
    if (searchDraft.base !== searchTerm) setSearchDraft({ base: searchTerm, value: searchTerm })
    const searchInput = searchDraft.base === searchTerm ? searchDraft.value : searchTerm
    const settledSearch = useDebouncedValue(searchInput, 300)
    useEffect(() => {
        if (settledSearch !== searchInput || settledSearch === searchTerm) return
        setSearchParams(previous => writeArchiveListQuery({ ...readArchiveListQuery(previous), search: settledSearch, page: 1 }), { replace: true })
    }, [settledSearch, searchInput, searchTerm, setSearchParams])
    const setTahunFilter = tahun => updateQuery({ tahun, page: 1 })
    const setPage = useCallback((page, replace = false) => {
        setSearchParams(previous => writeArchiveListQuery({ ...readArchiveListQuery(previous), page }), { replace })
    }, [setSearchParams])

    // Valid tabs
    const activeTab = VALID_TABS.includes(tab) ? tab : TAB_ARSIP_BAWAAN

    const [refreshVersion, setRefreshVersion] = useState(0)
    const [statsSnapshot, setStatsSnapshot] = useState({ scope: null, status: 'loading', data: null })
    const [isAdvancedOpen, setIsAdvancedOpen] = useState(tahunFilter !== 'all')
    const [selection, setSelection] = useState(null)
    const previewTrigger = useRef(null)

    // Unit kerja filter for super admin
    const { daftar: unitKerjaList, gagal: unitKerjaGagal, cobaLagi: muatUlangUnitKerja } = useDaftarUnitKerja(isSuperAdmin)

    // Resolve effective unitKerjaId
    const resolvedUnitKerjaId = isSuperAdmin
        ? (selectedUnitKerja === 'all' ? undefined : selectedUnitKerja)
        : (resolveEffectiveUnitKerjaId(user) || undefined)
    const statsScope = JSON.stringify([user?.id, user?.role, resolvedUnitKerjaId])
    const statsLoading = statsSnapshot.scope !== statsScope || statsSnapshot.status === 'loading'
    const arsipStats = !statsLoading && statsSnapshot.status === 'success' ? statsSnapshot.data : null

    // Fetch arsip stats
    useEffect(() => {
        let active = true
        const fetchArsipStats = async () => {
            setStatsSnapshot({ scope: statsScope, status: 'loading', data: null })
            try {
                const result = await arsipService.getStats({ unitKerjaId: resolvedUnitKerjaId })
                if (!active) return
                if (!['total', 'arsipMasuk', 'arsipKeluar'].every(key => Number.isSafeInteger(result?.[key]) && result[key] >= 0)) {
                    throw new Error('Statistik arsip tidak lengkap.')
                }
                setStatsSnapshot({ scope: statsScope, status: 'success', data: result })
            } catch (error) {
                if (!active) return
                console.error('Error fetching arsip stats:', error)
                setStatsSnapshot({ scope: statsScope, status: 'error', data: null })
            }
        }
        fetchArsipStats()
        return () => { active = false }
    }, [activeTab, resolvedUnitKerjaId, refreshVersion, statsScope])

    // Nama lokasi simpan untuk chip filter; tanpa nama, chip memakai teks umum.
    const [lokasiTerpilih, setLokasiTerpilih] = useState(null)
    useEffect(() => {
        if (!lokasiFilter || !resolvedUnitKerjaId) return
        let active = true
        storageLocationService.getById(lokasiFilter, resolvedUnitKerjaId)
            .then(lokasi => { if (active && lokasi?.id === lokasiFilter) setLokasiTerpilih(lokasi) })
            .catch(() => {})
        return () => { active = false }
    }, [lokasiFilter, resolvedUnitKerjaId])
    const labelLokasi = lokasiTerpilih?.id === lokasiFilter
        ? `${lokasiTerpilih.name} (${lokasiTerpilih.code})`
        : 'lokasi terpilih'
    // Daftar hanya menampilkan satu jenis arsip per tab; sebutkan sisanya.
    const tabLainBerisi = lokasiTerpilih?.id === lokasiFilter && JENIS_TAB[activeTab]
        ? TAB_DAFTAR.filter(jenis => jenis !== activeTab)
            .map(jenis => ({ tab: jenis, label: JENIS_TAB[jenis].label, jumlah: lokasiTerpilih[JENIS_TAB[jenis].hitungan] || 0 }))
            .filter(lain => lain.jumlah > 0)
        : []

    // Redirect if tab is invalid
    useEffect(() => {
        if (!VALID_TABS.includes(tab)) {
            navigate({ pathname: `/arsip/${TAB_ARSIP_BAWAAN}`, search: searchParams.toString() }, { replace: true })
        }
    }, [tab, navigate, searchParams])

    const handleTabChange = (value) => {
        navigate({ pathname: `/arsip/${value}`, search: writeArchiveListQuery({ ...query, page: 1 }).toString() })
    }

    const list = useArchiveList({
        scope: statsScope, tab: activeTab, search: searchTerm, tahun: tahunFilter,
        unitKerjaId: resolvedUnitKerjaId, storageLocationId: lokasiFilter, page: currentPage, pageSize,
        revision: refreshVersion, onPageChange: setPage,
    })
    const { rows: currentData, totalPages, total: totalItems, loading: isLoading, error: loadError } = list
    const selectedArchiveId = selection?.key === list.key ? selection.id : null
    const closePreview = () => {
        setSelection(null)
        if (previewTrigger.current?.isConnected) previewTrigger.current.focus()
    }
    const applySavedFilters = filters => navigate({
        pathname: `/arsip/${filters.tab}`,
        search: writeArchiveListQuery({
            ...filters,
            lokasi: filters.lokasi || '',
            unitKerjaId: isSuperAdmin ? filters.unitKerjaId : 'all',
            page: 1,
        }).toString(),
    })

    // Action handlers
    const handleViewDetail = (row) => navigate(`/arsip/detail/${row.id}`)

    const hasActiveFilters = tahunFilter !== 'all' || searchTerm || lokasiFilter || (isSuperAdmin && selectedUnitKerja !== 'all')

    const clearAllFilters = () => {
        updateQuery({ search: '', tahun: 'all', unitKerjaId: 'all', lokasi: '', page: 1 })
    }

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            {/* Page Header */}
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0 space-y-1">
                    <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                        <div className="p-2 bg-blue-100 dark:bg-blue-500/15 rounded-lg">
                            <Archive className="h-6 w-6 text-blue-600 dark:text-blue-400" />
                        </div>
                        Manajemen Arsip
                    </h1>
                    <p className="text-muted-foreground">
                        Kelola pusat arsip surat dan pantau jadwal retensi
                    </p>
                </div>
                {unitKerjaGagal && unitKerjaList.length === 0 && <GagalMuatUnitKerja onCobaLagi={muatUlangUnitKerja} />}
                {/* Unit Kerja Selector for Super Admin */}
                {isSuperAdmin && unitKerjaList.length > 0 && (
                    <div className="w-full space-y-1.5 sm:w-auto">
                        <label htmlFor="arsip-unit-kerja" className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                            <Building2 className="h-4 w-4" aria-hidden="true" /> Unit kerja
                        </label>
                        <Select value={selectedUnitKerja} onValueChange={unitKerjaId => updateQuery({ unitKerjaId, page: 1 })}>
                            <SelectTrigger id="arsip-unit-kerja" className="h-9 w-full sm:w-[220px]">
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
                    <Button variant="outline" onClick={() => setRefreshVersion(version => version + 1)} disabled={isLoading} size="sm" className="h-9">
                        <RefreshCw className={`h-3.5 w-3.5 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
                        Perbarui
                    </Button>

                    {isAdmin && resolvedUnitKerjaId && (
                        <TambahArsipDialog
                            unitKerjaId={resolvedUnitKerjaId}
                            jenisAwal={TAB_DAFTAR.includes(activeTab) ? activeTab : 'lainnya'}
                            onSaved={arsip => navigate(`/arsip/detail/${arsip.id}`)}
                        />
                    )}

                    {isAdmin && resolvedUnitKerjaId && <ImportCsvDialog type="arsip" unitKerjaId={resolvedUnitKerjaId} onImportComplete={() => setRefreshVersion(version => version + 1)} />}

                    {/* Super Admin pada "Semua Unit Kerja": tombol tetap terlihat, tidak
                        aktif, dengan petunjuk memilih unit (sama dengan impor surat). */}
                    {isAdmin && isSuperAdmin && !resolvedUnitKerjaId && (
                        <>
                            <ImportUnitRequiredButton className={`${buttonVariants({ variant: 'default', size: 'sm' })} h-9`}>
                                <Plus className="mr-2 h-3.5 w-3.5" aria-hidden="true" /> Tambah Arsip
                            </ImportUnitRequiredButton>
                            <ImportUnitRequiredButton className={`${buttonVariants({ variant: 'outline', size: 'sm' })} h-9`}>
                                <Upload className="mr-2 h-3.5 w-3.5" aria-hidden="true" />Impor CSV
                            </ImportUnitRequiredButton>
                        </>
                    )}

                    {canExportReports(user?.role) && (
                        <ExportButton
                            type="arsip"
                            filters={{
                                jenisArsip: TAB_DAFTAR.includes(activeTab) ? activeTab : undefined,
                                unitKerjaId: resolvedUnitKerjaId,
                                search: searchTerm || undefined,
                                tahun: tahunFilter !== 'all' ? tahunFilter : undefined,
                                // Berkas ekspor harus sama dengan daftar di layar.
                                storageLocationId: lokasiFilter || undefined,
                            }}
                        />
                    )}

                    {isAdmin && capabilities.fileUploads && capabilities.bulkOcr !== false && (
                        <Button asChild variant="default" size="sm" className="h-9 shadow-sm hover:shadow-md transition-shadow">
                            <Link to="/bulk-upload">
                                <Upload className="mr-2 h-3.5 w-3.5" />
                                Unggah Massal
                            </Link>
                        </Button>
                    )}
                </div>
            </div>

            {/* Quick Stats */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card className="shadow-sm border-l-4 border-l-blue-500 card-hover">
                    <CardContent className="p-4 flex items-center justify-between">
                        <div className="space-y-0.5">
                            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Total Arsip</p>
                            <p className="text-2xl font-bold">{arsipStats?.total ?? '—'}</p>
                        </div>
                        <div className="p-2.5 bg-blue-100 dark:bg-blue-500/15 rounded-full text-blue-600 dark:text-blue-400">
                            <FolderArchive className="h-5 w-5" />
                        </div>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-emerald-500 card-hover">
                    <CardContent className="p-4 flex items-center justify-between">
                        <div className="space-y-0.5">
                            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Arsip Masuk</p>
                            <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{arsipStats?.arsipMasuk ?? '—'}</p>
                        </div>
                        <div className="p-2.5 bg-emerald-100 dark:bg-emerald-500/15 rounded-full text-emerald-600 dark:text-emerald-400">
                            <Inbox className="h-5 w-5" />
                        </div>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-yellow-500 card-hover">
                    <CardContent className="p-4 flex items-center justify-between">
                        <div className="space-y-0.5">
                            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Arsip Keluar</p>
                            <p className="text-2xl font-bold text-warning">{arsipStats?.arsipKeluar ?? '—'}</p>
                        </div>
                        <div className="p-2.5 bg-warning/15 rounded-full text-warning">
                            <Upload className="h-5 w-5" />
                        </div>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-violet-500 card-hover">
                    <CardContent className="p-4 flex items-center justify-between">
                        <div className="space-y-0.5">
                            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Arsip Lainnya</p>
                            <p className="text-2xl font-bold text-violet-600 dark:text-violet-400">{arsipStats ? (arsipStats.arsipLainnya ?? 0) : '—'}</p>
                        </div>
                        <div className="p-2.5 bg-violet-100 dark:bg-violet-500/15 rounded-full text-violet-600 dark:text-violet-400">
                            <Files className="h-5 w-5" />
                        </div>
                    </CardContent>
                </Card>
            </div>

            {statsLoading ? <p role="status" className="text-sm text-muted-foreground">Memuat statistik…</p> : !arsipStats && (
                <div role="alert" className="rounded-lg border border-destructive/40 p-3">
                    <p className="text-sm">Statistik belum tersedia. Periksa koneksi dan coba lagi.</p>
                    <Button variant="outline" size="sm" className="mt-2" onClick={() => setRefreshVersion(version => version + 1)}>Coba lagi statistik</Button>
                </div>
            )}

            {/* Main Content with Tabs */}
            <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <TabsList className="flex w-full bg-muted/50 p-1 sm:w-fit">
                        <TabsTrigger value="keluar" className="gap-2">
                            <Upload className="h-4 w-4" /><span className="sm:hidden">Keluar</span><span className="hidden sm:inline">Arsip Surat Keluar</span>
                        </TabsTrigger>
                        <TabsTrigger value="masuk" className="gap-2">
                            <Inbox className="h-4 w-4" /><span className="sm:hidden">Masuk</span><span className="hidden sm:inline">Arsip Surat Masuk</span>
                        </TabsTrigger>
                        <TabsTrigger value="lainnya" className="gap-2">
                            <Files className="h-4 w-4" /><span className="sm:hidden">Lainnya</span><span className="hidden sm:inline">Arsip Lainnya</span>
                        </TabsTrigger>
                        <TabsTrigger value="retensi" className="gap-2">
                            <Clock className="h-4 w-4" /><span className="sm:hidden">Retensi</span><span className="hidden sm:inline">Status Retensi</span>
                        </TabsTrigger>
                    </TabsList>
                </div>

                <TabsContent value="retensi" className="space-y-4 outline-none animate-in fade-in slide-in-from-bottom-2 duration-300">
                    <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                        <div className="md:col-span-2 lg:col-span-2">
                            <ArchiveLifecycleWidget unitKerjaId={resolvedUnitKerjaId} perluPilihUnit={isSuperAdmin && !resolvedUnitKerjaId} />
                        </div>
                        <Card className="h-fit">
                            <CardHeader className="bg-muted/30 pb-3">
                                <CardTitle className="text-base flex items-center gap-2">
                                    <FileText className="h-4 w-4 text-primary" />
                                    Panduan Retensi
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="text-sm space-y-4 pt-4">
                                <p className="text-muted-foreground leading-relaxed">
                                    Jadwal Retensi Arsip (JRA) memakai <strong>master aturan aktif yang sudah diverifikasi</strong>.
                                    Sistem menghitung masa retensi hanya setelah klasifikasi, aturan JRA, dan pemicu retensinya tercatat resmi.
                                </p>
                                <div className="space-y-3 pt-2">
                                    <div className="flex items-start gap-3">
                                        <Badge variant="secondary" className="mt-0.5 w-20 justify-center">Aktif</Badge>
                                        <div className="space-y-1">
                                            <p className="font-medium text-xs">Masa Retensi Aktif</p>
                                            <p className="text-xs text-muted-foreground">Arsip frekuensi tinggi penggunaannya dan disimpan di unit kerja.</p>
                                        </div>
                                    </div>
                                    <div className="flex items-start gap-3">
                                        <Badge variant="outline" className="mt-0.5 w-20 justify-center border-orange-200 bg-orange-50 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300">Inaktif</Badge>
                                        <div className="space-y-1">
                                            <p className="font-medium text-xs">Masa Retensi Inaktif</p>
                                            <p className="text-xs text-muted-foreground">Frekuensi rendah, disimpan di pusat arsip.</p>
                                        </div>
                                    </div>
                                    <div className="flex items-start gap-3">
                                        <Badge className="mt-0.5 w-20 justify-center">Permanen</Badge>
                                        <div className="space-y-1">
                                            <p className="font-medium text-xs">Nasib Akhir: Permanen</p>
                                            <p className="text-xs text-muted-foreground">Memiliki nilai guna berkelanjutan, diserahkan ke ANRI.</p>
                                        </div>
                                    </div>
                                    <div className="flex items-start gap-3">
                                        <Badge variant="destructive" className="mt-0.5 w-20 justify-center">Musnah</Badge>
                                        <div className="space-y-1">
                                            <p className="font-medium text-xs">Nasib Akhir: Musnah</p>
                                            <p className="text-xs text-muted-foreground">Tidak memiliki nilai guna, dapat dimusnahkan setelah masa retensi habis.</p>
                                        </div>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>
                    </div>
                </TabsContent>

                {/* Shared Content for Masuk/Keluar Tabs */}
                {TAB_DAFTAR.includes(activeTab) && (
                    <TabsContent value={activeTab} className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-300">
                        <div className={selectedArchiveId ? 'grid min-w-0 items-start gap-4 xl:grid-cols-2' : 'min-w-0'}>
                        <Card className={`min-w-0 shadow-sm border-border/60 ${selectedArchiveId ? 'order-2 xl:order-1' : ''}`}>
                            <CardHeader className="pb-4">
                                <div className="flex flex-col space-y-4">
                                    <div className="flex flex-col md:flex-row gap-3 md:items-end">
                                        <div className="min-w-0 flex-1 space-y-1.5">
                                            <label htmlFor="arsip-search" className="text-sm font-medium">Cari arsip</label>
                                            <div className="relative">
                                                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                                                <Input
                                                    id="arsip-search"
                                                    type="search"
                                                    maxLength={255}
                                                    placeholder="Nomor berkas, nomor surat, atau perihal…"
                                                    className="pl-9 bg-background/50 border-input/60 focus:bg-background transition-colors"
                                                    value={searchInput}
                                                    onChange={(e) => {
                                                        setSearchDraft({ base: searchTerm, value: e.target.value })
                                                        setSelection(null)
                                                    }}
                                                />
                                            </div>
                                        </div>
                                        <Collapsible open={isAdvancedOpen} onOpenChange={setIsAdvancedOpen} className="flex-none">
                                            <CollapsibleTrigger asChild>
                                                <Button variant="outline" aria-controls="arsip-filter-lanjutan" aria-expanded={isAdvancedOpen} className={`gap-2 w-full md:w-auto ${isAdvancedOpen ? 'bg-muted' : ''}`}>
                                                    <Filter aria-hidden="true" className="h-4 w-4" />
                                                    <span>Filter</span>
                                                    {tahunFilter !== 'all' && (
                                                        <Badge variant="secondary" className="ml-0.5 h-5 w-5 p-0 justify-center bg-primary/10 text-primary">!</Badge>
                                                    )}
                                                    {isAdvancedOpen ? <ChevronUp aria-hidden="true" className="h-3 w-3 opacity-50" /> : <ChevronDown aria-hidden="true" className="h-3 w-3 opacity-50" />}
                                                </Button>
                                            </CollapsibleTrigger>
                                        </Collapsible>
                                        {hasActiveFilters && (
                                            <Button variant="ghost" size="icon" onClick={clearAllFilters} className="text-muted-foreground hover:text-destructive shrink-0" aria-label="Hapus semua filter" title="Hapus semua filter">
                                                <X className="h-4 w-4" />
                                            </Button>
                                        )}
                                    </div>
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        <p className="text-xs text-muted-foreground">Pilih uraian berkas untuk melihat pratinjau dan informasi arsip.</p>
                                        <SavedArchiveFilters userId={user?.id} filters={{ ...query, tab: activeTab, unitKerjaId: selectedUnitKerja }} onApply={applySavedFilters} />
                                    </div>
                                    {hasActiveFilters && <div aria-label="Filter aktif" className="flex flex-wrap gap-2">
                                        {searchTerm && <Button variant="secondary" size="sm" className="h-auto min-h-9 max-w-full whitespace-normal break-all text-left" onClick={() => setSearchTerm('')} aria-label="Hapus filter pencarian">Pencarian: {searchTerm}<X className="ml-2 h-3.5 w-3.5 shrink-0" aria-hidden="true" /></Button>}
                                        {tahunFilter !== 'all' && <Button variant="secondary" size="sm" onClick={() => setTahunFilter('all')} aria-label="Hapus filter tahun">Tahun: {tahunFilter}<X className="ml-2 h-3.5 w-3.5" aria-hidden="true" /></Button>}
                                        {lokasiFilter && <Button variant="secondary" size="sm" className="h-auto min-h-9 max-w-full whitespace-normal text-left" onClick={() => updateQuery({ lokasi: '', page: 1 })} aria-label="Hapus filter lokasi simpan">Lokasi simpan: {labelLokasi}<X className="ml-2 h-3.5 w-3.5 shrink-0" aria-hidden="true" /></Button>}
                                        {isSuperAdmin && selectedUnitKerja !== 'all' && <Button variant="secondary" size="sm" className="h-auto min-h-9 max-w-full whitespace-normal text-left" onClick={() => updateQuery({ unitKerjaId: 'all', page: 1 })} aria-label="Hapus filter unit">Unit: {unitKerjaList.find(unit => unit.id === selectedUnitKerja)?.name || selectedUnitKerja}<X className="ml-2 h-3.5 w-3.5 shrink-0" aria-hidden="true" /></Button>}
                                    </div>}
                                    {tabLainBerisi.map(lain => <p key={lain.tab} className="text-sm text-muted-foreground">
                                        Lokasi ini juga menyimpan {lain.jumlah} {lain.label}.{' '}
                                        <Link className="font-medium text-foreground underline underline-offset-4" to={tautanArsipLokasi(lokasiTerpilih, isSuperAdmin && selectedUnitKerja !== 'all' ? selectedUnitKerja : undefined, lain.tab)}>
                                            Lihat {lain.label}
                                        </Link>
                                    </p>)}

                                    <Collapsible open={isAdvancedOpen}>
                                        <CollapsibleContent id="arsip-filter-lanjutan" className="pt-2">
                                            <div className="bg-muted/30 p-4 rounded-lg border border-border/50 flex flex-col md:flex-row gap-4 items-start md:items-end">
                                                <div className="space-y-1.5 w-full md:w-[200px]">
                                                    <label htmlFor="arsip-tahun" className="text-xs font-semibold text-muted-foreground uppercase">Tahun Arsip</label>
                                                    <select id="arsip-tahun" data-slot="select-trigger" value={tahunFilter} onChange={event => setTahunFilter(event.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]">
                                                        <option value="all">Semua Tahun</option>
                                                        {Array.from({ length: 101 }, (_, index) => String(2100 - index)).map(year => <option key={year} value={year}>{year}</option>)}
                                                    </select>
                                                </div>
                                            </div>
                                        </CollapsibleContent>
                                    </Collapsible>
                                </div>
                            </CardHeader>
                            <CardContent className="p-0">
                                <div className="border-t border-border/60">
                                    {isLoading ? (
                                        <div className="p-4">
                                            <TableSkeleton rows={5} columns={9} />
                                        </div>
                                    ) : loadError ? (
                                        <div role="alert" className="flex flex-col items-center gap-3 px-4 py-12 text-center">
                                            <AlertCircle className="h-8 w-8 text-destructive" aria-hidden="true" />
                                            <p className="font-medium">Gagal memuat daftar arsip</p>
                                            <p className="text-sm text-muted-foreground">Periksa koneksi Anda lalu coba lagi.</p>
                                            <Button variant="outline" onClick={() => setRefreshVersion(version => version + 1)}>
                                                <RefreshCw className="h-4 w-4" aria-hidden="true" /> Coba lagi
                                            </Button>
                                        </div>
                                    ) : (
                                        <Table responsive>
                                            <TableHeader className="bg-muted/30">
                                                <TableRow className="hover:bg-transparent">
                                                    <TableHead className="w-[50px] text-center">No.</TableHead>
                                                    <TableHead className="w-[120px]">No. Berkas</TableHead>
                                                    <TableHead className="w-[100px]">Klasifikasi</TableHead>
                                                    <TableHead className="min-w-[200px]">Uraian Berkas</TableHead>
                                                    <TableHead className="w-[130px]">Tanggal / Unit</TableHead>
                                                    <TableHead className="w-[150px]">Lokasi</TableHead>
                                                    <TableHead className="w-[120px]">Retensi</TableHead>
                                                    <TableHead className="w-[100px]">Nasib Akhir</TableHead>
                                                    <TableHead className="w-[80px] text-right">Aksi</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {currentData.length === 0 ? (
                                                    <TableRow>
                                                        <TableCell colSpan={9} className="text-center py-16 text-muted-foreground">
                                                            <div className="flex flex-col items-center justify-center gap-2">
                                                                <div className="p-3 bg-muted rounded-full">
                                                                    <FolderArchive className="h-8 w-8 opacity-50" />
                                                                </div>
                                                                <p className="font-medium">Belum ada data arsip {activeTab}</p>
                                                                <p className="text-sm text-muted-foreground">
                                                                    {searchTerm || hasActiveFilters
                                                                        ? 'Coba sesuaikan filter pencarian Anda'
                                                                        : activeTab === 'lainnya'
                                                                            ? 'Gunakan Tambah Arsip atau Impor CSV untuk mencatat dokumen yang bukan surat'
                                                                            : 'Gunakan menu Arsip di Surat Masuk/Keluar, Tambah Arsip, atau Impor CSV untuk menambahkan data'
                                                                    }
                                                                </p>
                                                            </div>
                                                        </TableCell>
                                                    </TableRow>
                                                ) : (
                                                    currentData.map((row, index) => (
                                                        <TableRow key={row.id} data-state={selectedArchiveId === row.id ? 'selected' : undefined} className="group hover:bg-muted/30 transition-colors">
                                                            <TableCell data-label="No." className="text-center font-medium text-muted-foreground text-xs">
                                                                {(currentPage - 1) * pageSize + index + 1}
                                                            </TableCell>
                                                            <TableCell data-label="No. Berkas">
                                                                <code className="text-xs bg-muted px-1.5 py-0.5 rounded border border-border">{row.nomorBerkas || '-'}</code>
                                                            </TableCell>
                                                            <TableCell data-label="Klasifikasi">
                                                                <div className="flex flex-col">
                                                                    <span className="font-mono text-xs font-semibold">{row.kodeKlasifikasi || '-'}</span>
                                                                    <span className="text-xs text-muted-foreground truncate max-w-[180px]" title={row.klasifikasiArsip || row.klasifikasi || ''}>{row.klasifikasiArsip || row.klasifikasi || ''}</span>
                                                                </div>
                                                            </TableCell>
                                                            <TableCell data-label="Uraian Berkas">
                                                                <div className="flex flex-col gap-1 max-w-[300px]">
                                                                    <button type="button" className="min-h-9 rounded-sm text-left text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-expanded={selectedArchiveId === row.id} onClick={event => {
                                                                        previewTrigger.current = event.currentTarget
                                                                        setSelection({ key: list.key, id: row.id })
                                                                    }}>
                                                                        {row.uraianBerkas || row.perihalOriginal || '-'}
                                                                    </button>
                                                                    {row.nomorSuratOriginal && <span className="text-xs text-muted-foreground">{row.nomorSuratOriginal}</span>}
                                                                    {row.jumlahBerkas && (
                                                                        <span className="text-xs text-muted-foreground">{row.jumlahBerkas} berkas</span>
                                                                    )}
                                                                </div>
                                                            </TableCell>
                                                            <TableCell data-label="Tanggal / Unit" className="text-xs">
                                                                <p>{formatTanggal(row.tanggalArsip || row.tanggalSuratOriginal)}</p>
                                                                <p className="mt-1 text-muted-foreground">{row.unitPengolah || unitKerjaList.find(unit => unit.id === row.unitKerjaId)?.name || row.unitKerjaId || '—'}</p>
                                                            </TableCell>
                                                            <TableCell data-label="Lokasi" className="text-xs text-muted-foreground">
                                                                {row.lokasiFc || row.lokasiLaci || row.lokasiFolder ? (
                                                                    <div className="flex flex-col gap-0.5">
                                                                        <span className="font-medium text-foreground text-xs">{row.lokasiFc || '-'}</span>
                                                                        <span>{row.lokasiLaci || '-'} / {row.lokasiFolder || '-'}</span>
                                                                    </div>
                                                                ) : '-'}
                                                            </TableCell>
                                                            <TableCell data-label="Retensi">
                                                                <div className="flex flex-col gap-1">
                                                                    <div className="flex items-center gap-1.5 text-xs">
                                                                        <span className="min-w-12 shrink-0 text-muted-foreground">Aktif:</span>
                                                                        <span className="font-mono">{row.retensiAktif || '-'}</span>
                                                                    </div>
                                                                    <div className="flex items-center gap-1.5 text-xs">
                                                                        <span className="min-w-12 shrink-0 text-muted-foreground">Inaktif:</span>
                                                                        <span className="font-mono">{row.retensiInaktif || '-'}</span>
                                                                    </div>
                                                                </div>
                                                            </TableCell>
                                                            <TableCell data-label="Nasib Akhir">
                                                                <NasibAkhir arsip={row} />
                                                            </TableCell>
                                                            <TableCell data-label="Aksi" className="text-right">
                                                                <DropdownMenu>
                                                                    <DropdownMenuTrigger asChild>
                                                                        <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-muted" aria-label={row.nomorBerkas ? `Buka menu tindakan arsip ${row.nomorBerkas}` : 'Buka menu tindakan arsip'}>
                                                                            <MoreHorizontal aria-hidden="true" className="h-4 w-4" />
                                                                        </Button>
                                                                    </DropdownMenuTrigger>
                                                                    <DropdownMenuContent align="end">
                                                                        <DropdownMenuItem onClick={() => handleViewDetail(row)}>
                                                                            <Eye className="h-4 w-4 mr-2" /> Detail Arsip
                                                                        </DropdownMenuItem>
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
                                    <div className="border-t border-border/60 p-4 flex flex-wrap items-center justify-between gap-3">
                                        <p role="status" className="text-sm text-muted-foreground">
                                            {isLoading ? 'Memuat daftar…' : loadError ? 'Daftar belum tersedia.' : `${totalItems} arsip · Halaman ${currentPage} dari ${totalPages}`}
                                        </p>
                                        <div className="flex flex-wrap items-center gap-3">
                                            <div className="flex items-center gap-2">
                                                <label htmlFor="arsip-page-size" className="text-xs text-muted-foreground">Baris</label>
                                                <select id="arsip-page-size" data-slot="select-trigger" value={pageSize} onChange={event => updateQuery({ pageSize: Number(event.target.value), page: 1 })} className="h-10 rounded-md border border-input bg-background px-2 text-sm text-foreground shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]">
                                                    {[10, 25, 50].map(size => <option key={size} value={size}>{size}</option>)}
                                                </select>
                                            </div>
                                            <Pagination>
                                                <PaginationContent>
                                                    <PaginationItem>
                                                        <Button variant="outline" size="sm" aria-label="Halaman sebelumnya" onClick={() => setPage(currentPage - 1)} disabled={isLoading || currentPage <= 1} className="h-10 w-10 p-0">
                                                            <ChevronUp aria-hidden="true" className="h-4 w-4 rotate-[-90deg]" />
                                                        </Button>
                                                    </PaginationItem>
                                                    <PaginationItem>
                                                        <Button variant="outline" size="sm" aria-label="Halaman berikutnya" onClick={() => setPage(currentPage + 1)} disabled={isLoading || Boolean(loadError) || currentPage >= totalPages} className="h-10 w-10 p-0">
                                                            <ChevronUp aria-hidden="true" className="h-4 w-4 rotate-90" />
                                                        </Button>
                                                    </PaginationItem>
                                                </PaginationContent>
                                            </Pagination>
                                        </div>
                                    </div>
                            </CardContent>
                        </Card>
                        {selectedArchiveId && <div className="order-1 min-w-0 xl:order-2">
                            <ArchivePreviewPanel key={`${list.key}:${selectedArchiveId}`} archiveId={selectedArchiveId} onClose={closePreview} />
                        </div>}
                        </div>
                    </TabsContent>
                )}
            </Tabs>
        </div>
    )
}

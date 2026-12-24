import { useState, useEffect, useCallback, useMemo } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Search, Plus, FolderOpen, Loader2, Calendar, FileText, ArrowRight, Edit2, Trash2, Clock, CheckCircle2, Archive, MailPlus, MailMinus, Eye, Filter, MoreHorizontal, Folder, Building2 } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { useKunciSimpan } from '@/hooks/use-kunci-simpan'
import { pesanGalat } from '@/lib/pesan-galat'
import { useKonfirmasi } from '@/hooks/use-konfirmasi'
import { resolveEffectiveUnitKerjaId } from '@/lib/unit-kerja-scope'
import dosirService from '@/services/dosir.service'
import { useDaftarUnitKerja } from '@/hooks/use-daftar-unit-kerja'
import { GagalMuatUnitKerja } from '@/components/GagalMuatUnitKerja'
import { EditDosirDialog } from '@/components/dosir/EditDosirDialog'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { format, parseISO } from 'date-fns'
import { id as idLocale } from 'date-fns/locale'
import { useNavigate } from 'react-router-dom'
import { Skeleton } from "@/components/ui/skeleton"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

const STATUS_CONFIG = {
    open: { label: 'Aktif', variant: 'default', icon: FolderOpen, className: 'bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 hover:bg-blue-200 border-blue-200' },
    closed: { label: 'Selesai', variant: 'secondary', icon: CheckCircle2, className: 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-200 border-emerald-200' },
    archived: { label: 'Diarsipkan', variant: 'outline', icon: Archive, className: 'bg-muted text-foreground hover:bg-muted border-border' },
}

const KATEGORI_OPTIONS = [
    'Sengketa Tanah',
    'Pengadaan Tanah',
    'Sertipikat',
    'Hak Tanggungan',
    'Peralihan Hak',
    'Layanan Publik',
    'Administrasi Internal',
    'Lainnya',
]

const EMPTY_STATS = { total: 0, open: 0, closed: 0, archived: 0 }
// The dosir list endpoint has no total, so the page asks for one extra row to
// know whether "Muat lebih banyak" should be offered.
const DOSIR_PAGE_SIZE = 50

function DosirSkeleton() {
    return (
        <Card className="overflow-hidden">
            <CardHeader className="pb-2 space-y-2">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-6 w-3/4" />
                <Skeleton className="h-4 w-1/2" />
            </CardHeader>
            <CardContent>
                <Skeleton className="h-12 w-full mb-4" />
                <div className="flex flex-wrap gap-2">
                    <Skeleton className="h-4 w-16" />
                    <Skeleton className="h-4 w-16" />
                </div>
            </CardContent>
            <CardFooter>
                <Skeleton className="h-9 w-full" />
            </CardFooter>
        </Card>
    )
}

export default function Dosir() {
    const { user, canWrite } = useAuth()
    const { toast } = useToast()
    const [konfirmasi, dialogKonfirmasi] = useKonfirmasi()
    const navigate = useNavigate()
    const isSuperAdmin = user?.role === 'super_admin'
    const [request, setRequest] = useState(null)
    const [revision, setRevision] = useState(0)
    const [search, setSearch] = useState('')
    const [statusFilter, setStatusFilter] = useState('all')
    const [kategoriFilter, setKategoriFilter] = useState('all')
    const [isCreateOpen, setIsCreateOpen] = useState(false)
    const [createLoading, jalankanBuat] = useKunciSimpan()
    const [createError, setCreateError] = useState('')
    // Dosir tetap disimpan saat dialog ditutup agar isi tidak hilang selama animasi tutup.
    const [ubahDosir, setUbahDosir] = useState({ open: false, dosir: null })
    const [formData, setFormData] = useState({
        judul: '',
        deskripsi: '',
        kategori: '',
        tanggalMulai: '',
    })

    // Unit kerja filter for super admin
    const { daftar: unitKerjaList, gagal: unitKerjaGagal, cobaLagi: muatUlangUnitKerja } = useDaftarUnitKerja(isSuperAdmin)
    const [selectedUnitKerja, setSelectedUnitKerja] = useState(isSuperAdmin ? 'all' : (resolveEffectiveUnitKerjaId(user) || undefined))

    // Resolve effective unitKerjaId
    const resolvedUnitKerjaId = isSuperAdmin
        ? (selectedUnitKerja === 'all' ? undefined : selectedUnitKerja)
        : (resolveEffectiveUnitKerjaId(user) || undefined)

    const debouncedSearch = useDebouncedValue(search, 300)
    const actor = user?.id || user?.email
    const query = useMemo(() => ({
        actor,
        role: user?.role,
        unitKerjaId: resolvedUnitKerjaId,
        search: debouncedSearch,
        status: statusFilter === 'all' ? '' : statusFilter,
        kategori: kategoriFilter === 'all' ? '' : kategoriFilter,
        revision,
    }), [actor, user?.role, resolvedUnitKerjaId, debouncedSearch, statusFilter, kategoriFilter, revision])
    // Statistics count every dosir of the unit, so typing a search or changing
    // a filter does not refetch them.
    const statsQuery = useMemo(() => ({ actor, role: user?.role, unitKerjaId: resolvedUnitKerjaId, revision }),
        [actor, user?.role, resolvedUnitKerjaId, revision])
    const [statsRequest, setStatsRequest] = useState(null)
    const fetchData = useCallback(() => setRevision(value => value + 1), [])

    const fetchPage = useCallback(async offset => {
        const rows = await dosirService.getAll({
            search: query.search,
            status: query.status,
            kategori: query.kategori,
            unitKerjaId: query.unitKerjaId,
            limit: DOSIR_PAGE_SIZE + 1,
            offset,
        })
        const list = Array.isArray(rows) ? rows : []
        return { rows: list.slice(0, DOSIR_PAGE_SIZE), hasMore: list.length > DOSIR_PAGE_SIZE }
    }, [query])

    useEffect(() => {
        let active = true
        fetchPage(0).then(({ rows, hasMore }) => {
            if (active) setRequest({ query, rows, hasMore })
        }).catch(() => {
            if (active) setRequest({ query, error: 'Dosir belum dapat dimuat. Periksa koneksi dan coba lagi.' })
        })
        return () => { active = false }
    }, [fetchPage, query])

    useEffect(() => {
        let active = true
        Promise.resolve().then(() => dosirService.getStats(statsQuery.unitKerjaId)).then(stats => {
            if (active) setStatsRequest({ query: statsQuery, stats: stats || EMPTY_STATS })
        }).catch(() => {
            if (active) setStatsRequest({ query: statsQuery, error: true })
        })
        return () => { active = false }
    }, [statsQuery])

    // Results belong to this exact actor, unit, filter and reload. Hide the old
    // snapshot immediately, including before the replacement effect starts.
    const current = request?.query === query ? request : null
    const dosirList = current?.rows || []
    const loading = !current
    const loadError = current?.error
    const currentStats = statsRequest?.query === statsQuery ? statsRequest : null
    const stats = currentStats?.stats || EMPTY_STATS
    const statsUnavailable = !currentStats || Boolean(currentStats.error)

    const loadMore = () => {
        if (!current || current.loadingMore || !current.hasMore) return
        const offset = current.rows.length
        // Appends only to the list it was requested for; a newer query or a
        // second click on the same page leaves the state untouched.
        const appendTo = (update) => setRequest(previous => (
            previous?.query === query && previous.rows?.length === offset ? update(previous) : previous
        ))
        appendTo(previous => ({ ...previous, loadingMore: true, moreError: '' }))
        fetchPage(offset).then(({ rows, hasMore }) => appendTo(previous => ({
            ...previous, rows: [...previous.rows, ...rows], hasMore, loadingMore: false,
        }))).catch(() => appendTo(previous => ({
            ...previous, loadingMore: false, moreError: 'Dosir berikutnya belum dapat dimuat. Coba lagi.',
        })))
    }

    const handleCreate = async () => {
        if (!formData.judul.trim() || !resolvedUnitKerjaId || createLoading) return

        await jalankanBuat(async () => {
            try {
                setCreateError('')
                await dosirService.create(formData, resolvedUnitKerjaId)
                setIsCreateOpen(false)
                setFormData({ judul: '', deskripsi: '', kategori: '', tanggalMulai: '' })
                fetchData()
            } catch (error) {
                console.error('Error creating dosir:', error)
                setCreateError(error.message || 'Dosir belum tersimpan. Silakan coba lagi.')
            }
        })
    }

    const handleDelete = async (item) => {
        const setuju = await konfirmasi({
            judul: 'Hapus dosir?',
            pesan: `Dosir ${item.kode} akan dihapus. Surat yang pernah ditautkan tetap tersimpan.`,
            aksi: 'Hapus',
            batal: 'Batal',
            berbahaya: true,
        })
        if (!setuju) return

        try {
            await dosirService.delete(item.id)
            toast({
                title: 'Dosir dihapus',
                description: `Dosir ${item.kode} telah dihapus. Surat yang pernah ditautkan tetap tersimpan.`,
            })
            fetchData()
        } catch (error) {
            console.error('Error deleting dosir:', error)
            toast({
                title: 'Dosir gagal dihapus',
                description: pesanGalat(error, 'Dosir belum dapat dihapus. Silakan coba lagi.'),
                variant: 'destructive',
            })
        }
    }

    const formatDate = (dateStr) => {
        if (!dateStr) return '-'
        try {
            return format(parseISO(dateStr), 'dd MMM yyyy', { locale: idLocale })
        } catch {
            return dateStr
        }
    }

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                        <div className="p-2 bg-indigo-100 dark:bg-indigo-500/15 rounded-lg">
                            <FolderOpen className="h-6 w-6 text-indigo-600" />
                        </div>
                        Map Perkara (Dosir)
                    </h1>
                    <p className="text-muted-foreground">
                        Kelola map digital untuk mengelompokkan surat, alur surat, dan berkas arsip berdasarkan perkara
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    {unitKerjaGagal && unitKerjaList.length === 0 && <GagalMuatUnitKerja onCobaLagi={muatUlangUnitKerja} />}
                    {/* Unit Kerja Selector for Super Admin */}
                    {isSuperAdmin && unitKerjaList.length > 0 && (
                        <div className="flex min-w-0 items-center gap-2">
                            <Building2 className="h-4 w-4 text-muted-foreground" />
                            <Select value={selectedUnitKerja} onValueChange={setSelectedUnitKerja}>
                                <SelectTrigger aria-label="Unit kerja" className="w-full sm:w-[220px] h-9">
                                    <SelectValue placeholder="Pilih Unit Kerja" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">📊 Semua Unit Kerja</SelectItem>
                                    {unitKerjaList.map(uk => (
                                        <SelectItem key={uk.id} value={uk.id}>{uk.name}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    )}
                    <Dialog open={isCreateOpen} onOpenChange={open => { setIsCreateOpen(open); setCreateError('') }}>
                        <DialogTrigger asChild>
                            <Button disabled={!resolvedUnitKerjaId} className="h-9 shadow-sm">
                                <Plus className="h-4 w-4 mr-2" />
                                Buat Dosir Baru
                            </Button>
                        </DialogTrigger>
                        <DialogContent className="sm:max-w-[500px]">
                            <DialogHeader>
                                <DialogTitle className="flex items-center gap-2">
                                    <Folder className="h-5 w-5 text-indigo-600" />
                                    Buat Dosir Baru
                                </DialogTitle>
                                <DialogDescription>
                                    Buat folder digital untuk mengelompokkan surat terkait
                                </DialogDescription>
                            </DialogHeader>
                            <div className="grid gap-4 py-4">
                                <div className="space-y-2">
                                    <Label htmlFor="judul">Judul Perkara *</Label>
                                    <Input
                                        id="judul"
                                        value={formData.judul}
                                        onChange={(e) => setFormData(prev => ({ ...prev, judul: e.target.value }))}
                                        placeholder="Contoh: Sengketa Tanah PT Maju Jaya"
                                        className="col-span-3"
                                    />
                                </div>
                                <div className="grid gap-4 sm:grid-cols-2">
                                    <div className="space-y-2">
                                        <Label htmlFor="kategori">Kategori</Label>
                                        <Select
                                            value={formData.kategori}
                                            onValueChange={(val) => setFormData(prev => ({ ...prev, kategori: val }))}
                                        >
                                            <SelectTrigger id="kategori">
                                                <SelectValue placeholder="Pilih kategori" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {KATEGORI_OPTIONS.map(kat => (
                                                    <SelectItem key={kat} value={kat}>{kat}</SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="tanggalMulai">Tanggal Mulai</Label>
                                        <Input
                                            id="tanggalMulai"
                                            type="date"
                                            value={formData.tanggalMulai}
                                            onChange={(e) => setFormData(prev => ({ ...prev, tanggalMulai: e.target.value }))}
                                        />
                                    </div>
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="deskripsi">Deskripsi</Label>
                                    <Textarea
                                        id="deskripsi"
                                        value={formData.deskripsi}
                                        onChange={(e) => setFormData(prev => ({ ...prev, deskripsi: e.target.value }))}
                                        placeholder="Deskripsi singkat tentang perkara ini"
                                        rows={3}
                                    />
                                </div>
                            </div>
                            {createError && <p role="alert" className="text-sm text-destructive">{createError}</p>}
                            <DialogFooter>
                                <Button variant="outline" onClick={() => setIsCreateOpen(false)}>
                                    Batal
                                </Button>
                                <Button onClick={handleCreate} disabled={createLoading || !formData.judul.trim() || !resolvedUnitKerjaId}>
                                    {createLoading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                                    Buat Dosir
                                </Button>
                            </DialogFooter>
                        </DialogContent>
                    </Dialog>
                </div>
            </div>

            {!resolvedUnitKerjaId && <p role="status" className="text-sm text-muted-foreground">Pilih unit kerja terlebih dahulu untuk membuat dosir.</p>}
            {/* Stats Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" aria-busy={!currentStats}>
                <Card className="shadow-sm border-l-4 border-l-slate-500 card-hover">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Total Dosir</CardTitle>
                        <div className="p-2 bg-muted rounded-full">
                            <FolderOpen className="h-4 w-4 text-muted-foreground" />
                        </div>
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-foreground">{statsUnavailable ? '—' : stats.total}</div>
                        <p className="text-xs text-muted-foreground mt-1">Total seluruh dosir</p>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-blue-500 card-hover">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Aktif</CardTitle>
                        <div className="p-2 bg-blue-100 dark:bg-blue-500/15 rounded-full">
                            <FolderOpen className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                        </div>
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-blue-600 dark:text-blue-400">{statsUnavailable ? '—' : stats.open}</div>
                        <p className="text-xs text-muted-foreground mt-1">Dosir sedang berjalan</p>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-emerald-500 card-hover">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Selesai</CardTitle>
                        <div className="p-2 bg-emerald-100 dark:bg-emerald-500/15 rounded-full">
                            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        </div>
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{statsUnavailable ? '—' : stats.closed}</div>
                        <p className="text-xs text-muted-foreground mt-1">Dosir telah selesai</p>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-amber-500 card-hover">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Diarsipkan</CardTitle>
                        <div className="p-2 bg-amber-100 dark:bg-amber-500/15 rounded-full">
                            <Archive className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                        </div>
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-amber-600 dark:text-amber-400">{statsUnavailable ? '—' : stats.archived}</div>
                        <p className="text-xs text-muted-foreground mt-1">Dosir diarsipkan</p>
                    </CardContent>
                </Card>
            </div>

            {/* Filters */}
            <Card className="shadow-sm border-border/60">
                <CardContent className="pt-6">
                    <div className="flex flex-col md:flex-row gap-4">
                        <div className="flex-1 relative">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                                aria-label="Cari dosir"
                                placeholder="Cari judul, kode, atau deskripsi dosir..."
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                className="pl-9 bg-muted/50 focus:bg-background"
                            />
                        </div>
                        <div className="flex flex-wrap gap-3 sm:gap-4">
                            <Select value={statusFilter} onValueChange={setStatusFilter}>
                                <SelectTrigger aria-label="Saring status" className="w-full sm:w-[180px] bg-muted/50 focus:bg-background">
                                    <Filter className="h-4 w-4 mr-2 text-muted-foreground" />
                                    <SelectValue placeholder="Semua Status" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Semua Status</SelectItem>
                                    <SelectItem value="open">Aktif</SelectItem>
                                    <SelectItem value="closed">Selesai</SelectItem>
                                    <SelectItem value="archived">Diarsipkan</SelectItem>
                                </SelectContent>
                            </Select>
                            <Select value={kategoriFilter} onValueChange={setKategoriFilter}>
                                <SelectTrigger aria-label="Saring kategori" className="w-full sm:w-[200px] bg-muted/50 focus:bg-background">
                                    <Folder className="h-4 w-4 mr-2 text-muted-foreground" />
                                    <SelectValue placeholder="Semua Kategori" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Semua Kategori</SelectItem>
                                    {KATEGORI_OPTIONS.map(kat => (
                                        <SelectItem key={kat} value={kat}>{kat}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                </CardContent>
            </Card>

            {/* Dosir List */}
            {loadError ? (
                <Card>
                    <CardContent className="space-y-3 pt-6">
                        <p role="alert">{loadError}</p>
                        <Button variant="outline" onClick={fetchData}>Coba lagi</Button>
                    </CardContent>
                </Card>
            ) : loading ? (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {[1, 2, 3, 4, 5, 6].map(i => <DosirSkeleton key={i} />)}
                </div>
            ) : dosirList.length === 0 ? (
                <Card className="border-dashed">
                    <CardContent className="py-16 text-center flex flex-col items-center justify-center">
                        <div className="p-4 bg-muted rounded-full mb-4">
                            <FolderOpen className="h-8 w-8 text-muted-foreground" />
                        </div>
                        <h3 className="text-lg font-semibold mb-2">Belum ada dosir</h3>
                        <p className="text-muted-foreground mb-6 max-w-sm">
                            Mulai dengan membuat dosir baru untuk mengelompokkan surat-menyurat berdasarkan perkara atau topik.
                        </p>
                        <Button disabled={!resolvedUnitKerjaId} onClick={() => { setCreateError(''); setIsCreateOpen(true) }}>
                            <Plus className="h-4 w-4 mr-2" />
                            Buat Dosir Pertama
                        </Button>
                    </CardContent>
                </Card>
            ) : (
                <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                    {dosirList.map((item) => {
                        const statusConf = STATUS_CONFIG[item.status] || STATUS_CONFIG.open
                        const StatusIcon = statusConf.icon

                        return (
                            <Card key={item.id} className="group hover:shadow-lg transition-all duration-300 border-border/60 hover:border-indigo-200">
                                <CardHeader className="pb-3">
                                    <div className="flex items-start justify-between gap-4">
                                        <div className="flex-1 min-w-0">
                                            <div className="flex flex-wrap items-center gap-2 mb-2">
                                                <Badge variant="outline" className={`text-xs uppercase tracking-wider font-semibold ${statusConf.className}`}>
                                                    <StatusIcon className="h-3 w-3 mr-1" />
                                                    {statusConf.label}
                                                </Badge>
                                                {item.kategori && (
                                                    <Badge variant="secondary" className="text-xs bg-muted/50">
                                                        {item.kategori}
                                                    </Badge>
                                                )}
                                            </div>
                                            <CardTitle className="text-lg font-bold line-clamp-1 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors" title={item.judul}>
                                                {item.judul}
                                            </CardTitle>
                                            <CardDescription className="text-xs font-mono mt-1 text-muted-foreground/80">
                                                {item.kode}
                                            </CardDescription>
                                        </div>
                                        <DropdownMenu>
                                            <DropdownMenuTrigger asChild>
                                                <Button variant="ghost" className="h-8 w-8 p-0">
                                                    <span className="sr-only">Buka menu aksi dosir</span>
                                                    <MoreHorizontal className="h-4 w-4" />
                                                </Button>
                                            </DropdownMenuTrigger>
                                            <DropdownMenuContent align="end">
                                                <DropdownMenuLabel>Aksi</DropdownMenuLabel>
                                                <DropdownMenuItem onClick={() => navigate(`/dosir/${item.id}`)}>
                                                    <Eye className="mr-2 h-4 w-4" /> Lihat Detail
                                                </DropdownMenuItem>
                                                {/* Ubah dan hapus hanya bagi yang berhak menulis di unit dosir; server memeriksa hal yang sama. */}
                                                {canWrite(item.unitKerjaId) && <>
                                                <DropdownMenuItem onClick={() => setUbahDosir({ open: true, dosir: item })}>
                                                    <Edit2 className="mr-2 h-4 w-4" /> Edit
                                                </DropdownMenuItem>
                                                <DropdownMenuSeparator />
                                                <DropdownMenuItem onClick={() => handleDelete(item)} className="text-destructive focus:text-destructive">
                                                    <Trash2 className="mr-2 h-4 w-4" /> Hapus
                                                </DropdownMenuItem>
                                                </>}
                                            </DropdownMenuContent>
                                        </DropdownMenu>
                                    </div>
                                </CardHeader>
                                <CardContent className="pb-4">
                                    <p className="text-sm text-muted-foreground line-clamp-2 min-h-10 mb-4">
                                        {item.deskripsi || <span className="italic opacity-50">Tidak ada deskripsi</span>}
                                    </p>
                                    <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground bg-muted/30 p-2 rounded-md">
                                        <div className="flex items-center gap-1.5">
                                            <MailPlus className="h-3.5 w-3.5 text-blue-500" />
                                            <span className="font-medium">{item.suratMasukCount || 0}</span> Masuk
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <MailMinus className="h-3.5 w-3.5 text-orange-500" />
                                            <span className="font-medium">{item.suratKeluarCount || 0}</span> Keluar
                                        </div>
                                        {item.tanggalMulai && (
                                            <div className="col-span-2 flex items-center gap-1.5 pt-1 mt-1 border-t border-border/50">
                                                <Calendar className="h-3.5 w-3.5" />
                                                <span>Mulai: {formatDate(item.tanggalMulai)}</span>
                                            </div>
                                        )}
                                    </div>
                                </CardContent>
                                <CardFooter className="pt-0">
                                    <Button
                                        className="w-full bg-muted/50 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 text-foreground hover:text-indigo-700 dark:hover:text-indigo-300 border border-border/50 hover:border-indigo-200 transition-all font-medium"
                                        variant="outline"
                                        onClick={() => navigate(`/dosir/${item.id}`)}
                                    >
                                        Buka Dosir <ArrowRight className="ml-2 h-4 w-4" />
                                    </Button>
                                </CardFooter>
                            </Card>
                        )
                    })}
                </div>
            )}
            {current?.hasMore && !loadError && (
                <div className="flex flex-col items-center gap-2">
                    {current.moreError && <p role="alert" className="text-sm text-destructive">{current.moreError}</p>}
                    <Button variant="outline" onClick={loadMore} disabled={current.loadingMore}>
                        {current.loadingMore && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Muat lebih banyak
                    </Button>
                </div>
            )}

            <EditDosirDialog
                open={ubahDosir.open}
                onOpenChange={open => setUbahDosir(sebelum => ({ ...sebelum, open }))}
                dosir={ubahDosir.dosir}
                kategoriOptions={KATEGORI_OPTIONS}
                onBerhasil={fetchData}
            />

            {dialogKonfirmasi}
        </div>
    )
}

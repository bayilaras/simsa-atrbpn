import { useCallback, useState, useEffect } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { Inbox, Send, Check, X, Clock, ArrowRight, RefreshCw, Eye, CheckCircle, XCircle, Search, Filter, Mail, ArrowUpRight, ArrowDownLeft, ClipboardCheck, FilePlus2, FileSpreadsheet, FileText } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Input } from '@/components/ui/input'
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/hooks/use-toast'
import distributionService from '@/services/distribution.service'
import { format } from 'date-fns'
import { id as localeId } from 'date-fns/locale'
import { TableSkeleton } from '@/components/skeletons'
import { useRequiredUnitKerjaScope } from '@/hooks/use-required-unit-kerja-scope'
import { RequiredUnitKerjaScope } from '@/components/RequiredUnitKerjaScope'
import { PenyelesaianDialog } from '@/components/distribusi/PenyelesaianDialog'
import { buildTindakLanjutState } from '@/lib/tindak-lanjut'
import { pesanGalat } from '@/lib/pesan-galat'
import { usePaginatedResource } from '@/hooks/use-paginated-resource'
import { ResourcePagination } from '@/components/ResourcePagination'
import { canExportReports } from '@/lib/provisioning-access'

const statusConfig = {
    sent: { label: 'Menunggu', variant: 'outline', icon: Clock, className: 'text-yellow-600 dark:text-yellow-400 border-yellow-200 bg-yellow-50 dark:bg-yellow-500/15' },
    received: { label: 'Diterima', variant: 'secondary', icon: Check, className: 'text-blue-600 border-blue-200 bg-blue-50 dark:bg-blue-500/15' },
    processed: { label: 'Selesai', variant: 'default', icon: CheckCircle, className: 'bg-emerald-600 hover:bg-emerald-700' },
    rejected: { label: 'Ditolak', variant: 'destructive', icon: XCircle, className: '' },
}

/** Disposisi yang boleh dibuka dialog Penyelesaian: terbaca dan masih sent/received. */
const dapatDiselesaikan = (row) => Boolean(row) && !row.masked && (row.status === 'sent' || row.status === 'received')

// Matches the inbox/outbox endpoint default page size.
const PAGE_SIZE = 20

export default function DistributionInbox() {
    const { toast } = useToast()
    const { user } = useAuth()
    const [activeTab, setActiveTab] = useState('inbox')
    const [statsSnapshot, setStatsSnapshot] = useState(null)
    const [statsRevision, setStatsRevision] = useState(0)
    const [rejectDialogOpen, setRejectDialogOpen] = useState(false)
    const [selectedDistribution, setSelectedDistribution] = useState(null)
    const [rejectReason, setRejectReason] = useState('')
    const [searchTerm, setSearchTerm] = useState('')
    const [actionLoading, setActionLoading] = useState(false)
    const [lewatBatas, setLewatBatas] = useState(false)
    const [exporting, setExporting] = useState(false)
    const canExport = canExportReports(user?.role)
    const [penyelesaianTarget, setPenyelesaianTarget] = useState(null)
    const [searchParams, setSearchParams] = useSearchParams()
    const navigate = useNavigate()
    const hariIniJakarta = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })

    const unitScope = useRequiredUnitKerjaScope(user)
    const unitKerjaId = unitScope.unitKerjaId

    // Each box owns its page and filter: paging the inbox or toggling
    // lewatBatas reloads only the inbox, not the outbox or the counters.
    const fetchInboxPage = useCallback(({ page, limit }) => distributionService.getInbox(unitKerjaId, {
        ...(lewatBatas ? { lewatBatas: true } : {}), page, limit,
    }), [lewatBatas, unitKerjaId])
    const fetchOutboxPage = useCallback(({ page, limit }) => distributionService.getOutbox(unitKerjaId, { page, limit }), [unitKerjaId])
    const inbox = usePaginatedResource(fetchInboxPage, {
        queryKey: `${unitKerjaId}:${lewatBatas}`, enabled: Boolean(unitKerjaId), pageSize: PAGE_SIZE,
    })
    const outbox = usePaginatedResource(fetchOutboxPage, {
        queryKey: unitKerjaId || '', enabled: Boolean(unitKerjaId), pageSize: PAGE_SIZE,
    })
    const inboxData = inbox.rows
    const outboxData = outbox.rows

    useEffect(() => {
        if (!unitKerjaId) return
        let active = true
        Promise.resolve().then(() => distributionService.getStats(unitKerjaId)).then((data) => {
            if (active) setStatsSnapshot({ unitKerjaId, revision: statsRevision, data })
        }).catch((error) => {
            if (!active) return
            console.error('Error loading distribution stats:', error)
            setStatsSnapshot({ unitKerjaId, revision: statsRevision, data: null })
            toast({
                title: 'Gagal',
                description: 'Gagal memuat ringkasan distribusi',
                variant: 'destructive',
            })
        })
        return () => { active = false }
    }, [statsRevision, toast, unitKerjaId])
    // Counters stay visible while they are refreshed for the same unit.
    const stats = unitKerjaId && statsSnapshot?.unitKerjaId === unitKerjaId ? statsSnapshot.data : null
    const statsLoading = Boolean(unitKerjaId) && (statsSnapshot?.unitKerjaId !== unitKerjaId || statsSnapshot.revision !== statsRevision)
    const loading = inbox.loading || outbox.loading || statsLoading

    // Inbox actions change the inbox rows and the counters, not the outbox.
    const reloadInbox = inbox.reload
    const refreshInbox = useCallback(() => {
        reloadInbox()
        setStatsRevision((value) => value + 1)
    }, [reloadInbox])
    const loadData = () => {
        refreshInbox()
        outbox.reload()
    }

    // Tautan lama /distribusi?penyelesaian=<id> (detail surat kini membuka dialog
    // sendiri, F-I2). Fallback: baris di halaman ini, atau GET /distributions/:id
    // bila tidak ada di halaman kotak yang sedang dimuat; hanya sent/received.
    useEffect(() => {
        const id = searchParams.get('penyelesaian')
        if (!id || inbox.loading) return
        setSearchParams({}, { replace: true })
        const tolak = () => toast({ title: 'Disposisi tidak dapat diselesaikan', description: 'Disposisi tidak ditemukan, sudah selesai/ditolak, atau belum dapat Anda baca.', variant: 'destructive' })
        const baris = inboxData.find((item) => item.id === id)
        if (baris) {
            if (dapatDiselesaikan(baris)) setPenyelesaianTarget(baris)
            else tolak()
            return
        }
        distributionService.getById(id)
            .then((row) => (dapatDiselesaikan(row) ? setPenyelesaianTarget(row) : tolak()))
            .catch(tolak)
    }, [inboxData, inbox.loading, searchParams, setSearchParams, toast])

    const bukaTindakLanjut = (item) => navigate('/surat/keluar/tambah', {
        state: buildTindakLanjutState('surat_masuk', {
            id: item.surat.id, nomorSurat: item.surat.nomorSurat, perihal: item.surat.perihal, dari: item.surat.dari,
            rangkaian: item.rangkaian, distribusiUnitSaya: { id: item.id, status: item.status },
        }, 'buat_nota_dinas'),
    })

    const handleReceive = async (distributionId) => {
        setActionLoading(true)
        try {
            await distributionService.receive(distributionId, unitKerjaId)
            toast({ title: 'Berhasil', description: 'Surat berhasil diterima' })
            refreshInbox()
        } catch (error) {
            toast({
                title: 'Gagal',
                description: pesanGalat(error, 'Gagal menerima surat'),
                variant: 'destructive',
            })
        } finally {
            setActionLoading(false)
        }
    }

    const handleReject = async () => {
        if (!rejectReason.trim()) {
            toast({
                title: 'Validasi',
                description: 'Alasan penolakan wajib diisi',
                variant: 'destructive',
            })
            return
        }

        setActionLoading(true)
        try {
            await distributionService.reject(selectedDistribution.id, rejectReason, unitKerjaId)
            toast({ title: 'Berhasil', description: 'Surat dikembalikan ke pengirim' })
            setRejectDialogOpen(false)
            setRejectReason('')
            setSelectedDistribution(null)
            refreshInbox()
        } catch (error) {
            toast({
                title: 'Gagal',
                description: pesanGalat(error, 'Gagal menolak surat'),
                variant: 'destructive',
            })
        } finally {
            setActionLoading(false)
        }
    }

    // Ekspor mengikuti kotak yang sedang dibuka dan penyaring servernya; yang
    // dikirim sama dengan yang dipakai memuat daftar, tanpa page dan limit.
    const namaKotakAktif = activeTab === 'inbox' ? 'Kotak Masuk' : 'Kotak Keluar'
    const handleExport = async (formatBerkas) => {
        if (!unitKerjaId) return
        setExporting(true)
        try {
            await distributionService.exportKotak(
                activeTab === 'inbox' ? 'inbox' : 'outbox',
                formatBerkas,
                unitKerjaId,
                activeTab === 'inbox' && lewatBatas ? { lewatBatas: true } : {},
            )
            toast({ title: 'Berhasil', description: `Rekap ${namaKotakAktif} diunduh.` })
        } catch (error) {
            toast({
                title: 'Gagal',
                description: pesanGalat(error, 'Gagal mengekspor rekap disposisi. Silakan coba lagi.'),
                variant: 'destructive',
            })
        } finally {
            setExporting(false)
        }
    }

    const openRejectDialog = (distribution) => {
        setSelectedDistribution(distribution)
        setRejectDialogOpen(true)
    }

    const formatDate = (dateString) => {
        if (!dateString) return '-'
        return format(new Date(dateString), 'dd MMM yyyy, HH:mm', { locale: localeId })
    }

    const renderStatusBadge = (status) => {
        const config = statusConfig[status] || statusConfig.sent
        const Icon = config.icon
        return (
            <Badge variant={config.variant} className={`gap-1 ${config.className}`}>
                <Icon className="h-3 w-3" />
                {config.label}
            </Badge>
        )
    }

    const kueriInbox = searchTerm.trim().toLowerCase()
    const filteredInbox = inboxData.filter(item => !kueriInbox || (!item.masked && (
        item.surat?.perihal?.toLowerCase().includes(kueriInbox) ||
        item.surat?.nomorSurat?.toLowerCase().includes(kueriInbox)
    )))

    const filteredOutbox = outboxData.filter(item =>
        item.surat?.perihal?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.surat?.nomorSurat?.toLowerCase().includes(searchTerm.toLowerCase())
    )

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                        <div className="p-2 bg-indigo-100 dark:bg-indigo-500/15 rounded-lg">
                            <Inbox className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
                        </div>
                        Distribusi Surat
                    </h1>
                    <p className="text-muted-foreground">Kelola aliran surat masuk dan keluar antar unit kerja</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {canExport && unitKerjaId && (
                        <>
                            <Button variant="outline" onClick={() => handleExport('excel')} disabled={exporting || loading} className="h-9">
                                <FileSpreadsheet className="h-3.5 w-3.5 mr-2" />
                                Ekspor Excel
                            </Button>
                            <Button variant="outline" onClick={() => handleExport('pdf')} disabled={exporting || loading} className="h-9">
                                <FileText className="h-3.5 w-3.5 mr-2" />
                                Ekspor PDF
                            </Button>
                        </>
                    )}
                    <Button variant="outline" onClick={loadData} disabled={loading || actionLoading} className="h-9">
                        <RefreshCw className={`h-3.5 w-3.5 mr-2 ${loading ? 'animate-spin' : ''}`} />
                        Refresh Data
                    </Button>
                </div>
            </div>
            {canExport && unitKerjaId && (
                <p className="text-xs text-muted-foreground">
                    Ekspor memuat seluruh {namaKotakAktif} sesuai penyaring yang dipilih, bukan hanya halaman yang tampil. Kotak cari tidak ikut menyaring berkas.
                </p>
            )}

            <RequiredUnitKerjaScope scope={unitScope} disabled={loading || actionLoading} />

            {/* Stats Cards */}
            {stats && (
                <div className="grid gap-4 lg:grid-cols-4">
                    <Card className="shadow-sm border-l-4 border-l-blue-500 card-hover">
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Surat Masuk</CardTitle>
                            <div className="p-2 bg-blue-100 dark:bg-blue-500/15 rounded-full">
                                <ArrowDownLeft className="h-4 w-4 text-blue-600" />
                            </div>
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold text-blue-700 dark:text-blue-300">{stats.inbox?.total || 0}</div>
                            <p className="text-xs text-muted-foreground mt-1">
                                <span className="font-medium text-orange-600 dark:text-orange-400">{stats.inbox?.pending || 0}</span> menunggu diterima
                            </p>
                        </CardContent>
                    </Card>
                    <Card className="shadow-sm border-l-4 border-l-orange-500 card-hover">
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Perlu Proses</CardTitle>
                            <div className="p-2 bg-orange-100 dark:bg-orange-500/15 rounded-full">
                                <Clock className="h-4 w-4 text-orange-600 dark:text-orange-400" />
                            </div>
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold text-orange-600 dark:text-orange-400">
                                {(stats.inbox?.pending || 0) + (stats.inbox?.received || 0)}
                            </div>
                            <p className="text-xs text-muted-foreground mt-1">Belum tuntas</p>
                        </CardContent>
                    </Card>
                    <Card className="shadow-sm border-l-4 border-l-emerald-500 card-hover">
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Selesai</CardTitle>
                            <div className="p-2 bg-emerald-100 dark:bg-emerald-500/15 rounded-full">
                                <CheckCircle className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            </div>
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{stats.inbox?.processed || 0}</div>
                            <p className="text-xs text-muted-foreground mt-1">Telah diproses</p>
                        </CardContent>
                    </Card>
                    <Card className="shadow-sm border-l-4 border-l-indigo-500 card-hover">
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Surat Dikirim</CardTitle>
                            <div className="p-2 bg-indigo-100 dark:bg-indigo-500/15 rounded-full">
                                <Send className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                            </div>
                        </CardHeader>
                        <CardContent>
                            <div className="text-2xl font-bold text-indigo-600 dark:text-indigo-400">{stats.outbox?.total || 0}</div>
                            <p className="text-xs text-muted-foreground mt-1">
                                <span className="font-medium text-orange-600 dark:text-orange-400">{stats.outbox?.pending || 0}</span> belum diterima
                            </p>
                        </CardContent>
                    </Card>
                </div>
            )}

            {/* Tabs & Content */}
            <Tabs value={activeTab} onValueChange={(val) => { setActiveTab(val); setSearchTerm('') }} className="space-y-4">
                <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between gap-4">
                    <TabsList className="bg-muted/50 p-1">
                        <TabsTrigger value="inbox" className="gap-2">
                            <Inbox className="h-4 w-4" />
                            Kotak Masuk
                            {stats?.inbox?.pending > 0 && (
                                <Badge variant="destructive" className="ml-1 h-5 w-5 p-0 justify-center text-[10px]">
                                    {stats.inbox.pending}
                                </Badge>
                            )}
                        </TabsTrigger>
                        <TabsTrigger value="outbox" className="gap-2">
                            <Send className="h-4 w-4" />
                            Kotak Keluar
                        </TabsTrigger>
                    </TabsList>

                    <div className="w-full space-y-1 sm:w-[300px]">
                        <div className="relative">
                            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                            <Input
                                aria-label={`Cari surat di ${activeTab === 'inbox' ? 'kotak masuk' : 'kotak keluar'}`}
                                placeholder={`Cari surat di ${activeTab === 'inbox' ? 'kotak masuk' : 'kotak keluar'}...`}
                                className="pl-9 bg-background/50 focus:bg-background transition-colors"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                aria-describedby="distribusi-cakupan-cari"
                            />
                        </div>
                        <p id="distribusi-cakupan-cari" className="text-xs text-muted-foreground">
                            Pencarian hanya menyaring halaman yang sedang ditampilkan.
                        </p>
                    </div>
                    {activeTab === 'inbox' && (
                        <label className="flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={lewatBatas} onChange={(event) => setLewatBatas(event.target.checked)} />
                            Lewat batas waktu
                        </label>
                    )}
                </div>

                {/* Inbox Content */}
                <TabsContent value="inbox" className="space-y-4 mt-0 animate-in fade-in slide-in-from-bottom-2 duration-300">
                    <Card className="shadow-sm border-border/60">
                        <CardHeader className="pb-3 bg-muted/20">
                            <CardTitle className="text-base flex items-center gap-2">
                                <ArrowDownLeft className="h-4 w-4 text-blue-500" />
                                Surat Distribusi Masuk
                            </CardTitle>
                            <CardDescription>Daftar surat yang didistribusikan ke unit kerja Anda</CardDescription>
                        </CardHeader>
                        <CardContent className="p-0">
                            <Table responsive>
                                <TableHeader className="bg-muted/50">
                                    <TableRow className="hover:bg-transparent">
                                        <TableHead className="w-[50px] text-center">No.</TableHead>
                                        <TableHead className="w-[180px]">Nomor Surat</TableHead>
                                        <TableHead className="min-w-[200px]">Perihal</TableHead>
                                        <TableHead className="w-[180px]">Dari Unit</TableHead>
                                        <TableHead className="w-[180px]">Instruksi</TableHead>
                                        <TableHead className="w-[150px]">Tanggal Kirim</TableHead>
                                        <TableHead className="w-[130px]">Batas Waktu</TableHead>
                                        <TableHead className="w-[120px]">Status</TableHead>
                                        <TableHead className="w-[140px] text-right">Aksi</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {inbox.loading ? (
                                        <TableRow>
                                            <TableCell colSpan={9} className="p-0">
                                                <TableSkeleton rows={5} columns={9} />
                                            </TableCell>
                                        </TableRow>
                                    ) : inbox.error ? (
                                        <TableRow>
                                            <TableCell colSpan={9} className="h-32 text-center text-muted-foreground">
                                                Kotak masuk belum dapat dimuat.
                                            </TableCell>
                                        </TableRow>
                                    ) : filteredInbox.length === 0 ? (
                                        <TableRow>
                                            <TableCell colSpan={9} className="h-32 text-center text-muted-foreground">
                                                <div className="flex flex-col items-center justify-center gap-2">
                                                    <Mail className="h-8 w-8 opacity-20" />
                                                    <p>{searchTerm ? 'Tidak ada surat yang cocok dengan pencarian' : 'Tidak ada surat distribusi yang masuk'}</p>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ) : filteredInbox.map((item, index) => (
                                        <TableRow key={item.id} className="group hover:bg-muted/30 transition-colors">
                                            <TableCell data-label="No." className="text-center font-medium text-xs text-muted-foreground">{(inbox.page - 1) * PAGE_SIZE + index + 1}</TableCell>
                                            <TableCell data-label="Nomor Surat">
                                                {item.masked ? (
                                                    <Badge variant="outline" className="text-muted-foreground">Dikecualikan</Badge>
                                                ) : (
                                                    <Link to={`/surat/masuk/${item.surat.id}`} className="text-xs font-mono underline-offset-2 hover:underline">
                                                        {item.surat?.nomorSurat || '-'}
                                                    </Link>
                                                )}
                                                {item.rangkaian?.kode && <p className="mt-1 text-[10px] text-muted-foreground">{item.rangkaian.kode}</p>}
                                            </TableCell>
                                            <TableCell data-label="Perihal">
                                                {item.masked ? (
                                                    <span className="text-xs text-muted-foreground">Ajukan akses / hubungi TU</span>
                                                ) : (
                                                    <Link to={`/surat/masuk/${item.surat.id}`} className="font-medium text-sm line-clamp-2 hover:text-primary">
                                                        {item.surat?.perihal || '-'}
                                                    </Link>
                                                )}
                                            </TableCell>
                                            <TableCell data-label="Dari Unit" className="text-sm text-muted-foreground">
                                                {item.sourceUnit?.name || '-'}
                                            </TableCell>
                                            <TableCell data-label="Instruksi" className="text-sm italic text-orange-600 dark:text-orange-400/90 whitespace-pre-line">
                                                {item.masked ? '-' : (item.instruction || '-')}
                                            </TableCell>
                                            <TableCell data-label="Tanggal Kirim" className="text-xs text-muted-foreground whitespace-nowrap">
                                                {formatDate(item.sentAt)}
                                            </TableCell>
                                            <TableCell data-label="Batas Waktu" className="text-xs whitespace-nowrap">
                                                {item.batasWaktu ? (
                                                    <span className={item.batasWaktu < hariIniJakarta && ['sent', 'received'].includes(item.status) ? 'font-semibold text-destructive' : ''}>
                                                        {format(new Date(`${item.batasWaktu}T00:00:00`), 'dd MMM yyyy', { locale: localeId })}
                                                    </span>
                                                ) : '-'}
                                            </TableCell>
                                            <TableCell data-label="Status">{renderStatusBadge(item.status)}</TableCell>
                                            <TableCell data-label="Aksi" className="text-right">
                                                <div className="flex items-center justify-end gap-1 opacity-80 group-hover:opacity-100 transition-opacity">
                                                    {!item.masked && item.status === 'sent' && (
                                                        <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Terima Surat" title="Terima Surat"
                                                            onClick={() => handleReceive(item.id)} disabled={actionLoading}>
                                                            <Check className="h-4 w-4" />
                                                        </Button>
                                                    )}
                                                    {!item.masked && ['sent', 'received'].includes(item.status) && (
                                                        <>
                                                            <Button variant="outline" size="icon" className="h-8 w-8" aria-label="Buat Tindak Lanjut" title="Buat Tindak Lanjut"
                                                                onClick={() => bukaTindakLanjut(item)} disabled={actionLoading}>
                                                                <FilePlus2 className="h-4 w-4" />
                                                            </Button>
                                                            <Button variant="default" size="icon" className="h-8 w-8 bg-emerald-600 hover:bg-emerald-700" aria-label="Penyelesaian" title="Penyelesaian"
                                                                onClick={() => setPenyelesaianTarget(item)} disabled={actionLoading}>
                                                                <ClipboardCheck className="h-4 w-4" />
                                                            </Button>
                                                        </>
                                                    )}
                                                    {['sent', 'received'].includes(item.status) && (
                                                        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" aria-label="Tolak & Kembalikan" title="Tolak & Kembalikan"
                                                            onClick={() => openRejectDialog(item)} disabled={actionLoading}>
                                                            <XCircle className="h-4 w-4" />
                                                        </Button>
                                                    )}
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                            <div className="px-4 pb-4">
                                <ResourcePagination resource={inbox} label="kotak masuk" />
                            </div>
                        </CardContent>
                    </Card>
                </TabsContent>

                {/* Outbox Content */}
                <TabsContent value="outbox" className="space-y-4 mt-0 animate-in fade-in slide-in-from-bottom-2 duration-300">
                    <Card className="shadow-sm border-border/60">
                        <CardHeader className="pb-3 bg-muted/20">
                            <CardTitle className="text-base flex items-center gap-2">
                                <ArrowUpRight className="h-4 w-4 text-indigo-500" />
                                Surat Distribusi Keluar
                            </CardTitle>
                            <CardDescription>Daftar surat yang Anda distribusikan ke unit lain</CardDescription>
                        </CardHeader>
                        <CardContent className="p-0">
                            <Table responsive>
                                <TableHeader className="bg-muted/50">
                                    <TableRow className="hover:bg-transparent">
                                        <TableHead className="w-[50px] text-center">No.</TableHead>
                                        <TableHead className="w-[180px]">Nomor Surat</TableHead>
                                        <TableHead className="min-w-[200px]">Perihal</TableHead>
                                        <TableHead className="w-[180px]">Tujuan Unit</TableHead>
                                        <TableHead className="w-[180px]">Instruksi</TableHead>
                                        <TableHead className="w-[150px]">Tanggal Kirim</TableHead>
                                        <TableHead className="w-[120px]">Status</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {outbox.loading ? (
                                        <TableRow>
                                            <TableCell colSpan={7} className="p-0">
                                                <TableSkeleton rows={5} columns={7} />
                                            </TableCell>
                                        </TableRow>
                                    ) : outbox.error ? (
                                        <TableRow>
                                            <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                                                Kotak keluar belum dapat dimuat.
                                            </TableCell>
                                        </TableRow>
                                    ) : filteredOutbox.length === 0 ? (
                                        <TableRow>
                                            <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                                                <div className="flex flex-col items-center justify-center gap-2">
                                                    <Send className="h-8 w-8 opacity-20" />
                                                    <p>{searchTerm ? 'Tidak ada surat yang cocok dengan pencarian' : 'Tidak ada surat yang didistribusikan'}</p>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ) : filteredOutbox.map((item, index) => (
                                        <TableRow key={item.id} className="group hover:bg-muted/30 transition-colors">
                                            <TableCell data-label="No." className="text-center font-medium text-xs text-muted-foreground">{(outbox.page - 1) * PAGE_SIZE + index + 1}</TableCell>
                                            <TableCell data-label="Nomor Surat">
                                                <code className="text-xs bg-muted px-1.5 py-0.5 rounded border border-border">
                                                    {item.surat?.nomorSurat || '-'}
                                                </code>
                                            </TableCell>
                                            <TableCell data-label="Perihal">
                                                <span className="font-medium text-sm line-clamp-2 group-hover:text-primary transition-colors">
                                                    {item.surat?.perihal || '-'}
                                                </span>
                                            </TableCell>
                                            <TableCell data-label="Tujuan Unit" className="text-sm text-muted-foreground">
                                                {item.targetUnit?.name || '-'}
                                            </TableCell>
                                            <TableCell data-label="Instruksi" className="text-sm font-medium text-orange-600 dark:text-orange-400/90 italic">
                                                "{item.instruction || '-'}"
                                            </TableCell>
                                            <TableCell data-label="Tanggal Kirim" className="text-xs text-muted-foreground whitespace-nowrap">
                                                {formatDate(item.sentAt)}
                                            </TableCell>
                                            <TableCell data-label="Status">{renderStatusBadge(item.status)}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                            <div className="px-4 pb-4">
                                <ResourcePagination resource={outbox} label="kotak keluar" />
                            </div>
                        </CardContent>
                    </Card>
                </TabsContent>
            </Tabs>

            <PenyelesaianDialog
                open={Boolean(penyelesaianTarget)}
                onOpenChange={(value) => { if (!value) setPenyelesaianTarget(null) }}
                distribusi={penyelesaianTarget}
                unitKerjaId={unitKerjaId}
                onSelesai={refreshInbox}
            />

            {/* Reject Dialog */}
            <Dialog open={rejectDialogOpen} onOpenChange={setRejectDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 text-destructive">
                            <XCircle className="h-5 w-5" />
                            Tolak Distribusi
                        </DialogTitle>
                        <DialogDescription>
                            Surat akan dikembalikan ke pengirim. Harap berikan alasan penolakan yang jelas.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="py-4 space-y-4">
                        <div className="bg-muted/30 p-3 rounded-md text-sm border border-border/50">
                            <span className="font-semibold text-foreground">Surat:</span> {selectedDistribution?.masked ? 'Dikecualikan' : selectedDistribution?.surat?.perihal}
                        </div>
                        <Textarea
                            aria-label="Alasan penolakan"
                            placeholder="Tuliskan alasan penolakan di sini..."
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            rows={4}
                            className="bg-background focus:bg-background"
                        />
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setRejectDialogOpen(false)}>
                            Batal
                        </Button>
                        <Button variant="destructive" onClick={handleReject} disabled={actionLoading}>
                            {actionLoading ? 'Mengirim...' : 'Tolak & Kembalikan'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    )
}

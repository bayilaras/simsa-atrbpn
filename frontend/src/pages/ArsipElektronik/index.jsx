import { useState, useEffect, useCallback, useRef } from 'react'
import {
    HardDrive, CheckCircle, RefreshCw, Plus, FileCheck
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
    Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { GagalMuatDaftar } from '@/components/GagalMuatDaftar'
import { TableSkeleton } from '@/components/skeletons'
import { useToast } from '@/hooks/use-toast'
import { useKonfirmasi } from '@/hooks/use-konfirmasi'
import { useKunciSimpan } from '@/hooks/use-kunci-simpan'
import { arsipElektronikService } from '@/services/arsip-elektronik.service'
import { STATUS_CONFIG, TABS, INITIAL_FORM, formatFileSize } from './constants'
import ArsipElektronikTable from './ArsipElektronikTable'
import ArsipElektronikForm from './ArsipElektronikForm'
import ArsipElektronikDetail from './ArsipElektronikDetail'

export default function ArsipElektronik() {
    const [activeTab, setActiveTab] = useState('daftar')
    const [data, setData] = useState([])
    const [stats, setStats] = useState(null)
    const [pendingData, setPendingData] = useState([])
    const [loading, setLoading] = useState(false)
    const [listError, setListError] = useState(false)
    const [statsLoading, setStatsLoading] = useState(false)
    const [statsError, setStatsError] = useState(false)
    const [pendingLoading, setPendingLoading] = useState(false)
    const [pendingError, setPendingError] = useState(false)
    const [page, setPage] = useState(1)
    const [totalPages, setTotalPages] = useState(1)
    const [total, setTotal] = useState(0)
    const [filterFormat, setFilterFormat] = useState('all')
    const [filterStatus, setFilterStatus] = useState('all')
    const [filterMedia, setFilterMedia] = useState('all')
    const [selectedItem, setSelectedItem] = useState(null)
    const [verifyDialogOpen, setVerifyDialogOpen] = useState(false)
    const [verifyNote, setVerifyNote] = useState('')
    const [addDialogOpen, setAddDialogOpen] = useState(false)
    const { toast } = useToast()
    const [konfirmasi, dialogKonfirmasi] = useKonfirmasi()

    const [newForm, setNewForm] = useState(INITIAL_FORM)
    const [menyimpan, jalankanSimpan] = useKunciSimpan()
    const listSeqRef = useRef(0)

    const fetchData = useCallback(async () => {
        const seq = ++listSeqRef.current
        setLoading(true)
        setListError(false)
        try {
            const filters = { page, limit: 20 }
            if (filterFormat !== 'all') filters.formatFile = filterFormat
            if (filterStatus !== 'all') filters.statusVerifikasi = filterStatus
            if (filterMedia !== 'all') filters.mediaAsal = filterMedia

            const result = await arsipElektronikService.getAll(filters)
            if (seq !== listSeqRef.current) return
            const rows = result.data || []
            const nextTotalPages = Math.max(1, result.totalPages || 1)
            if (rows.length === 0 && page > nextTotalPages) {
                setPage(nextTotalPages)
                return
            }
            setData(rows)
            setTotalPages(nextTotalPages)
            setTotal(result.total || 0)
        } catch (err) {
            if (seq !== listSeqRef.current) return
            console.error('Error fetching data:', err)
            setListError(true)
        } finally {
            if (seq === listSeqRef.current) setLoading(false)
        }
    }, [page, filterFormat, filterStatus, filterMedia])

    const fetchStats = useCallback(async () => {
        setStatsLoading(true)
        setStatsError(false)
        try {
            const result = await arsipElektronikService.getStats()
            setStats(result)
        } catch (err) {
            console.error('Error fetching stats:', err)
            setStatsError(true)
        }
        setStatsLoading(false)
    }, [])

    const fetchPending = useCallback(async () => {
        setPendingLoading(true)
        setPendingError(false)
        try {
            const result = await arsipElektronikService.getPending(1, 50)
            setPendingData(result.data || [])
        } catch (err) {
            console.error('Error fetching pending:', err)
            setPendingError(true)
        }
        setPendingLoading(false)
    }, [])

    useEffect(() => {
        const timer = window.setTimeout(() => {
            if (activeTab === 'daftar') fetchData()
            if (activeTab === 'statistik') fetchStats()
            if (activeTab === 'verifikasi') fetchPending()
        }, 0)
        return () => window.clearTimeout(timer)
    }, [activeTab, fetchData, fetchStats, fetchPending])

    // Handlers
    const handleVerify = async (status) => {
        if (!selectedItem) return
        await jalankanSimpan(async () => {
            try {
                await arsipElektronikService.verify(selectedItem.id, status, verifyNote)
                toast({ title: `Dokumen ${status === 'verified' ? 'diverifikasi' : 'ditolak'}` })
                setVerifyDialogOpen(false); setVerifyNote(''); setSelectedItem(null)
                fetchPending(); fetchData(); fetchStats()
            } catch (err) { toast({ title: 'Gagal', description: err.message, variant: 'destructive' }) }
        })
    }

    const handleCreate = async () => {
        if (!newForm.arsipId || !newForm.fileAttachmentId) {
            toast({ title: 'Pilih arsip dan lampiran terkendali terlebih dahulu', variant: 'destructive' }); return
        }
        await jalankanSimpan(async () => {
            try {
                const isDigitized = (newForm.sourceType || 'digitized') === 'digitized'
                const scanOnlyFields = ['resolusiDPI', 'colorDepth', 'mediaAsal', 'alatDigitalisasi']
                const cleanForm = Object.fromEntries(
                    Object.entries(newForm).filter(([key, value]) => {
                        if (!isDigitized && scanOnlyFields.includes(key)) return false
                        return value !== '' && value !== null
                    })
                )
                await arsipElektronikService.create({
                    ...cleanForm,
                    resolusiDPI: isDigitized && cleanForm.resolusiDPI ? Number(cleanForm.resolusiDPI) : undefined,
                    colorDepth: isDigitized && cleanForm.colorDepth ? Number(cleanForm.colorDepth) : undefined,
                    jumlahHalaman: cleanForm.jumlahHalaman ? Number(cleanForm.jumlahHalaman) : undefined,
                })
                toast({ title: 'Bitstream dan metadata elektronik berhasil diregistrasi' })
                setAddDialogOpen(false); setNewForm(INITIAL_FORM)
                fetchData(); fetchStats(); fetchPending()
            } catch (err) { toast({ title: 'Gagal', description: err.message, variant: 'destructive' }) }
        })
    }

    const handleDelete = async (id) => {
        const setuju = await konfirmasi({
            judul: 'Hapus metadata elektronik?',
            pesan: 'Registrasi metadata elektronik ini akan dihapus.',
            aksi: 'Hapus',
            batal: 'Batal',
            berbahaya: true,
        })
        if (!setuju) return
        try {
            await arsipElektronikService.delete(id)
            toast({ title: 'Berhasil dihapus' })
            fetchData(); fetchStats(); fetchPending()
        } catch (err) { toast({ title: 'Gagal', description: err.message, variant: 'destructive' }) }
    }

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
                        <HardDrive className="h-6 w-6 text-purple-600 dark:text-purple-400" />
                        Arsip Elektronik
                    </h1>
                    <p className="text-muted-foreground">Pengelolaan metadata arsip digital, verifikasi, dan konversi</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <Button onClick={() => setAddDialogOpen(true)}>
                        <Plus className="mr-2 h-4 w-4" /> Tambah Metadata
                    </Button>
                    <Button variant="outline" onClick={() => { fetchData(); fetchStats(); fetchPending(); }}>
                        <RefreshCw className="mr-2 h-4 w-4" /> Refresh
                    </Button>
                </div>
            </div>

            {/* Tabs */}
            <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
                <TabsList variant="line" className="w-full justify-start overflow-x-auto border-b">
                    {TABS.map(tab => (
                        <TabsTrigger key={tab.id} value={tab.id} className="shrink-0 gap-2">
                            <tab.icon className="h-4 w-4" aria-hidden="true" />
                            {tab.label}
                        </TabsTrigger>
                    ))}
                </TabsList>

                {/* Tab: Daftar → extracted component */}
                <TabsContent value="daftar" className="space-y-4">
                    <ArsipElektronikTable
                        data={data} loading={loading} error={listError} onRetry={fetchData}
                        page={page} totalPages={totalPages} total={total}
                        filterFormat={filterFormat} filterStatus={filterStatus} filterMedia={filterMedia}
                        onFilterFormatChange={v => { setFilterFormat(v); setPage(1) }}
                        onFilterStatusChange={v => { setFilterStatus(v); setPage(1) }}
                        onFilterMediaChange={v => { setFilterMedia(v); setPage(1) }}
                        onPageChange={setPage}
                        onOpenVerify={item => { setVerifyNote(''); setSelectedItem(item); setVerifyDialogOpen(true) }}
                        onDelete={handleDelete}
                    />
                </TabsContent>

                {/* Tab: Verifikasi */}
                <TabsContent value="verifikasi">
                    <Card>
                        <CardHeader>
                            <CardTitle className="flex flex-wrap items-center gap-2">
                                <FileCheck className="h-5 w-5 text-yellow-600 dark:text-yellow-400" aria-hidden="true" />
                                Antrian Verifikasi
                                <Badge variant="outline">{pendingData.length} pending</Badge>
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            {pendingLoading ? (
                                <TableSkeleton columns={7} rows={4} />
                            ) : pendingError ? (
                                <GagalMuatDaftar judul="Antrian verifikasi gagal dimuat" onCobaLagi={fetchPending} />
                            ) : pendingData.length === 0 ? (
                                <div className="text-center py-12 text-muted-foreground">
                                    <CheckCircle className="h-12 w-12 mx-auto mb-4 text-emerald-500 dark:text-emerald-400" aria-hidden="true" />
                                    <p className="text-lg font-medium text-foreground">Semua dokumen sudah diverifikasi</p>
                                    <p className="text-sm">Tidak ada dokumen yang menunggu verifikasi</p>
                                </div>
                            ) : (
                                <Table responsive>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>No.</TableHead>
                                            <TableHead>Format</TableHead>
                                            <TableHead>Ukuran</TableHead>
                                            <TableHead>Media Asal → Tujuan</TableHead>
                                            <TableHead>Hash</TableHead>
                                            <TableHead>Tanggal</TableHead>
                                            <TableHead>Aksi</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {pendingData.map((item, index) => (
                                            <TableRow key={item.id}>
                                                <TableCell data-label="No.">{index + 1}</TableCell>
                                                <TableCell data-label="Format"><Badge variant="outline">{item.formatFile}</Badge></TableCell>
                                                <TableCell data-label="Ukuran" className="text-xs">{formatFileSize(item.ukuranFile)}</TableCell>
                                                <TableCell data-label="Media Asal → Tujuan" className="text-xs">{item.mediaAsal} → {item.mediaTujuan}</TableCell>
                                                <TableCell data-label="Hash" className="font-mono text-xs max-w-[100px] truncate">
                                                    {item.hashSHA256 ? item.hashSHA256.substring(0, 12) + '...' : '-'}
                                                </TableCell>
                                                <TableCell data-label="Tanggal" className="text-xs">
                                                    {item.tanggalDigitalisasi || new Date(item.createdAt).toLocaleDateString('id-ID')}
                                                </TableCell>
                                                <TableCell data-label="Aksi">
                                                    <div className="flex gap-1">
                                                        <Button size="sm" variant="default"
                                                            onClick={() => { setVerifyNote(''); setSelectedItem(item); setVerifyDialogOpen(true); }}>
                                                            <CheckCircle className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Verifikasi
                                                        </Button>
                                                    </div>
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                {/* Tab: Statistik */}
                <TabsContent value="statistik">
                    {statsLoading ? (
                        <div role="status" aria-label="Memuat statistik arsip elektronik" className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                            {Array.from({ length: 4 }).map((_, index) => (
                                <Card key={index} aria-hidden="true">
                                    <CardHeader><Skeleton className="h-5 w-40" /></CardHeader>
                                    <CardContent className="space-y-2">
                                        <Skeleton className="h-8 w-20" />
                                        <Skeleton className="h-4 w-full" />
                                    </CardContent>
                                </Card>
                            ))}
                        </div>
                    ) : statsError ? (
                        <Card>
                            <CardContent>
                                <GagalMuatDaftar judul="Statistik arsip elektronik gagal dimuat" onCobaLagi={fetchStats} />
                            </CardContent>
                        </Card>
                    ) : stats ? (
                        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                            <Card>
                                <CardHeader><CardTitle className="text-base">Total Arsip Elektronik</CardTitle></CardHeader>
                                <CardContent><p className="text-4xl font-bold text-primary">{stats.total}</p></CardContent>
                            </Card>
                            <Card>
                                <CardHeader><CardTitle className="text-base">Berdasarkan Format</CardTitle></CardHeader>
                                <CardContent>
                                    <div className="space-y-2">
                                        {(stats.byFormat || []).map(item => (
                                            <div key={item.formatFile} className="flex flex-wrap items-center justify-between gap-3">
                                                <Badge variant="outline">{item.formatFile}</Badge>
                                                <span className="text-sm font-medium">{item.count}</span>
                                            </div>
                                        ))}
                                        {(!stats.byFormat || stats.byFormat.length === 0) && (
                                            <p className="text-sm text-muted-foreground">Belum ada data</p>
                                        )}
                                    </div>
                                </CardContent>
                            </Card>
                            <Card>
                                <CardHeader><CardTitle className="text-base">Status Verifikasi</CardTitle></CardHeader>
                                <CardContent>
                                    <div className="space-y-2">
                                        {(stats.byStatus || []).map(item => {
                                            const cfg = STATUS_CONFIG[item.statusVerifikasi] || STATUS_CONFIG.pending
                                            return (
                                                <div key={item.statusVerifikasi} className="flex flex-wrap items-center justify-between gap-3">
                                                    <Badge variant={cfg.variant} className="gap-1">
                                                        <cfg.icon className="h-3 w-3" aria-hidden="true" /> {cfg.label}
                                                    </Badge>
                                                    <span className="text-sm font-medium">{item.count}</span>
                                                </div>
                                            )
                                        })}
                                        {(!stats.byStatus || stats.byStatus.length === 0) && (
                                            <p className="text-sm text-muted-foreground">Belum ada data</p>
                                        )}
                                    </div>
                                </CardContent>
                            </Card>
                            <Card>
                                <CardHeader><CardTitle className="text-base">Berdasarkan Media Asal</CardTitle></CardHeader>
                                <CardContent>
                                    <div className="space-y-2">
                                        {(stats.byMedia || []).map(item => (
                                            <div key={item.mediaAsal} className="flex flex-wrap items-center justify-between gap-3">
                                                <span className="text-sm capitalize">{item.mediaAsal}</span>
                                                <span className="text-sm font-medium">{item.count}</span>
                                            </div>
                                        ))}
                                        {(!stats.byMedia || stats.byMedia.length === 0) && (
                                            <p className="text-sm text-muted-foreground">Belum ada data</p>
                                        )}
                                    </div>
                                </CardContent>
                            </Card>
                        </div>
                    ) : null}
                </TabsContent>
            </Tabs>

            {/* Add Dialog → extracted component */}
            <ArsipElektronikForm
                open={addDialogOpen} onOpenChange={setAddDialogOpen}
                form={newForm} setForm={setNewForm} onSubmit={handleCreate} menyimpan={menyimpan}
            />

            {/* Verify Dialog → extracted component */}
            <ArsipElektronikDetail
                open={verifyDialogOpen}
                onOpenChange={(open) => {
                    if (!menyimpan) {
                        setVerifyDialogOpen(open)
                        if (!open) setVerifyNote('')
                    }
                }}
                selectedItem={selectedItem} verifyNote={verifyNote}
                setVerifyNote={setVerifyNote} onVerify={handleVerify} menyimpan={menyimpan}
            />
            {dialogKonfirmasi}
        </div>
    )
}

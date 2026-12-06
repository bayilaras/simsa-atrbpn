import { useState, useEffect, useCallback, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
    Link2, Search, Plus, Unlink, RefreshCw, ArrowRight, ArrowLeft,
    ChevronUp, Info, Filter, Target, CheckCircle2,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { GagalMuatDaftar } from '@/components/GagalMuatDaftar'
import { Badge } from '@/components/ui/badge'
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
    Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { useToast } from '@/hooks/use-toast'
import { tunjukSilangService } from '@/services/tunjuk-silang.service'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { useAuth } from '@/context/AuthContext'
import { pesanGalat } from '@/lib/pesan-galat'
import { AlasanDialog } from '@/components/surat/AlasanDialog'
import { LabelDokumen } from '@/components/tunjuk-silang/LabelDokumen'
import { PilihDokumen } from '@/components/tunjuk-silang/PilihDokumen'
import { TambahTunjukSilangDialog } from '@/components/tunjuk-silang/TambahTunjukSilangDialog'
import { JENIS_DOKUMEN, JENIS_RELASI, jenisRelasi } from '@/components/tunjuk-silang/dokumen'

const POLA_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export default function TunjukSilang() {
    const { user, canWrite } = useAuth()
    const isAdmin = canWrite()
    const canViewRegistry = user?.role === 'super_admin'
    const [searchParams] = useSearchParams()
    const [data, setData] = useState([])
    const [stats, setStats] = useState(null)
    const [loading, setLoading] = useState(false)
    // Gagal dimuat tidak boleh tampak sebagai "tidak ada data".
    const [gagalMuat, setGagalMuat] = useState(false)
    const [page, setPage] = useState(1)
    const [totalPages, setTotalPages] = useState(1)
    const [filterRelasi, setFilterRelasi] = useState('all')
    const [addDialogOpen, setAddDialogOpen] = useState(false)
    const { toast } = useToast()
    const [activeTab, setActiveTab] = useState('lookup')

    // Dokumen yang sedang ditelusuri ({ tipe, id, nomor, judul }) dan tunjuk silangnya.
    const [dicari, setDicari] = useState(null)
    const [lookupResults, setLookupResults] = useState(null)
    const [lookupLoading, setLookupLoading] = useState(false)
    const [batalId, setBatalId] = useState(null)
    const [statsGagal, setStatsGagal] = useState(false)
    const fetchSeqRef = useRef(0)

    const fetchData = useCallback(async () => {
        const seq = ++fetchSeqRef.current
        setLoading(true)
        try {
            const filters = { page, limit: 20 }
            if (filterRelasi !== 'all') filters.jenisRelasi = filterRelasi
            const result = await tunjukSilangService.getAll(filters)
            if (seq !== fetchSeqRef.current) return
            const rows = result.data || []
            const nextTotalPages = Math.max(1, result.totalPages || 1)
            if (rows.length === 0 && page > nextTotalPages) {
                setPage(nextTotalPages)
                return
            }
            setData(rows)
            setTotalPages(nextTotalPages)
            setGagalMuat(false)
        } catch (err) {
            if (seq !== fetchSeqRef.current) return
            console.error('Error:', err)
            setData([])
            setGagalMuat(true)
        } finally {
            if (seq === fetchSeqRef.current) setLoading(false)
        }
    }, [page, filterRelasi])

    const fetchStats = useCallback(async () => {
        try {
            setStatsGagal(false)
            const result = await tunjukSilangService.getStats()
            setStats(result)
        } catch (err) {
            console.error('Error:', err)
            setStatsGagal(true)
        }
    }, [])

    useEffect(() => {
        if (!canViewRegistry) return undefined
        const loadTimer = window.setTimeout(() => {
            fetchData()
            fetchStats()
        }, 0)
        return () => window.clearTimeout(loadTimer)
    }, [canViewRegistry, fetchData, fetchStats])

    // Kunci penelusuran terakhir; jawaban untuk dokumen yang sudah diganti atau dilepas diabaikan.
    const kunciTelusur = useRef(null)

    const telusuri = useCallback(async (dokumen) => {
        const kunci = `${dokumen.tipe}:${dokumen.id}`
        kunciTelusur.current = kunci
        setLookupLoading(true)
        try {
            const result = await tunjukSilangService.getByEntity(dokumen.tipe, dokumen.id)
            if (kunciTelusur.current !== kunci) return null
            setLookupResults(result.data)
            setLookupLoading(false)
            return result
        } catch (err) {
            if (kunciTelusur.current !== kunci) return null
            toast({
                title: 'Tunjuk silang belum dapat ditampilkan',
                description: err?.status === 404 && dokumen.perluPersetujuan
                    ? 'Dokumen ini berkelas Terbatas atau lebih tinggi. Tunjuk silangnya hanya dapat ditelusuri selama Anda memegang persetujuan akses yang masih berlaku.'
                    : pesanGalat(err, 'Silakan coba lagi.'),
                variant: 'destructive',
            })
            setLookupResults(null)
            setLookupLoading(false)
            return null
        }
    }, [toast])

    const pilihDicari = (dokumen) => {
        setDicari(dokumen)
        setLookupResults(null)
        if (dokumen) {
            telusuri(dokumen)
        } else {
            kunciTelusur.current = null
            setLookupLoading(false)
        }
    }

    // Tautan dari halaman rinci surat/arsip membawa ?jenis=...&id=... agar dokumen itu langsung ditelusuri.
    const jenisAwal = searchParams.get('jenis')
    const idAwal = searchParams.get('id')
    useEffect(() => {
        if (!jenisAwal || !idAwal) return undefined
        if (!JENIS_DOKUMEN.some((item) => item.value === jenisAwal) || !POLA_ID.test(idAwal)) return undefined
        let aktif = true
        const loadTimer = window.setTimeout(async () => {
            const result = await telusuri({ tipe: jenisAwal, id: idAwal })
            if (!aktif || !result) return
            setDicari({
                tipe: jenisAwal,
                id: idAwal,
                nomor: result.subject?.nomor || null,
                judul: result.subject?.judul || null,
            })
        }, 0)
        return () => { aktif = false; window.clearTimeout(loadTimer) }
    }, [jenisAwal, idAwal, telusuri])

    const muatUlangSemua = () => {
        if (canViewRegistry) {
            fetchData()
            fetchStats()
        }
        if (dicari) telusuri(dicari)
    }

    const handleCancel = async (reason) => {
        await tunjukSilangService.cancel(batalId, reason)
        toast({ title: 'Tunjuk silang dibatalkan', description: 'Catatan lama tetap disimpan sebagai jejak koreksi.' })
        muatUlangSemua()
    }

    const bolehBatalkan = (ref) => isAdmin && (canViewRegistry || ref.createdBy === user?.id)

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                        <span className="p-2 bg-indigo-100 dark:bg-indigo-500/15 rounded-lg inline-flex">
                            <Link2 className="h-6 w-6 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                        </span>
                        Tunjuk Silang
                    </h1>
                    <p className="text-muted-foreground">
                        Kelola referensi silang dan keterkaitan antar dokumen
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    {isAdmin && (
                        <Button className="shadow-sm" onClick={() => setAddDialogOpen(true)}>
                            <Plus className="mr-2 h-4 w-4" /> Tambah Tunjuk Silang
                        </Button>
                    )}
                </div>
            </div>

            <TambahTunjukSilangDialog
                open={addDialogOpen}
                onOpenChange={setAddDialogOpen}
                onBerhasil={() => {
                    toast({ title: 'Tunjuk silang berhasil ditambahkan' })
                    muatUlangSemua()
                }}
            />

            <AlasanDialog
                open={Boolean(batalId)}
                onOpenChange={(buka) => { if (!buka) setBatalId(null) }}
                title="Batalkan Tunjuk Silang"
                description="Hubungan kedua dokumen tidak lagi ditampilkan. Catatan lama tetap disimpan sebagai jejak koreksi."
                label="Alasan pembatalan"
                submitLabel="Batalkan Tunjuk Silang"
                destructive
                onSubmit={handleCancel}
            />

            {/* Stats Overview */}
            {canViewRegistry && <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="border-indigo-100 dark:border-indigo-500/30 shadow-sm bg-indigo-50/30 dark:bg-indigo-500/10">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Total Tunjuk Silang</CardTitle>
                        <Link2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-indigo-700 dark:text-indigo-300">{statsGagal && !stats ? '—' : (stats?.total || 0)}</div>
                        <p className="text-xs text-muted-foreground mt-1">{statsGagal && !stats ? 'Ringkasan gagal dimuat' : 'Data hubungan tersimpan'}</p>
                    </CardContent>
                </Card>
                {(stats?.byRelasi || []).slice(0, 3).map(item => {
                    const cfg = jenisRelasi(item.jenisRelasi)
                    return (
                        <Card key={item.jenisRelasi} className="shadow-sm">
                            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                <CardTitle className="text-sm font-medium capitalize">{cfg.label}</CardTitle>
                                <Target className="h-4 w-4 text-muted-foreground" />
                            </CardHeader>
                            <CardContent>
                                <div className="text-2xl font-bold">{item.count}</div>
                                <Badge variant="outline" className={`mt-1 border-0 ${cfg.color} h-5 text-xs`}>{cfg.label}</Badge>
                            </CardContent>
                        </Card>
                    )
                })}
            </div>}

            <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
                <TabsList className={`grid w-full max-w-[400px] ${canViewRegistry ? 'grid-cols-2' : 'grid-cols-1'}`}>
                    {canViewRegistry && <TabsTrigger value="list">Daftar Tunjuk Silang</TabsTrigger>}
                    <TabsTrigger value="lookup">Cari & Telusuri</TabsTrigger>
                </TabsList>

                <TabsContent value="list" className="space-y-4">
                    <Card className="border-border/60 shadow-sm">
                        <CardHeader className="pb-4 bg-muted/20">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div>
                                    <CardTitle>Semua Data Tunjuk Silang</CardTitle>
                                    <CardDescription>Daftar lengkap tunjuk silang yang tercatat di sistem</CardDescription>
                                </div>
                                <div className="flex items-center gap-2">
                                    <Button variant="outline" size="sm" onClick={() => { fetchData(); fetchStats(); }} className="h-8">
                                        <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Muat ulang
                                    </Button>
                                    <Select value={filterRelasi} onValueChange={(v) => { setFilterRelasi(v); setPage(1); }}>
                                        <SelectTrigger aria-label="Saring jenis relasi" className="w-full sm:w-[160px] h-8 text-xs bg-background">
                                            <Filter className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                                            <SelectValue placeholder="Semua Jenis" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">Semua Jenis</SelectItem>
                                            {JENIS_RELASI.map(r => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>
                        </CardHeader>
                        <CardContent className="p-0">
                            <Table responsive>
                                <TableHeader className="bg-muted/50">
                                    <TableRow>
                                        <TableHead className="w-[50px] text-center">No.</TableHead>
                                        <TableHead className="w-[30%]">Sumber</TableHead>
                                        <TableHead className="w-[150px] text-center">Hubungan</TableHead>
                                        <TableHead className="w-[30%]">Tujuan</TableHead>
                                        <TableHead>Keterangan</TableHead>
                                        <TableHead className="w-[100px]">Tanggal</TableHead>
                                        <TableHead className="w-[60px]"><span className="sr-only">Aksi</span></TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {loading ? (
                                        <TableRow>
                                            <TableCell colSpan={7} className="h-32 text-center">
                                                <div className="flex flex-col items-center justify-center gap-2 text-muted-foreground">
                                                    <RefreshCw className="h-6 w-6 animate-spin" />
                                                    <span className="text-sm">Memuat data...</span>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ) : gagalMuat ? (
                                        <TableRow>
                                            <TableCell colSpan={7}>
                                                <GagalMuatDaftar judul="Daftar tunjuk silang gagal dimuat" onCobaLagi={fetchData} />
                                            </TableCell>
                                        </TableRow>
                                    ) : data.length === 0 ? (
                                        <TableRow>
                                            <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                                                <div className="flex flex-col items-center justify-center gap-2">
                                                    <Link2 className="h-8 w-8 opacity-20" />
                                                    <p>Tidak ada data tunjuk silang ditemukan</p>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ) : data.map((ref, index) => {
                                        const relCfg = jenisRelasi(ref.jenisRelasi)
                                        return (
                                            <TableRow key={ref.id} className="hover:bg-muted/30">
                                                <TableCell data-label="No." className="text-center text-muted-foreground text-xs">{(page - 1) * 20 + index + 1}</TableCell>
                                                <TableCell data-label="Sumber">
                                                    <LabelDokumen tipe={ref.sourceType} id={ref.sourceId} label={ref.sourceLabel} />
                                                </TableCell>
                                                <TableCell data-label="Hubungan" className="text-center">
                                                    <Badge variant="outline" className={`${relCfg.color} text-xs h-5`}>{relCfg.label}</Badge>
                                                </TableCell>
                                                <TableCell data-label="Tujuan">
                                                    <LabelDokumen tipe={ref.targetType} id={ref.targetId} label={ref.targetLabel} />
                                                </TableCell>
                                                <TableCell data-label="Keterangan" className="text-xs text-muted-foreground max-w-[150px] truncate" title={ref.keterangan}>
                                                    {ref.keterangan || '-'}
                                                </TableCell>
                                                <TableCell data-label="Tanggal" className="text-xs text-muted-foreground">
                                                    {new Date(ref.createdAt).toLocaleDateString('id-ID')}
                                                </TableCell>
                                                <TableCell>
                                                    <Button
                                                        variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                                        onClick={() => setBatalId(ref.id)}
                                                        title="Batalkan tunjuk silang"
                                                        aria-label="Batalkan tunjuk silang"
                                                    >
                                                        <Unlink className="h-3.5 w-3.5" />
                                                    </Button>
                                                </TableCell>
                                            </TableRow>
                                        )
                                    })}
                                </TableBody>
                            </Table>
                        </CardContent>

                        {(totalPages > 1 || page > 1) && (
                            <div className="flex items-center justify-end gap-2 p-4 border-t bg-muted/10">
                                <span className="text-xs text-muted-foreground mr-2">Halaman {page} dari {totalPages}</span>
                                <Button variant="outline" size="sm" className="h-8 text-xs" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
                                    <ChevronUp className="h-3 w-3 rotate-[-90deg] mr-1" /> Sebelumnya
                                </Button>
                                <Button variant="outline" size="sm" className="h-8 text-xs" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>
                                    Berikutnya <ChevronUp className="h-3 w-3 rotate-90 ml-1" />
                                </Button>
                            </div>
                        )}
                    </Card>
                </TabsContent>

                <TabsContent value="lookup" className="space-y-4">
                    <Card className="border-border/60 shadow-sm">
                        <CardHeader className="pb-4 bg-muted/20">
                            <CardTitle className="text-base flex items-center gap-2">
                                <Search className="h-4 w-4" />
                                Cari & Telusuri Tunjuk Silang
                            </CardTitle>
                            <CardDescription>
                                Pilih jenis dokumen, cari berdasarkan nomor atau perihal, lalu pilih dokumennya untuk melihat semua dokumen yang terhubung
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="p-6">
                            <div className="mb-6 p-4 bg-muted/30 rounded-lg border">
                                <PilihDokumen judul="Dokumen yang ditelusuri" value={dicari} onChange={pilihDicari} />
                            </div>

                            {lookupLoading && lookupResults === null && (
                                <p role="status" className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                                    <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                                    Memuat tunjuk silang...
                                </p>
                            )}

                            {lookupResults !== null && (
                                <div className="animate-in fade-in slide-in-from-bottom-2 duration-300">
                                    {lookupResults.length === 0 ? (
                                        <div className="text-center py-12 border-2 border-dashed rounded-lg bg-muted/10">
                                            <div className="p-3 bg-muted rounded-full w-12 h-12 mx-auto mb-3 flex items-center justify-center">
                                                <Info className="h-6 w-6 text-muted-foreground" />
                                            </div>
                                            <h3 className="font-medium text-foreground">Tidak Ada yang Dapat Ditampilkan</h3>
                                            <p className="text-sm text-muted-foreground mt-1">Tidak ada tunjuk silang yang dapat Anda lihat untuk dokumen ini</p>
                                        </div>
                                    ) : (
                                        <div className="space-y-4">
                                            <div className="flex flex-wrap items-center justify-between gap-3">
                                                <p className="text-sm font-medium flex items-center gap-2">
                                                    <CheckCircle2 className="h-4 w-4 text-green-600 dark:text-green-400" />
                                                    {lookupResults.length} tunjuk silang dapat Anda lihat
                                                </p>
                                            </div>
                                            <div className="grid gap-3">
                                                {lookupResults.map((ref) => {
                                                    const relCfg = jenisRelasi(ref.jenisRelasi)
                                                    const RelIcon = ref.direction === 'outgoing' ? ArrowRight : ArrowLeft

                                                    return (
                                                        <div
                                                            key={ref.id}
                                                            className="group flex flex-col md:flex-row md:items-center gap-4 p-4 border rounded-lg hover:border-indigo-200 dark:hover:border-indigo-500/40 hover:bg-indigo-50/10 dark:hover:bg-indigo-500/5 transition-all bg-card shadow-sm"
                                                        >
                                                            <div className="flex items-center gap-3 min-w-[150px]">
                                                                <div className={`p-2 rounded-full ${ref.direction === 'outgoing' ? 'bg-blue-100 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400' : 'bg-green-100 dark:bg-green-500/15 text-green-600 dark:text-green-400'}`}>
                                                                    <RelIcon className="h-4 w-4" />
                                                                </div>
                                                                <div>
                                                                    <p className="text-xs font-medium text-muted-foreground uppercase">{ref.direction === 'outgoing' ? 'Menunjuk Ke' : 'Ditunjuk Oleh'}</p>
                                                                    <Badge variant="outline" className={`mt-1 border-0 ${relCfg.color} text-xs`}>
                                                                        {relCfg.label}
                                                                    </Badge>
                                                                </div>
                                                            </div>

                                                            <div className="min-w-0 flex-1 p-3 bg-muted/30 rounded-md border border-transparent group-hover:border-indigo-100 group-hover:bg-card transition-colors">
                                                                <LabelDokumen tipe={ref.relatedType} id={ref.relatedId} label={ref.relatedLabel} />
                                                            </div>

                                                            {ref.keterangan && (
                                                                <div className="md:w-1/3 text-sm text-muted-foreground border-l pl-4 italic">
                                                                    "{ref.keterangan}"
                                                                </div>
                                                            )}

                                                            {bolehBatalkan(ref) && <div className="flex justify-end md:block">
                                                                <Button
                                                                    variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                                                    onClick={() => setBatalId(ref.id)}
                                                                    title="Batalkan tunjuk silang"
                                                                    aria-label="Batalkan tunjuk silang"
                                                                >
                                                                    <Unlink className="h-4 w-4" />
                                                                </Button>
                                                            </div>}
                                                        </div>
                                                    )
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>
            </Tabs>
        </div>
    )
}

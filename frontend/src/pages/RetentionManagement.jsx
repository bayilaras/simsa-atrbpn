import { useState, useEffect, useCallback, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Checkbox } from "@/components/ui/checkbox"
import { Loader2, AlertTriangle, CheckCircle2, Filter, Printer, Scale, History, Lock } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { useAppConfig } from '@/context/app-config-context'
import { useToast } from '@/hooks/use-toast'
import retentionService from '@/services/retention.service'
import { format, parseISO } from 'date-fns'
import { id as idLocale } from 'date-fns/locale'
import { useRequiredUnitKerjaScope } from '@/hooks/use-required-unit-kerja-scope'
import { RequiredUnitKerjaScope } from '@/components/RequiredUnitKerjaScope'
import {
    ActiveLegalHoldsCard,
    RetentionLegalHoldDialog,
    RetentionReportPreviewDialog,
} from '@/components/retention-management/RetentionManagementDialogs'
import { RetentionSummaryCards } from '@/components/retention-management/RetentionSummaryCards'
import { buildDisposalPrintHtml } from '@/components/retention-management/retention-print-helpers'

const HASIL_AKHIR_OPTIONS = {
    'Musnah': { label: 'Musnah', color: 'bg-red-500', badgeClass: 'bg-red-100 dark:bg-red-500/15 text-red-700 dark:text-red-300 border-red-200' },
    'Permanen': { label: 'Permanen', color: 'bg-blue-500', badgeClass: 'bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-200' },
    'Dinilai Kembali': { label: 'Dinilai Kembali', color: 'bg-yellow-500', badgeClass: 'bg-yellow-100 dark:bg-yellow-500/15 text-yellow-700 dark:text-yellow-300 border-yellow-200' },
}

// Saringan daftar kandidat tertulis di alamat halaman
// (`/retention?status=kadaluarsa&hasil=musnah`), sehingga daftar yang sudah
// tersaring dapat ditautkan dari halaman lain. Nilai tak dikenal dibaca
// sebagai "semua".
const STATUS_SARINGAN = ['kadaluarsa', 'akan_kadaluarsa', 'inaktif']
const HASIL_AKHIR_DI_ALAMAT = { musnah: 'Musnah', permanen: 'Permanen', dinilai_kembali: 'Dinilai Kembali' }
const kunciHasilAkhir = (hasilAkhir) => Object.keys(HASIL_AKHIR_DI_ALAMAT).find(kunci => HASIL_AKHIR_DI_ALAMAT[kunci] === hasilAkhir)

// Server hanya memuat arsip yang memenuhi syarat berikut; tanpa arsip, tidak ada draf.
const PESAN_TANPA_ARSIP_LAYAK = {
    title: 'Belum ada arsip yang memenuhi syarat',
    description: 'Berita acara pemusnahan hanya memuat arsip Musnah yang retensinya telah berakhir, memiliki pemicu, tidak di-hold, dan belum masuk proses penyusutan. Draf tidak dibuat.',
}

// Returns a check that stays true only while this is the newest request of
// its kind, so a slower response for an older unit, page or filter is dropped.
function startRequest(counters, key) {
    const id = ++counters.current[key]
    return () => id === counters.current[key]
}

export default function RetentionManagement() {
    const { user } = useAuth()
    const { toast } = useToast()
    // Pemuat data tidak bergantung pada identitas toast, sehingga tidak dimuat ulang saat identitasnya berganti.
    const toastRef = useRef(toast)
    useEffect(() => { toastRef.current = toast }, [toast])
    const { capabilities } = useAppConfig()
    const penyusutanModuleOff = capabilities?.advancedArchiveWorkflows === false
    const unitScope = useRequiredUnitKerjaScope(user)
    const unitKerjaId = unitScope.unitKerjaId

    const [summary, setSummary] = useState(null)
    const [candidates, setCandidates] = useState({ data: [], summary: {}, pagination: {} })
    const [loading, setLoading] = useState(() => Boolean(unitKerjaId))
    const [candidatesLoading, setCandidatesLoading] = useState(false)
    // Gagal dimuat tidak boleh tampak sebagai "tidak ada arsip" atau "tidak ada legal hold".
    const [candidatesError, setCandidatesError] = useState(false)
    const [holdsError, setHoldsError] = useState(false)

    const [searchParams, setSearchParams] = useSearchParams()
    const statusDiAlamat = searchParams.get('status')
    const statusFilter = STATUS_SARINGAN.includes(statusDiAlamat) ? statusDiAlamat : 'all'
    const hasilAkhirFilter = HASIL_AKHIR_DI_ALAMAT[searchParams.get('hasil')] ?? 'all'
    const [page, setPage] = useState(1)
    const aturSaringan = (parameter, nilai) => {
        setSearchParams(prev => {
            const next = new URLSearchParams(prev)
            if (nilai) next.set(parameter, nilai)
            else next.delete(parameter)
            return next
        }, { replace: true })
    }
    // Saringan berganti (dari pilihan di halaman ini atau dari tautan): mulai lagi dari halaman 1.
    const kunciSaringan = `${statusFilter}|${hasilAkhirFilter}`
    const [prevKunciSaringan, setPrevKunciSaringan] = useState(kunciSaringan)
    if (prevKunciSaringan !== kunciSaringan) {
        setPrevKunciSaringan(kunciSaringan)
        setPage(1)
    }

    const [selectedArchives, setSelectedArchives] = useState([])
    const [reportDialogOpen, setReportDialogOpen] = useState(false)
    const [reportData, setReportData] = useState(null)
    const [generatingReport, setGeneratingReport] = useState(false)
    const [holds, setHolds] = useState([])
    const [holdDialogOpen, setHoldDialogOpen] = useState(false)
    const [holdTarget, setHoldTarget] = useState(null)
    const [holdMode, setHoldMode] = useState('hold')
    const [holdReason, setHoldReason] = useState('')
    const [holdSaving, setHoldSaving] = useState(false)
    const requestCounters = useRef({ summary: 0, candidates: 0, holds: 0 })

    const [prevUnitKerjaId, setPrevUnitKerjaId] = useState(unitKerjaId)
    if (prevUnitKerjaId !== unitKerjaId) {
        setPrevUnitKerjaId(unitKerjaId)
        setSummary(null)
        setCandidates({ data: [], summary: {}, pagination: {} })
        setHolds([])
        setSelectedArchives([])
        setCandidatesError(false)
        setHoldsError(false)
        setLoading(Boolean(unitKerjaId))
    }

    // Fetch summary
    const fetchSummary = useCallback(async () => {
        if (!unitKerjaId) return
        const isLatest = startRequest(requestCounters, 'summary')
        try {
            const res = await retentionService.getSummary(unitKerjaId)
            if (isLatest()) setSummary(res.data)
        } catch (error) {
            console.error('Error fetching summary:', error)
            if (isLatest()) toastRef.current({ title: 'Ringkasan retensi gagal dimuat', description: 'Angka ringkasan di halaman ini mungkin belum yang terbaru. Muat ulang halaman untuk mencoba lagi.', variant: 'destructive' })
        }
    }, [unitKerjaId])

    // Fetch candidates
    const fetchCandidates = useCallback(async () => {
        if (!unitKerjaId) return
        const isLatest = startRequest(requestCounters, 'candidates')
        try {
            setCandidatesLoading(true)
            setCandidatesError(false)
            const filters = { page, limit: 20 }
            if (statusFilter !== 'all') filters.status = statusFilter
            if (hasilAkhirFilter !== 'all') filters.hasilAkhir = hasilAkhirFilter

            const res = await retentionService.getCandidates(unitKerjaId, filters)
            if (isLatest()) {
                const rows = Array.isArray(res?.data) ? res.data : []
                const nextTotalPages = Math.max(1, res?.pagination?.totalPages || 1)
                if (rows.length === 0 && page > nextTotalPages) {
                    setPage(nextTotalPages)
                    return
                }
                setCandidates(res)
            }
        } catch (error) {
            console.error('Error fetching candidates:', error)
            if (isLatest()) {
                setCandidates({ data: [], summary: {}, pagination: {} })
                setCandidatesError(true)
            }
        } finally {
            if (isLatest()) setCandidatesLoading(false)
        }
    }, [unitKerjaId, statusFilter, hasilAkhirFilter, page])

    const fetchHolds = useCallback(async () => {
        if (!unitKerjaId) return
        const isLatest = startRequest(requestCounters, 'holds')
        try {
            const res = await retentionService.getHolds(unitKerjaId)
            if (isLatest()) {
                setHolds(res.data || [])
                setHoldsError(false)
            }
        } catch (error) {
            console.error('Error fetching legal holds:', error)
            if (isLatest()) setHoldsError(true)
        }
    }, [unitKerjaId])

    // The summary and legal holds depend only on the unit. A page or filter
    // change reloads just the candidate table, with its own inline loader.
    useEffect(() => {
        if (!unitKerjaId) return
        let cancelled = false
        const init = async () => {
            setLoading(true)
            await Promise.all([fetchSummary(), fetchHolds()])
            if (!cancelled) setLoading(false)
        }
        void init()
        return () => { cancelled = true }
    }, [fetchSummary, fetchHolds, unitKerjaId])

    useEffect(() => {
        async function loadCandidates() {
            await fetchCandidates()
        }
        void loadCandidates()
    }, [fetchCandidates])

    const handleSelectArchive = (id, checked) => {
        if (checked) {
            setSelectedArchives(prev => [...prev, id])
        } else {
            setSelectedArchives(prev => prev.filter(i => i !== id))
        }
    }

    const handleSelectAll = (checked) => {
        const pageIds = candidates.data.map(a => a.id)
        if (checked) {
            setSelectedArchives(prev => [...new Set([...prev, ...pageIds])])
        } else {
            const pageIdSet = new Set(pageIds)
            setSelectedArchives(prev => prev.filter(id => !pageIdSet.has(id)))
        }
    }

    const handleGenerateReport = async () => {
        if (!unitKerjaId) return
        try {
            setGeneratingReport(true)
            const res = await retentionService.generateDisposalReport(
                unitKerjaId,
                selectedArchives.length > 0 ? selectedArchives : undefined
            )
            if (!res.data?.daftarArsip?.length) {
                setReportData(null)
                toast(PESAN_TANPA_ARSIP_LAYAK)
                return
            }
            setReportData(res.data)
            setReportDialogOpen(true)
        } catch (error) {
            console.error('Error generating report:', error)
            toast({ title: 'Gagal membuat berita acara', description: error.message, variant: 'destructive' })
        } finally {
            setGeneratingReport(false)
        }
    }

    const openHoldDialog = (archiveRecord, mode) => {
        setHoldTarget(archiveRecord)
        setHoldMode(mode)
        setHoldReason('')
        setHoldDialogOpen(true)
    }

    const handleHoldAction = async () => {
        if (!unitKerjaId) return
        if (!holdTarget || holdReason.trim().length < 10) {
            toast({
                title: 'Alasan belum lengkap',
                description: 'Alasan legal hold atau pelepasan minimal 10 karakter.',
                variant: 'destructive',
            })
            return
        }

        try {
            setHoldSaving(true)
            if (holdMode === 'hold') {
                await retentionService.placeLegalHold(holdTarget.id, unitKerjaId, holdReason.trim())
            } else {
                await retentionService.releaseLegalHold(holdTarget.id, unitKerjaId, holdReason.trim())
            }
            setHoldDialogOpen(false)
            setSelectedArchives(prev => prev.filter(id => id !== holdTarget.id))
            await Promise.all([fetchSummary(), fetchCandidates(), fetchHolds()])
            toast({
                title: holdMode === 'hold' ? 'Legal hold diterapkan' : 'Legal hold dilepas',
                description: 'Status dan alasannya telah dicatat pada jejak audit.',
            })
        } catch (error) {
            toast({ title: 'Perubahan legal hold gagal', description: error.message, variant: 'destructive' })
        } finally {
            setHoldSaving(false)
        }
    }

    const handleDownloadPDF = () => {
        if (!reportData?.daftarArsip?.length) {
            toast(PESAN_TANPA_ARSIP_LAYAK)
            return
        }

        // Jendela cetak tidak dirender React: setiap nilai dari server diloloskan,
        // karena teks arsip boleh memuat '<', '>' dan '&'.
        const printContent = buildDisposalPrintHtml(reportData)

        const printWindow = window.open('', '_blank')
        if (!printWindow) {
            toast({
                title: 'Pop-up Diblokir',
                description: 'Izinkan pop-up pada peramban Anda untuk mencetak laporan PDF.',
                variant: 'destructive',
            })
            return
        }
        printWindow.document.write(printContent)
        printWindow.document.close()
        printWindow.print()
    }

    const formatDate = (dateStr) => {
        if (!dateStr) return '-'
        try {
            return format(parseISO(dateStr), 'dd MMM yyyy', { locale: idLocale })
        } catch {
            return dateStr
        }
    }

    if (!unitKerjaId) {
        return (
            <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
                <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                        <div className="p-2 bg-orange-100 dark:bg-orange-500/15 rounded-lg">
                            <Scale className="h-6 w-6 text-orange-600" />
                        </div>
                        Manajemen Retensi Arsip (JRA)
                    </h1>
                    <p className="text-muted-foreground">Monitoring masa retensi dan pengelolaan penyusutan arsip</p>
                </div>
                <RequiredUnitKerjaScope scope={unitScope} disabled={unitScope.loading} />
            </div>
        )
    }

    if (loading) {
        return (
            <div role="status" aria-live="polite" aria-busy="true" className="flex items-center justify-center min-h-[60vh] animate-in fade-in zoom-in duration-300">
                <div className="flex flex-col items-center gap-4">
                    <div className="p-4 bg-muted/20 rounded-full">
                        <Loader2 aria-hidden="true" className="h-12 w-12 animate-spin text-primary" />
                    </div>
                    <p className="text-muted-foreground animate-pulse">Memuat data retensi...</p>
                </div>
            </div>
        )
    }

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                        <div className="p-2 bg-orange-100 dark:bg-orange-500/15 rounded-lg">
                            <Scale className="h-6 w-6 text-orange-600" />
                        </div>
                        Manajemen Retensi Arsip (JRA)
                    </h1>
                    <p className="text-muted-foreground">
                        Monitoring masa retensi dan pengelolaan penyusutan arsip
                    </p>
                </div>

                {summary && summary.alertLevel !== 'none' && (
                    <div className={`px-4 py-2 rounded-lg border flex items-center gap-3 ${summary.alertLevel === 'high' ? 'bg-red-50 dark:bg-red-500/15 border-red-200 dark:border-red-500/30' : 'bg-yellow-50 dark:bg-yellow-500/15 border-yellow-200 dark:border-yellow-500/30'}`}>
                        <div className={`p-1.5 rounded-full ${summary.alertLevel === 'high' ? 'bg-red-100 dark:bg-red-500/15' : 'bg-yellow-100 dark:bg-yellow-500/15'}`}>
                            <AlertTriangle className={`h-4 w-4 ${summary.alertLevel === 'high' ? 'text-red-600 dark:text-red-400' : 'text-yellow-600 dark:text-yellow-400'}`} />
                        </div>
                        <div>
                            <p className={`text-sm font-semibold ${summary.alertLevel === 'high' ? 'text-red-700 dark:text-red-300' : 'text-yellow-700 dark:text-yellow-300'}`}>
                                Notifikasi Penyusutan
                            </p>
                            <p className={`text-xs ${summary.alertLevel === 'high' ? 'text-red-600 dark:text-red-300' : 'text-yellow-700 dark:text-yellow-300'}`}>
                                {summary.message}
                            </p>
                        </div>
                    </div>
                )}
            </div>

            <RequiredUnitKerjaScope scope={unitScope} disabled={loading || candidatesLoading || holdSaving || generatingReport} />

            <RetentionSummaryCards summary={summary} />

            <ActiveLegalHoldsCard
                holds={holds}
                holdsError={holdsError}
                onRetry={() => fetchHolds()}
                onRelease={(arch) => openHoldDialog(arch, 'release')}
                formatDate={formatDate}
            />

            {/* Candidates Table */}
            <Card className="border-border/60 shadow-sm">
                <CardHeader className="pb-4 bg-muted/20">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div>
                            <CardTitle className="text-base font-semibold">Daftar Kandidat Penyusutan</CardTitle>
                            <CardDescription className="text-xs">
                                Arsip yang status retensinya perlu perhatian atau tindakan
                            </CardDescription>
                            {penyusutanModuleOff && (
                                <p className="mt-1 text-xs text-muted-foreground">
                                    Selama modul Penyusutan belum diaktifkan, pemindahan dan pemusnahan arsip dilakukan di luar SIMSA.
                                </p>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={fetchCandidates}
                                className="h-8"
                            >
                                <Filter className="h-3.5 w-3.5 mr-1" /> Refresh
                            </Button>
                            <Button
                                onClick={handleGenerateReport}
                                disabled={generatingReport}
                                size="sm"
                                className="h-8"
                            >
                                {generatingReport ? (
                                    <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                                ) : (
                                    <Printer className="h-3.5 w-3.5 mr-1.5" />
                                )}
                                Generate Berita Acara
                            </Button>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 mt-4">
                        <Select value={statusFilter} onValueChange={(v) => aturSaringan('status', v === 'all' ? null : v)}>
                            <SelectTrigger aria-label="Saring status retensi" className="w-full sm:w-[160px] h-8 text-xs bg-background">
                                <SelectValue placeholder="Filter Status" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">Semua Status</SelectItem>
                                <SelectItem value="kadaluarsa">Kadaluarsa</SelectItem>
                                <SelectItem value="akan_kadaluarsa">Akan Kadaluarsa</SelectItem>
                                <SelectItem value="inaktif">Inaktif</SelectItem>
                            </SelectContent>
                        </Select>
                        <Select value={hasilAkhirFilter} onValueChange={(v) => aturSaringan('hasil', kunciHasilAkhir(v) ?? null)}>
                            <SelectTrigger aria-label="Saring hasil akhir" className="w-full sm:w-[160px] h-8 text-xs bg-background">
                                <SelectValue placeholder="Filter Hasil Akhir" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">Semua Hasil Akhir</SelectItem>
                                <SelectItem value="Musnah">Musnah</SelectItem>
                                <SelectItem value="Permanen">Permanen</SelectItem>
                                <SelectItem value="Dinilai Kembali">Dinilai Kembali</SelectItem>
                            </SelectContent>
                        </Select>

                        {selectedArchives.length > 0 && (
                            <Badge variant="secondary" className="ml-auto h-7 px-3 bg-primary/10 text-primary border-primary/20">
                                <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                                {selectedArchives.length} arsip dipilih
                            </Badge>
                        )}
                    </div>
                </CardHeader>

                <CardContent className="p-0">
                    {candidatesLoading ? (
                        <div className="flex items-center justify-center py-16">
                            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                        </div>
                    ) : candidatesError ? (
                        <div role="alert" className="space-y-3 py-16 text-center">
                            <AlertTriangle aria-hidden="true" className="mx-auto h-8 w-8 text-destructive" />
                            <h3 className="text-lg font-medium">Daftar arsip gagal dimuat</h3>
                            <p className="text-sm text-muted-foreground">Daftar ini belum tentu kosong. Periksa koneksi, lalu coba lagi.</p>
                            <Button type="button" variant="outline" size="sm" onClick={() => fetchCandidates()}>Coba lagi</Button>
                        </div>
                    ) : candidates.data.length === 0 ? (
                        <div className="text-center py-16 text-muted-foreground">
                            <div className="p-4 bg-muted/50 rounded-full w-16 h-16 mx-auto mb-4 flex items-center justify-center">
                                <History className="h-8 w-8 opacity-20" />
                            </div>
                            <h3 className="text-lg font-medium mb-1">Tidak ada arsip</h3>
                            <p className="text-sm opacity-80">Tidak ada arsip yang sesuai filter saat ini</p>
                        </div>
                    ) : (
                        <Table responsive>
                            <TableHeader className="bg-muted/50">
                                <TableRow>
                                    <TableHead className="w-10">
                                        <Checkbox
                                            aria-label="Pilih semua arsip"
                                            checked={candidates.data.length > 0 && candidates.data.every(a => selectedArchives.includes(a.id))}
                                            onCheckedChange={handleSelectAll}
                                        />
                                    </TableHead>
                                    <TableHead className="w-[150px]">Nomor Berkas</TableHead>
                                    <TableHead className="w-[100px]">Kode</TableHead>
                                    <TableHead>Uraian</TableHead>
                                    <TableHead className="w-[180px]">Tanggal Mulai Hitung Retensi</TableHead>
                                    <TableHead className="w-[150px]">Tgl Kadaluarsa</TableHead>
                                    <TableHead className="w-[120px]">Hasil Akhir</TableHead>
                                    <TableHead className="w-[110px] text-right">Aksi</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {candidates.data.map((arch) => (
                                    <TableRow key={arch.id} className="hover:bg-muted/30">
                                        <TableCell>
                                            <Checkbox
                                                aria-label={`Pilih arsip ${arch.nomorBerkas || arch.id}`}
                                                checked={selectedArchives.includes(arch.id)}
                                                onCheckedChange={(checked) => handleSelectArchive(arch.id, checked)}
                                            />
                                        </TableCell>
                                        <TableCell data-label="Nomor Berkas" className="font-medium font-mono text-xs">{arch.nomorBerkas || '-'}</TableCell>
                                        <TableCell data-label="Kode">
                                            <Badge variant="outline" className="font-mono text-xs">{arch.kodeKlasifikasi || '-'}</Badge>
                                        </TableCell>
                                        <TableCell data-label="Uraian" className="max-w-xs truncate text-sm" title={arch.uraianBerkas}>
                                            {arch.uraianBerkas || arch.uraianItem || '-'}
                                        </TableCell>
                                        <TableCell data-label="Tanggal Mulai Hitung Retensi" className="text-xs">
                                            <p className="font-medium truncate max-w-[170px]" title={arch.retentionTriggerLabel}>{arch.retentionTriggerLabel || '-'}</p>
                                            <p className="text-muted-foreground">{formatDate(arch.retentionTriggerDate)}</p>
                                        </TableCell>
                                        <TableCell data-label="Tgl Kadaluarsa" className="text-xs text-muted-foreground">
                                            {formatDate(arch.tanggalKadaluarsa)}
                                        </TableCell>
                                        <TableCell data-label="Hasil Akhir">
                                            {arch.hasilAkhir ? (
                                                <Badge
                                                    variant="outline"
                                                    className={`text-xs shadow-none ${HASIL_AKHIR_OPTIONS[arch.hasilAkhir]?.badgeClass || 'bg-muted text-foreground'}`}
                                                >
                                                    {arch.hasilAkhir}
                                                </Badge>
                                            ) : (
                                                <span className="text-muted-foreground text-xs">-</span>
                                            )}
                                        </TableCell>
                                        <TableCell data-label="Aksi" className="text-right">
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                onClick={() => openHoldDialog(arch, 'hold')}
                                                aria-label={`Terapkan legal hold untuk ${arch.nomorBerkas || arch.id}`}
                                                title="Terapkan legal hold"
                                            >
                                                <Lock aria-hidden="true" className="h-3.5 w-3.5 mr-1.5" /> Hold
                                            </Button>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </CardContent>

                {/* Pagination */}
                {candidates.pagination && (candidates.pagination.totalPages > 1 || page > 1) && (
                    <div className="flex items-center justify-between px-6 py-4 border-t bg-muted/20">
                        <p className="text-xs text-muted-foreground">
                            Halaman <span className="font-medium text-foreground">{candidates.pagination.page}</span> dari <span className="font-medium text-foreground">{candidates.pagination.totalPages}</span> ({candidates.pagination.total} arsip)
                        </p>
                        <div className="flex flex-wrap gap-2">
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={page === 1}
                                onClick={() => setPage(p => p - 1)}
                                className="h-8 text-xs"
                            >
                                Sebelumnya
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={page >= candidates.pagination.totalPages}
                                onClick={() => setPage(p => p + 1)}
                                className="h-8 text-xs"
                            >
                                Selanjutnya
                            </Button>
                        </div>
                    </div>
                )}
            </Card>

            <RetentionLegalHoldDialog
                open={holdDialogOpen}
                onOpenChange={setHoldDialogOpen}
                holdMode={holdMode}
                holdTarget={holdTarget}
                holdReason={holdReason}
                setHoldReason={setHoldReason}
                holdSaving={holdSaving}
                onConfirm={handleHoldAction}
            />

            <RetentionReportPreviewDialog
                open={reportDialogOpen}
                onOpenChange={setReportDialogOpen}
                reportData={reportData}
                onDownloadPdf={handleDownloadPDF}
            />
        </div>
    )
}

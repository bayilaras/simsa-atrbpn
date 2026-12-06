import { useState, useEffect } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { useKembali } from '@/hooks/use-kembali'
import {
    Archive, ArrowLeft, ExternalLink, Calendar, MapPin,
    Clock, Shield, FileText, Layers, Info,
    Printer, Eye, Trash2, History, RefreshCw, Pencil,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Progress } from '@/components/ui/progress'
import { EditArsipDialog } from '@/components/arsip/EditArsipDialog'
import { KartuPeminjamanArsip } from '@/components/arsip/KartuPeminjamanArsip'
import {
    FIELD_CERMIN_ITEM,
    kelasPerluPersetujuan,
    PESAN_ITEM_BELUM_TERMUAT,
    statusAksiArsip,
} from '@/components/arsip/edit-arsip-form'
import {
    formatTahun,
    kemajuanRetensiAktif,
    keteranganRetensiKosong,
} from '@/components/arsip/retensi-arsip'
import { arsipService } from '@/services/arsip.service'
import { useAuth } from '@/context/AuthContext'
import { PerluPersetujuanAkses } from '@/components/PerluPersetujuanAkses'
import { rekamanPerluPersetujuan } from '@/lib/akses-rekaman'
import { pesanGalat } from '@/lib/pesan-galat'
import { labelKelasKeamanan, labelStatusPenyusutan } from '@/lib/label-arsip'
import { useToast } from '@/hooks/use-toast'
import { differenceInDays } from 'date-fns'
import { KartuTunjukSilang } from '@/components/tunjuk-silang/KartuTunjukSilang'
import { LABEL_JENIS_ARSIP } from '@/components/arsip/tambah-arsip-form'
import { formatDate, RULE_STATUS } from '@/components/arsip-detail/arsip-detail-helpers'
import {
    ArsipDetailSkeleton,
    QuickStatBox,
    RuleProvenanceBadge,
    StatusIndicator,
    TimelineEvent,
} from '@/components/arsip-detail/ArsipDetailWidgets'
import { ArsipDetailTabs } from '@/components/arsip-detail/ArsipDetailTabs'
import { ArsipReconcileRulesDialog } from '@/components/arsip-detail/ArsipReconcileRulesDialog'

export default function ArsipDetail() {
    const { id } = useParams()
    const navigate = useNavigate()
    const kembali = useKembali('/arsip')
    const { canWrite } = useAuth()
    const { toast } = useToast()
    const [arsip, setArsip] = useState(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState(null)
    const [perluAkses, setPerluAkses] = useState(null)
    const [ruleHistory, setRuleHistory] = useState([])
    const [historyLoading, setHistoryLoading] = useState(true)
    const [historyError, setHistoryError] = useState(null)
    const [reconcileOpen, setReconcileOpen] = useState(false)
    const [reconcileSession, setReconcileSession] = useState(0)
    const [editOpen, setEditOpen] = useState(false)

    useEffect(() => {
        async function fetchData() {
            try {
                setLoading(true)
                setHistoryLoading(true)
                setError(null)
                setPerluAkses(null)
                setHistoryError(null)
                const [archiveResult, historyResult] = await Promise.allSettled([
                    arsipService.getById(id),
                    arsipService.getRuleHistory(id),
                ])

                if (archiveResult.status === 'rejected') throw archiveResult.reason
                setArsip(archiveResult.value?.data || archiveResult.value)

                if (historyResult.status === 'fulfilled') {
                    setRuleHistory(historyResult.value || [])
                } else {
                    setRuleHistory([])
                    setHistoryError(historyResult.reason?.message || 'Gagal memuat riwayat aturan')
                }
            } catch (err) {
                const perlu = rekamanPerluPersetujuan(err, 'arsip', id)
                if (perlu) {
                    setArsip(null)
                    setPerluAkses(perlu)
                    return
                }
                setError(err.message || 'Gagal memuat data arsip')
            } finally {
                setLoading(false)
                setHistoryLoading(false)
            }
        }
        if (id) fetchData()
    }, [id])

    const openReconciliation = () => {
        setReconcileSession(prev => prev + 1)
        setReconcileOpen(true)
    }

    const handleReconciled = async (result) => {
        setArsip(current => ({ ...current, ...result.archive, items: current?.items || [] }))
        try {
            const refreshedHistory = await arsipService.getRuleHistory(id)
            setRuleHistory(refreshedHistory || [])
            setHistoryError(null)
        } catch (historyRefreshError) {
            if (result.snapshot) setRuleHistory(current => [result.snapshot, ...current])
            setHistoryError(historyRefreshError.message || 'Riwayat berhasil diperbarui tetapi gagal dimuat ulang')
        }
        toast({
            title: 'Rekonsiliasi berhasil',
            description: 'Klasifikasi dan JRA aktif telah dicatat sebagai revisi baru.',
        })
    }

    const muatUlangArsip = async () => {
        try {
            const refreshed = await arsipService.getById(id)
            setArsip(refreshed?.data || refreshed)
            return true
        } catch (err) {
            toast({
                title: 'Data terbaru belum dapat dimuat',
                description: pesanGalat(err, 'Muat ulang halaman untuk melihat data terbaru.'),
                variant: 'destructive',
            })
            return false
        }
    }

    const handleMetadataSaved = async (perubahan, hasil) => {
        setArsip(current => ({
            ...current,
            ...Object.fromEntries(Object.keys(perubahan).map(field => [
                field,
                hasil && Object.hasOwn(hasil, field) ? hasil[field] : perubahan[field],
            ])),
            ...(hasil?.updatedAt ? { updatedAt: hasil.updatedAt } : {}),
            ...(Object.hasOwn(perubahan, 'storageLocationId') ? { lokasiSimpan: null } : {}),
        }))
        try {
            const refreshed = await arsipService.getById(id)
            setArsip(refreshed?.data || refreshed)
        } catch (err) {
            const kelasTerkendali = kelasPerluPersetujuan(perubahan.klasifikasiKeamanan)
            const perluPersetujuan = Boolean(rekamanPerluPersetujuan(err, 'arsip', id))
            const ditolak = err?.status === 404 || perluPersetujuan
            const itemBelumTermuat = ditolak
                && (arsip?.items?.length ?? 0) > 0
                && FIELD_CERMIN_ITEM.some(field => Object.hasOwn(perubahan, field))
            if (ditolak) {
                setArsip(current => ({
                    ...current,
                    aksiDiizinkan: [],
                    alasanTerkunci: kelasTerkendali || perluPersetujuan ? 'perlu_persetujuan_akses' : 'tidak_berwenang',
                }))
            }
            const keterangan = kelasTerkendali || perluPersetujuan
                ? 'Arsip kini berkelas Terbatas atau lebih tinggi dan memerlukan persetujuan akses sebelum dapat dibuka kembali.'
                : 'Perubahan sudah tersimpan. Muat ulang halaman untuk melihat data terbaru.'
            toast({
                title: 'Data terbaru belum dapat dimuat',
                description: itemBelumTermuat ? `${keterangan} ${PESAN_ITEM_BELUM_TERMUAT}` : keterangan,
            })
        }
    }

    if (loading) return <ArsipDetailSkeleton />

    if (perluAkses) {
        return <PerluPersetujuanAkses rekaman={perluAkses} daftarPath="/arsip" daftarLabel="Kembali ke Daftar Arsip" />
    }

    if (error || !arsip) {
        return (
            <div className="space-y-6">
                <Button variant="ghost" onClick={kembali}>
                    <ArrowLeft className="mr-2 h-4 w-4" /> Kembali
                </Button>
                <Card className="border-dashed">
                    <CardContent className="flex flex-col items-center justify-center py-16">
                        <div className="bg-muted/50 p-4 rounded-full mb-4">
                            <Archive className="h-12 w-12 text-muted-foreground" />
                        </div>
                        <h1 className="text-xl font-semibold mb-2">Arsip Tidak Ditemukan</h1>
                        <p className="text-muted-foreground text-center max-w-sm">
                            {error || 'Data arsip dengan ID tersebut tidak tersedia atau sudah dihapus.'}
                        </p>
                        <Button className="mt-6" onClick={() => navigate('/arsip')}>
                            Kembali ke Daftar Arsip
                        </Button>
                    </CardContent>
                </Card>
            </div>
        )
    }

    const suratType = arsip.jenisArsip === 'masuk' ? 'masuk' : 'keluar'
    const suratUrl = arsip.sourceSuratId ? `/surat/${suratType}/${arsip.sourceSuratId}` : null
    const itemCount = arsip.items?.length || (arsip.nomorItem ? 1 : 0)
    const jenisLabel = LABEL_JENIS_ARSIP[arsip.jenisArsip] || 'Surat Keluar'
    const bukanSurat = arsip.jenisArsip === 'lainnya'
    const isEditor = canWrite(arsip.unitKerjaId)
    const ubah = statusAksiArsip(arsip, 'ubah_metadata')
    const rekon = statusAksiArsip(arsip, 'rekonsiliasi_aturan')
    const reconciliationBlocked = !rekon.boleh
    const metadataLockReason = ubah.alasan
    const provenanceStatus = arsip.ruleProvenanceStatus || 'legacy_unverified'
    const provenanceMeta = RULE_STATUS[provenanceStatus] || RULE_STATUS.legacy_unverified

    const statusColor = (() => {
        if (arsip.disposalStatus === 'active') return 'default'
        if (arsip.disposalStatus?.includes('proposed')) return 'outline'
        if (arsip.disposalStatus === 'executed') return 'destructive'
        return 'secondary'
    })()

    const retensiAktifYears = parseInt(arsip.retensiAktif) || 0
    const retensiInaktifYears = parseInt(arsip.retensiInaktif) || 0
    const totalRetensi = retensiAktifYears + retensiInaktifYears
    const kemajuan = kemajuanRetensiAktif(arsip)
    const keteranganRetensi = keteranganRetensiKosong(arsip)
    const daysUntilExpiry = arsip.tanggalKadaluarsa ? differenceInDays(new Date(arsip.tanggalKadaluarsa), new Date()) : null
    const lokasiStr = [arsip.lokasiFc, arsip.lokasiLaci, arsip.lokasiFolder].filter(Boolean).join(' / ') || '-'

    const timelineEvents = [
        arsip.disposalStatus === 'executed' && {
            icon: Trash2, label: 'Penyusutan Dilaksanakan', date: arsip.updatedAt, color: 'red'
        },
        { icon: Archive, label: 'Diarsipkan', date: arsip.createdAt, color: 'emerald' },
        arsip.tanggalSuratOriginal && {
            icon: FileText, label: `${jenisLabel} Dibuat`, date: arsip.tanggalSuratOriginal, color: 'blue'
        },
    ].filter(Boolean)

    return (
        <div className="space-y-6">
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-emerald-900 to-teal-800 p-6 md:p-8 text-white shadow-xl">
                <div className="absolute inset-0 opacity-10">
                    <div className="absolute top-0 right-0 w-64 h-64 bg-white rounded-full blur-3xl transform translate-x-1/2 -translate-y-1/2" />
                    <div className="absolute bottom-0 left-0 w-48 h-48 bg-white rounded-full blur-3xl transform -translate-x-1/2 translate-y-1/2" />
                </div>

                <div className="relative space-y-5">
                    <div data-print-hidden="true" className="flex flex-wrap items-center justify-between gap-3">
                        <Button
                            variant="ghost"
                            size="sm"
                            className="text-white/80 hover:text-white hover:bg-white/10"
                            onClick={kembali}
                        >
                            <ArrowLeft className="mr-2 h-4 w-4" /> Kembali
                        </Button>
                        <div className="flex flex-wrap gap-2">
                            {isEditor && (
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    className="bg-white/20 hover:bg-white/30 text-white border-0 backdrop-blur-sm"
                                    disabled={Boolean(metadataLockReason)}
                                    title={metadataLockReason || undefined}
                                    aria-describedby={metadataLockReason ? 'alasan-metadata-dikunci' : undefined}
                                    onClick={() => setEditOpen(true)}
                                >
                                    <Pencil className="mr-2 h-4 w-4" /> Ubah Metadata
                                </Button>
                            )}
                            {suratUrl && (
                                <Button asChild variant="secondary" size="sm" className="bg-white/20 hover:bg-white/30 text-white border-0 backdrop-blur-sm">
                                    <Link to={suratUrl}>
                                        <ExternalLink className="mr-2 h-4 w-4" /> Lihat Surat Asli
                                    </Link>
                                </Button>
                            )}
                        </div>
                    </div>
                    {isEditor && metadataLockReason && (
                        <p className="text-xs text-white/85 sm:hidden">{metadataLockReason}</p>
                    )}

                    <div className="flex items-center gap-4">
                        <div className="bg-white/20 p-3 rounded-xl backdrop-blur-sm shrink-0 hidden sm:flex">
                            <Archive className="h-8 w-8" />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-2 mb-1 flex-wrap">
                                <h1 className="text-xl md:text-2xl font-bold">Detail Arsip</h1>
                            </div>
                            <p className="font-mono text-white/90 text-sm md:text-base">{arsip.nomorBerkas || '-'}</p>
                            <div className="flex gap-2 mt-2 flex-wrap">
                                <Badge className="bg-emerald-500/20 text-emerald-200 border-emerald-400/30 border">
                                    {jenisLabel}
                                </Badge>
                                <Badge className={`border ${arsip.disposalStatus === 'active'
                                    ? 'bg-blue-500/20 text-blue-200 border-blue-400/30'
                                    : arsip.disposalStatus === 'executed'
                                        ? 'bg-red-500/20 text-red-200 border-red-400/30'
                                        : 'bg-white/10 text-white/80 border-white/20'
                                    }`}>
                                    {labelStatusPenyusutan(arsip.disposalStatus)}
                                </Badge>
                                {arsip.klasifikasiKeamanan && (
                                    <Badge className="bg-amber-500/20 text-amber-200 border-amber-400/30 border">
                                        <Shield className="mr-1 h-3 w-3" /> {labelKelasKeamanan(arsip.klasifikasiKeamanan)}
                                    </Badge>
                                )}
                                <RuleProvenanceBadge
                                    status={provenanceStatus}
                                    className="border-white/30 bg-white/15 text-white"
                                />
                            </div>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        <QuickStatBox icon={Layers} label="Item Arsip" value={`${itemCount} Item`} />
                        <QuickStatBox icon={Clock} label="Retensi" value={totalRetensi > 0 ? `${totalRetensi} Tahun` : '-'} />
                        <QuickStatBox icon={MapPin} label="Lokasi" value={lokasiStr} />
                        <QuickStatBox icon={Shield} label="Keamanan" value={labelKelasKeamanan(arsip.klasifikasiKeamanan)} />
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2">
                    <ArsipDetailTabs
                        arsip={arsip}
                        itemCount={itemCount}
                        jenisLabel={jenisLabel}
                        bukanSurat={bukanSurat}
                        suratUrl={suratUrl}
                        statusColor={statusColor}
                        kemajuan={kemajuan}
                        keteranganRetensi={keteranganRetensi}
                        daysUntilExpiry={daysUntilExpiry}
                        ruleHistory={ruleHistory}
                        historyLoading={historyLoading}
                        historyError={historyError}
                        provenanceStatus={provenanceStatus}
                        provenanceMeta={provenanceMeta}
                        isEditor={isEditor}
                        reconciliationBlocked={reconciliationBlocked}
                        rekonAlasan={rekon.alasan}
                        onOpenReconciliation={openReconciliation}
                    />
                </div>

                <div className="space-y-4">
                    <Card className="shadow-sm overflow-hidden">
                        <CardHeader className="pb-3">
                            <CardTitle className="text-sm font-semibold">Status Arsip</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-3 pt-0">
                            <StatusIndicator
                                label="Status penyusutan"
                                active={arsip.disposalStatus === 'active'}
                                activeLabel="Aktif"
                                inactiveLabel={labelStatusPenyusutan(arsip.disposalStatus)}
                                activeColor="emerald"
                                icon={Archive}
                            />
                            <StatusIndicator
                                label="Status peminjaman"
                                active={arsip.lendingStatus === 'available'}
                                activeLabel="Tersedia"
                                inactiveLabel="Dipinjam"
                                activeColor="blue"
                                icon={Eye}
                            />
                        </CardContent>
                    </Card>

                    <KartuPeminjamanArsip arsip={arsip} />

                    <Card className="shadow-sm">
                        <CardHeader className="pb-3">
                            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                                <History className="h-4 w-4 text-emerald-600" /> Bukti Aturan
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-3 pt-0">
                            <RuleProvenanceBadge status={provenanceStatus} />
                            <p className="text-xs leading-relaxed text-muted-foreground">{provenanceMeta.description}</p>
                            {isEditor && (
                                <Button
                                    data-print-hidden="true"
                                    variant="outline"
                                    size="sm"
                                    className="w-full justify-start gap-2"
                                    disabled={reconciliationBlocked}
                                    title={rekon.alasan || undefined}
                                    onClick={openReconciliation}
                                >
                                    <RefreshCw className="h-4 w-4" /> Rekonsiliasi Klasifikasi/JRA
                                </Button>
                            )}
                        </CardContent>
                    </Card>

                    <Card data-print-hidden="true" className="shadow-sm">
                        <CardHeader className="pb-3">
                            <CardTitle className="text-sm font-semibold">Aksi Cepat</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-2 pt-0">
                            {isEditor && (
                                <>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="w-full justify-start gap-2"
                                        disabled={Boolean(metadataLockReason)}
                                        aria-describedby={metadataLockReason ? 'alasan-metadata-dikunci' : undefined}
                                        onClick={() => setEditOpen(true)}
                                    >
                                        <Pencil className="h-4 w-4" /> Ubah Metadata
                                    </Button>
                                    {metadataLockReason && (
                                        <p id="alasan-metadata-dikunci" className="text-xs text-muted-foreground">{metadataLockReason}</p>
                                    )}
                                </>
                            )}
                            {suratUrl && (
                                <Button asChild variant="outline" size="sm" className="w-full justify-start gap-2">
                                    <Link to={suratUrl}>
                                        <ExternalLink className="h-4 w-4" /> Lihat Surat Asli
                                    </Link>
                                </Button>
                            )}
                            <Button variant="outline" size="sm" className="w-full justify-start gap-2" onClick={() => window.print()}>
                                <Printer className="h-4 w-4" /> Cetak Detail
                            </Button>
                        </CardContent>
                    </Card>

                    {retensiAktifYears > 0 && (
                        <Card className="shadow-sm">
                            <CardHeader className="pb-3">
                                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                                    <Clock className="h-4 w-4 text-orange-500" /> Retensi
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="pt-0 space-y-3">
                                {kemajuan && (
                                    <>
                                        <div>
                                            <div className="flex justify-between text-xs mb-1">
                                                <span className="text-muted-foreground">Aktif</span>
                                                <span className="font-medium">{Math.round(kemajuan.persen)}%</span>
                                            </div>
                                            <Progress value={kemajuan.persen} aria-label="Kemajuan masa aktif" className="h-2" />
                                            <p className="text-xs text-muted-foreground mt-1">
                                                {formatTahun(kemajuan.tahunBerjalan)} / {formatTahun(kemajuan.tahunAktif, 0)} tahun
                                            </p>
                                        </div>
                                        <Separator />
                                    </>
                                )}
                                <div className="flex items-center gap-2 text-xs">
                                    <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
                                    <span className="text-muted-foreground">
                                        Kadaluarsa: <strong className="text-foreground">{arsip.tanggalKadaluarsa ? formatDate(arsip.tanggalKadaluarsa) : (keteranganRetensi || '-')}</strong>
                                    </span>
                                </div>
                                {arsip.hasilAkhir && (
                                    <div className="flex items-center gap-2 text-xs">
                                        <Info className="h-3.5 w-3.5 text-muted-foreground" />
                                        <span className="text-muted-foreground">
                                            Hasil akhir: <Badge variant={arsip.hasilAkhir === 'Permanen' ? 'default' : 'destructive'} className="text-xs h-5 ml-1">
                                                {arsip.hasilAkhir}
                                            </Badge>
                                        </span>
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    )}

                    <Card className="shadow-sm">
                        <CardHeader className="pb-3">
                            <CardTitle className="text-sm font-semibold">Riwayat</CardTitle>
                        </CardHeader>
                        <CardContent className="pt-0">
                            <div className="space-y-0">
                                {timelineEvents.map((event, idx) => (
                                    <TimelineEvent
                                        key={idx}
                                        icon={event.icon}
                                        label={event.label}
                                        date={event.date}
                                        color={event.color}
                                        isLast={idx === timelineEvents.length - 1}
                                    />
                                ))}
                            </div>
                        </CardContent>
                    </Card>

                    <KartuTunjukSilang tipe="arsip" id={arsip.id} />

                    <Card className="shadow-sm">
                        <CardContent className="py-4">
                            <div className="space-y-2 text-xs text-muted-foreground">
                                <div className="flex items-start justify-between gap-2">
                                    <span className="shrink-0">ID</span>
                                    <code className="bg-muted px-1.5 py-0.5 rounded text-xs min-w-0 break-all text-right">{arsip.id}</code>
                                </div>
                                <Separator />
                                <div className="flex justify-between">
                                    <span>Dibuat</span>
                                    <span>{formatDate(arsip.createdAt)}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span>Diperbarui</span>
                                    <span>{formatDate(arsip.updatedAt)}</span>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </div>

            {isEditor && (
                <EditArsipDialog
                    open={editOpen}
                    onOpenChange={setEditOpen}
                    arsip={arsip}
                    onSaved={handleMetadataSaved}
                    onMuatUlang={muatUlangArsip}
                />
            )}

            <ArsipReconcileRulesDialog
                key={reconcileSession}
                open={reconcileOpen}
                onOpenChange={setReconcileOpen}
                arsipId={id}
                kodeKlasifikasi={arsip.kodeKlasifikasi}
                jraKode={arsip.jraKode}
                onReconciled={handleReconciled}
            />
        </div>
    )
}

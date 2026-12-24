import { tautanDokumenAman } from '@/lib/surat-form-payload'
import { useState, useEffect, useCallback, useRef } from 'react'
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom'
import { useKembali } from '@/hooks/use-kembali'
import {
    Calendar, Building, FileText,
    ExternalLink, MailOpen, Clock,
    Loader2, Link2, Sparkles,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { useToast } from '@/hooks/use-toast'
import { ArchiveDialog } from '@/components/ArchiveDialog'
import { SuratRetentionSummary } from '@/components/SuratRetentionSummary'
import suratKeluarService from '@/services/surat-keluar.service'
import { sifatSuratKeluarLabel } from '@/lib/sifat-surat-keluar'
import approvalService from '@/services/approval.service'
import { mintaSegarkanPersetujuanMenunggu } from '@/lib/persetujuan-menunggu'
import { FilePreviewSection } from '@/components/surat-masuk/FilePreviewSection'
import { format, formatDistanceToNow } from 'date-fns'
import { id as localeId } from 'date-fns/locale'
import { useAuth } from '@/context/AuthContext'
import { SuratTidakTermuat } from './SuratTidakTermuat'
import { PerluPersetujuanAkses } from '@/components/PerluPersetujuanAkses'
import { rekamanPerluPersetujuan } from '@/lib/akses-rekaman'
import { useAppConfig } from '@/context/app-config-context'
import { AlurSuratPanel } from '@/components/surat/AlurSuratPanel'
import { KartuTahapSurat } from '@/components/surat/TahapAlurSurat'
import { TautkanDialog } from '@/components/surat/AlurSuratActions'
import { TombolSalin } from '@/components/surat/TombolSalin'
import { KartuTunjukSilang } from '@/components/tunjuk-silang/KartuTunjukSilang'
import { useNamaUnitKerja } from '@/hooks/use-nama-unit-kerja'
import {
    SuratKeluarApprovalDialog,
    SuratKeluarHeroHeader,
    SuratKeluarSidebar,
} from '@/components/surat-keluar/SuratKeluarDetailSections'

export default function SuratKeluarDetail() {
    const { id } = useParams()
    const navigate = useNavigate()
    const location = useLocation()
    const kembali = useKembali('/surat/keluar')
    const { toast } = useToast()
    const { canWrite, user } = useAuth()
    const currentUserId = user?.id
    const { capabilities } = useAppConfig()
    const bukaAjukanRef = useRef(Boolean(location.state?.bukaAjukanPersetujuan))
    const aksiOtomatisRef = useRef({ canWrite, currentUserId, pathname: location.pathname, navigate })
    useEffect(() => {
        aksiOtomatisRef.current = { canWrite, currentUserId, pathname: location.pathname, navigate }
    }, [canWrite, currentUserId, location.pathname, navigate])

    const [surat, setSurat] = useState(null)
    const aksesMelalui = surat?.aksesMelalui ?? 'owner'
    const isAdmin = Boolean(surat && aksesMelalui === 'owner' && canWrite(surat.unitKerjaId))
    // Unit pemilik ditampilkan dengan namanya, bukan kodenya.
    const namaUnit = useNamaUnitKerja(surat?.unitKerjaId || '')
    const [loading, setLoading] = useState(true)
    const [perluAkses, setPerluAkses] = useState(null)
    // Galat muat pertama (bukan "perlu persetujuan"); null selama surat termuat.
    const [galatMuat, setGalatMuat] = useState(null)
    const [archiveDialogOpen, setArchiveDialogOpen] = useState(false)
    const [tautkanOpen, setTautkanOpen] = useState(false)
    const [approvalState, setApprovalState] = useState({ suratId: null, history: [], approvers: [] })
    const approvalHistory = isAdmin && surat?.id && approvalState.suratId === surat.id ? approvalState.history : []
    const approvers = isAdmin && surat?.id && approvalState.suratId === surat.id ? approvalState.approvers : []
    const [approvalAction, setApprovalAction] = useState(null)
    const [approvalNotes, setApprovalNotes] = useState('')
    const [selectedApproverId, setSelectedApproverId] = useState('')
    const [approvalBusy, setApprovalBusy] = useState(false)
    // Sinyal reload AlurSuratPanel yang dikendalikan halaman ini (N1): dinaikkan
    // hanya setelah Arsip/persetujuan SUKSES, tidak pernah dari refresh yang
    // dipicu onChanged panel sendiri -- lihat komentar muatUlangKe di
    // AlurSuratPanel.jsx.
    const [alurVersi, setAlurVersi] = useState(0)
    // Data alur surat yang dimuat panel Alur Surat; dipakai kartu tahap di atas halaman.
    const [alur, setAlur] = useState(null)
    // Sekali surat termuat untuk id ini, refresh berikutnya (mis. dari
    // onChanged AlurSuratPanel, atau setelah Arsip/persetujuan) bersifat diam:
    // tidak menyalakan `loading`, sehingga gerbang `if (loading) return
    // <spinner>` di bawah tidak membongkar seluruh halaman (dan AlurSuratPanel
    // di dalamnya) pada setiap refresh (F1).
    const termuatRef = useRef(false)
    useEffect(() => { termuatRef.current = false }, [id])

    const fetchSurat = useCallback(async () => {
        const diam = termuatRef.current
        if (!diam) setLoading(true)
        try {
            const data = await suratKeluarService.getById(id)
            setSurat(data)
            setPerluAkses(null)
            setGalatMuat(null)
            termuatRef.current = true
            if (bukaAjukanRef.current) {
                bukaAjukanRef.current = false
                const { canWrite: bolehTulis, currentUserId: uid, pathname, navigate: pindah } = aksiOtomatisRef.current
                const status = data?.approvalStatus || 'draft'
                const bolehEdit = Array.isArray(data?.aksiDiizinkan) ? data.aksiDiizinkan.includes('edit') : ((data?.aksesMelalui ?? 'owner') === 'owner' && bolehTulis(data?.unitKerjaId))
                const bolehAjukan = bolehEdit
                    && !data?.isArchived
                    && ['draft', 'rejected'].includes(status)
                    && (data?.createdBy === uid || Boolean(data?.pengajuanAtasNama?.namaPembuat))
                if (bolehAjukan) {
                    setApprovalAction('submit')
                    setApprovalNotes('')
                    setSelectedApproverId('')
                }
                pindah(pathname, { replace: true, state: {} })
            }
        } catch (error) {
            const perlu = rekamanPerluPersetujuan(error, 'surat_keluar', id)
            if (perlu) {
                setSurat(null)
                setPerluAkses(perlu)
                setGalatMuat(null)
                termuatRef.current = false
                return
            }
            // Galat lain: jangan sisakan keadaan persetujuan milik surat sebelumnya.
            setPerluAkses(null)
            console.error('Error fetching surat:', error)
            if (diam) {
                // Penyegaran setelah surat tampil: isi yang sudah termuat dipertahankan.
                toast({
                    title: 'Gagal',
                    description: 'Gagal memuat data surat',
                    variant: 'destructive',
                })
                return
            }
            // Muat pertama gagal: halaman menjelaskan sendiri (tidak ditemukan
            // atau belum dapat dimuat) dan surat sebelumnya tidak ikut tampil.
            setSurat(null)
            setGalatMuat(error)
        } finally {
            if (!diam) setLoading(false)
        }
    }, [id, toast])

    useEffect(() => {
        async function loadSurat() {
            await fetchSurat()
        }
        void loadSurat()
    }, [fetchSurat])

    const suratId = surat?.id
    const suratApprovalStatus = surat?.approvalStatus
    const suratCreatedBy = surat?.createdBy
    const hasPengajuanAtasNama = Boolean(surat?.pengajuanAtasNama)
    const userId = user?.id

    useEffect(() => {
        if (!isAdmin || !suratId) return undefined
        let cancelled = false

        const loadApproval = async () => {
            const historyPromise = approvalService.getHistory(suratId)
            const approverPromise = (
                ['draft', 'rejected'].includes(suratApprovalStatus)
                && (suratCreatedBy === userId || hasPengajuanAtasNama)
            )
                ? approvalService.getEligibleApprovers(suratId)
                : Promise.resolve([])
            const [historyResult, approverResult] = await Promise.allSettled([
                historyPromise,
                approverPromise,
            ])
            if (cancelled) return
            setApprovalState({
                suratId,
                history: historyResult.status === 'fulfilled' ? historyResult.value : [],
                approvers: approverResult.status === 'fulfilled' ? approverResult.value : [],
            })
        }

        void loadApproval()
        return () => { cancelled = true }
    }, [alurVersi, hasPengajuanAtasNama, isAdmin, suratApprovalStatus, suratCreatedBy, suratId, userId])

    const formatDate = (dateString) => {
        if (!dateString) return '-'
        try {
            return format(new Date(dateString), 'dd MMMM yyyy', { locale: localeId })
        } catch {
            return dateString
        }
    }

    const formatRelativeTime = (dateString) => {
        if (!dateString) return ''
        try {
            return formatDistanceToNow(new Date(dateString), { addSuffix: true, locale: localeId })
        } catch {
            return ''
        }
    }

    const handleArchive = async (metadata) => {
        try {
            await suratKeluarService.archive(surat.id, metadata)
            toast({
                title: 'Berhasil Diarsipkan',
                description: `Surat ${surat.nomorSurat} telah diarsipkan`,
            })
            void fetchSurat()
            setAlurVersi((v) => v + 1)
        } catch (error) {
            toast({
                title: 'Gagal',
                description: error.message || 'Gagal mengarsipkan surat',
                variant: 'destructive',
            })
            throw error
        }
    }

    const handleTautkanBerhasil = () => {
        toast({ title: 'Berhasil', description: 'Surat ditautkan ke rangkaian' })
        void fetchSurat()
        setAlurVersi((v) => v + 1)
    }

    const openApprovalDialog = (action) => {
        setApprovalAction(action)
        setApprovalNotes('')
        setSelectedApproverId('')
    }

    const handleApprovalAction = async () => {
        if (!approvalAction || !surat) return
        if (approvalAction === 'submit' && !selectedApproverId) {
            toast({
                title: 'Penyetuju wajib dipilih',
                description: 'Pilih administrator aktif yang akan menelaah surat.',
                variant: 'destructive',
            })
            return
        }
        if (approvalAction === 'reject' && !approvalNotes.trim()) {
            toast({
                title: 'Alasan wajib diisi',
                description: 'Tuliskan alasan penolakan agar pembuat dapat memperbaiki surat.',
                variant: 'destructive',
            })
            return
        }

        setApprovalBusy(true)
        try {
            if (approvalAction === 'submit') {
                await approvalService.submit(surat.id, selectedApproverId, approvalNotes)
            } else if (approvalAction === 'approve') {
                await approvalService.approve(surat.id, approvalNotes)
            } else {
                await approvalService.reject(surat.id, approvalNotes)
            }
            toast({
                title: 'Alur persetujuan diperbarui',
                description: approvalAction === 'submit'
                    ? 'Surat telah dikirim ke penyetuju.'
                    : approvalAction === 'approve'
                        ? 'Surat telah memperoleh persetujuan final.'
                        : 'Surat dikembalikan kepada pembuat untuk diperbaiki.',
            })
            setApprovalAction(null)
            mintaSegarkanPersetujuanMenunggu()
            await fetchSurat()
            setAlurVersi((v) => v + 1)
        } catch (error) {
            toast({
                title: 'Gagal memperbarui persetujuan',
                description: error.message,
                variant: 'destructive',
            })
        } finally {
            setApprovalBusy(false)
        }
    }

    if (loading) {
        return (
            <div className="flex items-center justify-center min-h-[400px]">
                <div className="flex flex-col items-center gap-4">
                    <div className="relative">
                        <div className="absolute inset-0 bg-gradient-to-r from-blue-500 to-indigo-500 rounded-full blur-xl opacity-30 animate-pulse" />
                        <Loader2 className="h-12 w-12 animate-spin text-blue-600 relative" />
                    </div>
                    <p className="text-muted-foreground font-medium">Memuat data surat...</p>
                </div>
            </div>
        )
    }

    if (perluAkses) {
        return <PerluPersetujuanAkses rekaman={perluAkses} daftarPath="/surat/keluar" daftarLabel="Kembali ke Daftar Surat" />
    }

    if (!surat) {
        return <SuratTidakTermuat galat={galatMuat} daftarPath="/surat/keluar" onCobaLagi={fetchSurat} />
    }

    const approvalStatus = surat.approvalStatus || 'draft'
    const approvalStatusLabel = {
        draft: 'Draft',
        pending: 'Menunggu Persetujuan',
        approved: 'Disetujui',
        rejected: 'Ditolak / Perlu Perbaikan',
    }[approvalStatus] || approvalStatus
    // aksiDiizinkan dari server (Task 16) adalah gerbang otoritatif; bila belum
    // ada (respons lama), jatuh ke isAdmin lama sebagai fallback.
    const aksi = surat?.aksiDiizinkan
    const bolehEdit = Array.isArray(aksi) ? aksi.includes('edit') : isAdmin
    const bolehArsip = Array.isArray(aksi) ? aksi.includes('arsipkan') : isAdmin
    const canEdit = bolehEdit && !surat.isArchived && ['draft', 'rejected'].includes(approvalStatus)
    const canArchive = bolehArsip && !surat.isArchived && approvalStatus === 'approved'
    // Pembuat sudah tidak bertugas: server menandai siapa yang boleh mengajukan
    // atas namanya (pengajuanAtasNama) dan memeriksa ulang saat pengajuan.
    const namaPembuatDigantikan = isAdmin && !surat.isArchived && ['draft', 'rejected'].includes(approvalStatus)
        ? surat.pengajuanAtasNama?.namaPembuat || null
        : null
    const canSubmitApproval = (canEdit && surat.createdBy === user?.id) || Boolean(namaPembuatDigantikan)
    const isCurrentApprover = isAdmin
        && approvalStatus === 'pending'
        && surat.currentApproverId === user?.id
    // Data alur milik surat lain (sisa navigasi sebelumnya) tidak dipakai.
    const alurSurat = alur && surat.rangkaian && alur.rangkaian?.id === surat.rangkaian.id ? alur : null

    return (
        <div className="space-y-6">
            <SuratKeluarHeroHeader
                surat={surat}
                approvalStatusLabel={approvalStatusLabel}
                isAdmin={isAdmin}
                canEdit={canEdit}
                canArchive={canArchive}
                onBack={kembali}
                onEdit={() => navigate(`/surat/keluar/edit/${surat.id}`)}
                onTautkan={() => setTautkanOpen(true)}
                onArchive={() => setArchiveDialogOpen(true)}
            />

            <KartuTahapSurat
                jenis="surat_keluar"
                surat={surat}
                alur={alurSurat}
                namaUnit={namaUnit}
                bolehAjukan={canSubmitApproval && approvers.length > 0}
                penyetujuSaatIni={isCurrentApprover}
                aksi={{
                    ajukan: () => openApprovalDialog('submit'),
                    setujui: () => openApprovalDialog('approve'),
                    arsipkan_surat: () => setArchiveDialogOpen(true),
                }}
                onAlurBerubah={() => {
                    fetchSurat()
                    setAlurVersi((v) => v + 1)
                }}
            />

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Main Content */}
                <div className="lg:col-span-2 min-w-0 space-y-6">
                    {/* Surat Info Card */}
                    <Card className="shadow-sm hover:shadow-md transition-shadow duration-200">
                        <CardHeader className="pb-4">
                            <CardTitle className="flex items-center gap-2">
                                <FileText className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                                Informasi Surat
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-6">
                            {/* Perihal Highlight Section */}
                            <div className="bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-950/30 dark:to-indigo-950/30 p-4 rounded-xl border border-blue-100 dark:border-blue-900/50">
                                <p className="text-xs uppercase tracking-wider font-semibold text-blue-700 dark:text-blue-400 flex items-center gap-1">
                                    <Sparkles className="h-3 w-3" />
                                    Perihal
                                </p>
                                <p className="text-lg font-semibold text-foreground mt-1 leading-relaxed whitespace-pre-line">
                                    {surat.perihal}
                                </p>
                            </div>

                            {/* Details Grid */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="space-y-1 p-3 bg-muted/30 rounded-lg min-w-0">
                                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Nomor Surat</p>
                                    <div className="flex items-center gap-1">
                                        <p className="min-w-0 flex-1 font-mono text-sm bg-background px-3 py-2 rounded-md border break-all">{surat.nomorSurat}</p>
                                        <TombolSalin nilai={surat.nomorSurat} label="nomor surat" />
                                    </div>
                                </div>
                                <div className="space-y-1 p-3 bg-muted/30 rounded-lg">
                                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Tanggal Surat</p>
                                    <p className="flex items-center gap-2 text-sm">
                                        <Calendar className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                                        {formatDate(surat.tanggalSurat)}
                                    </p>
                                </div>
                                <div className="space-y-1 p-3 bg-muted/30 rounded-lg">
                                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Tahun Register</p>
                                    <p className="flex items-center gap-2 text-sm">
                                        <Clock className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                                        {surat.tahun || '-'}
                                    </p>
                                </div>
                                <div className="space-y-1 p-3 bg-muted/30 rounded-lg">
                                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Unit Kerja</p>
                                    <p className="text-sm font-medium">{namaUnit || '-'}</p>
                                </div>
                            </div>

                            <Separator />

                            {/* Recipient/Signer */}
                            <div className="grid grid-cols-1 gap-4">
                                <div className="space-y-2 p-4 border rounded-xl bg-gradient-to-br from-violet-50/50 to-purple-50/50 dark:from-violet-950/20 dark:to-purple-950/20">
                                    <p className="text-xs font-semibold text-violet-700 dark:text-violet-400 uppercase tracking-wide flex items-center gap-1">
                                        <Building className="h-3 w-3" />
                                        Kepada
                                    </p>
                                    <p className="font-medium">{surat.kepada}</p>
                                </div>
                            </div>

                            {/* Type & Classification */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                                <div className="space-y-1">
                                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Jenis Surat</p>
                                    <p className="text-sm font-medium">{surat.naskahDinas || '-'}</p>
                                </div>
                                <div className="space-y-1">
                                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Sifat Surat</p>
                                    <p className={`text-sm font-medium ${surat.sifatSurat ? '' : 'text-muted-foreground'}`}>
                                        {sifatSuratKeluarLabel(surat.sifatSurat) || 'Belum tercatat'}
                                    </p>
                                </div>
                                <div className="space-y-1">
                                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Klasifikasi Fasilitatif</p>
                                    <p className="text-sm font-medium">
                                        {surat.klasifikasiFasilitatifKode || surat.klasifikasiFasilitatif || '-'}
                                    </p>
                                    {surat.klasifikasiFasilitatifKode && surat.klasifikasiFasilitatif && <p className="text-sm text-muted-foreground">{surat.klasifikasiFasilitatif}</p>}
                                </div>
                                <div className="space-y-1">
                                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Klasifikasi Substantif</p>
                                    <p className="text-sm font-medium">
                                        {surat.klasifikasiSubstantifKode || surat.klasifikasiSubstantif || '-'}
                                    </p>
                                    {surat.klasifikasiSubstantifKode && surat.klasifikasiSubstantif && <p className="text-sm text-muted-foreground">{surat.klasifikasiSubstantif}</p>}
                                </div>
                                <div className="space-y-1">
                                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Klasifikasi Keamanan</p>
                                    <Badge variant="outline" className="capitalize">
                                        {(surat.klasifikasiKeamanan || 'terbatas').replaceAll('_', ' ')}
                                    </Badge>
                                </div>
                            </div>

                            <SuratRetentionSummary surat={surat} />

                            {/* Alur Surat (fallback: tautan balasan lama untuk surat tunggal) */}
                            <AlurSuratPanel
                                jenis="surat_keluar"
                                suratId={surat.id}
                                aksesMelalui={aksesMelalui}
                                onChanged={fetchSurat}
                                muatUlangKe={alurVersi}
                                onTermuat={setAlur}
                                fallback={aksesMelalui === 'owner' && surat.balasanUntuk ? (
                                    <>
                                        <Separator />
                                        <div className="space-y-2">
                                            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Balasan dari Surat Masuk</p>
                                            <Button variant="outline" size="sm" asChild className="group">
                                                <Link to={`/surat/masuk/${surat.balasanUntuk}`}>
                                                    <MailOpen className="mr-2 h-4 w-4 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors" />
                                                    Lihat Surat Masuk
                                                </Link>
                                            </Button>
                                        </div>
                                    </>
                                ) : null}
                            />

                            {/* Link Dokumen */}
                            {capabilities.files && surat.linkDokumen && (
                                <>
                                    <Separator />
                                    <div className="space-y-2">
                                        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Link Dokumen</p>
                                        <a
                                            href={tautanDokumenAman(surat.linkDokumen) || undefined}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="flex items-center gap-3 p-3 bg-blue-50 dark:bg-blue-950/30 rounded-lg border border-blue-100 dark:border-blue-900/50 hover:bg-blue-100 dark:hover:bg-blue-950/50 transition-colors group"
                                        >
                                            <div className="bg-blue-500 p-2 rounded-lg">
                                                <Link2 className="h-4 w-4 text-white" />
                                            </div>
                                            <span className="text-blue-700 dark:text-blue-300 group-hover:underline truncate flex-1">
                                                {surat.linkDokumen}
                                            </span>
                                            <ExternalLink className="h-4 w-4 text-blue-500 shrink-0" />
                                        </a>
                                    </div>
                                </>
                            )}

                        </CardContent>
                    </Card>

                    <FilePreviewSection surat={surat} entityType="surat_keluar" />
                    <KartuTunjukSilang tipe="surat_keluar" id={surat.id} />
                </div>

                <SuratKeluarSidebar
                    surat={surat}
                    aksesMelalui={aksesMelalui}
                    namaUnit={namaUnit}
                    approvalStatus={approvalStatus}
                    approvalStatusLabel={approvalStatusLabel}
                    isAdmin={isAdmin}
                    canEdit={canEdit}
                    canArchive={canArchive}
                    canSubmitApproval={canSubmitApproval}
                    namaPembuatDigantikan={namaPembuatDigantikan}
                    approvers={approvers}
                    isCurrentApprover={isCurrentApprover}
                    approvalHistory={approvalHistory}
                    formatDate={formatDate}
                    formatRelativeTime={formatRelativeTime}
                    onOpenApproval={openApprovalDialog}
                    onEdit={() => navigate(`/surat/keluar/edit/${surat.id}`)}
                    onArchive={() => setArchiveDialogOpen(true)}
                />
            </div>

            <ArchiveDialog
                open={archiveDialogOpen}
                onOpenChange={setArchiveDialogOpen}
                suratType="keluar"
                suratData={surat}
                onArchive={handleArchive}
            />

            <TautkanDialog
                open={tautkanOpen}
                onOpenChange={setTautkanOpen}
                jenis="surat_keluar"
                surat={surat}
                onBerhasil={handleTautkanBerhasil}
            />

            <SuratKeluarApprovalDialog
                approvalAction={approvalAction}
                approvalBusy={approvalBusy}
                onClose={() => setApprovalAction(null)}
                approvers={approvers}
                selectedApproverId={selectedApproverId}
                setSelectedApproverId={setSelectedApproverId}
                approvalNotes={approvalNotes}
                setApprovalNotes={setApprovalNotes}
                onConfirm={handleApprovalAction}
            />
        </div>
    )
}

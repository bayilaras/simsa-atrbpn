import { Link } from 'react-router-dom'
import {
    Archive, ArrowRight, ArrowRightCircle, BookOpen, BookX, Building2,
    ClipboardCheck, Clock, Eye, File, FileKey2, FileText, Film, HardDrive,
    Image, Play, Send, Shield, ShieldAlert, Stamp, UserCheck, Music,
} from 'lucide-react'
import { TAUTAN_AKUN_MENUNGGU, TAUTAN_PERMOHONAN_AKSES } from '@/lib/menunggu-keputusan'
import { TAUTAN_PERSETUJUAN_MENUNGGU } from '@/lib/persetujuan-menunggu'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'

const MEDIA_ICONS = {
    kertas: FileText,
    foto: Image,
    video: Film,
    audio: Music,
    elektronik: HardDrive,
}

const MEDIA_COLORS = {
    kertas: 'text-amber-600 dark:text-amber-400 bg-amber-100/50 dark:bg-amber-500/15',
    foto: 'text-pink-600 dark:text-pink-400 bg-pink-100/50 dark:bg-pink-500/15',
    video: 'text-purple-600 dark:text-purple-400 bg-purple-100/50 dark:bg-purple-500/15',
    audio: 'text-teal-600 dark:text-teal-400 bg-teal-100/50 dark:bg-teal-500/15',
    elektronik: 'text-blue-600 dark:text-blue-400 bg-blue-100/50 dark:bg-blue-500/15',
}

const MEDIA_BAR_COLORS = {
    kertas: 'bg-amber-500',
    foto: 'bg-pink-500',
    video: 'bg-purple-500',
    audio: 'bg-teal-500',
    elektronik: 'bg-blue-500',
}

const PENYUSUTAN_STAGE_CONFIG = {
    draft: { label: 'Draft', icon: FileText, color: 'text-muted-foreground', bg: 'bg-muted', border: 'border-border' },
    proposed: { label: 'Diusulkan', icon: ArrowRightCircle, color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-100 dark:bg-blue-500/15', border: 'border-blue-200 dark:border-blue-500/30' },
    reviewed: { label: 'Ditinjau', icon: Eye, color: 'text-amber-800 dark:text-amber-300', bg: 'bg-amber-100 dark:bg-amber-500/15', border: 'border-amber-200 dark:border-amber-500/30' },
    approved: { label: 'Disetujui', icon: Stamp, color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-100 dark:bg-emerald-500/15', border: 'border-emerald-200 dark:border-emerald-500/30' },
    executed: { label: 'Dilaksanakan', icon: Play, color: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-100 dark:bg-violet-500/15', border: 'border-violet-200 dark:border-violet-500/30' },
}

const TERJAGA_STAGES = [
    ['belum_dilaporkan', 'Belum ada laporan'],
    ['dicatat', 'Dicatat; pelaporan perlu ditinjau'],
    ['dikirim', 'Bukti pengiriman dicatat'],
    ['diterima', 'Bukti penerimaan dicatat'],
    ['bukti_diverifikasi', 'Bukti diverifikasi internal'],
    ['perlu_ditinjau', 'Status lain perlu ditinjau'],
]

export function DashboardPrioritySection({
    hasOverdueCount,
    overdueCount,
    isSuperAdmin,
    actionUnit,
    overdueParams,
    persetujuanMenungguTotal,
    permohonanAksesCount,
    akunBaruCount,
}) {
    return (
        <section aria-labelledby="dashboard-priority-title" className="rounded-lg border bg-card p-4 sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1">
                    <h2 id="dashboard-priority-title" className="text-base font-semibold">Perlu ditindaklanjuti</h2>
                    <p className="text-sm flex items-start gap-2">
                        <Clock aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                        {hasOverdueCount ? overdueCount > 0
                            ? `${overdueCount.toLocaleString('id-ID')} peminjaman terlambat`
                            : 'Tidak ada peminjaman terlambat'
                            : 'Data peminjaman belum tersedia'}
                    </p>
                    <p className="text-xs text-muted-foreground">{isSuperAdmin && !actionUnit
                        ? 'Semua unit kerja · pilih satu unit untuk meninjau daftar.'
                        : 'Sesuai cakupan unit kerja yang sedang ditampilkan.'}</p>
                </div>
                <Button asChild variant="outline" className="w-full sm:w-auto whitespace-normal text-left h-auto min-h-9 py-2">
                    <Link to={`/archive-lending?${overdueParams}`}>
                        {isSuperAdmin && !actionUnit ? 'Pilih unit dan tinjau keterlambatan' : 'Tinjau peminjaman terlambat'}
                        <ArrowRight aria-hidden="true" className="ml-2 h-4 w-4 shrink-0" />
                    </Link>
                </Button>
            </div>
            {persetujuanMenungguTotal > 0 && (
                <div className="mt-3 flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                        <p className="text-sm flex items-start gap-2">
                            <Send aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                            {`${persetujuanMenungguTotal.toLocaleString('id-ID')} surat keluar menunggu keputusan Anda`}
                        </p>
                        <p className="text-xs text-muted-foreground">Surat ini diajukan kepada Anda sebagai penyetuju.</p>
                    </div>
                    <Button asChild variant="outline" className="w-full sm:w-auto whitespace-normal text-left h-auto min-h-9 py-2">
                        <Link to={TAUTAN_PERSETUJUAN_MENUNGGU}>
                            Tinjau surat yang menunggu
                            <ArrowRight aria-hidden="true" className="ml-2 h-4 w-4 shrink-0" />
                        </Link>
                    </Button>
                </div>
            )}
            {permohonanAksesCount > 0 && (
                <div className="mt-3 flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                        <p className="text-sm flex items-start gap-2">
                            <FileKey2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                            {`${permohonanAksesCount.toLocaleString('id-ID')} permohonan akses menunggu keputusan Anda`}
                        </p>
                        <p className="text-xs text-muted-foreground">Termasuk permohonan dari disposisi surat Terbatas, Rahasia, atau Sangat Rahasia. Pemohon menunggu sampai Anda memutuskan.</p>
                    </div>
                    <Button asChild variant="outline" className="w-full sm:w-auto whitespace-normal text-left h-auto min-h-9 py-2">
                        <Link to={TAUTAN_PERMOHONAN_AKSES}>
                            Tinjau permohonan akses
                            <ArrowRight aria-hidden="true" className="ml-2 h-4 w-4 shrink-0" />
                        </Link>
                    </Button>
                </div>
            )}
            {akunBaruCount > 0 && (
                <div className="mt-3 flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                        <p className="text-sm flex items-start gap-2">
                            <UserCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                            {`${akunBaruCount.toLocaleString('id-ID')} akun baru menunggu persetujuan Anda`}
                        </p>
                        <p className="text-xs text-muted-foreground">Akun ini belum dapat memakai SIMSA sampai diberi peran dan unit kerja.</p>
                    </div>
                    <Button asChild variant="outline" className="w-full sm:w-auto whitespace-normal text-left h-auto min-h-9 py-2">
                        <Link to={TAUTAN_AKUN_MENUNGGU}>
                            Tinjau akun yang menunggu
                            <ArrowRight aria-hidden="true" className="ml-2 h-4 w-4 shrink-0" />
                        </Link>
                    </Button>
                </div>
            )}
        </section>
    )
}

export function DashboardSecondaryWidgets({
    widgetData,
    kelompokSiklus,
    warnaGrafik,
    reducedMotion,
    advancedWorkflowsEnabled,
    isAdmin,
    onNavigate,
    GrafikComponent,
}) {
    const Grafik = GrafikComponent
    const mediaBreakdown = Array.isArray(widgetData?.mediaBreakdown) ? widgetData.mediaBreakdown : []
    const lendingOverview = widgetData?.lendingOverview || { borrowed: 0, overdue: 0 }
    const penyusutanOverview = Array.isArray(widgetData?.penyusutanOverview) ? widgetData.penyusutanOverview : []
    const storageCapacity = Array.isArray(widgetData?.storageCapacity) ? widgetData.storageCapacity : []
    const totalMedia = mediaBreakdown.reduce((sum, m) => sum + (m.count || 0), 0)

    return (
        <>
            <div className="grid gap-6 lg:grid-cols-3">
                <Card className="min-w-0 shadow-sm border-border/60">
                    <CardHeader className="pb-2">
                        <div className="flex items-center gap-2">
                            <div className="p-2 bg-violet-100/50 dark:bg-violet-500/15 rounded-xl">
                                <Archive className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                            </div>
                            <div>
                                <CardTitle className="text-base">Status Siklus Arsip</CardTitle>
                                <CardDescription className="text-xs">Distribusi status arsip saat ini</CardDescription>
                            </div>
                        </div>
                    </CardHeader>
                    <CardContent>
                        <div className="h-[200px] flex items-center justify-center">
                            <Grafik
                                jenis="donat"
                                role="img"
                                aria-label="Grafik status siklus arsip"
                                data={{
                                    labels: kelompokSiklus.map(item => item.label),
                                    datasets: [{
                                        data: kelompokSiklus.map(item => item.value),
                                        backgroundColor: kelompokSiklus.map(item => item.warna),
                                        borderWidth: 0,
                                        hoverOffset: 4,
                                    }],
                                }}
                                options={{
                                    responsive: true,
                                    maintainAspectRatio: false,
                                    cutout: '65%',
                                    animation: reducedMotion ? false : undefined,
                                    plugins: {
                                        legend: { display: false },
                                        tooltip: {
                                            backgroundColor: warnaGrafik.latarTooltip,
                                            titleColor: warnaGrafik.teksTooltip,
                                            bodyColor: warnaGrafik.teksTooltip,
                                            borderColor: warnaGrafik.tepiTooltip,
                                            borderWidth: 1,
                                            padding: 10,
                                            cornerRadius: 8,
                                        },
                                    },
                                }}
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-2 mt-4">
                            {kelompokSiklus.map(item => (
                                <div key={item.label} className="flex items-center gap-2 text-xs">
                                    <span className={`h-2.5 w-2.5 rounded-full ${item.color}`} />
                                    <span className="text-muted-foreground">{item.label}</span>
                                    <span className="font-semibold ml-auto">{item.value}</span>
                                </div>
                            ))}
                        </div>
                    </CardContent>
                </Card>

                <Card className="min-w-0 shadow-sm border-border/60">
                    <CardHeader className="pb-2">
                        <div className="flex items-center gap-2">
                            <div className="p-2 bg-cyan-100/50 dark:bg-cyan-500/15 rounded-xl">
                                <HardDrive className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
                            </div>
                            <div>
                                <CardTitle className="text-base">Jenis Media Arsip</CardTitle>
                                <CardDescription className="text-xs">Distribusi berdasarkan media penyimpanan</CardDescription>
                            </div>
                        </div>
                    </CardHeader>
                    <CardContent>
                        {mediaBreakdown.length > 0 ? (
                            <div className="space-y-3 mt-2">
                                {mediaBreakdown.map((media) => {
                                    const key = media.type?.toLowerCase()
                                    const percent = totalMedia > 0 ? Math.round((media.count / totalMedia) * 100) : 0
                                    const IconComp = MEDIA_ICONS[key] || File
                                    const colorClass = MEDIA_COLORS[key] || 'text-muted-foreground bg-muted/50'
                                    const barColor = MEDIA_BAR_COLORS[key] || 'bg-gray-500'
                                    return (
                                        <div key={media.type} className="space-y-1.5">
                                            <div className="flex flex-wrap items-center justify-between gap-3">
                                                <div className="flex items-center gap-2">
                                                    <div className={`p-1.5 rounded-lg ${colorClass}`}>
                                                        <IconComp className="h-3.5 w-3.5" />
                                                    </div>
                                                    <span className="text-sm font-medium capitalize">{media.type || 'Lainnya'}</span>
                                                </div>
                                                <span className="text-xs text-muted-foreground">{media.count} ({percent}%)</span>
                                            </div>
                                            <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                                                <div className={`h-full ${barColor} rounded-full transition-all duration-500`} style={{ width: `${percent}%` }} />
                                            </div>
                                        </div>
                                    )
                                })}
                            </div>
                        ) : (
                            <div className="flex flex-col items-center justify-center h-32 text-center">
                                <File className="h-8 w-8 text-muted-foreground/30 mb-2" />
                                <p className="text-xs text-muted-foreground">Belum ada data media</p>
                            </div>
                        )}
                    </CardContent>
                </Card>

                <Card className="min-w-0 shadow-sm border-border/60">
                    <CardHeader className="pb-2">
                        <div className="flex items-center gap-2">
                            <div className="p-2 bg-orange-100/50 dark:bg-orange-500/15 rounded-xl">
                                <BookOpen className="h-4 w-4 text-orange-600 dark:text-orange-400" />
                            </div>
                            <div>
                                <CardTitle className="text-base">Peminjaman Arsip</CardTitle>
                                <CardDescription className="text-xs">Status peminjaman arsip fisik</CardDescription>
                            </div>
                        </div>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="flex items-center gap-4 p-4 rounded-xl bg-orange-50/50 dark:bg-orange-500/10 border border-orange-100 dark:border-orange-500/30">
                            <div className="p-3 bg-orange-100 dark:bg-orange-500/15 rounded-full">
                                <BookOpen className="h-6 w-6 text-orange-600 dark:text-orange-400" />
                            </div>
                            <div>
                                <p className="text-2xl font-bold text-orange-700 dark:text-orange-300">{lendingOverview.borrowed ?? 0}</p>
                                <p className="text-xs text-orange-800 dark:text-orange-200">Sedang Dipinjam</p>
                            </div>
                        </div>
                        <div className={`flex items-center gap-4 p-4 rounded-xl border ${(lendingOverview.overdue ?? 0) > 0 ? 'bg-red-50/50 dark:bg-red-500/10 border-red-100 dark:border-red-500/30' : 'bg-green-50/50 dark:bg-green-500/10 border-green-100 dark:border-green-500/30'}`}>
                            <div className={`p-3 rounded-full ${(lendingOverview.overdue ?? 0) > 0 ? 'bg-red-100 dark:bg-red-500/15' : 'bg-green-100 dark:bg-green-500/15'}`}>
                                <BookX className={`h-6 w-6 ${(lendingOverview.overdue ?? 0) > 0 ? 'text-red-600 dark:text-red-400' : 'text-green-600 dark:text-green-400'}`} />
                            </div>
                            <div>
                                <p className={`text-2xl font-bold ${(lendingOverview.overdue ?? 0) > 0 ? 'text-red-700 dark:text-red-300' : 'text-green-700 dark:text-green-300'}`}>{lendingOverview.overdue ?? 0}</p>
                                <p className={`text-xs ${(lendingOverview.overdue ?? 0) > 0 ? 'text-red-800 dark:text-red-200' : 'text-green-800 dark:text-green-200'}`}>
                                    {(lendingOverview.overdue ?? 0) > 0 ? 'Terlambat Dikembalikan!' : 'Tidak Ada yang Terlambat'}
                                </p>
                            </div>
                        </div>
                    </CardContent>
                </Card>
            </div>

            {advancedWorkflowsEnabled && (
                <Card className="min-w-0 shadow-sm border-border/60">
                    <CardHeader className="pb-3">
                        <div className="flex items-center gap-2">
                            <div className="p-2 bg-indigo-100/50 dark:bg-indigo-500/15 rounded-xl">
                                <ClipboardCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                            </div>
                            <div>
                                <CardTitle className="text-base">Pipeline Penyusutan Arsip</CardTitle>
                                <CardDescription className="text-xs">Status alur persetujuan penyusutan arsip</CardDescription>
                            </div>
                        </div>
                    </CardHeader>
                    <CardContent>
                        <div className="flex flex-col sm:flex-row items-stretch gap-3">
                            {penyusutanOverview.map((stage, idx) => {
                                const config = PENYUSUTAN_STAGE_CONFIG[stage.status] || PENYUSUTAN_STAGE_CONFIG.draft
                                const StageIcon = config.icon
                                return (
                                    <div key={stage.status} className="flex-1 flex items-center gap-2 sm:gap-0 sm:flex-col sm:items-center">
                                        <div className={`relative flex flex-col items-center gap-2 p-3 sm:p-4 rounded-xl border ${config.border} ${config.bg} w-full text-center transition-all hover:shadow-sm`}>
                                            <div className={`p-2 rounded-full ${config.bg}`}>
                                                <StageIcon className={`h-4 w-4 ${config.color}`} />
                                            </div>
                                            <p className={`text-2xl font-bold ${config.color}`}>{stage.count ?? 0}</p>
                                            <p className="text-xs text-muted-foreground font-medium">{config.label}</p>
                                        </div>
                                        {idx < penyusutanOverview.length - 1 && (
                                            <ArrowRight className="h-4 w-4 text-muted-foreground/40 shrink-0 hidden sm:block mt-2" />
                                        )}
                                    </div>
                                )
                            })}
                        </div>
                    </CardContent>
                </Card>
            )}

            <div className="grid gap-6 md:grid-cols-2">
                <Card className="min-w-0 shadow-sm border-border/60">
                    <CardHeader className="pb-3">
                        <div className="flex items-center gap-2">
                            <div className="p-2 bg-teal-100/50 dark:bg-teal-500/15 rounded-xl">
                                <Building2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                            </div>
                            <div>
                                <CardTitle className="text-base">Kapasitas Penyimpanan Fisik</CardTitle>
                                <CardDescription className="text-xs">Utilisasi ruang arsip per gedung</CardDescription>
                            </div>
                        </div>
                    </CardHeader>
                    <CardContent>
                        {storageCapacity.length > 0 ? (
                            <div className="space-y-4">
                                {storageCapacity.map((loc) => (
                                    <div key={loc.id} className="space-y-2">
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <div className="flex items-center gap-2">
                                                <Building2 className="h-4 w-4 text-muted-foreground" />
                                                <span className="text-sm font-medium">{loc.name}</span>
                                                <Badge variant="outline" className="text-xs font-mono">{loc.code}</Badge>
                                                {loc.unitKerjaName && storageCapacity.some((lain) => lain.unitKerjaId !== loc.unitKerjaId) && (
                                                    <span className="text-xs text-muted-foreground">{loc.unitKerjaName}</span>
                                                )}
                                            </div>
                                            <span className="text-xs text-muted-foreground">
                                                {loc.currentCount}/{loc.totalCapacity} ({loc.usagePercent}%)
                                            </span>
                                        </div>
                                        <div className="h-2.5 bg-muted rounded-full overflow-hidden">
                                            <div
                                                className={`h-full rounded-full transition-all duration-700 ${loc.usagePercent >= 90 ? 'bg-red-500'
                                                    : loc.usagePercent >= 70 ? 'bg-amber-500'
                                                        : 'bg-teal-500'
                                                    }`}
                                                style={{ width: `${Math.min(loc.usagePercent, 100)}%` }}
                                            />
                                        </div>
                                        <p className="text-xs text-muted-foreground">{loc.boxCount} box terdaftar</p>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className="flex flex-col items-center justify-center h-32 text-center">
                                <Building2 className="h-8 w-8 text-muted-foreground/30 mb-2" />
                                <p className="text-xs text-muted-foreground">Belum ada data gedung arsip</p>
                            </div>
                        )}
                    </CardContent>
                    {isAdmin && (
                        <CardFooter className="p-3 border-t bg-muted/20">
                            <Button variant="ghost" size="sm" className="w-full text-xs" onClick={() => onNavigate('/storage-locations')}>
                                Kelola Penyimpanan <ArrowRight className="ml-1 h-3 w-3" />
                            </Button>
                        </CardFooter>
                    )}
                </Card>

                <Card className="min-w-0 shadow-sm border-border/60">
                    <CardHeader className="pb-3">
                        <div className="flex items-center gap-2">
                            <div className="p-2 bg-rose-100/50 dark:bg-rose-500/15 rounded-xl">
                                <Shield className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                            </div>
                            <div>
                                <CardTitle className="text-base">{advancedWorkflowsEnabled ? 'Arsip Vital & Terjaga' : 'Arsip Vital'}</CardTitle>
                                <CardDescription className="text-xs">Alert arsip yang perlu tindakan segera</CardDescription>
                            </div>
                        </div>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className={`p-4 rounded-xl border ${widgetData.vitalTerjagaAlerts.vitalUnprotected > 0
                            ? 'bg-red-50/50 dark:bg-red-500/10 border-red-200 dark:border-red-500/30'
                            : 'bg-emerald-50/50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30'
                            }`}>
                            <div className="flex items-center gap-3">
                                <div className={`p-2.5 rounded-full ${widgetData.vitalTerjagaAlerts.vitalUnprotected > 0 ? 'bg-red-100 dark:bg-red-500/15' : 'bg-emerald-100 dark:bg-emerald-500/15'}`}>
                                    <ShieldAlert className={`h-5 w-5 ${widgetData.vitalTerjagaAlerts.vitalUnprotected > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`} />
                                </div>
                                <div className="flex-1">
                                    <p className="text-sm font-semibold">Arsip Vital</p>
                                    <p className="text-xs text-muted-foreground">
                                        {widgetData.vitalTerjagaAlerts.vitalUnprotected > 0
                                            ? `${widgetData.vitalTerjagaAlerts.vitalUnprotected} dari ${widgetData.vitalTerjagaAlerts.vitalTotal} arsip belum diproteksi`
                                            : widgetData.vitalTerjagaAlerts.vitalTotal > 0 ? `Proteksi tercatat untuk ${widgetData.vitalTerjagaAlerts.vitalTotal} arsip` : 'Belum ada arsip vital tercatat'}
                                    </p>
                                </div>
                                <div className="text-right">
                                    <p className={`text-xl font-bold ${widgetData.vitalTerjagaAlerts.vitalUnprotected > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                                        {widgetData.vitalTerjagaAlerts.vitalUnprotected}
                                    </p>
                                </div>
                            </div>
                        </div>

                        {advancedWorkflowsEnabled && (
                            <section aria-label="Pelaporan arsip terjaga" className="rounded-lg border bg-background p-4">
                                <h3 className="text-sm font-semibold">Pelaporan arsip terjaga</h3>
                                <p className="mt-1 text-xs text-muted-foreground">Tahap pencatatan dan bukti pada aplikasi. Verifikasi internal bukan konfirmasi dari layanan ANRI.</p>
                                {widgetData.vitalTerjagaAlerts.terjagaReportingStages ? (
                                    <dl className="mt-3 space-y-2 text-sm">
                                        {TERJAGA_STAGES.map(([stage, label]) => (
                                            <div key={stage} className="flex items-start justify-between gap-3">
                                                <dt className="text-muted-foreground">{label}</dt>
                                                <dd className="font-semibold tabular-nums">{widgetData.vitalTerjagaAlerts.terjagaReportingStages[stage] ?? '—'}</dd>
                                            </div>
                                        ))}
                                    </dl>
                                ) : (
                                    <p className="mt-3 text-sm text-muted-foreground">Ringkasan tahap pelaporan belum tersedia.</p>
                                )}
                                {isAdmin && (
                                    <Button variant="link" className="mt-2 h-auto whitespace-normal px-0 text-left" onClick={() => onNavigate('/arsip-terjaga')}>
                                        Lihat pelaporan arsip terjaga
                                    </Button>
                                )}
                            </section>
                        )}
                    </CardContent>
                </Card>
            </div>
        </>
    )
}

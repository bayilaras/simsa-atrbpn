import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
    AlertCircle,
    Archive,
    Bell,
    Building2,
    CheckCircle2,
    Clock,
    FileText,
    ListChecks,
    Loader2,
    RefreshCw,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '@/components/ui/tooltip'
import { useNotifications } from '@/hooks/useNotifications'
import { useNotificationUnitScope } from '@/hooks/use-notification-unit-scope'
import { notificationRoute } from '@/lib/notification-routing'
import { useAppConfig } from '@/context/app-config-context'

const NOTIFICATION_CATEGORY_LABELS = {
    'surat-masuk': 'Surat',
    'arsip-retensi': 'Retensi',
    distribusi: 'Distribusi',
    'verifikasi-retensi': 'Verifikasi',
    appraisal: 'Penilaian',
    penyusutan: 'Penyusutan',
    'penyerahan-permanen': 'Penyerahan',
    peminjaman: 'Peminjaman',
}

export function NotificationPopover({ authUser }) {
    const { capabilities } = useAppConfig()
    const navigate = useNavigate()
    // Panel notifikasi memakai Popover, bukan menu: tombol kategori, filter unit,
    // dan "tandai semua" harus terjangkau dengan Tab.
    const [notifOpen, setNotifOpen] = useState(false)
    const [activeTab, setActiveTab] = useState('all')

    const notificationUnitScope = useNotificationUnitScope(authUser)
    const isSuperAdmin = notificationUnitScope.isSuperAdmin
    const notifUnitKerjaId = notificationUnitScope.unitKerjaId

    const {
        counts,
        loading,
        error: galatNotifikasi,
        hasUrgent,
        refresh,
        markAsRead,
        markAllAsRead,
        getByCategory,
        suratCount,
        arsipCount,
        workflowCount,
    } = useNotifications({
        unitKerjaId: notifUnitKerjaId,
        limit: 20,
        refreshInterval: 60000,
    })

    const filteredNotifications = getByCategory(activeTab)

    const handleNotificationClick = (notif) => {
        setNotifOpen(false)
        markAsRead(notif.id)
        navigate(notificationRoute(notif, capabilities))
    }

    const handleMarkAllAsRead = () => {
        if (activeTab === 'all') {
            markAllAsRead()
        } else {
            markAllAsRead(activeTab)
        }
    }

    return (
        <Popover open={notifOpen} onOpenChange={setNotifOpen}>
            <PopoverTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon"
                    className="relative h-9 w-9"
                    aria-label={counts.total > 0 ? `Notifikasi, ${counts.total} belum dibaca` : 'Notifikasi'}
                >
                    {loading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                        <Bell className={`h-4 w-4 transition-colors ${hasUrgent ? 'text-destructive animate-pulse' : ''}`} />
                    )}
                    {counts.total > 0 && (
                        <span className={`absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-bold shadow-sm ring-2 ring-background ${hasUrgent ? 'bg-destructive text-destructive-foreground' : 'bg-primary text-primary-foreground'}`}>
                            {counts.total > 9 ? '9+' : counts.total}
                        </span>
                    )}
                </Button>
            </PopoverTrigger>
            <PopoverContent align="end" aria-label="Notifikasi" className="w-[min(24rem,calc(100vw-2rem))] p-0">
                <div className="flex items-center justify-between p-4 pb-2">
                    <div className="flex items-center gap-2">
                        <div className="p-1.5 rounded-full bg-primary/10 text-primary">
                            <Bell className="h-4 w-4" />
                        </div>
                        <span className="font-semibold text-sm">Notifikasi</span>
                    </div>
                    {filteredNotifications.length > 0 && (
                        <TooltipProvider>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-7 w-7 rounded-full hover:bg-primary/10 hover:text-primary transition-colors"
                                        onClick={(e) => {
                                            e.preventDefault()
                                            handleMarkAllAsRead()
                                        }}
                                        aria-label="Tandai semua notifikasi sebagai sudah dibaca"
                                    >
                                        <CheckCircle2 className="h-4 w-4" />
                                    </Button>
                                </TooltipTrigger>
                                <TooltipContent>
                                    {activeTab === 'all'
                                        ? 'Tandai semua sudah dibaca'
                                        : `Tandai semua ${activeTab === 'surat-masuk' ? 'surat' : activeTab === 'workflow' ? 'alur kerja' : 'arsip'} sudah dibaca`}
                                </TooltipContent>
                            </Tooltip>
                        </TooltipProvider>
                    )}
                </div>

                {/* Super Admin: Unit Kerja Selector */}
                {isSuperAdmin && (
                    <div className="px-4 pb-2">
                        <div className="flex items-center gap-2">
                            <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <select
                                data-slot="select-trigger"
                                aria-label="Filter notifikasi berdasarkan unit kerja"
                                value={notificationUnitScope.selectedUnitKerjaId}
                                onChange={(e) => notificationUnitScope.setSelectedUnitKerjaId(e.target.value)}
                                disabled={notificationUnitScope.loading || notificationUnitScope.unitKerjaList.length === 0}
                                className="flex-1 text-xs font-medium rounded-md border border-input bg-background text-foreground px-2 py-1.5 focus-visible:outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] transition-colors cursor-pointer hover:bg-accent/50"
                            >
                                {notificationUnitScope.unitKerjaList.length === 0 && (
                                    <option value="">
                                        {notificationUnitScope.loading ? 'Memuat unit...' : 'Unit tidak tersedia'}
                                    </option>
                                )}
                                {notificationUnitScope.unitKerjaList.map(unit => (
                                    <option key={unit.id} value={unit.id}>{unit.label}</option>
                                ))}
                            </select>
                        </div>
                    </div>
                )}

                {/* Category Tabs: Surat | Arsip | Alur | Semua */}
                <div className="px-4 pb-2">
                    <div className="grid grid-cols-2 sm:flex rounded-lg bg-muted/50 p-1 gap-1">
                        <button
                            type="button"
                            aria-pressed={activeTab === 'surat-masuk'}
                            className={`flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-all ${activeTab === 'surat-masuk'
                                ? 'bg-background shadow-sm text-foreground'
                                : 'text-muted-foreground hover:bg-background/50 hover:text-foreground'
                                }`}
                            onClick={(e) => { e.preventDefault(); setActiveTab('surat-masuk') }}
                        >
                            <FileText className="h-3 w-3 shrink-0" />
                            <span>Surat</span>
                            {suratCount > 0 && (
                                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-100 px-1 text-xs font-semibold text-blue-700 dark:bg-blue-900/50 dark:text-blue-300">
                                    {suratCount}
                                </span>
                            )}
                        </button>
                        <button
                            type="button"
                            aria-pressed={activeTab === 'arsip-retensi'}
                            className={`flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-all ${activeTab === 'arsip-retensi'
                                ? 'bg-background shadow-sm text-foreground'
                                : 'text-muted-foreground hover:bg-background/50 hover:text-foreground'
                                }`}
                            onClick={(e) => { e.preventDefault(); setActiveTab('arsip-retensi') }}
                        >
                            <Archive className="h-3 w-3 shrink-0" />
                            <span>Arsip</span>
                            {arsipCount > 0 && (
                                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-100 px-1 text-xs font-semibold text-amber-700 dark:bg-amber-900/50 dark:text-amber-300">
                                    {arsipCount}
                                </span>
                            )}
                        </button>
                        <button
                            type="button"
                            aria-pressed={activeTab === 'workflow'}
                            className={`flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-all ${activeTab === 'workflow'
                                ? 'bg-background shadow-sm text-foreground'
                                : 'text-muted-foreground hover:bg-background/50 hover:text-foreground'
                                }`}
                            onClick={(e) => { e.preventDefault(); setActiveTab('workflow') }}
                        >
                            <ListChecks className="h-3 w-3 shrink-0" />
                            <span>Alur</span>
                            {workflowCount > 0 && (
                                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-violet-100 px-1 text-xs font-semibold text-violet-700 dark:bg-violet-900/50 dark:text-violet-300">
                                    {workflowCount}
                                </span>
                            )}
                        </button>
                        <button
                            type="button"
                            aria-pressed={activeTab === 'all'}
                            className={`flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-all ${activeTab === 'all'
                                ? 'bg-background shadow-sm text-foreground'
                                : 'text-muted-foreground hover:bg-background/50 hover:text-foreground'
                                }`}
                            onClick={(e) => { e.preventDefault(); setActiveTab('all') }}
                        >
                            <Bell className="h-3 w-3 shrink-0" />
                            <span>Semua</span>
                            {counts.total > 0 && (
                                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1 text-xs font-semibold text-muted-foreground">
                                    {counts.total}
                                </span>
                            )}
                        </button>
                    </div>
                </div>

                <Separator />

                {loading ? (
                    <div className="flex items-center justify-center py-12">
                        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground/50" />
                    </div>
                ) : galatNotifikasi && filteredNotifications.length === 0 ? (
                    <div role="alert" className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
                        <AlertCircle aria-hidden="true" className="h-6 w-6 text-destructive" />
                        <div>
                            <p className="text-sm font-medium">Notifikasi gagal dimuat</p>
                            <p className="mt-1 text-xs text-muted-foreground">Daftar ini belum tentu kosong. Periksa koneksi, lalu coba lagi.</p>
                        </div>
                        <Button type="button" variant="outline" size="sm" onClick={() => refresh()}>
                            <RefreshCw aria-hidden="true" className="mr-2 h-3.5 w-3.5" />
                            Coba lagi
                        </Button>
                    </div>
                ) : filteredNotifications.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 text-muted-foreground/70">
                        <div className="bg-muted/50 p-4 rounded-full mb-3 ring-1 ring-border/50">
                            {activeTab === 'surat-masuk' ? (
                                <FileText className="h-6 w-6 opacity-50" />
                            ) : activeTab === 'arsip-retensi' ? (
                                <Archive className="h-6 w-6 opacity-50" />
                            ) : activeTab === 'workflow' ? (
                                <ListChecks className="h-6 w-6 opacity-50" />
                            ) : (
                                <CheckCircle2 className="h-6 w-6 opacity-50" />
                            )}
                        </div>
                        <p className="text-sm font-medium">
                            {(activeTab === 'surat-masuk' && suratCount > 0)
                                || (activeTab === 'arsip-retensi' && arsipCount > 0)
                                || (activeTab === 'workflow' && workflowCount > 0)
                                ? 'Notifikasi berada di luar 20 antrean teratas'
                                : activeTab === 'surat-masuk' ? 'Semua surat sudah diproses!' :
                                    activeTab === 'arsip-retensi' ? 'Tidak ada arsip mendekati kadaluarsa' :
                                        activeTab === 'workflow' ? 'Tidak ada tindakan alur kerja' :
                                            'Semua sudah dibaca!'}
                        </p>
                        <p className="text-xs mt-1 px-6 text-center">
                            {(activeTab === 'surat-masuk' && suratCount > 0)
                                || (activeTab === 'arsip-retensi' && arsipCount > 0)
                                || (activeTab === 'workflow' && workflowCount > 0)
                                ? 'Selesaikan notifikasi prioritas tinggi terlebih dahulu atau buka halaman modul terkait untuk melihat seluruh daftar.'
                                : activeTab === 'surat-masuk' ? 'Tidak ada surat masuk yang perlu ditindaklanjuti.' :
                                    activeTab === 'arsip-retensi' ? 'Jadwal retensi arsip aman untuk saat ini.' :
                                        activeTab === 'workflow' ? 'Distribusi, verifikasi, penilaian, penyusutan, penyerahan, dan peminjaman tidak memerlukan tindakan.' :
                                            'Tidak ada notifikasi baru saat ini.'}
                        </p>
                    </div>
                ) : (
                    <div className="max-h-[350px] overflow-y-auto">
                        {filteredNotifications.map((notif) => (
                            <button
                                type="button"
                                key={notif.id}
                                className="mx-2 my-1 flex w-[calc(100%-1rem)] cursor-pointer items-start gap-3 rounded-lg border border-transparent p-3 text-left transition-colors hover:border-border/50 hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                onClick={() => handleNotificationClick(notif)}
                            >
                                <div className={`mt-0.5 flex h-8 w-8 items-center justify-center rounded-full shrink-0 shadow-sm ring-1 ring-black/5 ${notif.type === 'urgent' ? 'bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400' :
                                    notif.type === 'warning' ? 'bg-yellow-50 text-yellow-600 dark:bg-yellow-950/50 dark:text-yellow-400' :
                                        'bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400'
                                    }`}>
                                    {notif.category === 'surat-masuk' ? (
                                        <FileText className="h-3.5 w-3.5" />
                                    ) : (
                                        <Archive className="h-3.5 w-3.5" />
                                    )}
                                </div>
                                <div className="flex-1 space-y-1 min-w-0">
                                    <div className="flex items-start justify-between gap-2">
                                        <p className="text-sm font-medium leading-none truncate">{notif.title}</p>
                                        {notif.type === 'urgent' && (
                                            <span className="flex h-1.5 w-1.5 rounded-full bg-destructive shrink-0 mt-1 animate-pulse" />
                                        )}
                                    </div>
                                    <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">{notif.message}</p>
                                    <div className="flex flex-wrap items-center justify-between gap-1 pt-1.5">
                                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-medium bg-muted/30 px-1.5 py-0.5 rounded-md">
                                            <Clock className="h-3 w-3" />
                                            {notif.category === 'surat-masuk'
                                                ? `${notif.daysLeft} hari sejak diterima`
                                                : notif.daysMetric === 'age'
                                                    || ['verifikasi-retensi', 'appraisal', 'penyusutan', 'penyerahan-permanen'].includes(notif.category)
                                                    ? (notif.daysLeft === 0 ? 'Hari ini' : `menunggu ${notif.daysLeft} hari`)
                                                    : notif.daysLeft < 0
                                                        ? `lewat ${-notif.daysLeft} hari`
                                                        : `${notif.daysLeft} hari lagi`
                                            }
                                        </div>
                                        <span className={`text-xs font-medium px-1.5 py-0.5 rounded-md ${notif.category === 'surat-masuk'
                                            ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/30 dark:text-blue-400'
                                            : 'bg-amber-50 text-amber-600 dark:bg-amber-950/30 dark:text-amber-400'
                                            }`}>
                                            {NOTIFICATION_CATEGORY_LABELS[notif.category] || 'Sistem'}
                                        </span>
                                    </div>
                                </div>
                            </button>
                        ))}
                    </div>
                )}

                <Separator />
                <div className="p-2 bg-muted/20">
                    <Button type="button" variant="ghost" className="h-8 w-full justify-center rounded-md text-xs font-medium text-primary hover:bg-primary/5 hover:text-primary" onClick={() => refresh()}>
                        <RefreshCw aria-hidden="true" className="mr-2 h-3 w-3" />
                        Perbarui notifikasi
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    )
}

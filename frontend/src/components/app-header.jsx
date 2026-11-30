import { useEffect, useState } from 'react'
import { Bell, Building2, Users, ChevronDown, LogOut, Settings, AlertCircle, Clock, FileText, Archive, Loader2, Moon, Sun, Search, CheckCircle2, RefreshCw, BookOpen, Check, Monitor, Type, ListChecks } from 'lucide-react'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Separator } from '@/components/ui/separator'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '@/components/ui/tooltip'
import { useNotifications } from '@/hooks/useNotifications'
import { useTheme } from '@/context/theme-context'
import { GlobalSearch } from '@/components/GlobalSearch'
import { useGlobalSearchShortcut } from '@/hooks/use-global-search-shortcut'
import { useAuth } from '@/context/AuthContext'
import { useNavigate } from 'react-router-dom'
import appConfig from '@/lib/app-config'
import settingsService from '@/services/settings.service'
import { notificationRoute } from '@/lib/notification-routing'
import { useAppConfig } from '@/context/app-config-context'
import { useNotificationUnitScope } from '@/hooks/use-notification-unit-scope'
import { useNamaUnitKerja } from '@/hooks/use-nama-unit-kerja'
import { OperationsStatusIndicator } from '@/components/OperationsStatusIndicator'
import { useKonfirmasi } from '@/hooks/use-konfirmasi'
import { adaPerubahanBelumDisimpan } from '@/lib/perubahan-belum-disimpan'

// Role label mapping for display in Indonesian
const ROLE_LABELS = {
    super_admin: 'Super Admin',
    admin_unit: 'Admin Unit Kerja',
    admin_dirjen: 'Admin Dirjen',
    admin_sesditjen: 'Admin Sesditjen',
    staff: 'Staf',
    auditor: 'Auditor',
    user: 'Pengguna',
}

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

export function AppHeader() {
    const { user: authUser, signOut } = useAuth()
    const { capabilities } = useAppConfig()
    const navigate = useNavigate()
    const [konfirmasi, dialogKonfirmasi] = useKonfirmasi()

    // Keluar menghapus draf isian; formulir yang sedang diisi ditanya dulu,
    // sama seperti saat berpindah menu.
    const keluar = async () => {
        if (adaPerubahanBelumDisimpan() && !(await konfirmasi({
            judul: 'Keluar dari SIMSA?',
            pesan: 'Anda memiliki isian yang belum disimpan. Bila keluar sekarang, isian tersebut hilang dan tidak dapat dipulihkan.',
            aksi: 'Keluar',
            batal: 'Tetap di halaman',
            berbahaya: true,
        }))) return
        signOut()
    }

    const [searchOpen, setSearchOpen] = useState(false)
    // Panel notifikasi memakai Popover, bukan menu: tombol kategori, filter unit,
    // dan "tandai semua" harus terjangkau dengan Tab.
    const [notifOpen, setNotifOpen] = useState(false)
    const [activeTab, setActiveTab] = useState('all') // 'all', 'surat-masuk', 'arsip-retensi'
    const { theme, setTheme, textSize, setTextSize } = useTheme()

    // Super admin can switch unit kerja for notifications
    const notificationUnitScope = useNotificationUnitScope(authUser)
    const isSuperAdmin = notificationUnitScope.isSuperAdmin
    // Unit kerja ditampilkan dengan namanya, bukan kodenya.
    const namaUnitSaya = useNamaUnitKerja(authUser?.unitKerjaId || '')
    const notifUnitKerjaId = notificationUnitScope.unitKerjaId

    const { counts, loading, error: galatNotifikasi, hasUrgent, refresh, markAsRead, markAllAsRead, getByCategory, suratCount, arsipCount, workflowCount } = useNotifications({
        unitKerjaId: notifUnitKerjaId,
        limit: 20,
        refreshInterval: 60000, // Refresh every minute
    })

    const filteredNotifications = getByCategory(activeTab)

    useEffect(() => {
        if (!authUser?.id) return
        let active = true
        settingsService.getPreferences()
            .then(preferences => {
                if (active && ['light', 'dark', 'system'].includes(preferences.theme)) {
                    setTheme(preferences.theme)
                }
            })
            .catch(() => { /* local theme remains the safe fallback */ })
        return () => { active = false }
    }, [authUser?.id, setTheme])

    const handleThemeChange = (nextTheme) => {
        setTheme(nextTheme)
        settingsService.updatePreferences({ theme: nextTheme }).catch(() => {
            // Theme remains usable locally when preference persistence is unavailable.
        })
    }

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

    // Get user display data from authenticated user
    const user = {
        name: authUser?.name || 'Pengguna',
        email: authUser?.email || '',
        role: ROLE_LABELS[authUser?.role] || authUser?.role || 'Pengguna',
        image: authUser?.image || null,
        initials: authUser?.name ? authUser.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() : 'G',
    }

    // Global search keyboard shortcut (Cmd+K / Ctrl+K)
    useGlobalSearchShortcut(() => setSearchOpen(true))

    return (
        <>
            <header className="sticky top-0 z-50 flex h-14 items-center gap-2 border-b border-border bg-background px-4 sm:h-16 sm:gap-3 sm:px-6">
                <SidebarTrigger className="-ml-1" />
                <Separator orientation="vertical" className="hidden h-5 sm:block" />

                <div className="hidden items-center gap-2 xl:flex">
                    <span className="text-sm font-semibold tracking-tight">{appConfig.shortName}</span>
                    <Badge variant="outline" className="text-[10px] font-medium">
                        {appConfig.usageBadge}
                    </Badge>
                </div>

                {/* Unit kerja — context, not a control; it yields space first on narrow screens */}
                {namaUnitSaya && (
                    <div className="hidden min-w-0 items-center gap-1.5 rounded-md bg-muted px-2 py-1 text-xs font-medium text-muted-foreground md:flex">
                        <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="max-w-[16rem] truncate" title={namaUnitSaya}>{namaUnitSaya}</span>
                    </div>
                )}

                {/* Search: a field on desktop, an icon button once space runs out */}
                <Button
                    variant="outline"
                    size="sm"
                    className="ml-auto hidden h-9 w-56 justify-start gap-2 px-3 font-normal text-muted-foreground lg:flex xl:w-72"
                    onClick={() => setSearchOpen(true)}
                >
                    <Search className="h-4 w-4 shrink-0" />
                    <span className="truncate text-xs">Cari surat, arsip...</span>
                    <kbd className="ml-auto hidden shrink-0 select-none items-center gap-0.5 rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium xl:inline-flex">
                        Ctrl K
                    </kbd>
                </Button>
                <Button
                    variant="ghost"
                    size="icon"
                    className="ml-auto h-9 w-9 lg:hidden"
                    onClick={() => setSearchOpen(true)}
                >
                    <Search className="h-4 w-4" />
                    <span className="sr-only">Cari surat, arsip</span>
                </Button>

                {/* Super Admin only: shown while operations monitoring is not healthy */}
                <OperationsStatusIndicator />

                {/* Theme and text-size preferences */}
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Atur tampilan">
                            <Sun className="h-[1.2rem] w-[1.2rem] rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
                            <Moon className="absolute h-[1.2rem] w-[1.2rem] rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
                            <span className="sr-only">Atur tampilan</span>
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                        <DropdownMenuLabel>Tema</DropdownMenuLabel>
                        <DropdownMenuItem onSelect={() => handleThemeChange('light')}>
                            <Sun className="mr-2 h-4 w-4" />
                            Terang
                            {theme === 'light' && <><span className="sr-only">aktif</span><Check aria-hidden="true" className="ml-auto h-4 w-4" /></>}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => handleThemeChange('dark')}>
                            <Moon className="mr-2 h-4 w-4" />
                            Gelap
                            {theme === 'dark' && <><span className="sr-only">aktif</span><Check aria-hidden="true" className="ml-auto h-4 w-4" /></>}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => handleThemeChange('system')}>
                            <Monitor className="mr-2 h-4 w-4" />
                            Ikuti perangkat
                            {theme === 'system' && <><span className="sr-only">aktif</span><Check aria-hidden="true" className="ml-auto h-4 w-4" /></>}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel>Ukuran teks</DropdownMenuLabel>
                        <DropdownMenuItem onSelect={() => setTextSize('standard')}>
                            <Type className="mr-2 h-4 w-4" />
                            Standar
                            {textSize === 'standard' && <><span className="sr-only">aktif</span><Check aria-hidden="true" className="ml-auto h-4 w-4" /></>}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setTextSize('large')}>
                            <Type className="mr-2 h-5 w-5" />
                            Besar
                            {textSize === 'large' && <><span className="sr-only">aktif</span><Check aria-hidden="true" className="ml-auto h-4 w-4" /></>}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>

                {/* Notifications */}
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
                                <span className={`absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[9px] font-bold text-white shadow-sm ring-2 ring-background ${hasUrgent ? 'bg-destructive' : 'bg-primary'}`}>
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
                                                    e.preventDefault();
                                                    handleMarkAllAsRead();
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
                                    <Building2 className="h-3.5 w-3.5 text-muted-foreground flex-shrink-0" />
                                    <select
                                        aria-label="Filter notifikasi berdasarkan unit kerja"
                                        value={notificationUnitScope.selectedUnitKerjaId}
                                        onChange={(e) => notificationUnitScope.setSelectedUnitKerjaId(e.target.value)}
                                        disabled={notificationUnitScope.loading || notificationUnitScope.unitKerjaList.length === 0}
                                        className="flex-1 text-xs font-medium rounded-md border border-input bg-background px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-colors cursor-pointer hover:bg-accent/50"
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

                        {/* Category Tabs: Surat | Arsip | Semua */}
                        <div className="px-4 pb-2">
                            <div className="flex rounded-lg bg-muted/50 p-1 gap-1">
                                <button
                                    type="button"
                                    aria-pressed={activeTab === 'surat-masuk'}
                                    className={`flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-all ${activeTab === 'surat-masuk'
                                        ? 'bg-background shadow-sm text-foreground'
                                        : 'text-muted-foreground hover:bg-background/50 hover:text-foreground'
                                        }`}
                                    onClick={(e) => { e.preventDefault(); setActiveTab('surat-masuk'); }}
                                >
                                    <FileText className="h-3 w-3" />
                                    <span>Surat</span>
                                    {suratCount > 0 && (
                                        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-100 px-1 text-[10px] font-semibold text-blue-700 dark:bg-blue-900/50 dark:text-blue-300">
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
                                    onClick={(e) => { e.preventDefault(); setActiveTab('arsip-retensi'); }}
                                >
                                    <Archive className="h-3 w-3" />
                                    <span>Arsip</span>
                                    {arsipCount > 0 && (
                                        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-100 px-1 text-[10px] font-semibold text-amber-700 dark:bg-amber-900/50 dark:text-amber-300">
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
                                    onClick={(e) => { e.preventDefault(); setActiveTab('workflow'); }}
                                >
                                    <ListChecks className="h-3 w-3" />
                                    <span>Alur</span>
                                    {workflowCount > 0 && (
                                        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-violet-100 px-1 text-[10px] font-semibold text-violet-700 dark:bg-violet-900/50 dark:text-violet-300">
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
                                    onClick={(e) => { e.preventDefault(); setActiveTab('all'); }}
                                >
                                    <Bell className="h-3 w-3" />
                                    <span>Semua</span>
                                    {counts.total > 0 && (
                                        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1 text-[10px] font-semibold text-muted-foreground">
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
                                    {activeTab === 'surat-masuk' ? 'Semua surat sudah diproses!' :
                                        activeTab === 'arsip-retensi' ? 'Tidak ada arsip mendekati kadaluarsa' :
                                            activeTab === 'workflow' ? 'Tidak ada tindakan alur kerja' :
                                            'Semua sudah dibaca!'}
                                </p>
                                <p className="text-xs mt-1">
                                    {activeTab === 'surat-masuk' ? 'Tidak ada surat masuk yang perlu ditindaklanjuti.' :
                                        activeTab === 'arsip-retensi' ? 'Jadwal retensi arsip aman untuk saat ini.' :
                                            activeTab === 'workflow' ? 'Distribusi, verifikasi, penilaian, penyusutan, penyerahan, dan peminjaman tidak memerlukan tindakan.' :
                                            'Tidak ada notifikasi baru saat ini.'}
                                </p>
                            </div>
                        ) : (
                            <div className="max-h-[350px] overflow-y-auto scrollbar-thin scrollbar-thumb-border scrollbar-track-transparent">
                                {filteredNotifications.map((notif) => (
                                    <button
                                        type="button"
                                        key={notif.id}
                                        className="mx-2 my-1 flex w-[calc(100%-1rem)] cursor-pointer items-start gap-3 rounded-lg border border-transparent p-3 text-left transition-colors hover:border-border/50 hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        onClick={() => handleNotificationClick(notif)}
                                    >
                                        <div className={`mt-0.5 flex h-8 w-8 items-center justify-center rounded-full flex-shrink-0 shadow-sm ring-1 ring-black/5 ${notif.type === 'urgent' ? 'bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400' :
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
                                                    <span className="flex h-1.5 w-1.5 rounded-full bg-destructive flex-shrink-0 mt-1 animate-pulse" />
                                                )}
                                            </div>
                                            <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">{notif.message}</p>
                                            <div className="flex items-center justify-between pt-1.5">
                                                <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground font-medium bg-muted/30 px-1.5 py-0.5 rounded-md">
                                                    <Clock className="h-3 w-3" />
                                                    {notif.category === 'surat-masuk'
                                                        ? `${notif.daysLeft} hari sejak diterima`
                                                        : notif.daysLeft < 0
                                                            ? `lewat ${-notif.daysLeft} hari`
                                                            : `${notif.daysLeft} hari lagi`
                                                    }
                                                </div>
                                                {/* Category badge */}
                                                <span className={`text-[9px] font-medium px-1.5 py-0.5 rounded-md ${notif.category === 'surat-masuk'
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

                {/* User Menu */}
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" className="h-10 gap-2 px-2" aria-label={`Buka menu akun ${user.name}`}>
                            <Avatar className="h-8 w-8">
                                {user.image && (
                                    <AvatarImage src={user.image} alt={user.name} referrerPolicy="no-referrer" />
                                )}
                                <AvatarFallback className="bg-primary text-xs font-semibold text-primary-foreground">{user.initials}</AvatarFallback>
                            </Avatar>
                            {/* Long Indonesian names must not push the header wider than the viewport */}
                            <div className="hidden min-w-0 flex-col items-start lg:flex">
                                <span className="max-w-[12rem] truncate text-sm font-medium leading-tight">{user.name}</span>
                                <span className="text-[11px] leading-tight text-muted-foreground">{user.role}</span>
                            </div>
                            <ChevronDown className="hidden h-3.5 w-3.5 shrink-0 text-muted-foreground lg:block" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56 p-2">
                        <DropdownMenuLabel className="p-2">
                            <div className="flex flex-col space-y-1">
                                <p className="font-medium text-sm">{user.name}</p>
                                <p className="text-xs text-muted-foreground font-normal">{user.email}</p>
                            </div>
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        {/* Every role changes its own password and profile there. */}
                        <DropdownMenuItem onSelect={() => navigate('/settings')} className="cursor-pointer rounded-md">
                            <Settings className="mr-2 h-4 w-4 text-muted-foreground" />
                            Pengaturan
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => navigate('/panduan')} className="cursor-pointer rounded-md">
                            <BookOpen className="mr-2 h-4 w-4 text-muted-foreground" />
                            Panduan Pengguna
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={keluar} className="text-destructive focus:text-destructive cursor-pointer rounded-md bg-destructive/5 focus:bg-destructive/10">
                            <LogOut className="mr-2 h-4 w-4" />
                            Keluar
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </header>

            {/* Global Search Dialog */}
            <GlobalSearch open={searchOpen} onOpenChange={setSearchOpen} />
            {dialogKonfirmasi}
        </>
    )
}

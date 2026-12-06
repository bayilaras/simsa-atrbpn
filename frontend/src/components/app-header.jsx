import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { Building2, ChevronDown, LogOut, Settings, Moon, Sun, Search, BookOpen, Check, Monitor, Type } from 'lucide-react'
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
import { useTheme } from '@/context/theme-context'
import { useGlobalSearchShortcut } from '@/hooks/use-global-search-shortcut'
import { useAuth } from '@/context/AuthContext'
import { useNavigate } from 'react-router-dom'
import appConfig from '@/lib/app-config'
import settingsService from '@/services/settings.service'
import { useNamaUnitKerja } from '@/hooks/use-nama-unit-kerja'
import { OperationsStatusIndicator } from '@/components/OperationsStatusIndicator'
import { NotificationPopover } from '@/components/header/NotificationPopover'
import { useKonfirmasi } from '@/hooks/use-konfirmasi'
import { adaPerubahanBelumDisimpan } from '@/lib/perubahan-belum-disimpan'
import { muatHalaman } from '@/lib/muat-halaman'
import { ROLE_LABELS } from '@/lib/role-access'

// GlobalSearch beserta ScrollArea/searchService hanya dimuat saat pengguna
// menekan Ctrl+K atau tombol Cari di header.
const GlobalSearchTertunda = lazy(
    muatHalaman(() => import('@/components/GlobalSearch').then((m) => ({ default: m.GlobalSearch }))),
)

export function AppHeader() {
    const { user: authUser, signOut } = useAuth()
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
    const [searchPernahDibuka, setSearchPernahDibuka] = useState(false)
    const bukaPencarian = useCallback(() => {
        setSearchPernahDibuka(true)
        setSearchOpen(true)
    }, [])

    const { theme, setTheme, textSize, setTextSize } = useTheme()

    // Unit kerja ditampilkan dengan namanya, bukan kodenya.
    const namaUnitSaya = useNamaUnitKerja(authUser?.unitKerjaId || '')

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

    // Get user display data from authenticated user
    const user = {
        name: authUser?.name || 'Pengguna',
        email: authUser?.email || '',
        role: ROLE_LABELS[authUser?.role] || authUser?.role || 'Pengguna',
        image: authUser?.image || null,
        initials: authUser?.name ? authUser.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() : 'G',
    }

    // Global search keyboard shortcut (Cmd+K / Ctrl+K)
    useGlobalSearchShortcut(bukaPencarian)

    return (
        <>
            <header className="sticky top-0 z-50 flex h-14 items-center gap-2 border-b border-border bg-background px-4 sm:h-16 sm:gap-3 sm:px-6">
                <SidebarTrigger className="-ml-1" />
                <Separator orientation="vertical" className="hidden h-5 sm:block" />

                <div className="hidden items-center gap-2 xl:flex">
                    <span className="text-sm font-semibold tracking-tight">{appConfig.shortName}</span>
                    <Badge variant="outline" className="text-xs font-medium">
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
                    onClick={bukaPencarian}
                >
                    <Search className="h-4 w-4 shrink-0" />
                    <span className="truncate text-xs">Cari surat, arsip...</span>
                    <kbd className="ml-auto hidden shrink-0 select-none items-center gap-0.5 rounded border bg-muted px-1.5 py-0.5 font-mono text-xs font-medium xl:inline-flex">
                        Ctrl K
                    </kbd>
                </Button>
                <Button
                    variant="ghost"
                    size="icon"
                    className="ml-auto h-9 w-9 lg:hidden"
                    onClick={bukaPencarian}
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

                {/* Notifications isolated into its own popover boundary */}
                <NotificationPopover authUser={authUser} />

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
                                <span className="text-xs leading-tight text-muted-foreground">{user.role}</span>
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
            {(searchPernahDibuka || searchOpen) && (
                <Suspense fallback={null}>
                    <GlobalSearchTertunda open={searchOpen} onOpenChange={setSearchOpen} />
                </Suspense>
            )}
            {dialogKonfirmasi}
        </>
    )
}

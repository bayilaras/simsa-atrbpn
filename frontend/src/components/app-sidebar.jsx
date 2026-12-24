import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
    LayoutDashboard,
    Mail,
    MailOpen,
    Send,
    Archive,
    FileBarChart,
    ClipboardList,
    ChevronDown,
    Users,
    FolderTree,
    Clock,
    MapPin,
    ArrowLeftRight,
    FolderOpen,
    Scissors,
    ShieldAlert,
    Lock,
    HardDrive,
    Link2,
    BookOpen,
    FileKey2,
    CloudCog,
    GitBranch,
    Scale,
    Settings2,
    Search,
    FileText,
    SlidersHorizontal,
} from 'lucide-react'

import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarMenuSub,
    SidebarMenuSubItem,
    SidebarMenuSubButton,
    useSidebar,
} from '@/components/ui/sidebar'
import {
    Collapsible,
    CollapsibleContent,
    CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { Badge } from '@/components/ui/badge'
import appConfig from '@/lib/app-config'
import { PROVISIONED_ROLES } from '@/lib/provisioning-access'
import { ADMIN_AND_AUDITOR_ROLES, ADMIN_ROLES } from '@/lib/role-access'
import { useAppConfig } from '@/context/app-config-context'
import { usePerluDilengkapiCount } from '@/hooks/use-perlu-dilengkapi-count'
import { formatJumlahBadge } from '@/lib/perlu-dilengkapi'
import { usePersetujuanMenungguCount } from '@/hooks/use-persetujuan-menunggu-count'
import { NAMA_HALAMAN } from '@/lib/nama-halaman'
import { useMenungguKeputusanCount } from '@/hooks/use-menunggu-keputusan-count'
import { TAUTAN_AKUN_MENUNGGU, TAUTAN_PERMOHONAN_AKSES } from '@/lib/menunggu-keputusan'

// Role constants for menu access
const ADMIN_AND_AUDITOR = ADMIN_AND_AUDITOR_ROLES
const ALL_PROVISIONED_ROLES = PROVISIONED_ROLES

// Menu items grouped by section
// allowedRoles: if set, only users with these roles can see the menu item
// If not set, the item is visible to ALL authenticated users
const menuGroups = [
    {
        label: 'Utama',
        items: [
            {
                title: NAMA_HALAMAN['/'],
                url: '/',
                icon: LayoutDashboard,
            },
        ]
    },
    {
        label: 'Manajemen Surat',
        items: [
            {
                title: NAMA_HALAMAN['/surat'],
                icon: Mail,
                allowedRoles: ALL_PROVISIONED_ROLES,
                subItems: [
                    { title: NAMA_HALAMAN['/surat/masuk'], url: '/surat/masuk', icon: MailOpen },
                    { title: NAMA_HALAMAN['/surat/keluar'], url: '/surat/keluar', icon: Send, badge: 'persetujuanMenunggu' },
                    { title: NAMA_HALAMAN['/surat/lacak'], url: '/surat/lacak', icon: Search, badge: 'perluDilengkapi' },
                ],
            },
            {
                title: NAMA_HALAMAN['/distribusi'],
                url: '/distribusi',
                icon: ArrowLeftRight,
                allowedRoles: ADMIN_ROLES,
            },
        ]
    },
    {
        label: 'Siklus Hidup Arsip',
        items: [
            {
                title: NAMA_HALAMAN['/arsip'],
                icon: Archive,
                url: '/arsip',
                allowedRoles: ALL_PROVISIONED_ROLES,
                subItems: [
                    { title: NAMA_HALAMAN['/arsip/masuk'], url: '/arsip/masuk' },
                    { title: NAMA_HALAMAN['/arsip/keluar'], url: '/arsip/keluar' },
                    { title: NAMA_HALAMAN['/arsip/lainnya'], url: '/arsip/lainnya' },
                ],
            },
            {
                title: NAMA_HALAMAN['/dosir'],
                url: '/dosir',
                icon: FolderOpen,
                allowedRoles: ADMIN_ROLES,
            },
            {
                title: NAMA_HALAMAN['/master/jra'],
                url: '/master/jra',
                icon: Clock,
                allowedRoles: ['super_admin'],
            },
            {
                title: NAMA_HALAMAN['/retention'],
                url: '/retention',
                icon: FileBarChart,
                allowedRoles: ADMIN_ROLES,
            },
            {
                title: NAMA_HALAMAN['/retention-governance'],
                url: '/retention-governance',
                icon: Scale,
                allowedRoles: ADMIN_AND_AUDITOR,
            },
            {
                title: NAMA_HALAMAN['/penyusutan'],
                url: '/penyusutan',
                optionalModule: 'advancedArchiveWorkflows',
                icon: Scissors,
                allowedRoles: ADMIN_ROLES,
            },
        ]
    },
    {
        label: 'Layanan & Fisik',
        allowedRoles: ALL_PROVISIONED_ROLES,
        items: [
            {
                title: NAMA_HALAMAN['/layanan-arsip'],
                url: '/layanan-arsip',
                icon: ClipboardList,
                allowedRoles: ALL_PROVISIONED_ROLES,
            },
            {
                title: NAMA_HALAMAN['/archive-lending'],
                url: '/archive-lending',
                icon: ArrowLeftRight,
                allowedRoles: ADMIN_ROLES,
            },
            {
                title: NAMA_HALAMAN['/storage-locations'],
                url: '/storage-locations',
                icon: MapPin,
                allowedRoles: ADMIN_ROLES,
            },
            {
                title: NAMA_HALAMAN['/arsip-vital'],
                url: '/arsip-vital',
                icon: ShieldAlert,
                allowedRoles: ADMIN_ROLES,
            },
            {
                title: NAMA_HALAMAN['/arsip-terjaga'],
                url: '/arsip-terjaga',
                optionalModule: 'advancedArchiveWorkflows',
                icon: Lock,
                allowedRoles: ADMIN_ROLES,
            },
        ]
    },
    {
        label: 'Media & Autentikasi',
        allowedRoles: ADMIN_ROLES,
        items: [
            {
                title: NAMA_HALAMAN['/arsip-elektronik'],
                url: '/arsip-elektronik',
                icon: HardDrive,
                allowedRoles: ADMIN_ROLES,
                capability: 'files',
            },
            {
                title: NAMA_HALAMAN['/autentikasi'],
                url: '/autentikasi',
                icon: ShieldAlert,
                allowedRoles: ['super_admin'],
                capability: 'files',
            },
            {
                title: NAMA_HALAMAN['/tunjuk-silang'],
                url: '/tunjuk-silang',
                icon: Link2,
                allowedRoles: ADMIN_ROLES,
            },
        ]
    },
    {
        label: 'Administrasi',
        items: [
            {
                title: NAMA_HALAMAN['/laporan'],
                url: '/laporan',
                icon: FileBarChart,
                allowedRoles: ALL_PROVISIONED_ROLES,
            },
            {
                title: NAMA_HALAMAN['/formulir'],
                url: '/formulir',
                icon: FileText,
                allowedRoles: ALL_PROVISIONED_ROLES,
            },
            {
                title: NAMA_HALAMAN['/audit-log'],
                url: '/audit-log',
                icon: ClipboardList,
                // Backend intentionally limits global audit rows to super admin
                // until every row carries an enforceable unit dimension.
                allowedRoles: ['super_admin'],
            },
            {
                title: NAMA_HALAMAN['/record-access-grants'],
                url: '/record-access-grants',
                icon: FileKey2,
                allowedRoles: ALL_PROVISIONED_ROLES,
                // Hanya Super Admin yang memutuskan; peran lain tidak mendapat lencana.
                badge: 'permohonanAkses',
            },
            {
                title: NAMA_HALAMAN['/monitoring-operasional'],
                url: '/monitoring-operasional',
                icon: ClipboardList,
                allowedRoles: ['super_admin'],
            },
            {
                title: NAMA_HALAMAN['/settings'],
                url: '/settings',
                icon: Settings2,
                allowedRoles: ALL_PROVISIONED_ROLES,
            },
            {
                title: NAMA_HALAMAN['/integrations/srikandi'],
                url: '/integrations/srikandi',
                icon: CloudCog,
                allowedRoles: ADMIN_ROLES,
                feature: 'srikandi',
            },
            {
                title: NAMA_HALAMAN['/users'],
                url: '/users',
                icon: Users,
                allowedRoles: ['super_admin'],
                badge: 'akunBaru',
            },
            {
                title: NAMA_HALAMAN['/master'],
                icon: FolderTree,
                allowedRoles: ['super_admin'],
                subItems: [
                    { title: NAMA_HALAMAN['/master/regulatory-rules'], url: '/master/regulatory-rules', icon: GitBranch, allowedRoles: ['super_admin'] },
                    { title: NAMA_HALAMAN['/master/klasifikasi'], url: '/master/klasifikasi', allowedRoles: ['super_admin'] },
                ],
            },
        ]
    }
]

import { useAuth } from '@/context/AuthContext'

// Bagian dan submenu mengikuti halaman: setiap kali alamat berganti, yang
// memuat halaman aktif terbuka dan yang lain tertutup. Keadaan ini disetel
// ulang di sini, bukan dengan key berisi pathname, agar seluruh menu tidak
// dipasang ulang pada setiap navigasi.
function useTerbukaPerHalaman(aktif, pathname) {
    const [keadaan, setKeadaan] = useState({ pathname, open: aktif })
    if (keadaan.pathname !== pathname) setKeadaan({ pathname, open: aktif })
    const open = keadaan.pathname === pathname ? keadaan.open : aktif
    const setOpen = useCallback((next) => setKeadaan({ pathname, open: next }), [pathname])
    return [open, setOpen]
}

function CollapsiblePerHalaman({ aktif, pathname, ...props }) {
    const [open, setOpen] = useTerbukaPerHalaman(aktif, pathname)
    return <Collapsible open={open} onOpenChange={setOpen} {...props} />
}

function SidebarSection({ label, primary, active, pathname, compact, children }) {
    const [open, setOpen] = useTerbukaPerHalaman(active, pathname)
    if (primary) return <SidebarGroup>
        <SidebarGroupLabel className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</SidebarGroupLabel>
        {children}
    </SidebarGroup>
    return <Collapsible asChild open={compact || open} onOpenChange={setOpen}>
        <SidebarGroup className="mt-2">
            {!compact && <SidebarGroupLabel asChild>
                <CollapsibleTrigger className="text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                    {label}
                    <ChevronDown aria-hidden="true" className={`ml-auto transition-transform ${open ? 'rotate-180' : ''}`} />
                </CollapsibleTrigger>
            </SidebarGroupLabel>}
            <CollapsibleContent>{children}</CollapsibleContent>
        </SidebarGroup>
    </Collapsible>
}

const SIDEBAR_RINGKAS_STORAGE_KEY = 'simsa_sidebar_mode_ringkas'

// Pilihan tersimpan pengguna: true/false, atau null bila belum pernah memilih.
function bacaModeRingkas() {
    try {
        const nilai = window.localStorage.getItem(SIDEBAR_RINGKAS_STORAGE_KEY)
        return nilai === '1' ? true : nilai === '0' ? false : null
    } catch {
        return null
    }
}

// Admin Unit yang belum pernah memilih mulai dari Mode Ringkas; peran admin lain mulai dari semua menu.
const PERAN_RINGKAS_BAWAAN = new Set(['admin_unit'])
const TAUTAN_PERLU_DILENGKAPI = '/surat/lacak?tab=perlu-dilengkapi'

// Menu kearsipan yang jarang dibuka sehari-hari; dalam Mode Ringkas dikumpulkan di satu bagian yang dapat dibuka.
const URL_KEARSIPAN_LANJUTAN = [
    '/dosir', '/retention-governance', '/retention', '/penyusutan', '/archive-lending',
    '/storage-locations', '/arsip-vital', '/arsip-terjaga', '/tunjuk-silang', '/arsip-elektronik',
]
const itemKearsipanLanjutan = URL_KEARSIPAN_LANJUTAN
    .map(url => menuGroups.flatMap(group => group.items).find(item => item.url === url))
    .filter(Boolean)

const menuRingkasHarian = [
    {
        label: 'Utama',
        items: [
            { title: NAMA_HALAMAN['/'], url: '/', icon: LayoutDashboard },
        ],
    },
    {
        label: '4 Menu Harian TU',
        items: [
            { title: NAMA_HALAMAN['/surat/masuk'], url: '/surat/masuk', icon: MailOpen, allowedRoles: ALL_PROVISIONED_ROLES },
            { title: NAMA_HALAMAN['/surat/keluar'], url: '/surat/keluar', icon: Send, allowedRoles: ALL_PROVISIONED_ROLES, badge: 'persetujuanMenunggu' },
            { title: NAMA_HALAMAN['/surat/lacak'], url: '/surat/lacak', icon: Search, allowedRoles: ALL_PROVISIONED_ROLES, badge: 'perluDilengkapi' },
            { title: NAMA_HALAMAN['/distribusi'], url: '/distribusi', icon: ArrowLeftRight, allowedRoles: ADMIN_ROLES },
            { title: NAMA_HALAMAN['/arsip'], url: '/arsip/masuk', activePrefix: '/arsip', icon: Archive, allowedRoles: ALL_PROVISIONED_ROLES },
        ],
    },
    { label: 'Menu Kearsipan Lanjutan', items: itemKearsipanLanjutan },
]

export function AppSidebar() {
    const { features, capabilities } = useAppConfig()
    const location = useLocation()
    const { setOpenMobile, state, isMobile } = useSidebar()
    const { user } = useAuth()
    const userRole = user?.role || 'user'
    const isAdminRole = ADMIN_ROLES.includes(userRole)
    const [pilihanRingkas, setModeRingkas] = useState(bacaModeRingkas)
    const modeRingkas = pilihanRingkas ?? PERAN_RINGKAS_BAWAAN.has(userRole)
    const aktifRingkas = isAdminRole && modeRingkas

    const ubahModeRingkas = () => {
        const next = !modeRingkas
        setModeRingkas(next)
        try {
            window.localStorage.setItem(SIDEBAR_RINGKAS_STORAGE_KEY, next ? '1' : '0')
        } catch {
            // Abaikan bila penyimpanan browser tidak tersedia.
        }
    }
    // D7: hanya FULL_ADMIN yang memicu request ringkasan (role read-only tidak punya aksi di daftar kerja).
    const perluDilengkapi = usePerluDilengkapiCount({ enabled: isAdminRole })
    // Hanya administrator yang dapat menjadi penyetuju surat keluar.
    const persetujuanMenunggu = usePersetujuanMenungguCount({ enabled: isAdminRole })
    // Permohonan akses dan akun baru diputuskan Super Admin; email dimatikan,
    // jadi lencana inilah yang memberi tahu ada yang menunggu.
    const menungguKeputusan = useMenungguKeputusanCount({ enabled: userRole === 'super_admin' })
    const lencanaMenu = (item) => {
        if (item.badge === 'persetujuanMenunggu') {
            return { jumlah: persetujuanMenunggu.total, keterangan: 'menunggu keputusan Anda', tautan: item.url }
        }
        if (item.badge === 'perluDilengkapi') {
            return { jumlah: perluDilengkapi.total, keterangan: 'perlu dilengkapi', tautan: TAUTAN_PERLU_DILENGKAPI }
        }
        if (item.badge === 'permohonanAkses') {
            return { jumlah: menungguKeputusan.permohonanAkses, keterangan: 'permohonan menunggu keputusan', tautan: TAUTAN_PERMOHONAN_AKSES }
        }
        if (item.badge === 'akunBaru') {
            return { jumlah: menungguKeputusan.akunBaru, keterangan: 'akun menunggu persetujuan', tautan: TAUTAN_AKUN_MENUNGGU }
        }
        return { jumlah: 0, keterangan: '' }
    }

    useEffect(() => {
        setOpenMobile(false)
    }, [location.pathname, setOpenMobile])

    // Check if a menu item is visible to the current user
    const isAllowed = (item) => {
        if (item.feature && !features[item.feature]) return false
        if (item.capability && !capabilities[item.capability]) return false
        if (item.optionalModule && capabilities[item.optionalModule] === false) return false
        if (!item.allowedRoles) return true
        return item.allowedRoles.includes(userRole)
    }

    const isActive = (url) => {
        if (url === '/') return location.pathname === '/'
        return location.pathname === url || location.pathname.startsWith(`${url}/`)
    }

    const isParentActive = (item) => {
        if (item.subItems) {
            return (item.url && isActive(item.url)) || item.subItems.some(sub => isActive(sub.url))
        }
        return isActive(item.activePrefix || item.url)
    }

    const daftarGrup = aktifRingkas ? menuRingkasHarian : menuGroups

    return (
        <Sidebar collapsible="icon">
            <SidebarHeader className="border-b border-sidebar-border">
                <div className="flex items-center gap-2.5 px-2 py-2.5">
                    <img
                        src="/logo-simsa-96.png"
                        alt=""
                        className="h-8 w-8 shrink-0 rounded-md bg-card p-1 ring-1 ring-sidebar-border"
                    />
                    <div className="flex min-w-0 flex-col group-data-[collapsible=icon]:hidden">
                        <span className="truncate text-sm font-semibold leading-none tracking-tight">{appConfig.shortName}</span>
                        <span className="mt-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">Ditjen PTPP</span>
                    </div>
                </div>
            </SidebarHeader>

            <SidebarContent>
                <nav aria-label="Navigasi utama" className="flex min-h-0 flex-1 flex-col">
                {isAdminRole && (
                    <div className="px-2 pt-2 group-data-[collapsible=icon]:hidden">
                        <button
                            type="button"
                            aria-pressed={aktifRingkas}
                            onClick={ubahModeRingkas}
                            className="flex w-full items-center gap-2 rounded-md border border-sidebar-border/80 bg-sidebar-accent/40 px-2.5 py-1.5 text-xs font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                            <span className="truncate">{aktifRingkas ? 'Tampilkan semua menu' : 'Mode ringkas (4 menu)'}</span>
                        </button>
                    </div>
                )}
                {daftarGrup
                    .filter(group => !group.allowedRoles || group.allowedRoles.includes(userRole))
                    .map((group, groupIndex) => {
                        const visibleItems = group.items
                            .filter(isAllowed)
                            .map((item) => item.subItems
                                ? { ...item, subItems: item.subItems.filter(isAllowed) }
                                : item)
                            .filter((item) => !item.subItems || item.subItems.length > 0)
                        if (visibleItems.length === 0) return null
                        return (
                            <SidebarSection key={group.label} label={group.label} primary={groupIndex < 2} active={visibleItems.some(isParentActive)} pathname={location.pathname} compact={state === 'collapsed' && !isMobile}>
                                <SidebarGroupContent>
                                    <SidebarMenu>
                                        {visibleItems.map((item) => (
                                            item.subItems ? (
                                                <CollapsiblePerHalaman key={item.title} asChild aktif={isParentActive(item)} pathname={location.pathname} className="group/collapsible">
                                                    <SidebarMenuItem>
                                                        <CollapsibleTrigger asChild>
                                                            <SidebarMenuButton tooltip={item.title} isActive={isParentActive(item)}>
                                                                <item.icon className="h-4 w-4" />
                                                                <span className="font-medium">{item.title}</span>
                                                                <ChevronDown className="ml-auto h-3 w-3 transition-transform group-data-[state=open]/collapsible:rotate-180 opacity-70" />
                                                            </SidebarMenuButton>
                                                        </CollapsibleTrigger>
                                                        <CollapsibleContent>
                                                            <SidebarMenuSub>
                                                                {item.subItems.map((subItem) => {
                                                                    const menungguPersetujuan = subItem.badge === 'persetujuanMenunggu'
                                                                    const jumlah = subItem.badge === 'perluDilengkapi' ? perluDilengkapi.total
                                                                        : menungguPersetujuan ? persetujuanMenunggu.total : 0
                                                                    return (
                                                                        <SidebarMenuSubItem key={subItem.title}>
                                                                            <SidebarMenuSubButton asChild isActive={isActive(subItem.url)}>
                                                                                <Link
                                                                                    to={jumlah > 0 && subItem.badge === 'perluDilengkapi' ? TAUTAN_PERLU_DILENGKAPI : subItem.url}
                                                                                    aria-current={isActive(subItem.url) ? 'page' : undefined}
                                                                                    aria-label={jumlah > 0 ? `${subItem.title} (${jumlah} ${menungguPersetujuan ? 'menunggu keputusan Anda' : 'perlu dilengkapi'})` : undefined}
                                                                                >
                                                                                    {subItem.title}
                                                                                    {jumlah > 0 && (
                                                                                        <Badge variant="secondary" aria-hidden="true" className="ml-auto h-5 min-w-5 px-1.5 text-xs">
                                                                                            {formatJumlahBadge(jumlah)}
                                                                                        </Badge>
                                                                                    )}
                                                                                </Link>
                                                                            </SidebarMenuSubButton>
                                                                        </SidebarMenuSubItem>
                                                                    )
                                                                })}
                                                            </SidebarMenuSub>
                                                        </CollapsibleContent>
                                                    </SidebarMenuItem>
                                                </CollapsiblePerHalaman>
                                            ) : (
                                                <SidebarMenuItem key={item.title}>
                                                    <SidebarMenuButton asChild tooltip={item.title} isActive={isParentActive(item)}>
                                                        <Link
                                                            to={lencanaMenu(item).jumlah > 0 ? lencanaMenu(item).tautan : item.url}
                                                            aria-current={isParentActive(item) ? 'page' : undefined}
                                                            aria-label={lencanaMenu(item).jumlah > 0 ? `${item.title} (${lencanaMenu(item).jumlah} ${lencanaMenu(item).keterangan})` : undefined}
                                                        >
                                                            <item.icon className="h-4 w-4" />
                                                            <span className="font-medium">{item.title}</span>
                                                            {lencanaMenu(item).jumlah > 0 && (
                                                                <Badge variant="secondary" aria-hidden="true" className="ml-auto h-5 min-w-5 px-1.5 text-xs">
                                                                    {formatJumlahBadge(lencanaMenu(item).jumlah)}
                                                                </Badge>
                                                            )}
                                                        </Link>
                                                    </SidebarMenuButton>
                                                </SidebarMenuItem>
                                            )
                                        ))}
                                    </SidebarMenu>
                                </SidebarGroupContent>
                            </SidebarSection>
                        )
                    })}

                <SidebarGroup className="mt-auto">
                    <SidebarGroupContent>
                        <SidebarMenu>
                            <SidebarMenuItem>
                                <SidebarMenuButton asChild tooltip="Panduan Pengguna" isActive={isActive('/panduan')}>
                                    <Link to="/panduan" aria-current={isActive('/panduan') ? 'page' : undefined}>
                                        <BookOpen className="h-4 w-4" />
                                        <span>Panduan</span>
                                    </Link>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        </SidebarMenu>
                    </SidebarGroupContent>
                </SidebarGroup>
                </nav>
            </SidebarContent>

            <SidebarFooter className="border-t border-sidebar-border/50 p-4">
                <div className="flex flex-col items-start gap-1.5 group-data-[collapsible=icon]:hidden">
                    <div className="text-xs font-medium text-muted-foreground">{appConfig.name} v1.0.0</div>
                    <Badge variant="outline" className="h-6 px-2 text-xs text-sidebar-foreground/75">
                        {appConfig.usageBadge}
                    </Badge>
                </div>
            </SidebarFooter>
        </Sidebar>
    )
}

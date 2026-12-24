import { lazy, Suspense, useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useReducedMotion } from '@/hooks/use-reduced-motion'
import { usePersetujuanMenungguCount } from '@/hooks/use-persetujuan-menunggu-count'
import { useMenungguKeputusanCount } from '@/hooks/use-menunggu-keputusan-count'
import {
    MailOpen, Send, Archive, AlertTriangle, Clock, Loader2, RefreshCw, Plus,
    FolderArchive, ArrowRight, Building2, CalendarClock, FileBarChart, Inbox, ArrowUpRight, Search,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { useNavigate, useLocation } from 'react-router-dom'
import dashboardService from '@/services/dashboard.service'
import { useDaftarUnitKerja } from '@/hooks/use-daftar-unit-kerja'
import { GagalMuatUnitKerja } from '@/components/GagalMuatUnitKerja'
import { DashboardSkeleton } from '@/components/skeletons'
import { useAuth } from '@/context/AuthContext'
import { useAppConfig } from '@/context/app-config-context'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PageHeader } from '@/components/PageHeader'
import appConfig from '@/lib/app-config'
import { resolveEffectiveUnitKerjaId } from '@/lib/unit-kerja-scope'
import { useNamaUnitKerja } from '@/hooks/use-nama-unit-kerja'
import { kelompokSiklusArsip } from '@/lib/kelompok-siklus-arsip'
import { useWarnaGrafik } from '@/hooks/use-warna-grafik'
import { buatOpsiGrafikDasar } from '@/lib/opsi-grafik'
import { TabelDataGrafik } from '@/components/TabelDataGrafik'
import { muatHalaman } from '@/lib/muat-halaman'
import { DashboardPrioritySection, DashboardSecondaryWidgets } from '@/components/dashboard/DashboardSecondaryWidgets'
import { MulaiCepatHarian } from '@/components/dashboard/MulaiCepatHarian'
import { MejaKerja } from '@/components/dashboard/MejaKerja'

// Chart.js dimuat terpisah: kartu statistik dan daftar tampil tanpa menunggu
// berkas grafik (components/dashboard/GrafikDashboard.jsx) maupun tab Pengawasan.
const GrafikDashboard = lazy(muatHalaman(() => import('@/components/dashboard/GrafikDashboard')))
const DashboardPengawasan = lazy(muatHalaman(() => import('@/components/dashboard/DashboardPengawasan')))

function Grafik(props) {
    return (
        <Suspense fallback={<div aria-hidden="true" className="h-full min-h-[150px] w-full animate-pulse rounded-md bg-muted/40" />}>
            <GrafikDashboard {...props} />
        </Suspense>
    )
}

const FOCUS_REFRESH_MIN_INTERVAL_MS = 60_000

export default function Dashboard() {
    const navigate = useNavigate()
    const location = useLocation()
    const { user, canWrite } = useAuth()
    const { capabilities } = useAppConfig()
    const advancedWorkflowsEnabled = capabilities.advancedArchiveWorkflows !== false
    const isAdmin = canWrite()
    const persetujuanMenunggu = usePersetujuanMenungguCount({ enabled: isAdmin })
    const menungguKeputusan = useMenungguKeputusanCount({ enabled: user?.role === 'super_admin' })
    const reducedMotion = useReducedMotion()
    const warnaGrafik = useWarnaGrafik()
    const chartOptions = useMemo(
        () => buatOpsiGrafikDasar(warnaGrafik, { reducedMotion }),
        [warnaGrafik, reducedMotion],
    )
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState(null)
    const [widgetError, setWidgetError] = useState(null)
    const [refreshing, setRefreshing] = useState(false)
    const [displayScope, setDisplayScope] = useState(null)
    const requestGeneration = useRef(0)
    const loadedScope = useRef(null)
    const inFlightLoad = useRef(null)
    const lastLoadedAt = useRef(0)
    const [stats, setStats] = useState(null)
    const [expiring, setExpiring] = useState([])
    const [recentActivity, setRecentActivity] = useState([])
    const [unitKerjaStats, setUnitKerjaStats] = useState([])
    const [unitKerjaYear, setUnitKerjaYear] = useState(() => new Date().getFullYear())
    const [widgetData, setWidgetData] = useState(null)
    const { daftar: unitKerjaList, gagal: unitKerjaGagal, cobaLagi: muatUlangUnitKerja } = useDaftarUnitKerja(user?.role === 'super_admin')
    const isSuperAdmin = user?.role === 'super_admin'
    const effectiveUserUnitKerjaId = resolveEffectiveUnitKerjaId(user)
    const [selectedUnitKerja, setSelectedUnitKerja] = useState(() => {
        if (!user) return undefined
        return isSuperAdmin ? 'all' : (effectiveUserUnitKerjaId || 'none')
    })
    const isInitializedRef = useRef(false)
    const lastLocationKeyRef = useRef(location.key)

    const userScopeKey = user ? `${user.id || ''}:${isSuperAdmin}:${effectiveUserUnitKerjaId || ''}` : ''
    const [prevUserScopeKey, setPrevUserScopeKey] = useState(userScopeKey)
    if (prevUserScopeKey !== userScopeKey) {
        setPrevUserScopeKey(userScopeKey)
        if (user) {
            setSelectedUnitKerja(isSuperAdmin ? 'all' : (effectiveUserUnitKerjaId || 'none'))
        }
    }
    const namaUnitSaya = useNamaUnitKerja(isSuperAdmin ? '' : effectiveUserUnitKerjaId)
    const requestedUnit = isSuperAdmin ? selectedUnitKerja : (effectiveUserUnitKerjaId || 'none')
    const actionUnit = isSuperAdmin ? (selectedUnitKerja === 'all' ? '' : selectedUnitKerja) : effectiveUserUnitKerjaId
    const overdueParams = new URLSearchParams({ status: 'overdue' })
    if (actionUnit) overdueParams.set('unitKerjaId', actionUnit)
    const overdueCount = widgetData?.lendingOverview?.overdue
    const kelompokSiklus = useMemo(
        () => kelompokSiklusArsip(widgetData?.archiveLifecycle),
        [widgetData?.archiveLifecycle],
    )
    const hasOverdueCount = !error && !widgetError && Number.isFinite(overdueCount) && overdueCount >= 0
    const scopeKey = user && requestedUnit !== undefined
        ? JSON.stringify([user.id, user.role, requestedUnit]) : null

    const loadDashboardData = useCallback(async (silent = false) => {
        if (scopeKey === null) return
        const pending = inFlightLoad.current
        if (pending?.scopeKey === scopeKey && pending.generation === requestGeneration.current) {
            return pending.promise
        }
        const generation = ++requestGeneration.current
        const sameScope = loadedScope.current === scopeKey
        setLoading(!silent || !sameScope)
        setRefreshing(true)
        setError(null)
        setWidgetError(null)
        const unitKerjaId = (requestedUnit === 'all' || requestedUnit === 'none') ? null : requestedUnit
        const comparisonYear = new Date().getFullYear()
        try {
            const promise = Promise.allSettled([
                Promise.all([
                    dashboardService.getStats(unitKerjaId),
                    dashboardService.getExpiringArchives(unitKerjaId, 90),
                    dashboardService.getUnitKerjaComparison(unitKerjaId, comparisonYear),
                    dashboardService.getRecentActivity(unitKerjaId, 8),
                ]),
                dashboardService.getWidgetData(unitKerjaId),
            ])
            inFlightLoad.current = { scopeKey, generation, promise }
            const [core, widgets] = await promise
            if (generation !== requestGeneration.current) return
            if (core.status === 'rejected') throw core.reason
            const [statsResult, expiringResult, comparisonResult, recentResult] = core.value
            setStats(statsResult)
            setExpiring(expiringResult)
            setUnitKerjaStats(comparisonResult || [])
            setUnitKerjaYear(comparisonYear)
            setRecentActivity(recentResult || [])
            if (widgets.status === 'fulfilled' && widgets.value) {
                setWidgetData(widgets.value)
            } else {
                setWidgetData(previous => sameScope ? previous : null)
                setWidgetError(sameScope
                    ? 'Ringkasan tambahan gagal diperbarui. Data terakhir yang tersedia masih ditampilkan.'
                    : 'Ringkasan tambahan belum tersedia. Muat ulang untuk melihat siklus, peminjaman, penyimpanan, dan pelaporan arsip.')
            }
            loadedScope.current = scopeKey
            lastLoadedAt.current = Date.now()
            setDisplayScope(scopeKey)
        } catch (err) {
            if (generation !== requestGeneration.current) return
            console.error('Failed to load dashboard data:', err)
            setError(sameScope
                ? 'Pembaruan ringkasan gagal. Data terakhir yang berhasil dimuat masih ditampilkan dan belum diperbarui.'
                : 'Gagal memuat data dashboard.')
            if (!sameScope) {
                setStats(null)
                setWidgetData(null)
            }
        } finally {
            if (inFlightLoad.current?.generation === generation) {
                inFlightLoad.current = null
            }
            if (generation === requestGeneration.current) {
                setLoading(false)
                setRefreshing(false)
            }
        }
    }, [scopeKey, requestedUnit])

    const refreshData = useCallback(() => loadDashboardData(true), [loadDashboardData])

    useEffect(() => {
        if (scopeKey !== null) {
            isInitializedRef.current = true
            loadDashboardData()
        }
        return () => { requestGeneration.current += 1 }
    }, [scopeKey, loadDashboardData])

    useEffect(() => {
        if (lastLocationKeyRef.current === location.key) return
        lastLocationKeyRef.current = location.key

        if (isInitializedRef.current && user && selectedUnitKerja !== undefined) {
            refreshData()
        }
    }, [location.key, user, selectedUnitKerja, refreshData])

    useEffect(() => {
        const refreshIfStale = () => {
            if (!isInitializedRef.current || !user || selectedUnitKerja === undefined) return
            if (Date.now() - lastLoadedAt.current < FOCUS_REFRESH_MIN_INTERVAL_MS) return
            refreshData()
        }
        const handleFocus = () => refreshIfStale()
        const handleVisibility = () => {
            if (document.visibilityState === 'visible') refreshIfStale()
        }

        window.addEventListener('focus', handleFocus)
        document.addEventListener('visibilitychange', handleVisibility)

        return () => {
            window.removeEventListener('focus', handleFocus)
            document.removeEventListener('visibilitychange', handleVisibility)
        }
    }, [user, selectedUnitKerja, refreshData])

    const expiringByUrgency = useMemo(() => ({
        critical: expiring.filter(e => e.daysLeft <= 15),
        warning: expiring.filter(e => e.daysLeft > 15 && e.daysLeft <= 30),
        info: expiring.filter(e => e.daysLeft > 30),
    }), [expiring])

    const chartData = useMemo(() => (stats ? {
        labels: (stats.monthlyTrend || []).map(m => m.month),
        datasets: [
            {
                label: 'Surat Masuk',
                data: (stats.monthlyTrend || []).map(m => m.masuk ?? 0),
                borderColor: '#10b981',
                backgroundColor: 'rgba(16, 185, 129, 0.1)',
                fill: true,
                tension: 0.4,
                pointBackgroundColor: '#fff',
                pointBorderColor: '#10b981',
                pointHoverBackgroundColor: '#10b981',
                pointHoverBorderColor: '#fff',
            },
            {
                label: 'Surat Keluar',
                data: (stats.monthlyTrend || []).map(m => m.keluar ?? 0),
                borderColor: '#eab308',
                backgroundColor: 'rgba(234, 179, 8, 0.1)',
                fill: true,
                tension: 0.4,
                pointBackgroundColor: '#fff',
                pointBorderColor: '#eab308',
                pointHoverBackgroundColor: '#eab308',
                pointHoverBorderColor: '#fff',
            },
        ],
    } : null), [stats])

    const unitKerjaChartData = useMemo(() => ({
        labels: (unitKerjaStats || []).map(u => {
            const name = (u.name || '').replace('Direktorat ', '').replace('Dit. ', '')
            return name.length > 20 ? name.substring(0, 20) + '...' : name
        }),
        datasets: [
            {
                label: 'Surat Masuk',
                data: (unitKerjaStats || []).map(u => u.masuk ?? 0),
                backgroundColor: '#10b981',
                borderRadius: 4,
            },
            {
                label: 'Surat Keluar',
                data: (unitKerjaStats || []).map(u => u.keluar ?? 0),
                backgroundColor: '#eab308',
                borderRadius: 4,
            },
        ],
    }), [unitKerjaStats])

    const unitKerjaChartOptions = useMemo(() => ({
        ...chartOptions,
        indexAxis: 'y',
        scales: {
            ...chartOptions?.scales,
            y: {
                ...chartOptions?.scales?.y,
                ticks: {
                    ...chartOptions?.scales?.y?.ticks,
                    font: { size: 12 },
                    callback: function (value) {
                        const label = this.getLabelForValue(value)
                        return label.length > 20 ? label.substring(0, 20) + '...' : label
                    },
                },
            },
        },
    }), [chartOptions])

    const statCards = useMemo(() => (stats ? [
        { label: 'Surat Masuk', value: stats.totalMasuk ?? 0, change: stats.masukBulanIni ?? null, icon: MailOpen, color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-100/50 dark:bg-emerald-500/15' },
        { label: 'Surat Keluar', value: stats.totalKeluar ?? 0, change: stats.keluarBulanIni ?? null, icon: Send, color: 'text-yellow-600 dark:text-yellow-400', bg: 'bg-yellow-100/50 dark:bg-yellow-500/15' },
        { label: 'Total Arsip', value: stats.totalArsip ?? 0, change: null, icon: Archive, color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-100/50 dark:bg-blue-500/15' },
        { label: 'Arsip Masuk', value: stats.arsipMasuk || 0, change: null, icon: Inbox, color: 'text-teal-600 dark:text-teal-400', bg: 'bg-teal-100/50 dark:bg-teal-500/15' },
        { label: 'Arsip Keluar', value: stats.arsipKeluar || 0, change: null, icon: ArrowUpRight, color: 'text-indigo-600 dark:text-indigo-400', bg: 'bg-indigo-100/50 dark:bg-indigo-500/15' },
        { label: 'Arsip Lainnya', value: stats.arsipLainnya || 0, change: null, icon: FolderArchive, color: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-100/50 dark:bg-violet-500/15' },
        { label: 'Perlu Telaah Retensi', value: expiringByUrgency.critical.length, change: null, icon: AlertTriangle, color: 'text-red-600 dark:text-red-400', bg: 'bg-red-100/50 dark:bg-red-500/15' },
    ] : []), [stats, expiringByUrgency.critical.length])

    if (loading || (stats && displayScope !== scopeKey)) {
        return <DashboardSkeleton />
    }

    if (error && !stats) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[400px] gap-6 animate-in fade-in zoom-in duration-500">
                <div className="p-4 bg-red-50 dark:bg-red-500/15 rounded-full">
                    <AlertTriangle className="h-12 w-12 text-red-500 dark:text-red-400" />
                </div>
                <div className="text-center space-y-2">
                    <h1 className="font-semibold text-lg text-foreground">Gagal Memuat Data</h1>
                    <p className="text-muted-foreground max-w-[300px]">{error}</p>
                </div>
                <Button onClick={() => loadDashboardData()} className="gap-2">
                    <RefreshCw className="h-4 w-4" aria-hidden="true" /> Coba Lagi
                </Button>
            </div>
        )
    }

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-6 duration-700">
            <PageHeader
                title={`Halo, ${user?.name?.split(' ')[0] || 'Pengguna'}`}
                description={`${appConfig.name} — ringkasan surat dan arsip unit kerja Anda hari ini.`}
                actions={
                    <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:items-end">
                        <Badge variant="outline" className="w-fit self-start sm:self-end">
                            {appConfig.usageBadge}
                        </Badge>
                        <div className="flex items-center gap-2 text-sm text-muted-foreground">
                            <CalendarClock className="h-4 w-4 shrink-0" />
                            <span>{new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
                        </div>
                        {unitKerjaGagal && unitKerjaList.length === 0 && <GagalMuatUnitKerja onCobaLagi={muatUlangUnitKerja} />}
                        {isSuperAdmin && unitKerjaList.length > 0 && (
                            <Select value={selectedUnitKerja} onValueChange={setSelectedUnitKerja}>
                                <SelectTrigger aria-label="Unit kerja Dashboard" className="h-9 w-full sm:w-[260px]">
                                    <SelectValue placeholder="Pilih Unit Kerja" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Semua Unit Kerja</SelectItem>
                                    {unitKerjaList.map(uk => (
                                        <SelectItem key={uk.id} value={uk.id}>
                                            {uk.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        )}
                        {!isSuperAdmin && selectedUnitKerja !== 'all' && namaUnitSaya && (
                            <Badge variant="muted" className="w-fit gap-1.5 self-start sm:self-end">
                                <Building2 className="h-3 w-3" aria-hidden="true" />
                                <span>{namaUnitSaya}</span>
                            </Badge>
                        )}
                    </div>
                }
            />

            <section aria-label="Tindakan utama" className="flex flex-wrap gap-2">
                {isAdmin ? <>
                    <Button onClick={() => navigate('/surat/masuk/tambah')}><MailOpen aria-hidden="true" className="mr-2 h-4 w-4" />Catat Surat Masuk</Button>
                    <Button variant="outline" onClick={() => navigate('/surat/keluar/tambah')}><Send aria-hidden="true" className="mr-2 h-4 w-4" />Catat Surat Keluar</Button>
                    <Button variant="outline" onClick={() => navigate('/distribusi')}><Inbox aria-hidden="true" className="mr-2 h-4 w-4" />Disposisi Masuk</Button>
                    <Button variant="outline" onClick={() => navigate('/surat/keluar/inisiatif')}><Plus aria-hidden="true" className="mr-2 h-4 w-4" />Buat Surat Inisiatif</Button>
                </> : <>
                    <Button variant="outline" onClick={() => navigate('/surat/masuk')}><MailOpen aria-hidden="true" className="mr-2 h-4 w-4" />Lihat Surat Masuk</Button>
                    <Button variant="outline" onClick={() => navigate('/surat/keluar')}><Send aria-hidden="true" className="mr-2 h-4 w-4" />Lihat Surat Keluar</Button>
                </>}
                <Button variant="outline" onClick={() => navigate('/surat/lacak')}><Search aria-hidden="true" className="mr-2 h-4 w-4" />Lacak Surat</Button>
                <Button variant={isAdmin ? 'outline' : 'default'} onClick={() => navigate('/arsip/masuk')}><Archive aria-hidden="true" className="mr-2 h-4 w-4" />Cari Arsip</Button>
                <Button variant="outline" onClick={() => navigate('/laporan')}><FileBarChart aria-hidden="true" className="mr-2 h-4 w-4" />Laporan</Button>
                {isAdmin && capabilities.fileUploads && capabilities.bulkOcr !== false && <Button variant="outline" onClick={() => navigate('/bulk-upload')}><FolderArchive aria-hidden="true" className="mr-2 h-4 w-4" />Unggah Massal</Button>}
            </section>

            <MejaKerja aktif={isAdmin} peran={user?.role} />

            <MulaiCepatHarian isAdmin={isAdmin} onNavigate={navigate} />

            {refreshing && <p role="status" className="text-sm text-muted-foreground">Memperbarui ringkasan unit kerja…</p>}
            {(error || widgetError) && <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-4">
                <p className="text-sm">{error || widgetError}</p>
                <Button variant="outline" className="mt-3" disabled={refreshing} onClick={refreshData}>Coba lagi memuat ringkasan</Button>
            </div>}

            <Tabs defaultValue="overview" className="space-y-6">
                <TabsList className="bg-muted/50 p-1 rounded-xl">
                    <TabsTrigger value="overview" className="rounded-lg">Ringkasan</TabsTrigger>
                    {isSuperAdmin && <TabsTrigger value="supervision" className="rounded-lg">Pengawasan</TabsTrigger>}
                </TabsList>

                <TabsContent value="overview" className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-500">
                    {isAdmin && (
                        <DashboardPrioritySection
                            hasOverdueCount={hasOverdueCount}
                            overdueCount={overdueCount}
                            isSuperAdmin={isSuperAdmin}
                            actionUnit={actionUnit}
                            overdueParams={overdueParams}
                            persetujuanMenungguTotal={persetujuanMenunggu.total}
                            permohonanAksesCount={menungguKeputusan.permohonanAkses}
                            akunBaruCount={menungguKeputusan.akunBaru}
                        />
                    )}

                    <div className="grid gap-3 sm:gap-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-7">
                        {statCards.map((stat, i) => (
                            <Card key={stat.label} className="min-w-0 card-hover border-transparent shadow-sm hover:shadow-lg transition-all" style={{ animationDelay: `${i * 80}ms` }}>
                                <CardContent className="p-4 sm:p-5 lg:p-6">
                                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3 sm:mb-4">
                                        <div className={`p-2 sm:p-2.5 rounded-xl ${stat.bg}`}>
                                            <stat.icon className={`h-4 w-4 sm:h-5 sm:w-5 ${stat.color}`} />
                                        </div>
                                        {stat.change !== null && (
                                            <Badge variant="outline" className={`font-normal text-xs ${typeof stat.change === 'number' && stat.change > 0 ? 'text-green-800 dark:text-green-200 bg-green-50 dark:bg-green-500/15 border-green-200 dark:border-green-500/30' : 'text-muted-foreground'}`}>
                                                {typeof stat.change === 'number' && stat.change > 0 ? '+' : ''}{stat.change} bln ini
                                            </Badge>
                                        )}
                                    </div>
                                    <div className="flex flex-col gap-0.5 sm:gap-1">
                                        <p className="text-xl sm:text-2xl font-bold tracking-tight">{(stat.value ?? 0).toLocaleString('id-ID')}</p>
                                        <p className="text-xs sm:text-sm text-muted-foreground font-medium">{stat.label}</p>
                                    </div>
                                </CardContent>
                            </Card>
                        ))}
                    </div>

                    <div className="grid gap-6 lg:grid-cols-5">
                        <div className="min-w-0 lg:col-span-3 space-y-6">
                            <Card className="min-w-0 shadow-sm border-border/60">
                                <CardHeader className="flex flex-row items-center justify-between pb-2">
                                    <div>
                                        <CardTitle className="text-lg">Analisis Tren Surat</CardTitle>
                                        <CardDescription>Perbandingan surat masuk dan keluar 12 bulan terakhir</CardDescription>
                                    </div>
                                </CardHeader>
                                <CardContent>
                                    <div className="min-w-0 h-[250px] sm:h-[300px] w-full mt-4">
                                        {chartData && (
                                            <Grafik
                                                jenis="garis"
                                                role="img"
                                                aria-label="Grafik perbandingan jumlah surat masuk dan surat keluar selama 12 bulan terakhir"
                                                data={chartData}
                                                options={chartOptions}
                                            />
                                        )}
                                    </div>
                                    {chartData && (
                                        <TabelDataGrafik
                                            judul="Jumlah surat masuk dan surat keluar per bulan, 12 bulan terakhir"
                                            labelKolom="Bulan"
                                            labels={chartData.labels}
                                            datasets={chartData.datasets}
                                        />
                                    )}
                                </CardContent>
                            </Card>

                            <Card className="min-w-0 shadow-sm border-border/60">
                                <CardHeader>
                                    <CardTitle className="text-lg">Perbandingan Unit Kerja</CardTitle>
                                    <CardDescription>Volume surat per unit kerja tahun ini ({unitKerjaYear})</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <div style={{ height: Math.max(200, (unitKerjaStats?.length || 3) * 60) + 'px' }}>
                                        <Grafik
                                            jenis="batang"
                                            role="img"
                                            aria-label={`Grafik volume surat per unit kerja pada tahun ${unitKerjaYear}`}
                                            data={unitKerjaChartData}
                                            options={unitKerjaChartOptions}
                                        />
                                    </div>
                                    <TabelDataGrafik
                                        judul={`Jumlah surat per unit kerja pada tahun ${unitKerjaYear}`}
                                        labelKolom="Unit kerja"
                                        labels={unitKerjaStats.map(u => u.name)}
                                        datasets={unitKerjaChartData.datasets}
                                    />
                                </CardContent>
                            </Card>
                        </div>

                        <div className="min-w-0 lg:col-span-2 space-y-6">
                            <Card className="min-w-0 shadow-sm border-border/60 overflow-hidden flex flex-col min-h-[300px] lg:min-h-[400px]">
                                <CardHeader className="bg-amber-50/50 dark:bg-amber-950/10 border-b border-amber-100 dark:border-amber-900/50 pb-4">
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        <div className="flex items-center gap-2 text-amber-700 dark:text-amber-500">
                                            <AlertTriangle className="h-4 w-4" />
                                            <CardTitle className="text-base">Masa Retensi</CardTitle>
                                        </div>
                                        <Badge variant="outline" className="text-xs border-amber-200 bg-amber-100/50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-200">{expiring.length} Arsip</Badge>
                                    </div>
                                    <CardDescription className="text-xs mt-1">Batas retensi dalam 90 hari; bukan keputusan pemusnahan</CardDescription>
                                </CardHeader>
                                <CardContent className="p-0 flex-1 overflow-y-auto max-h-[400px]">
                                    {expiring.length > 0 ? (
                                        <div className="divide-y divide-border/50">
                                            {expiring.map((item) => (
                                                <button
                                                    key={item.id}
                                                    type="button"
                                                    className="group w-full p-4 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                                                    onClick={() => navigate(`/arsip/detail/${item.id}`)}
                                                >
                                                    <div className="flex items-start gap-3">
                                                        <div className={`mt-1 h-2 w-2 rounded-full shrink-0 ${item.daysLeft <= 15 ? 'bg-red-500 ring-2 ring-red-100'
                                                            : item.daysLeft <= 30 ? 'bg-amber-500 ring-2 ring-amber-100' : 'bg-blue-500 ring-2 ring-blue-100'
                                                            }`} />
                                                        <div className="flex-1 min-w-0 space-y-1">
                                                            <div className="flex flex-wrap items-center justify-between gap-3">
                                                                <p className="text-sm font-medium truncate">{item.kodeKlasifikasi}</p>
                                                                <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${item.daysLeft <= 15 ? 'bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300'
                                                                    : item.daysLeft <= 30 ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                                                                    }`}>
                                                                    {item.daysLeft} hari
                                                                </span>
                                                            </div>
                                                            <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                                                                {item.uraianBerkas || 'Tidak ada uraian'}
                                                            </p>
                                                        </div>
                                                        <ArrowRight className="h-4 w-4 text-muted-foreground opacity-0 -ml-2 group-hover:opacity-100 group-hover:ml-0 transition-all" />
                                                    </div>
                                                </button>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="flex flex-col items-center justify-center h-48 text-center p-4">
                                            <div className="bg-muted p-3 rounded-full mb-3">
                                                <Clock className="h-6 w-6 text-muted-foreground/50" />
                                            </div>
                                            <p className="text-sm font-medium text-muted-foreground">Tidak ada batas retensi terhitung dalam 90 hari pada cakupan ini.</p>
                                        </div>
                                    )}
                                </CardContent>
                                {isAdmin && (
                                    <CardFooter className="p-3 border-t bg-muted/20">
                                        <Button variant="ghost" size="sm" className="w-full text-xs h-8" onClick={() => navigate('/retention')}>
                                            Lihat Semua Jadwal Retensi <ArrowRight className="ml-1 h-3 w-3" />
                                        </Button>
                                    </CardFooter>
                                )}
                            </Card>
                        </div>
                    </div>

                    {recentActivity.length > 0 && (
                        <Card className="min-w-0 shadow-sm border-border/60">
                            <CardHeader className="flex flex-row items-center justify-between pb-2">
                                <div>
                                    <CardTitle className="text-lg">Aktivitas Terbaru</CardTitle>
                                    <CardDescription>Surat masuk dan keluar terbaru</CardDescription>
                                </div>
                            </CardHeader>
                            <CardContent>
                                <div className="divide-y divide-border/50">
                                    {recentActivity.map((item) => (
                                        <button
                                            key={item.id}
                                            type="button"
                                            className="group flex w-full items-center gap-4 rounded-lg px-2 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                            onClick={() => navigate(item.type === 'masuk' ? `/surat/masuk/${item.id}` : `/surat/keluar/${item.id}`)}
                                        >
                                            <div className={`p-2 rounded-lg ${item.type === 'masuk' ? 'bg-emerald-100/50 dark:bg-emerald-500/15' : 'bg-yellow-100/50 dark:bg-yellow-500/15'}`}>
                                                {item.type === 'masuk'
                                                    ? <MailOpen className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                                    : <Send className="h-4 w-4 text-yellow-600 dark:text-yellow-400" />}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm font-medium truncate">{item.nomorSurat || 'Belum bernomor'}</p>
                                                <p className="text-xs text-muted-foreground truncate">{item.perihal || '-'}</p>
                                            </div>
                                            <div className="text-right">
                                                <Badge variant="outline" className={`text-xs ${item.type === 'masuk' ? 'border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15' : 'border-yellow-200 dark:border-yellow-500/30 text-yellow-700 dark:text-yellow-300 bg-yellow-50 dark:bg-yellow-500/15'}`}>
                                                    {item.type === 'masuk' ? 'Masuk' : 'Keluar'}
                                                </Badge>
                                                <p className="text-xs text-muted-foreground mt-1">
                                                    {item.tanggal ? new Date(item.tanggal).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) : '-'}
                                                </p>
                                            </div>
                                            <ArrowRight className="h-4 w-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
                                        </button>
                                    ))}
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    {widgetData && (
                        <DashboardSecondaryWidgets
                            widgetData={widgetData}
                            kelompokSiklus={kelompokSiklus}
                            warnaGrafik={warnaGrafik}
                            reducedMotion={reducedMotion}
                            advancedWorkflowsEnabled={advancedWorkflowsEnabled}
                            isAdmin={isAdmin}
                            onNavigate={navigate}
                            GrafikComponent={Grafik}
                        />
                    )}
                </TabsContent>

                {isSuperAdmin && (
                    <TabsContent value="supervision">
                        <Suspense fallback={
                            <div role="status" className="flex justify-center items-center h-64 gap-2">
                                <Loader2 aria-hidden="true" className="h-8 w-8 animate-spin motion-reduce:animate-none text-primary" />
                                <span>Memuat data pengawasan…</span>
                            </div>
                        }>
                            <DashboardPengawasan />
                        </Suspense>
                    </TabsContent>
                )}
            </Tabs>
        </div>
    )
}

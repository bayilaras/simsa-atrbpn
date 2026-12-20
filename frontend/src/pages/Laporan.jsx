import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/context/AuthContext';
import { reportService } from '@/services/report.service';
import { PageHeader } from '@/components/PageHeader';
import { useRequiredUnitKerjaScope } from '@/hooks/use-required-unit-kerja-scope';
import { RequiredUnitKerjaScope } from '@/components/RequiredUnitKerjaScope';
import { canExportReports } from '@/lib/provisioning-access';
import { BarChart3, Mail, Send, Archive, BookOpen, TrendingUp, Loader2 } from 'lucide-react';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { useWarnaGrafik } from '@/hooks/use-warna-grafik';
import { buatOpsiGrafikDasar } from '@/lib/opsi-grafik';
import { TabelDataGrafik } from '@/components/TabelDataGrafik';
import { GagalMuatDaftar } from '@/components/GagalMuatDaftar';
import { LaporanDataTabs } from '@/components/laporan/LaporanDataTabs';
import {
    Chart as ChartJS,
    CategoryScale,
    LinearScale,
    BarElement,
    Tooltip,
    Legend,
} from 'chart.js';
import { Bar } from 'react-chartjs-2';

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend);

const REPORT_PAGE_SIZE = 50;

const MONTHLY_SERIES = [
    { key: 'masuk', label: 'Surat Masuk', color: '#3b82f6' },
    { key: 'keluar', label: 'Surat Keluar', color: '#10b981' },
];

function monthlyChartData(monthlyTrend = []) {
    return {
        labels: monthlyTrend.map((item) => item.month),
        datasets: MONTHLY_SERIES.map((series) => ({
            label: series.label,
            data: monthlyTrend.map((item) => item[series.key] ?? 0),
            backgroundColor: series.color,
            borderRadius: 4,
            maxBarThickness: 50,
        })),
    };
}

export default function Laporan() {
    const { user } = useAuth();
    const { toast } = useToast();
    const toastRef = useRef(toast);
    useEffect(() => {
        toastRef.current = toast;
    }, [toast]);
    const unitScope = useRequiredUnitKerjaScope(user);
    const unitKerjaId = unitScope.unitKerjaId;
    const canExport = canExportReports(user?.role);
    const reducedMotion = useReducedMotion();
    const warnaGrafik = useWarnaGrafik();
    const monthlyChartOptions = useMemo(
        () => buatOpsiGrafikDasar(warnaGrafik, {
            reducedMotion,
            posisiLegenda: 'bottom',
            tampilkanWarnaTooltip: true,
            bulatSumbuY: true,
        }),
        [warnaGrafik, reducedMotion],
    );

    const [activeTab, setActiveTab] = useState('summary');
    const [loading, setLoading] = useState(false);
    const [exporting, setExporting] = useState(false);

    const [year, setYear] = useState(new Date().getFullYear());
    const [tanggalDari, setTanggalDari] = useState('');
    const [tanggalSampai, setTanggalSampai] = useState('');
    const [arsipType, setArsipType] = useState('all');
    const [mediaType, setMediaType] = useState('all');
    const arsipExportSupported = arsipType === 'all' && mediaType === 'all';
    const [lendingStatus, setLendingStatus] = useState('all');

    const [summaryData, setSummaryData] = useState(null);
    const [summaryScope, setSummaryScope] = useState('');
    const [suratMasukData, setSuratMasukData] = useState(null);
    const [suratKeluarData, setSuratKeluarData] = useState(null);
    const [arsipData, setArsipData] = useState(null);
    const [lendingData, setLendingData] = useState(null);
    const [tabErrors, setTabErrors] = useState({});

    const [pagePositions, setPagePositions] = useState({});
    const pageQueryKeys = {
        'surat-masuk': [unitKerjaId, year, tanggalDari, tanggalSampai].join('|'),
        'surat-keluar': [unitKerjaId, year, tanggalDari, tanggalSampai].join('|'),
        arsip: [unitKerjaId, year, arsipType, mediaType].join('|'),
        peminjaman: [unitKerjaId, lendingStatus, tanggalDari, tanggalSampai].join('|'),
    };
    const pageOf = (tab) => {
        const position = pagePositions[tab];
        return position && position.key === pageQueryKeys[tab] ? position.page : 1;
    };
    const activePage = pageOf(activeTab);

    const years = Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - i);

    const urutanMuat = useRef(0);

    const loadData = useCallback(async () => {
        if (!unitKerjaId) return;
        const urutan = ++urutanMuat.current;
        const terbaru = () => urutan === urutanMuat.current;
        setLoading(true);
        setTabErrors((prev) => ({ ...prev, [activeTab]: false }));
        try {
            switch (activeTab) {
                case 'summary': {
                    const summary = await reportService.getSummaryReport(unitKerjaId, year);
                    if (terbaru()) {
                        setSummaryData(summary);
                        setSummaryScope(`${unitKerjaId}:${year}`);
                    }
                    break;
                }
                case 'surat-masuk': {
                    const masuk = await reportService.getSuratMasukReport({
                        unitKerjaId,
                        year,
                        tanggalDari: tanggalDari || undefined,
                        tanggalSampai: tanggalSampai || undefined,
                        page: activePage,
                        limit: REPORT_PAGE_SIZE,
                    });
                    if (terbaru()) setSuratMasukData(masuk);
                    break;
                }
                case 'surat-keluar': {
                    const keluar = await reportService.getSuratKeluarReport({
                        unitKerjaId,
                        year,
                        tanggalDari: tanggalDari || undefined,
                        tanggalSampai: tanggalSampai || undefined,
                        page: activePage,
                        limit: REPORT_PAGE_SIZE,
                    });
                    if (terbaru()) setSuratKeluarData(keluar);
                    break;
                }
                case 'arsip': {
                    const arsip = await reportService.getArsipReport({
                        unitKerjaId,
                        year,
                        type: arsipType,
                        mediaType,
                        page: activePage,
                        limit: REPORT_PAGE_SIZE,
                    });
                    if (terbaru()) setArsipData(arsip);
                    break;
                }
                case 'peminjaman': {
                    const lending = await reportService.getLendingReport({
                        unitKerjaId,
                        status: lendingStatus,
                        tanggalDari: tanggalDari || undefined,
                        tanggalSampai: tanggalSampai || undefined,
                        page: activePage,
                        limit: REPORT_PAGE_SIZE,
                    });
                    if (terbaru()) setLendingData(lending);
                    break;
                }
            }
        } catch (error) {
            if (!terbaru()) return;
            console.error('Error loading report:', error);
            setTabErrors((prev) => ({ ...prev, [activeTab]: true }));
            toastRef.current({
                title: 'Gagal',
                description: 'Gagal memuat data laporan',
                variant: 'destructive',
            });
        } finally {
            if (terbaru()) setLoading(false);
        }
    }, [activePage, activeTab, arsipType, lendingStatus, mediaType, tanggalDari, tanggalSampai, unitKerjaId, year]);

    const reportPagination = (tab, report) => ({
        page: pageOf(tab),
        total: report?.pagination?.total || 0,
        totalPages: Math.max(1, report?.pagination?.totalPages || 1),
        loading,
        error: tabErrors[tab] ? new Error('Laporan gagal dimuat') : null,
        setPage: (next) => setPagePositions((current) => ({
            ...current,
            [tab]: { key: pageQueryKeys[tab], page: Math.max(1, next) },
        })),
        reload: loadData,
    });
    const rowNumber = (tab, index) => (pageOf(tab) - 1) * REPORT_PAGE_SIZE + index + 1;

    const handleExport = async (type, format) => {
        if (!unitKerjaId) return;
        setExporting(true);
        try {
            const exportParams = type === 'peminjaman'
                ? { unitKerjaId, status: lendingStatus, tanggalDari, tanggalSampai }
                : type === 'arsip'
                    ? { unitKerjaId, year, arsipType, mediaType }
                    : { unitKerjaId, year, tanggalDari, tanggalSampai };
            await reportService.exportReport(type, format, exportParams);
            toast({
                title: 'Berhasil',
                description: `Laporan berhasil diexport ke ${format.toUpperCase()}`,
            });
        } catch (error) {
            console.error('Export error:', error);
            toast({
                title: 'Gagal',
                description: error?.message || 'Gagal mengexport laporan',
                variant: 'destructive',
            });
        } finally {
            setExporting(false);
        }
    };

    useEffect(() => {
        if (!unitKerjaId) return undefined;
        async function runLoad() {
            await loadData();
        }
        void runLoad();
        return undefined;
    }, [loadData, unitKerjaId]);

    const currentSummaryData = summaryScope === `${unitKerjaId}:${year}` ? summaryData : null;
    const dateRangeDisabled = activeTab === 'summary' || activeTab === 'arsip';
    const yearDisabled = activeTab === 'peminjaman';

    const monthlyTrendChart = useMemo(
        () => monthlyChartData(currentSummaryData?.monthlyTrend),
        [currentSummaryData?.monthlyTrend],
    );

    if (!unitKerjaId) {
        return (
            <div className="space-y-6">
                <PageHeader
                    icon={BarChart3}
                    title="Laporan & Statistik"
                    description="Analisis kinerja dan statistik pengelolaan surat dan arsip"
                />
                <RequiredUnitKerjaScope scope={unitScope} disabled={unitScope.loading} />
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <PageHeader
                icon={BarChart3}
                title="Laporan & Statistik"
                description="Analisis kinerja dan statistik pengelolaan surat dan arsip"
            />

            <RequiredUnitKerjaScope scope={unitScope} disabled={loading || exporting} />

            <Card className="border-border/60 shadow-sm hover:shadow-md transition-all duration-200">
                <CardContent className="pt-6">
                    <div className="flex flex-wrap gap-4 items-end">
                        <div className="space-y-2">
                            <Label htmlFor="laporan-tahun" className="text-foreground font-medium">Tahun</Label>
                            <Select value={String(year)} onValueChange={(v) => setYear(Number(v))} disabled={yearDisabled}>
                                <SelectTrigger id="laporan-tahun" className="w-full sm:w-[120px] bg-card border-border focus:ring-ring/20">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {years.map((y) => (
                                        <SelectItem key={y} value={String(y)}>
                                            {y}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="laporan-dari-tanggal" className="text-foreground font-medium">Dari Tanggal</Label>
                            <Input
                                id="laporan-dari-tanggal"
                                type="date"
                                value={tanggalDari}
                                disabled={dateRangeDisabled}
                                onChange={(e) => setTanggalDari(e.target.value)}
                                className="w-full sm:w-[160px] bg-card border-border focus:ring-ring/20"
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="laporan-sampai-tanggal" className="text-foreground font-medium">Sampai Tanggal</Label>
                            <Input
                                id="laporan-sampai-tanggal"
                                type="date"
                                value={tanggalSampai}
                                disabled={dateRangeDisabled}
                                onChange={(e) => setTanggalSampai(e.target.value)}
                                className="w-full sm:w-[160px] bg-card border-border focus:ring-ring/20"
                            />
                        </div>
                        <Button
                            onClick={loadData}
                            disabled={loading}
                            className="shadow-sm transition-all"
                        >
                            {loading ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Memuat…</> : 'Tampilkan Data'}
                        </Button>
                    </div>
                </CardContent>
            </Card>

            <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
                <TabsList className="bg-card/50 backdrop-blur-sm border border-border/60 p-1 h-auto rounded-xl shadow-sm grid w-full grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1">
                    <TabsTrigger value="summary" className="data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm rounded-lg py-2.5 transition-all duration-200">
                        <BarChart3 aria-hidden="true" className="h-4 w-4 mr-2 shrink-0" />
                        <span>Ringkasan</span>
                    </TabsTrigger>
                    <TabsTrigger value="surat-masuk" className="data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm rounded-lg py-2.5 transition-all duration-200">
                        <Mail aria-hidden="true" className="h-4 w-4 mr-2 shrink-0" />
                        <span>Surat Masuk</span>
                    </TabsTrigger>
                    <TabsTrigger value="surat-keluar" className="data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm rounded-lg py-2.5 transition-all duration-200">
                        <Send aria-hidden="true" className="h-4 w-4 mr-2 shrink-0" />
                        <span>Surat Keluar</span>
                    </TabsTrigger>
                    <TabsTrigger value="arsip" className="data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm rounded-lg py-2.5 transition-all duration-200">
                        <Archive aria-hidden="true" className="h-4 w-4 mr-2 shrink-0" />
                        <span>Arsip</span>
                    </TabsTrigger>
                    <TabsTrigger value="peminjaman" className="data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-sm rounded-lg py-2.5 transition-all duration-200">
                        <BookOpen aria-hidden="true" className="h-4 w-4 mr-2 shrink-0" />
                        <span>Peminjaman</span>
                    </TabsTrigger>
                </TabsList>

                <TabsContent value="summary" className="space-y-6">
                    {loading ? (
                        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
                            {[...Array(4)].map((_, i) => (
                                <Skeleton key={i} className="h-32 rounded-xl" />
                            ))}
                        </div>
                    ) : tabErrors.summary && !currentSummaryData ? (
                        <Card className="border-border/60 shadow-sm">
                            <GagalMuatDaftar judul="Ringkasan laporan gagal dimuat" onCobaLagi={loadData} />
                        </Card>
                    ) : currentSummaryData ? (
                        <>
                            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
                                <Card className="border-border/60 shadow-sm hover:shadow-md transition-all duration-200 group">
                                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                        <CardTitle className="text-sm font-medium text-muted-foreground">Surat Masuk</CardTitle>
                                        <div className="p-2 bg-blue-50 dark:bg-blue-500/15 rounded-lg group-hover:bg-blue-100 dark:group-hover:bg-blue-500/15 transition-colors">
                                            <Mail className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                                        </div>
                                    </CardHeader>
                                    <CardContent>
                                        <div className="text-3xl font-bold text-foreground">{currentSummaryData.suratMasuk?.total || 0}</div>
                                        <p className="text-xs text-muted-foreground mt-1 font-medium">
                                            <span className="text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-500/15 px-1.5 py-0.5 rounded-md">
                                                {Math.max((currentSummaryData.suratMasuk?.belumDibalas || 0) - (currentSummaryData.suratMasuk?.sedangDiproses || 0), 0)} belum diproses
                                            </span>
                                            {currentSummaryData.suratMasuk?.sedangDiproses > 0 && (
                                                <span className="ml-1 text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/15 px-1.5 py-0.5 rounded-md">
                                                    {currentSummaryData.suratMasuk.sedangDiproses} sedang diproses
                                                </span>
                                            )}
                                        </p>
                                    </CardContent>
                                </Card>
                                <Card className="border-border/60 shadow-sm hover:shadow-md transition-all duration-200 group">
                                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                        <CardTitle className="text-sm font-medium text-muted-foreground">Surat Keluar</CardTitle>
                                        <div className="p-2 bg-emerald-50 dark:bg-emerald-500/15 rounded-lg group-hover:bg-emerald-100 dark:group-hover:bg-emerald-500/15 transition-colors">
                                            <Send className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                        </div>
                                    </CardHeader>
                                    <CardContent>
                                        <div className="text-3xl font-bold text-foreground">{currentSummaryData.suratKeluar?.total || 0}</div>
                                        <p className="text-xs text-muted-foreground mt-1 font-medium">
                                            <span className="text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/15 px-1.5 py-0.5 rounded-md">
                                                {currentSummaryData.suratKeluar?.diarsipkan || 0} diarsipkan
                                            </span>
                                        </p>
                                    </CardContent>
                                </Card>
                                <Card className="border-border/60 shadow-sm hover:shadow-md transition-all duration-200 group">
                                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                        <CardTitle className="text-sm font-medium text-muted-foreground">Arsip</CardTitle>
                                        <div className="p-2 bg-purple-50 dark:bg-purple-500/15 rounded-lg group-hover:bg-purple-100 dark:group-hover:bg-purple-500/15 transition-colors">
                                            <Archive className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                                        </div>
                                    </CardHeader>
                                    <CardContent>
                                        <div className="text-3xl font-bold text-foreground">{currentSummaryData.arsip?.total || 0}</div>
                                        <p className="text-xs text-muted-foreground mt-1 font-medium">
                                            <span className="text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-500/15 px-1.5 py-0.5 rounded-md">
                                                {currentSummaryData.arsip?.permanen || 0} permanen
                                            </span>
                                        </p>
                                    </CardContent>
                                </Card>
                                <Card className="border-border/60 shadow-sm hover:shadow-md transition-all duration-200 group">
                                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                        <CardTitle className="text-sm font-medium text-muted-foreground">Peminjaman</CardTitle>
                                        <div className="p-2 bg-orange-50 dark:bg-orange-500/15 rounded-lg group-hover:bg-orange-100 dark:group-hover:bg-orange-500/20 transition-colors">
                                            <BookOpen className="h-4 w-4 text-orange-600 dark:text-orange-400" />
                                        </div>
                                    </CardHeader>
                                    <CardContent>
                                        <div className="text-3xl font-bold text-foreground">{currentSummaryData.peminjaman?.total || 0}</div>
                                        <p className="text-xs text-muted-foreground mt-1 font-medium">
                                            <span className="text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-500/15 px-1.5 py-0.5 rounded-md">
                                                {currentSummaryData.peminjaman?.borrowed || 0} aktif dipinjam
                                            </span>
                                        </p>
                                    </CardContent>
                                </Card>
                            </div>

                            <Card className="border-border/60 shadow-sm hover:shadow-md transition-all duration-200">
                                <CardHeader>
                                    <CardTitle className="flex items-center gap-2 text-lg text-foreground">
                                        <span className="p-2 bg-blue-100/50 dark:bg-blue-500/15 rounded-lg inline-flex">
                                            <TrendingUp className="h-5 w-5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                                        </span>
                                        Tren Bulanan {year}
                                    </CardTitle>
                                    <CardDescription>Perbandingan intensitas surat masuk dan keluar per bulan</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <div
                                        className="mt-4 h-[300px] w-full"
                                        role="img"
                                        aria-label={`Grafik perbandingan surat masuk dan surat keluar setiap bulan pada tahun ${year}`}
                                    >
                                        <Bar
                                            data={monthlyTrendChart}
                                            options={monthlyChartOptions}
                                        />
                                    </div>
                                    <TabelDataGrafik
                                        judul={`Jumlah surat masuk dan surat keluar per bulan pada tahun ${year}`}
                                        labelKolom="Bulan"
                                        {...monthlyTrendChart}
                                    />
                                </CardContent>
                            </Card>
                        </>
                    ) : (
                        <div className="flex flex-col items-center justify-center p-12 text-center border-2 border-dashed border-border rounded-xl bg-muted/50">
                            <BarChart3 className="h-12 w-12 text-muted-foreground/40 mb-3" />
                            <h2 className="text-lg font-medium text-foreground">Tidak ada data</h2>
                            <p className="text-muted-foreground max-w-sm mt-1">Belum ada data statistik yang tersedia untuk periode yang dipilih.</p>
                        </div>
                    )}
                </TabsContent>

                <LaporanDataTabs
                    loading={loading}
                    exporting={exporting}
                    canExport={canExport}
                    tabErrors={tabErrors}
                    onRetry={loadData}
                    suratMasukData={suratMasukData}
                    suratKeluarData={suratKeluarData}
                    arsipData={arsipData}
                    lendingData={lendingData}
                    arsipType={arsipType}
                    setArsipType={setArsipType}
                    mediaType={mediaType}
                    setMediaType={setMediaType}
                    arsipExportSupported={arsipExportSupported}
                    lendingStatus={lendingStatus}
                    setLendingStatus={setLendingStatus}
                    rowNumber={rowNumber}
                    reportPagination={reportPagination}
                    onExport={handleExport}
                />
            </Tabs>
        </div>
    );
}

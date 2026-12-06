import { memo } from 'react';
import { Link } from 'react-router-dom';
import {
    Send, Plus, Search, Eye, Edit, Archive, Filter, ChevronDown, ChevronUp, X,
    MailOpen, FolderArchive, RefreshCw, Trash2, FileText, AlertCircle, MoreHorizontal, Building2,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { DatePicker } from '@/components/ui/date-picker';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ExportButton } from '@/components/ExportButton';
import { canExportReports } from '@/lib/provisioning-access';
import { sifatSuratKeluarLabel } from '@/lib/sifat-surat-keluar';
import { JENIS_NASKAH_DINAS } from '@/lib/jenis-naskah';
import { PILIHAN_URUTAN_SURAT } from '@/lib/urutan-daftar-surat';
import { PILIHAN_SARING_PERSETUJUAN } from '@/lib/persetujuan-menunggu';
import { GagalMuatUnitKerja } from '@/components/GagalMuatUnitKerja';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { TableCell, TableRow } from '@/components/ui/table';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
    Pagination,
    PaginationContent,
    PaginationItem,
} from '@/components/ui/pagination';
import { formatTanggalSingkat } from '@/lib/format-tanggal';

const currentYear = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: 10 }, (_, i) => currentYear - i);
const NASKAH_INISIATIF = ['Nota Dinas', 'Surat Edaran', 'Surat Undangan', 'Keputusan', 'Surat Tugas'];
const BARIS_PER_HALAMAN_OPTIONS = [10, 25, 50, 100];

const approvalStatusDisplay = {
    draft: { label: 'Draft', className: 'text-muted-foreground' },
    pending: { label: 'Menunggu Persetujuan', className: 'border-amber-300 bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' },
    approved: { label: 'Disetujui', className: 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' },
    rejected: { label: 'Perlu Perbaikan', className: 'border-red-300 bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300' },
};

// Satu baris tabel. memo: mengetik di pencarian atau mencentang satu baris
// tidak merender ulang 100 baris lainnya; semua properti berupa nilai atau
// fungsi yang stabil antar-render.
export const BarisSuratKeluar = memo(function BarisSuratKeluar({ row, nomor, isAdmin, dapatDipilih, terpilih, onPilih, tampilkanKolomUnit, tampilkanBerkas, onAksi }) {
    return (
        <TableRow className="group hover:bg-muted/30 transition-colors">
            {isAdmin && (
                <TableCell data-label="Pilih">
                    {dapatDipilih && (
                        <Checkbox
                            aria-label={`Pilih surat ${row.nomorSurat || row.perihal || ''}`.trim()}
                            checked={terpilih}
                            onCheckedChange={(nilai) => onPilih(row.id, nilai === true)}
                        />
                    )}
                </TableCell>
            )}
            <TableCell data-label="No." className="text-center font-medium text-muted-foreground text-xs">
                {nomor}
            </TableCell>
            <TableCell data-label="Tanggal" className="text-sm">
                <div className="flex flex-col">
                    <span className="font-medium">{formatTanggalSingkat(row.tanggalSurat)}</span>
                </div>
            </TableCell>
            <TableCell data-label="Nomor Surat">
                <span className="inline-block max-w-full rounded-md border bg-background px-2 py-0.5 font-mono text-xs" style={{ overflowWrap: 'anywhere' }}>
                    {row.nomorSurat}
                </span>
            </TableCell>
            {tampilkanKolomUnit && (
                <TableCell data-label="Unit Kerja" className="text-sm sm:min-w-[160px]">{row.unitKerjaNama || '-'}</TableCell>
            )}
            <TableCell data-label="Perihal">
                <div className="flex flex-col gap-1 sm:min-w-[220px] sm:max-w-[400px] items-end sm:items-start">
                    <Link
                        to={`/surat/keluar/${row.id}`}
                        className="rounded-sm font-semibold sm:line-clamp-2 group-hover:text-primary hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
                        title={row.perihal}
                    >
                        {row.perihal}
                    </Link>
                    <div className="flex flex-wrap items-center justify-end gap-2 text-xs text-muted-foreground sm:justify-start">
                        <span className="sm:max-w-[150px] sm:truncate" title={row.kepada || 'Penerima belum tercatat'}>Kepada: {row.kepada || '-'}</span>
                        {row.naskahDinas && <span className="px-1.5 py-0.5 rounded-full bg-muted/50 border border-border/50 text-xs">{row.naskahDinas}</span>}
                        {row.sifatSurat && row.sifatSurat !== 'biasa' && (
                            <span data-badge="sifat-surat" className="px-1.5 py-0.5 rounded-full text-xs font-medium border bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-500/30">
                                {sifatSuratKeluarLabel(row.sifatSurat)}
                            </span>
                        )}
                    </div>
                </div>
            </TableCell>
            <TableCell data-label="Status">
                <div className="flex flex-wrap justify-end gap-1.5 sm:justify-start">
                    {tampilkanBerkas && row.filePath && (
                        <Badge variant="secondary" className="gap-1 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-200">
                            <FileText className="h-3 w-3" />
                            File
                        </Badge>
                    )}
                    {(row.isBalasan || row.balasanUntuk) && (
                        <Badge data-badge="balasan" variant="outline" className="gap-1 border-orange-200 text-orange-700 dark:text-orange-300 bg-orange-50 dark:bg-orange-500/15">
                            <MailOpen className="h-3 w-3" />
                            Balasan
                        </Badge>
                    )}
                    {row.asalNaskah === 'inisiatif' && (
                        <Badge data-badge="asal-naskah" variant="outline" className="border-emerald-200 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/15">Inisiatif</Badge>
                    )}
                    {row.asalNaskah === 'tindak_lanjut' && (
                        <Badge data-badge="asal-naskah" variant="outline" className="border-sky-200 text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-500/15">Tindak Lanjut</Badge>
                    )}
                    <Badge variant="outline" className="capitalize">
                        {(row.klasifikasiKeamanan || 'terbatas').replaceAll('_', ' ')}
                    </Badge>
                    {row.isArchived ? (
                        <Badge variant="outline" className="border-green-500 text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-500/15">
                            <FolderArchive className="h-3 w-3 mr-1" />
                            Arsip
                        </Badge>
                    ) : (
                        <Badge
                            variant="outline"
                            className={approvalStatusDisplay[row.approvalStatus]?.className || 'text-muted-foreground'}
                        >
                            {approvalStatusDisplay[row.approvalStatus]?.label || 'Draft'}
                        </Badge>
                    )}
                </div>
            </TableCell>
            <TableCell className="text-right">
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-muted" aria-label="Buka menu tindakan surat keluar">
                            <MoreHorizontal className="h-4 w-4" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuItem onClick={() => onAksi('detail', row)}>
                            <Eye className="h-4 w-4 mr-2" /> Detail & File
                        </DropdownMenuItem>
                        {isAdmin && (
                            <>
                                {['draft', 'rejected'].includes(row.approvalStatus || 'draft') && !row.isArchived && (
                                    <DropdownMenuItem onClick={() => onAksi('edit', row)}>
                                        <Edit className="h-4 w-4 mr-2" /> Edit Surat
                                    </DropdownMenuItem>
                                )}
                                {row.approvalStatus === 'approved' && !row.isArchived && (
                                    <DropdownMenuItem onClick={() => onAksi('arsip', row)}>
                                        <Archive className="h-4 w-4 mr-2" /> Arsipkan
                                    </DropdownMenuItem>
                                )}
                                {['draft', 'rejected'].includes(row.approvalStatus || 'draft') && !row.isArchived && (
                                    <>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem onClick={() => onAksi('hapus', row)} className="text-destructive focus:text-destructive focus:bg-destructive/10">
                                            <Trash2 className="h-4 w-4 mr-2" /> Hapus Surat
                                        </DropdownMenuItem>
                                    </>
                                )}
                            </>
                        )}
                    </DropdownMenuContent>
                </DropdownMenu>
            </TableCell>
        </TableRow>
    );
});

export function SuratKeluarHeaderSection({
    isSuperAdmin,
    unitKerjaGagal,
    unitKerjaList,
    onRetryUnitKerja,
    selectedUnitKerja,
    onSelectUnitKerja,
    loading,
    onRefresh,
    isAdmin,
    userRole,
    importActions,
    exportFilters,
    onNavigate,
}) {
    return (
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0 space-y-1">
                <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                    <div className="p-2 bg-emerald-100 dark:bg-emerald-500/15 rounded-lg">
                        <Send className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    Surat Keluar
                </h1>
                <p className="text-muted-foreground">
                    Kelola dan pantau surat keluar unit kerja Anda
                </p>
            </div>
            {/* Unit Kerja Selector for Super Admin */}
            {isSuperAdmin && unitKerjaGagal && unitKerjaList.length === 0 && <GagalMuatUnitKerja onCobaLagi={onRetryUnitKerja} />}
            {isSuperAdmin && unitKerjaList.length > 0 && (
                <div className="w-full space-y-1.5 sm:w-auto">
                    <label htmlFor="surat-keluar-unit-kerja" className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                        <Building2 className="h-4 w-4" aria-hidden="true" /> Unit kerja
                    </label>
                    <Select value={selectedUnitKerja} onValueChange={onSelectUnitKerja}>
                        <SelectTrigger id="surat-keluar-unit-kerja" className="h-9 w-full sm:w-[220px]">
                            <SelectValue placeholder="Pilih Unit Kerja" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">Semua Unit Kerja</SelectItem>
                            {unitKerjaList.map(uk => (
                                <SelectItem key={uk.id} value={uk.id}>{uk.name}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" onClick={onRefresh} disabled={loading} size="sm" className="h-9">
                    <RefreshCw className={`h-3.5 w-3.5 mr-2 ${loading ? 'animate-spin' : ''}`} />
                    Refresh
                </Button>

                {importActions}

                {canExportReports(userRole) && (
                    <ExportButton
                        type="surat-keluar"
                        filters={exportFilters}
                    />
                )}

                {isAdmin && (
                    <div className="flex" role="group" aria-label="Buat surat keluar">
                        <Button asChild size="sm" className="h-9 rounded-r-none shadow-sm">
                            <Link to="/surat/keluar/inisiatif">
                                <Plus className="mr-2 h-3.5 w-3.5" />
                                Buat Surat Inisiatif
                            </Link>
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button size="sm" className="h-9 rounded-l-none border-l border-primary-foreground/20 px-2" aria-label="Pilihan surat keluar lainnya">
                                    <ChevronDown className="h-3.5 w-3.5" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-60">
                                {NASKAH_INISIATIF.map((naskah) => (
                                    <DropdownMenuItem key={naskah} onSelect={() => onNavigate(`/surat/keluar/inisiatif?naskah=${encodeURIComponent(naskah)}`)}>
                                        {naskah}
                                    </DropdownMenuItem>
                                ))}
                                <DropdownMenuItem onSelect={() => onNavigate('/surat/keluar/inisiatif')}>Lainnya…</DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onSelect={() => onNavigate('/surat/keluar/tambah?pilih=referensi')}>Tindak Lanjut Surat Masuk…</DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                )}
            </div>
        </div>
    );
}

export function SuratKeluarPendingBanner({
    pendingCount,
    menungguTakTampil,
    menungguUntukKartu,
    saringPersetujuan,
    onShowAllPending,
}) {
    if (pendingCount <= 0) return null;
    return (
        <Card className="border-amber-300 bg-amber-50/70 dark:bg-amber-500/10">
            <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                    <AlertCircle className="h-5 w-5 text-amber-600" />
                    {pendingCount} surat menunggu keputusan Anda
                </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
                {menungguTakTampil > 0 && (
                    <p className="w-full text-sm text-muted-foreground">
                        {`${menungguTakTampil} surat yang menunggu tidak tampil di daftar di bawah karena tingkat keamanannya di atas kewenangan Anda. Surat itu baru dapat dibuka dan diputus setelah Anda memperoleh persetujuan akses dari Super Admin.`}
                    </p>
                )}
                {menungguUntukKartu.slice(0, 5).map(item => {
                    // Server menyamarkan nomor dan perihal surat yang belum boleh dibaca penyetuju.
                    const label = item.masked
                        ? 'Surat terkendali — perlu persetujuan akses'
                        : `${item.nomorSurat || 'Draft'} — ${item.perihal || 'Tanpa perihal'}`;
                    return (
                        <Button key={item.requestId} asChild size="sm" variant="outline" className="min-w-0 max-w-full">
                            <Link to={`/surat/keluar/${item.suratId}`} title={label}>
                                <span className="truncate">{label}</span>
                            </Link>
                        </Button>
                    );
                })}
                {saringPersetujuan !== 'menunggu_saya' && (
                    <Button size="sm" onClick={onShowAllPending}>
                        Tampilkan semua di daftar
                    </Button>
                )}
            </CardContent>
        </Card>
    );
}

export function SuratKeluarStatsSection({ stats, statsLoading, onRetryStats }) {
    return (
        <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Card className="shadow-sm border-l-4 border-l-emerald-500 card-hover">
                    <CardContent className="p-4 flex items-center justify-between">
                        <div className="space-y-0.5">
                            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Total Surat</p>
                            <p className="text-2xl font-bold">{stats?.total ?? '—'}</p>
                        </div>
                        <div className="p-2.5 bg-emerald-100 dark:bg-emerald-500/15 rounded-full text-emerald-600 dark:text-emerald-400">
                            <Send className="h-5 w-5" />
                        </div>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-orange-500 card-hover">
                    <CardContent className="p-4 flex items-center justify-between">
                        <div className="space-y-0.5">
                            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Belum Diarsipkan</p>
                            <p className="text-2xl font-bold text-orange-600 dark:text-orange-400">{stats ? stats.total - stats.diarsipkan : '—'}</p>
                        </div>
                        <div className="p-2.5 bg-orange-100 dark:bg-orange-500/15 rounded-full text-orange-600 dark:text-orange-400">
                            <AlertCircle className="h-5 w-5" />
                        </div>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-blue-500 card-hover">
                    <CardContent className="p-4 flex items-center justify-between">
                        <div className="space-y-0.5">
                            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Diarsipkan</p>
                            <p className="text-2xl font-bold text-blue-600 dark:text-blue-400">{stats?.diarsipkan ?? '—'}</p>
                        </div>
                        <div className="p-2.5 bg-blue-100 dark:bg-blue-500/15 rounded-full text-blue-600 dark:text-blue-400">
                            <FolderArchive className="h-5 w-5" />
                        </div>
                    </CardContent>
                </Card>
            </div>

            {statsLoading ? <p role="status" className="text-sm text-muted-foreground">Memuat statistik…</p> : !stats && (
                <div role="alert" className="rounded-lg border border-destructive/40 p-3">
                    <p className="text-sm">Statistik belum tersedia. Periksa koneksi dan coba lagi.</p>
                    <Button variant="outline" size="sm" className="mt-2" onClick={onRetryStats}>Coba lagi statistik</Button>
                </div>
            )}
        </>
    );
}

export function SuratKeluarFilterPanel({
    searchTerm,
    onSearchChange,
    urutan,
    onUrutanChange,
    isAdvancedOpen,
    onAdvancedOpenChange,
    hasActiveFilters,
    onClearAllFilters,
    tahun,
    onTahunChange,
    naskahDinas,
    onNaskahDinasChange,
    isAdmin,
    saringPersetujuan,
    onSaringPersetujuanChange,
    tanggalDari,
    onTanggalDariChange,
    tanggalSampai,
    onTanggalSampaiChange,
}) {
    return (
        <div className="flex flex-col space-y-4">
            {/* Search & Filter Controls */}
            <div className="flex flex-col md:flex-row gap-3 md:items-end">
                <div className="min-w-0 flex-1 space-y-1.5">
                    <label htmlFor="surat-keluar-search" className="text-sm font-medium">Cari surat keluar</label>
                    <div className="relative">
                        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            id="surat-keluar-search"
                            placeholder="Cari nomor surat, perihal, atau tujuan..."
                            className="pl-9 bg-background/50 border-input/60 focus:bg-background transition-colors"
                            value={searchTerm}
                            onChange={(e) => onSearchChange(e.target.value)}
                        />
                    </div>
                </div>
                <div className="w-full space-y-1.5 md:w-[220px]">
                    <label htmlFor="surat-keluar-urutan" className="text-sm font-medium">Urutkan</label>
                    <Select value={urutan} onValueChange={onUrutanChange}>
                        <SelectTrigger id="surat-keluar-urutan" className="h-9 bg-background">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {PILIHAN_URUTAN_SURAT.map(pilihan => (
                                <SelectItem key={pilihan.value} value={pilihan.value}>{pilihan.label}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <Collapsible open={isAdvancedOpen} onOpenChange={onAdvancedOpenChange} className="flex-none">
                    <CollapsibleTrigger asChild>
                        <Button variant="outline" className={`gap-2 w-full md:w-auto ${isAdvancedOpen ? 'bg-muted' : ''}`}>
                            <Filter className="h-4 w-4" />
                            <span className="sr-only sm:not-sr-only">Filter</span>
                            {hasActiveFilters && (
                                <Badge variant="secondary" className="ml-0.5 h-5 w-5 p-0 justify-center bg-primary/10 text-primary">
                                    !
                                </Badge>
                            )}
                            {isAdvancedOpen ? <ChevronUp className="h-3 w-3 opacity-50" /> : <ChevronDown className="h-3 w-3 opacity-50" />}
                        </Button>
                    </CollapsibleTrigger>
                </Collapsible>
                {hasActiveFilters && (
                    <Button variant="ghost" size="icon" onClick={onClearAllFilters} className="text-muted-foreground hover:text-destructive shrink-0" aria-label="Hapus semua filter" title="Hapus semua filter">
                        <X className="h-4 w-4" />
                    </Button>
                )}
            </div>

            {/* Advanced Filters Panel */}
            <Collapsible open={isAdvancedOpen}>
                <CollapsibleContent className="pt-2">
                    <div className="bg-muted/30 p-4 rounded-lg border border-border/50 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {/* Tahun */}
                        <div className="space-y-1.5">
                            <label htmlFor="surat-keluar-tahun" className="text-xs font-semibold text-muted-foreground uppercase">Tahun</label>
                            <Select value={tahun} onValueChange={onTahunChange}>
                                <SelectTrigger id="surat-keluar-tahun" className="h-9 bg-background">
                                    <SelectValue placeholder="Semua Tahun" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Semua Tahun</SelectItem>
                                    {YEAR_OPTIONS.map(year => (
                                        <SelectItem key={year} value={String(year)}>{year}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>

                        {/* Naskah Dinas */}
                        <div className="space-y-1.5">
                            <label htmlFor="surat-keluar-jenis" className="text-xs font-semibold text-muted-foreground uppercase">Naskah Dinas</label>
                            <SearchableSelect
                                id="surat-keluar-jenis"
                                ariaLabel="Naskah Dinas"
                                options={[{ value: 'all', label: 'Semua Naskah' }, ...JENIS_NASKAH_DINAS]}
                                value={naskahDinas}
                                onValueChange={onNaskahDinasChange}
                                placeholder="Pilih Naskah"
                                searchPlaceholder=" Cari..."
                                className="h-9"
                            />
                        </div>

                        {/* Persetujuan */}
                        {isAdmin && (
                            <div className="space-y-1.5">
                                <label htmlFor="surat-keluar-persetujuan" className="text-xs font-semibold text-muted-foreground uppercase">Persetujuan</label>
                                <Select value={saringPersetujuan} onValueChange={onSaringPersetujuanChange}>
                                    <SelectTrigger id="surat-keluar-persetujuan" className="h-9 bg-background">
                                        <SelectValue placeholder="Semua surat" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {PILIHAN_SARING_PERSETUJUAN.map(pilihan => (
                                            <SelectItem key={pilihan.value} value={pilihan.value}>{pilihan.label}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        )}

                        {/* Filter Tanggal */}
                        <fieldset className="min-w-0 space-y-1.5 sm:col-span-2">
                            <legend className="text-xs font-semibold text-muted-foreground uppercase">Rentang Tanggal</legend>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <div className="min-w-0 space-y-1.5">
                                    <label htmlFor="surat-keluar-tanggal-dari" className="block text-xs text-muted-foreground">Tanggal dari</label>
                                    <DatePicker
                                        id="surat-keluar-tanggal-dari"
                                        date={tanggalDari}
                                        onDateChange={onTanggalDariChange}
                                        placeholder="Pilih tanggal awal"
                                        className="h-9 bg-background"
                                    />
                                </div>
                                <div className="min-w-0 space-y-1.5">
                                    <label htmlFor="surat-keluar-tanggal-sampai" className="block text-xs text-muted-foreground">Tanggal sampai</label>
                                    <DatePicker
                                        id="surat-keluar-tanggal-sampai"
                                        date={tanggalSampai}
                                        onDateChange={onTanggalSampaiChange}
                                        placeholder="Pilih tanggal akhir"
                                        className="h-9 bg-background"
                                    />
                                </div>
                            </div>
                        </fieldset>
                    </div>
                </CollapsibleContent>
            </Collapsible>
        </div>
    );
}

export function SuratKeluarPaginationFooter({ count, pagination, onLimitChange, onPageChange }) {
    return (
        <div className="border-t border-border/60 p-4 flex flex-col items-center gap-3 sm:flex-row sm:justify-between">
            <div className="order-2 flex flex-wrap items-center gap-3 sm:order-1">
                <p className="text-sm text-muted-foreground">
                    Menampilkan <span className="font-medium text-foreground">{count}</span> dari <span className="font-medium text-foreground">{pagination.total}</span> surat
                </p>
                <div className="flex items-center gap-2">
                    <label htmlFor="surat-keluar-baris" className="text-sm text-muted-foreground">Baris per halaman</label>
                    <Select
                        value={String(pagination.limit)}
                        onValueChange={(nilai) => onLimitChange(Number(nilai))}
                    >
                        <SelectTrigger id="surat-keluar-baris" className="h-8 w-[76px]">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {BARIS_PER_HALAMAN_OPTIONS.map(jumlah => (
                                <SelectItem key={jumlah} value={String(jumlah)}>{jumlah}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            </div>
            {pagination.totalPages > 1 && <div className="order-1 sm:order-2">
                <Pagination>
                    <PaginationContent>
                        <PaginationItem>
                            <Button
                                variant="outline"
                                size="sm"
                                aria-label="Halaman sebelumnya"
                                onClick={() => onPageChange(pagination.page - 1)}
                                disabled={pagination.page <= 1}
                                className="h-8 w-8 p-0 lg:w-auto lg:px-4 lg:gap-2"
                            >
                                <span className="hidden lg:inline">Sebelumnya</span>
                                <span aria-hidden="true" className="lg:hidden">{'<'}</span>
                            </Button>
                        </PaginationItem>
                        <PaginationItem>
                            <span className="flex items-center gap-1 mx-2 text-sm font-medium">
                                Halaman {pagination.page} dari {pagination.totalPages}
                            </span>
                        </PaginationItem>
                        <PaginationItem>
                            <Button
                                variant="outline"
                                size="sm"
                                aria-label="Halaman berikutnya"
                                onClick={() => onPageChange(pagination.page + 1)}
                                disabled={pagination.page >= pagination.totalPages}
                                className="h-8 w-8 p-0 lg:w-auto lg:px-4 lg:gap-2"
                            >
                                <span className="hidden lg:inline">Berikutnya</span>
                                <span aria-hidden="true" className="lg:hidden">{'>'}</span>
                            </Button>
                        </PaginationItem>
                    </PaginationContent>
                </Pagination>
            </div>}
        </div>
    );
}

export function SuratKeluarDeleteDialog({
    open,
    onOpenChange,
    selectedSurat,
    alasanHapus,
    setAlasanHapus,
    sedangMenghapus,
    onConfirm,
}) {
    return (
        <AlertDialog open={open} onOpenChange={(next) => { if (sedangMenghapus) return; onOpenChange(next); if (!next) setAlasanHapus(''); }}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>Hapus Surat Keluar?</AlertDialogTitle>
                    <AlertDialogDescription>
                        Apakah Anda yakin ingin menghapus surat <strong>{selectedSurat?.nomorSurat}</strong>?
                        Surat akan hilang dari semua daftar. Hanya Super Admin yang dapat memulihkannya.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <div className="space-y-1">
                    <Label htmlFor="alasan-hapus-surat-keluar">Alasan penghapusan <span className="text-destructive">*</span></Label>
                    <Textarea
                        id="alasan-hapus-surat-keluar"
                        value={alasanHapus}
                        onChange={(event) => setAlasanHapus(event.target.value)}
                        placeholder="Jelaskan alasan penghapusan surat ini (minimal 10 karakter)..."
                        rows={3}
                    />
                </div>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={sedangMenghapus}>Batal</AlertDialogCancel>
                    <AlertDialogAction
                        onClick={onConfirm}
                        disabled={sedangMenghapus || alasanHapus.trim().length < 10}
                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    >
                        {sedangMenghapus ? 'Menghapus...' : 'Hapus'}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

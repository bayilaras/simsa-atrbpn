import { memo } from 'react';
import { Link } from 'react-router-dom';
import {
    MailOpen, Search, Eye, Edit, Archive, Filter, ChevronDown, ChevronUp, X,
    FolderArchive, Send, Trash2, AlertCircle, MoreHorizontal, CheckCircle2,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { DatePicker } from '@/components/ui/date-picker';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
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
import { kunciSifatSuratMasuk, labelSifatSuratMasuk } from '@/lib/sifat-surat-masuk';
import { JENIS_NASKAH_DINAS } from '@/lib/jenis-naskah';
import { PILIHAN_URUTAN_SURAT_MASUK } from '@/lib/urutan-daftar-surat';
import { formatTanggalSingkat } from '@/lib/format-tanggal';
import { keadaanTindakLanjut, labelSuratSelesai, labelUmurSuratMasuk } from '@/lib/tindak-lanjut-surat-masuk';

const currentYear = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: 10 }, (_, i) => currentYear - i);

// Warna lencana sifat di daftar; Rahasia dan Sangat Rahasia sama-sama merah.
function warnaLencanaSifat(sifatSurat) {
    const kunci = kunciSifatSuratMasuk(sifatSurat);
    if (kunci === 'penting') return 'bg-yellow-50 dark:bg-yellow-500/15 text-yellow-700 dark:text-yellow-300 border-yellow-200';
    if (kunci === 'rahasia' || kunci === 'sangat_rahasia') return 'bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 border-red-200';
    if (kunci === 'terbatas') return 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-200';
    return 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-200';
}

// Tiga keadaan tindak lanjut surat masuk: merah, kuning, hijau.
const TINDAK_LANJUT = {
    belum: { variant: 'danger', label: 'Belum Diproses' },
    // Kuning yang jelas beda dari merah dan hijau; token warning bawaan terlalu kecokelatan di sini.
    proses: {
        variant: 'warning', label: 'Sedang Diproses',
        className: 'border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300',
    },
    sudah: { variant: 'success', label: 'Sudah Dibalas' },
};

// Satu baris tabel. memo: mengetik di kotak pencarian tidak merender ulang
// seluruh baris surat masuk.
export const BarisSuratMasuk = memo(function BarisSuratMasuk({ row, nomor, isAdmin, tampilkanKolomUnit, onAksi }) {
    const keadaan = keadaanTindakLanjut(row);
    // Hanya surat yang belum selesai: sudah berapa lama menunggu.
    const umur = labelUmurSuratMasuk(row);
    return (
        // data-tindak-lanjut memberi garis tepi kiri merah/kuning/hijau (index.css).
        <TableRow data-tindak-lanjut={keadaan} className="group hover:bg-muted/30 transition-colors">
            <TableCell data-label="No." className="text-center font-medium text-muted-foreground text-xs">
                {nomor}
            </TableCell>
            <TableCell data-label="Tanggal" className="text-sm">
                <div className="flex flex-col sm:items-start items-end">
                    <span className="font-medium">{formatTanggalSingkat(row.tanggalSurat)}</span>
                    {row.tanggalDiterima && (
                        <span className="text-xs text-muted-foreground">Diterima {formatTanggalSingkat(row.tanggalDiterima)}</span>
                    )}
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
                        to={`/surat/masuk/${row.id}`}
                        className="rounded-sm font-semibold sm:line-clamp-2 group-hover:text-primary hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
                        title={row.perihal}
                    >
                        {row.perihal}
                    </Link>
                    <div className="flex flex-wrap items-center justify-end gap-2 text-xs text-muted-foreground sm:justify-start">
                        <span className="sm:max-w-[150px] sm:truncate" title={row.dari}>Oleh: {row.dari}</span>
                        {row.jenisSurat && <span className="px-1.5 py-0.5 rounded-full bg-muted/50 border border-border/50 text-xs">{row.jenisSurat}</span>}
                        {kunciSifatSuratMasuk(row.sifatSurat) !== 'biasa' && (
                            <span data-badge="sifat-surat" className={`px-1.5 py-0.5 rounded-full text-xs font-medium border ${warnaLencanaSifat(row.sifatSurat)}`}>
                                {labelSifatSuratMasuk(row.sifatSurat)}
                            </span>
                        )}
                    </div>
                </div>
            </TableCell>
            <TableCell data-label="Status">
                <div className="flex flex-wrap justify-end gap-1.5 sm:justify-start">
                    <Badge variant={TINDAK_LANJUT[keadaan].variant} className={TINDAK_LANJUT[keadaan].className}>
                        {keadaan === 'sudah' ? labelSuratSelesai(row, TINDAK_LANJUT[keadaan].label) : TINDAK_LANJUT[keadaan].label}
                    </Badge>
                    {row.isArchived && (
                        <Badge variant="info">
                            <FolderArchive className="h-3 w-3 mr-1" />
                            Arsip
                        </Badge>
                    )}
                    {umur && (
                        <span
                            data-umur-surat
                            className="basis-full text-right text-xs text-muted-foreground sm:text-left"
                            title="Dihitung dari tanggal diterima, atau tanggal surat bila tanggal diterima kosong"
                        >
                            {umur}
                        </span>
                    )}
                </div>
            </TableCell>
            <TableCell className="text-right">
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8 hover:bg-muted" aria-label="Buka menu tindakan surat masuk">
                            <MoreHorizontal className="h-4 w-4" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuItem onClick={() => onAksi('detail', row)}>
                            <Eye className="h-4 w-4 mr-2" /> Detail & File
                        </DropdownMenuItem>
                        {isAdmin && !row.isArchived && (
                            <>
                                <DropdownMenuItem onClick={() => onAksi('edit', row)}>
                                    <Edit className="h-4 w-4 mr-2" /> Edit Surat
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => onAksi('distribusi', row)}>
                                    <Send className="h-4 w-4 mr-2" /> Distribusi
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onClick={() => onAksi('arsip', row)}>
                                    <Archive className="h-4 w-4 mr-2" /> Arsipkan
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => onAksi('hapus', row)} className="text-destructive focus:text-destructive focus:bg-destructive/10">
                                    <Trash2 className="h-4 w-4 mr-2" /> Hapus Surat
                                </DropdownMenuItem>
                            </>
                        )}
                    </DropdownMenuContent>
                </DropdownMenu>
            </TableCell>
        </TableRow>
    );
});

export function SuratMasukStatsSection({ stats, statsLoading, onRetryStats }) {
    return (
        <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
                <Card className="shadow-sm border-l-4 border-l-primary card-hover">
                    <CardContent className="p-4 flex items-center justify-between">
                        <div className="space-y-0.5">
                            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Total Surat</p>
                            <p className="text-2xl font-bold">{stats?.total ?? '—'}</p>
                        </div>
                        <div className="p-2.5 bg-primary/10 rounded-full text-primary">
                            <MailOpen className="h-5 w-5" />
                        </div>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-red-500 card-hover">
                    <CardContent className="p-4 flex items-center justify-between">
                        <div className="space-y-0.5">
                            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Perlu Tindakan</p>
                            <p className="text-2xl font-bold text-red-600 dark:text-red-400">{stats?.belumDibalas ?? '—'}</p>
                            {Number.isSafeInteger(stats?.sedangDiproses) && (
                                <p className="text-xs text-muted-foreground">
                                    <span className="font-semibold text-red-600 dark:text-red-400">{Math.max(stats.belumDibalas - stats.sedangDiproses, 0)}</span> belum diproses
                                    {' · '}
                                    <span className="font-semibold text-amber-600 dark:text-amber-400">{stats.sedangDiproses}</span> sedang diproses
                                </p>
                            )}
                        </div>
                        <div className="p-2.5 bg-red-100 dark:bg-red-500/15 rounded-full text-red-600 dark:text-red-400">
                            <AlertCircle className="h-5 w-5" />
                        </div>
                    </CardContent>
                </Card>
                <Card className="shadow-sm border-l-4 border-l-green-500 card-hover">
                    <CardContent className="p-4 flex items-center justify-between">
                        <div className="space-y-0.5">
                            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Sudah Dibalas</p>
                            <p className="text-2xl font-bold text-green-600 dark:text-green-400">{stats?.sudahDibalas ?? '—'}</p>
                        </div>
                        <div className="p-2.5 bg-green-100 dark:bg-green-500/15 rounded-full text-green-600 dark:text-green-400">
                            <CheckCircle2 className="h-5 w-5" />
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

export function SuratMasukFilterPanel({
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
    jenisSurat,
    onJenisSuratChange,
    status,
    onStatusChange,
    sifatSurat,
    onSifatSuratChange,
    acuanTanggal,
    onAcuanTanggalChange,
    tanggalDari,
    onTanggalDariChange,
    tanggalSampai,
    onTanggalSampaiChange,
    opsiDisposisi,
    disposisiKe,
    onDisposisiKeChange,
}) {
    return (
        <div className="flex flex-col space-y-4">
            {/* Search & Filter Controls */}
            <div className="flex flex-col md:flex-row gap-3 md:items-end">
                <div className="min-w-0 flex-1 space-y-1.5">
                    <label htmlFor="surat-masuk-search" className="text-sm font-medium">Cari surat masuk</label>
                    <div className="relative">
                        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            id="surat-masuk-search"
                            placeholder="Cari nomor surat, perihal, atau pengirim..."
                            className="pl-9 bg-background/50 border-input/60 focus:bg-background transition-colors"
                            value={searchTerm}
                            onChange={(e) => onSearchChange(e.target.value)}
                        />
                    </div>
                </div>
                <div className="w-full space-y-1.5 md:w-[220px]">
                    <label htmlFor="surat-masuk-urutan" className="text-sm font-medium">Urutkan</label>
                    <Select value={urutan} onValueChange={onUrutanChange}>
                        <SelectTrigger id="surat-masuk-urutan" className="h-9 bg-background">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {PILIHAN_URUTAN_SURAT_MASUK.map(pilihan => (
                                <SelectItem key={pilihan.value} value={pilihan.value}>{pilihan.label}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <Collapsible open={isAdvancedOpen} onOpenChange={onAdvancedOpenChange} className="flex-none">
                    <CollapsibleTrigger asChild>
                        <Button variant="outline" className={`gap-2 w-full md:w-auto ${isAdvancedOpen ? 'bg-muted' : ''}`}>
                            <Filter className="h-4 w-4" />
                            <span>Filter</span>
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
                    <div className="bg-muted/30 p-4 rounded-lg border border-border/50 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                        {/* Tahun */}
                        <div className="space-y-1.5">
                            <label htmlFor="surat-masuk-tahun" className="text-xs font-semibold text-muted-foreground uppercase">Tahun</label>
                            <Select value={tahun} onValueChange={onTahunChange}>
                                <SelectTrigger id="surat-masuk-tahun" className="h-9 bg-background">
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

                        {/* Jenis Surat */}
                        <div className="space-y-1.5">
                            <label htmlFor="surat-masuk-jenis" className="text-xs font-semibold text-muted-foreground uppercase">Jenis Surat</label>
                            <SearchableSelect
                                id="surat-masuk-jenis"
                                ariaLabel="Jenis Surat"
                                options={[{ value: 'all', label: 'Semua Jenis' }, ...JENIS_NASKAH_DINAS]}
                                value={jenisSurat}
                                onValueChange={onJenisSuratChange}
                                placeholder="Pilih Jenis"
                                searchPlaceholder=" Cari..."
                                className="h-9"
                            />
                        </div>

                        {/* Status */}
                        <div className="space-y-1.5">
                            <label htmlFor="surat-masuk-status" className="text-xs font-semibold text-muted-foreground uppercase">Status</label>
                            <Select value={status} onValueChange={onStatusChange}>
                                <SelectTrigger id="surat-masuk-status" className="h-9 bg-background">
                                    <SelectValue placeholder="Semua Status" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Semua Status</SelectItem>
                                    <SelectItem value="belum_diproses">Belum Diproses</SelectItem>
                                    <SelectItem value="sedang_diproses">Sedang Diproses</SelectItem>
                                    <SelectItem value="sudah_dibalas">Sudah Dibalas</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        {/* Sifat Surat */}
                        <div className="space-y-1.5">
                            <label htmlFor="surat-masuk-sifat" className="text-xs font-semibold text-muted-foreground uppercase">Sifat Surat</label>
                            <Select value={sifatSurat} onValueChange={onSifatSuratChange}>
                                <SelectTrigger id="surat-masuk-sifat" className="h-9 bg-background">
                                    <SelectValue placeholder="Semua Sifat" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Semua Sifat</SelectItem>
                                    <SelectItem value="biasa">Biasa</SelectItem>
                                    <SelectItem value="segera">Segera</SelectItem>
                                    <SelectItem value="sangat_segera">Sangat Segera</SelectItem>
                                    <SelectItem value="terbatas">Terbatas</SelectItem>
                                    <SelectItem value="rahasia">Rahasia</SelectItem>
                                    <SelectItem value="sangat_rahasia">Sangat Rahasia</SelectItem>
                                    <SelectItem value="undangan">Undangan</SelectItem>
                                    <SelectItem value="penting">Penting</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        {/* Filter Tanggal */}
                        <fieldset className="min-w-0 space-y-1.5 sm:col-span-2">
                            <legend className="text-xs font-semibold text-muted-foreground uppercase">Rentang Tanggal</legend>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                <label htmlFor="surat-masuk-acuan-tanggal">Menurut</label>
                                <Select value={acuanTanggal} onValueChange={onAcuanTanggalChange}>
                                    <SelectTrigger id="surat-masuk-acuan-tanggal" aria-label="Rentang tanggal menurut" className="h-8 w-auto min-w-[160px] bg-background">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="surat">Tanggal surat</SelectItem>
                                        <SelectItem value="diterima">Tanggal diterima</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <div className="min-w-0 space-y-1.5">
                                    <label htmlFor="surat-masuk-tanggal-dari" className="block text-xs text-muted-foreground">Tanggal dari</label>
                                    <DatePicker
                                        id="surat-masuk-tanggal-dari"
                                        date={tanggalDari}
                                        onDateChange={onTanggalDariChange}
                                        placeholder="Pilih tanggal awal"
                                        className="h-9 bg-background"
                                    />
                                </div>
                                <div className="min-w-0 space-y-1.5">
                                    <label htmlFor="surat-masuk-tanggal-sampai" className="block text-xs text-muted-foreground">Tanggal sampai</label>
                                    <DatePicker
                                        id="surat-masuk-tanggal-sampai"
                                        date={tanggalSampai}
                                        onDateChange={onTanggalSampaiChange}
                                        placeholder="Pilih tanggal akhir"
                                        className="h-9 bg-background"
                                    />
                                </div>
                            </div>
                        </fieldset>

                        {/* Disposisi Ke */}
                        <div className="space-y-1.5 sm:col-span-2">
                            <label htmlFor="surat-masuk-disposisi" className="text-xs font-semibold text-muted-foreground uppercase">Disposisi Ke</label>
                            <SearchableSelect
                                id="surat-masuk-disposisi"
                                ariaLabel="Disposisi Ke"
                                options={opsiDisposisi}
                                value={disposisiKe}
                                onValueChange={onDisposisiKeChange}
                                placeholder="Pilih Disposisi"
                                searchPlaceholder=" Cari disposisi..."
                                className="h-9"
                            />
                        </div>
                    </div>
                </CollapsibleContent>
            </Collapsible>
        </div>
    );
}

export function SuratMasukPaginationFooter({ count, pagination, onPageChange }) {
    return (
        <div className="border-t border-border/60 p-4 flex flex-col items-center gap-3 sm:flex-row sm:justify-between">
            <p className="text-sm text-muted-foreground order-2 sm:order-1">
                Menampilkan <span className="font-medium text-foreground">{count}</span> dari <span className="font-medium text-foreground">{pagination.total}</span> surat
            </p>
            <div className="order-1 sm:order-2">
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
            </div>
        </div>
    );
}

export function SuratMasukDeleteDialog({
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
                    <AlertDialogTitle>Hapus Surat Masuk?</AlertDialogTitle>
                    <AlertDialogDescription>
                        Apakah Anda yakin ingin menghapus surat <strong>{selectedSurat?.nomorSurat}</strong>?
                        Surat akan hilang dari semua daftar. Hanya Super Admin yang dapat memulihkannya.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <div className="space-y-1">
                    <Label htmlFor="alasan-hapus-surat-masuk">Alasan penghapusan <span className="text-destructive">*</span></Label>
                    <Textarea
                        id="alasan-hapus-surat-masuk"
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

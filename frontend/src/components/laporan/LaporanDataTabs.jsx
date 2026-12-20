import {
    Archive, BookOpen, FileAudio, FileImage, FileSpreadsheet, FileText, Film, Mail, Send,
} from 'lucide-react';
import { ResourcePagination } from '@/components/ResourcePagination';
import { GagalMuatDaftar } from '@/components/GagalMuatDaftar';
import { LABEL_JENIS_ARSIP } from '@/components/arsip/tambah-arsip-form';
import { formatTanggalLokal } from '@/lib/format-tanggal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TabsContent } from '@/components/ui/tabs';
import { keadaanTindakLanjut } from '@/lib/tindak-lanjut-surat-masuk';

const STATUS_BADGE_VARIANTS = {
    belum_dibalas: 'bg-red-100 dark:bg-red-500/15 text-red-800 dark:text-red-300',
    sedang_diproses: 'bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300',
    sudah_dibalas: 'bg-green-100 dark:bg-green-500/15 text-green-800 dark:text-green-300',
    borrowed: 'bg-orange-100 dark:bg-orange-500/15 text-orange-800 dark:text-orange-300',
    returned: 'bg-green-100 dark:bg-green-500/15 text-green-800 dark:text-green-300',
    overdue: 'bg-red-100 dark:bg-red-500/15 text-red-800 dark:text-red-300',
};

const STATUS_LABELS = {
    belum_dibalas: 'Belum Diproses',
    sedang_diproses: 'Sedang Diproses',
    sudah_dibalas: 'Sudah Dibalas',
    borrowed: 'Dipinjam',
    returned: 'Dikembalikan',
    overdue: 'Terlambat',
};

function StatusLaporanBadge({ status }) {
    return (
        <Badge className={STATUS_BADGE_VARIANTS[status] || 'bg-muted text-foreground'}>
            {STATUS_LABELS[status] || status?.replace('_', ' ')}
        </Badge>
    );
}

function ExportButtons({ type, disabled, title, fullWidthMobile = false, onExport }) {
    const flexClass = fullWidthMobile ? 'flex-1 md:flex-none ' : '';
    return (
        <>
            <Button
                variant="outline"
                size="sm"
                onClick={() => onExport(type, 'excel')}
                disabled={disabled}
                title={title}
                className={`${flexClass}border-border hover:bg-emerald-50 dark:hover:bg-emerald-500/15 hover:text-emerald-600 dark:hover:text-emerald-400 hover:border-emerald-200 transition-colors`}
            >
                <FileSpreadsheet className="h-4 w-4 mr-2" />
                Excel
            </Button>
            <Button
                variant="outline"
                size="sm"
                onClick={() => onExport(type, 'pdf')}
                disabled={disabled}
                title={title}
                className={`${flexClass}border-border hover:bg-rose-50 dark:hover:bg-rose-500/15 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-200 transition-colors`}
            >
                <FileText className="h-4 w-4 mr-2" />
                PDF
            </Button>
        </>
    );
}

function MediaIcon({ mediaType, className = 'h-4 w-4 text-muted-foreground' }) {
    if (mediaType === 'foto') return <FileImage className={className} />;
    if (mediaType === 'video') return <Film className={className} />;
    if (mediaType === 'audio') return <FileAudio className={className} />;
    return <FileText className={className} />;
}

export function LaporanDataTabs({
    loading,
    exporting,
    canExport,
    tabErrors = {},
    onRetry,
    suratMasukData,
    suratKeluarData,
    arsipData,
    lendingData,
    arsipType,
    setArsipType,
    mediaType,
    setMediaType,
    arsipExportSupported,
    lendingStatus,
    setLendingStatus,
    rowNumber,
    reportPagination,
    onExport,
}) {
    return (
        <>
            <TabsContent value="surat-masuk" className="space-y-4">
                <div className="flex flex-wrap justify-between items-center gap-3 bg-card p-4 rounded-xl shadow-sm border border-border/60">
                    <div className="flex items-center gap-2">
                        <div className="h-8 w-1 bg-blue-500 rounded-full" />
                        <div className="text-sm font-medium text-foreground">
                            Total: <span className="font-bold text-foreground">{suratMasukData?.pagination?.total || 0}</span> surat
                        </div>
                    </div>
                    {canExport && (
                        <div className="flex flex-wrap gap-2">
                            <ExportButtons type="surat-masuk" disabled={exporting} onExport={onExport} />
                        </div>
                    )}
                </div>
                <Card className="border-border/60 shadow-sm overflow-hidden">
                    <Table responsive>
                        <TableHeader className="bg-muted/50">
                            <TableRow className="hover:bg-muted/50">
                                <TableHead className="w-[60px] text-foreground font-semibold">No</TableHead>
                                <TableHead className="text-foreground font-semibold">Nomor Surat</TableHead>
                                <TableHead className="text-foreground font-semibold">Tanggal</TableHead>
                                <TableHead className="text-foreground font-semibold">Dari</TableHead>
                                <TableHead className="text-foreground font-semibold">Perihal</TableHead>
                                <TableHead className="text-foreground font-semibold">Status</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {loading ? (
                                [...Array(5)].map((_, i) => (
                                    <TableRow key={i}>
                                        <TableCell colSpan={6}>
                                            <Skeleton className="h-8 w-full rounded-md" />
                                        </TableCell>
                                    </TableRow>
                                ))
                            ) : tabErrors['surat-masuk'] && !suratMasukData?.data?.length ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="p-0">
                                        <GagalMuatDaftar judul="Laporan surat masuk gagal dimuat" onCobaLagi={onRetry} />
                                    </TableCell>
                                </TableRow>
                            ) : suratMasukData?.data?.length ? (
                                suratMasukData.data.map((item, index) => (
                                    <TableRow key={item.id} className="hover:bg-muted/80 transition-colors">
                                        <TableCell data-label="No" className="font-medium text-muted-foreground">{rowNumber('surat-masuk', index)}</TableCell>
                                        <TableCell data-label="Nomor Surat" className="font-medium">{item.nomorSurat || '-'}</TableCell>
                                        <TableCell data-label="Tanggal">{formatTanggalLokal(item.tanggalSurat)}</TableCell>
                                        <TableCell data-label="Dari">{item.dari || '-'}</TableCell>
                                        <TableCell data-label="Perihal" className="max-w-xs truncate text-muted-foreground" title={item.perihal}>{item.perihal || '-'}</TableCell>
                                        <TableCell data-label="Status"><StatusLaporanBadge status={keadaanTindakLanjut(item) === 'proses' ? 'sedang_diproses' : item.status} /></TableCell>
                                    </TableRow>
                                ))
                            ) : (
                                <TableRow>
                                    <TableCell colSpan={6} className="h-32 text-center">
                                        <div className="flex flex-col items-center justify-center text-muted-foreground">
                                            <Mail className="h-8 w-8 mb-2 opacity-50" />
                                            <p>Tidak ada data surat masuk</p>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            )}
                        </TableBody>
                    </Table>
                    <div className="px-4 pb-4">
                        <ResourcePagination
                            resource={reportPagination('surat-masuk', suratMasukData)}
                            label="laporan surat masuk"
                            hideErrorAlert={Boolean(tabErrors['surat-masuk'] && !suratMasukData?.data?.length)}
                        />
                    </div>
                </Card>
            </TabsContent>

            <TabsContent value="surat-keluar" className="space-y-4">
                <div className="flex flex-wrap justify-between items-center gap-3 bg-card p-4 rounded-xl shadow-sm border border-border/60">
                    <div className="flex items-center gap-2">
                        <div className="h-8 w-1 bg-emerald-500 rounded-full" />
                        <div className="text-sm font-medium text-foreground">
                            Total: <span className="font-bold text-foreground">{suratKeluarData?.pagination?.total || 0}</span> surat
                        </div>
                    </div>
                    {canExport && (
                        <div className="flex flex-wrap gap-2">
                            <ExportButtons type="surat-keluar" disabled={exporting} onExport={onExport} />
                        </div>
                    )}
                </div>
                <Card className="border-border/60 shadow-sm overflow-hidden">
                    <Table responsive>
                        <TableHeader className="bg-muted/50">
                            <TableRow className="hover:bg-muted/50">
                                <TableHead className="w-[60px] text-foreground font-semibold">No</TableHead>
                                <TableHead className="text-foreground font-semibold">Nomor Surat</TableHead>
                                <TableHead className="text-foreground font-semibold">Tanggal</TableHead>
                                <TableHead className="text-foreground font-semibold">Kepada</TableHead>
                                <TableHead className="text-foreground font-semibold">Perihal</TableHead>
                                <TableHead className="text-foreground font-semibold">Jenis</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {loading ? (
                                [...Array(5)].map((_, i) => (
                                    <TableRow key={i}>
                                        <TableCell colSpan={6}>
                                            <Skeleton className="h-8 w-full rounded-md" />
                                        </TableCell>
                                    </TableRow>
                                ))
                            ) : tabErrors['surat-keluar'] && !suratKeluarData?.data?.length ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="p-0">
                                        <GagalMuatDaftar judul="Laporan surat keluar gagal dimuat" onCobaLagi={onRetry} />
                                    </TableCell>
                                </TableRow>
                            ) : suratKeluarData?.data?.length ? (
                                suratKeluarData.data.map((item, index) => (
                                    <TableRow key={item.id} className="hover:bg-muted/80 transition-colors">
                                        <TableCell data-label="No" className="font-medium text-muted-foreground">{rowNumber('surat-keluar', index)}</TableCell>
                                        <TableCell data-label="Nomor Surat" className="font-medium">{item.nomorSurat || '-'}</TableCell>
                                        <TableCell data-label="Tanggal">{formatTanggalLokal(item.tanggalSurat)}</TableCell>
                                        <TableCell data-label="Kepada">{item.kepada || '-'}</TableCell>
                                        <TableCell data-label="Perihal" className="max-w-xs truncate text-muted-foreground" title={item.perihal}>{item.perihal || '-'}</TableCell>
                                        <TableCell data-label="Jenis">
                                            <Badge variant="outline" className="font-normal">{item.naskahDinas || '-'}</Badge>
                                        </TableCell>
                                    </TableRow>
                                ))
                            ) : (
                                <TableRow>
                                    <TableCell colSpan={6} className="h-32 text-center">
                                        <div className="flex flex-col items-center justify-center text-muted-foreground">
                                            <Send className="h-8 w-8 mb-2 opacity-50" />
                                            <p>Tidak ada data surat keluar</p>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            )}
                        </TableBody>
                    </Table>
                    <div className="px-4 pb-4">
                        <ResourcePagination
                            resource={reportPagination('surat-keluar', suratKeluarData)}
                            label="laporan surat keluar"
                            hideErrorAlert={Boolean(tabErrors['surat-keluar'] && !suratKeluarData?.data?.length)}
                        />
                    </div>
                </Card>
            </TabsContent>

            <TabsContent value="arsip" className="space-y-4">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-card p-4 rounded-xl shadow-sm border border-border/60">
                    <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center w-full md:w-auto">
                        <div className="flex items-center gap-2">
                            <div className="h-8 w-1 bg-purple-500 rounded-full" />
                            <div className="text-sm font-medium text-foreground whitespace-nowrap">
                                Total: <span className="font-bold text-foreground">{arsipData?.pagination?.total || 0}</span> arsip
                            </div>
                        </div>
                        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
                            <Select value={arsipType} onValueChange={setArsipType}>
                                <SelectTrigger aria-label="Saring jenis arsip" className="w-full sm:w-[150px] bg-muted/50 border-border">
                                    <SelectValue placeholder="Filter" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Semua</SelectItem>
                                    <SelectItem value="expiring">Akan Kadaluarsa</SelectItem>
                                    <SelectItem value="permanent">Permanen</SelectItem>
                                    <SelectItem value="destroyed">Musnah</SelectItem>
                                </SelectContent>
                            </Select>
                            <Select value={mediaType} onValueChange={setMediaType}>
                                <SelectTrigger aria-label="Saring media" className="w-full sm:w-[150px] bg-muted/50 border-border">
                                    <SelectValue placeholder="Media" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Semua Media</SelectItem>
                                    <SelectItem value="kertas">Kertas</SelectItem>
                                    <SelectItem value="foto">Foto</SelectItem>
                                    <SelectItem value="video">Video</SelectItem>
                                    <SelectItem value="audio">Audio</SelectItem>
                                    <SelectItem value="elektronik">Elektronik</SelectItem>
                                    <SelectItem value="lainnya">Lainnya</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    {canExport && (
                        <div className="flex gap-2 w-full md:w-auto">
                            <ExportButtons
                                type="arsip"
                                disabled={exporting || !arsipExportSupported}
                                title={arsipExportSupported ? undefined : 'Ekspor hanya untuk filter Semua dan Semua Media'}
                                fullWidthMobile
                                onExport={onExport}
                            />
                        </div>
                    )}
                </div>
                {canExport && !arsipExportSupported && (
                    <p className="mb-4 text-xs text-muted-foreground">
                        Ekspor hanya tersedia untuk filter &quot;Semua&quot; dan &quot;Semua Media&quot;. Untuk daftar arsip per jenis, gunakan tombol Export di halaman Arsip.
                    </p>
                )}

                {arsipData?.stats?.byMediaType && (
                    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4 mb-4">
                        {arsipData.stats.byMediaType.map((stat, index) => (
                            <Card key={index} className="border-border/60 shadow-sm hover:shadow-md transition-all duration-200">
                                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                                    <CardTitle className="text-sm font-medium capitalize text-muted-foreground">
                                        {stat.mediaType || 'Kertas'}
                                    </CardTitle>
                                    <div className="p-1.5 bg-muted rounded-md">
                                        <MediaIcon mediaType={stat.mediaType} />
                                    </div>
                                </CardHeader>
                                <CardContent>
                                    <div className="text-2xl font-bold text-foreground">{stat.count}</div>
                                    <p className="text-xs text-muted-foreground mt-1">
                                        Arsip {stat.mediaType || 'Kertas'}
                                    </p>
                                </CardContent>
                            </Card>
                        ))}
                    </div>
                )}

                <Card className="border-border/60 shadow-sm overflow-hidden">
                    <Table responsive>
                        <TableHeader className="bg-muted/50">
                            <TableRow className="hover:bg-muted/50">
                                <TableHead className="w-[60px] text-foreground font-semibold">No</TableHead>
                                <TableHead className="text-foreground font-semibold">Kode Klasifikasi</TableHead>
                                <TableHead className="text-foreground font-semibold">Jenis</TableHead>
                                <TableHead className="text-foreground font-semibold">Media</TableHead>
                                <TableHead className="text-foreground font-semibold">Nomor Berkas</TableHead>
                                <TableHead className="text-foreground font-semibold">Uraian</TableHead>
                                <TableHead className="text-foreground font-semibold">Kadaluarsa</TableHead>
                                <TableHead className="text-foreground font-semibold">Status</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {loading ? (
                                [...Array(5)].map((_, i) => (
                                    <TableRow key={i}>
                                        <TableCell colSpan={8}>
                                            <Skeleton className="h-8 w-full rounded-md" />
                                        </TableCell>
                                    </TableRow>
                                ))
                            ) : tabErrors.arsip && !arsipData?.data?.length ? (
                                <TableRow>
                                    <TableCell colSpan={8} className="p-0">
                                        <GagalMuatDaftar judul="Laporan arsip gagal dimuat" onCobaLagi={onRetry} />
                                    </TableCell>
                                </TableRow>
                            ) : arsipData?.data?.length ? (
                                arsipData.data.map((item, index) => (
                                    <TableRow key={item.id} className="hover:bg-muted/80 transition-colors">
                                        <TableCell data-label="No" className="font-medium text-muted-foreground">{rowNumber('arsip', index)}</TableCell>
                                        <TableCell data-label="Kode Klasifikasi">
                                            <Badge variant="muted" className="font-mono font-medium">
                                                {item.kodeKlasifikasi || '-'}
                                            </Badge>
                                        </TableCell>
                                        <TableCell data-label="Jenis">
                                            <Badge variant={item.jenisArsip === 'masuk' ? 'default' : 'secondary'} className="font-normal">
                                                {LABEL_JENIS_ARSIP[item.jenisArsip] || item.jenisArsip || '-'}
                                            </Badge>
                                        </TableCell>
                                        <TableCell data-label="Media">
                                            <div className="flex items-center gap-1.5 text-muted-foreground text-sm capitalize">
                                                <MediaIcon mediaType={item.mediaType} className="h-3 w-3" />
                                                {item.mediaType || 'kertas'}
                                            </div>
                                        </TableCell>
                                        <TableCell data-label="Nomor Berkas">{item.nomorBerkas || '-'}</TableCell>
                                        <TableCell data-label="Uraian" className="max-w-xs truncate text-muted-foreground" title={item.uraianBerkas || '-'}>{item.uraianBerkas || '-'}</TableCell>
                                        <TableCell data-label="Kadaluarsa">{formatTanggalLokal(item.tanggalKadaluarsa)}</TableCell>
                                        <TableCell data-label="Status">
                                            <Badge variant="outline" className="font-normal border-border text-muted-foreground">{item.hasilAkhir || item.retensiInaktif || '-'}</Badge>
                                        </TableCell>
                                    </TableRow>
                                ))
                            ) : (
                                <TableRow>
                                    <TableCell colSpan={8} className="h-32 text-center">
                                        <div className="flex flex-col items-center justify-center text-muted-foreground">
                                            <Archive className="h-8 w-8 mb-2 opacity-50" />
                                            <p>Tidak ada data arsip</p>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            )}
                        </TableBody>
                    </Table>
                    <div className="px-4 pb-4">
                        <ResourcePagination
                            resource={reportPagination('arsip', arsipData)}
                            label="laporan arsip"
                            hideErrorAlert={Boolean(tabErrors.arsip && !arsipData?.data?.length)}
                        />
                    </div>
                </Card>
            </TabsContent>

            <TabsContent value="peminjaman" className="space-y-4">
                <div className="flex flex-wrap justify-between items-center gap-3 bg-card p-4 rounded-xl shadow-sm border border-border/60">
                    <div className="flex items-center gap-2">
                        <div className="h-8 w-1 bg-orange-500 rounded-full" />
                        <div className="text-sm font-medium text-foreground">
                            Total: <span className="font-bold text-foreground">{lendingData?.pagination?.total || 0}</span> peminjaman
                        </div>
                    </div>
                    <div className="flex flex-wrap gap-2 items-center justify-end">
                        <Select value={lendingStatus} onValueChange={setLendingStatus}>
                            <SelectTrigger aria-label="Saring status peminjaman" className="w-full sm:w-[150px] bg-muted/50 border-border">
                                <SelectValue placeholder="Status" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">Semua</SelectItem>
                                <SelectItem value="borrowed">Dipinjam</SelectItem>
                                <SelectItem value="returned">Dikembalikan</SelectItem>
                                <SelectItem value="overdue">Terlambat</SelectItem>
                            </SelectContent>
                        </Select>
                        {canExport && (
                            <ExportButtons type="peminjaman" disabled={exporting || loading} onExport={onExport} />
                        )}
                    </div>
                </div>
                <Card className="border-border/60 shadow-sm overflow-hidden">
                    <Table responsive>
                        <TableHeader className="bg-muted/50">
                            <TableRow className="hover:bg-muted/50">
                                <TableHead className="w-[60px] text-foreground font-semibold">No</TableHead>
                                <TableHead className="text-foreground font-semibold">Arsip / Boks</TableHead>
                                <TableHead className="text-foreground font-semibold">Peminjam</TableHead>
                                <TableHead className="text-foreground font-semibold">Unit</TableHead>
                                <TableHead className="text-foreground font-semibold">Tgl Pinjam</TableHead>
                                <TableHead className="text-foreground font-semibold">Jatuh Tempo</TableHead>
                                <TableHead className="text-foreground font-semibold">Tgl Kembali</TableHead>
                                <TableHead className="text-foreground font-semibold">Status</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {loading ? (
                                [...Array(5)].map((_, i) => (
                                    <TableRow key={i}>
                                        <TableCell colSpan={8}>
                                            <Skeleton className="h-8 w-full rounded-md" />
                                        </TableCell>
                                    </TableRow>
                                ))
                            ) : tabErrors.peminjaman && !lendingData?.data?.length ? (
                                <TableRow>
                                    <TableCell colSpan={8} className="p-0">
                                        <GagalMuatDaftar judul="Laporan peminjaman gagal dimuat" onCobaLagi={onRetry} />
                                    </TableCell>
                                </TableRow>
                            ) : lendingData?.data?.length ? (
                                lendingData.data.map((item, index) => (
                                    <TableRow key={item.id} className="hover:bg-muted/80 transition-colors">
                                        <TableCell data-label="No" className="font-medium text-muted-foreground">{rowNumber('peminjaman', index)}</TableCell>
                                        <TableCell data-label="Arsip / Boks" className="max-w-xs">
                                            <span className="block font-medium">
                                                {item.lendingType === 'box' ? `Boks ${item.kodeBoks || '-'}` : (item.nomorBerkas || '-')}
                                            </span>
                                            <span className="block truncate text-xs text-muted-foreground" title={(item.lendingType === 'box' ? item.namaBoks : item.uraianBerkas) || undefined}>
                                                {(item.lendingType === 'box' ? item.namaBoks : item.uraianBerkas) || '-'}
                                            </span>
                                        </TableCell>
                                        <TableCell data-label="Peminjam" className="font-medium">{item.borrowerName}</TableCell>
                                        <TableCell data-label="Unit">{item.departmentUnit || '-'}</TableCell>
                                        <TableCell data-label="Tgl Pinjam">{formatTanggalLokal(item.borrowDate)}</TableCell>
                                        <TableCell data-label="Jatuh Tempo">{formatTanggalLokal(item.dueDate)}</TableCell>
                                        <TableCell data-label="Tgl Kembali">{formatTanggalLokal(item.returnDate)}</TableCell>
                                        <TableCell data-label="Status"><StatusLaporanBadge status={item.status} /></TableCell>
                                    </TableRow>
                                ))
                            ) : (
                                <TableRow>
                                    <TableCell colSpan={8} className="h-32 text-center">
                                        <div className="flex flex-col items-center justify-center text-muted-foreground">
                                            <BookOpen className="h-8 w-8 mb-2 opacity-50" />
                                            <p>Tidak ada data peminjaman</p>
                                        </div>
                                    </TableCell>
                                </TableRow>
                            )}
                        </TableBody>
                    </Table>
                    <div className="px-4 pb-4">
                        <ResourcePagination
                            resource={reportPagination('peminjaman', lendingData)}
                            label="laporan peminjaman"
                            hideErrorAlert={Boolean(tabErrors.peminjaman && !lendingData?.data?.length)}
                        />
                    </div>
                </Card>
            </TabsContent>
        </>
    );
}

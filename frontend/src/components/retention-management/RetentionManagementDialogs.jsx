import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Loader2, FileText, Download, Lock, Unlock } from 'lucide-react'
import { NOMOR_BERITA_ACARA_MANUAL } from './retention-print-helpers'

export function ActiveLegalHoldsCard({ holds, holdsError, onRetry, onRelease, formatDate }) {
    return (
        <Card className="border-amber-200/70 shadow-sm">
            <CardHeader className="pb-3 bg-amber-50/40 dark:bg-amber-500/10">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <CardTitle className="text-base font-semibold flex items-center gap-2">
                            <Lock className="h-4 w-4 text-amber-700 dark:text-amber-300" />
                            Legal Hold Aktif
                        </CardTitle>
                        <CardDescription className="text-xs mt-1">
                            Arsip di bawah sengketa, audit, pemeriksaan, atau kewajiban hukum ditangguhkan dari penyusutan.
                        </CardDescription>
                    </div>
                    <Badge variant="outline" className="bg-card">{holds.length} arsip</Badge>
                </div>
            </CardHeader>
            <CardContent className="p-0">
                {holdsError && holds.length === 0 ? (
                    <div role="alert" className="space-y-3 py-8 text-center">
                        <p className="text-sm text-destructive">Daftar legal hold gagal dimuat. Daftar ini belum tentu kosong.</p>
                        <Button type="button" variant="outline" size="sm" onClick={onRetry}>Coba lagi</Button>
                    </div>
                ) : holds.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-8">Tidak ada legal hold aktif.</p>
                ) : (
                    <Table responsive>
                        <TableHeader className="bg-muted/40">
                            <TableRow>
                                <TableHead>Nomor Berkas</TableHead>
                                <TableHead>Uraian</TableHead>
                                <TableHead>Alasan Hold</TableHead>
                                <TableHead>Diterapkan</TableHead>
                                <TableHead className="text-right">Aksi</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {holds.map(arch => (
                                <TableRow key={arch.id}>
                                    <TableCell data-label="Nomor Berkas" className="font-mono text-xs">{arch.nomorBerkas || '-'}</TableCell>
                                    <TableCell data-label="Uraian" className="max-w-xs truncate text-sm">{arch.uraianBerkas || arch.uraianItem || '-'}</TableCell>
                                    <TableCell data-label="Alasan Hold" className="max-w-sm text-xs">{arch.legalHoldReason || '-'}</TableCell>
                                    <TableCell data-label="Diterapkan" className="text-xs text-muted-foreground">{formatDate(arch.legalHoldPlacedAt)}</TableCell>
                                    <TableCell data-label="Aksi" className="text-right">
                                        <Button variant="outline" size="sm" onClick={() => onRelease(arch)}>
                                            <Unlock className="h-3.5 w-3.5 mr-1.5" /> Lepas Hold
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </CardContent>
        </Card>
    )
}

export function RetentionLegalHoldDialog({
    open,
    onOpenChange,
    holdMode,
    holdTarget,
    holdReason,
    setHoldReason,
    holdSaving,
    onConfirm,
}) {
    return (
        <Dialog open={open} onOpenChange={(next) => { if (!holdSaving) onOpenChange(next) }}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        {holdMode === 'hold' ? <Lock className="h-5 w-5 text-amber-600" /> : <Unlock className="h-5 w-5 text-emerald-600" />}
                        {holdMode === 'hold' ? 'Terapkan Legal Hold' : 'Lepas Legal Hold'}
                    </DialogTitle>
                    <DialogDescription>
                        {holdMode === 'hold'
                            ? 'Legal hold menghentikan arsip ini dari seluruh kandidat dan workflow penyusutan.'
                            : 'Pelepasan mengaktifkan kembali evaluasi retensi. Alasan pelepasan akan diaudit.'}
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-2">
                    <div className="rounded-md border bg-muted/30 p-3 text-sm">
                        <p className="font-medium">{holdTarget?.nomorBerkas || 'Arsip'}</p>
                        <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                            {holdTarget?.uraianBerkas || holdTarget?.uraianItem || '-'}
                        </p>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="legal-hold-reason">
                            {holdMode === 'hold' ? 'Alasan legal hold' : 'Alasan pelepasan'} <span className="text-red-500">*</span>
                        </Label>
                        <Textarea
                            id="legal-hold-reason"
                            value={holdReason}
                            onChange={(event) => setHoldReason(event.target.value)}
                            placeholder={holdMode === 'hold'
                                ? 'Contoh: Dokumen diperlukan untuk pemeriksaan yang masih berlangsung...'
                                : 'Contoh: Pemeriksaan telah selesai berdasarkan surat...'}
                            className="min-h-[110px]"
                            maxLength={2000}
                        />
                        <p className="text-xs text-muted-foreground">Minimal 10 karakter; identitas pengguna, waktu, dan alasan dicatat dalam audit.</p>
                    </div>
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={holdSaving}>Batal</Button>
                    <Button onClick={onConfirm} disabled={holdSaving || holdReason.trim().length < 10}>
                        {holdSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                        {holdMode === 'hold' ? 'Terapkan Hold' : 'Lepas Hold'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

export function RetentionReportPreviewDialog({
    open,
    onOpenChange,
    reportData,
    onDownloadPdf,
}) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90vh] flex flex-col p-0 overflow-hidden sm:max-w-4xl">
                <DialogHeader className="p-6 pb-2 border-b bg-muted/20">
                    <DialogTitle className="flex items-center gap-2">
                        <FileText className="h-5 w-5 text-primary" />
                        Berita Acara Pemusnahan Arsip
                    </DialogTitle>
                    <DialogDescription>
                        Pratinjau draf berita acara sebelum dicetak. Draf ini tidak disimpan di SIMSA; nomor berita acara diisi manual.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-muted/10">
                    {reportData && (
                        <div className="bg-card text-foreground p-5 sm:p-8 shadow-sm border rounded-lg min-h-[600px] max-w-[800px] mx-auto text-sm">
                            {/* Letterhead Simulation */}
                            <div className="text-center mb-8 border-b-2 border-foreground pb-4">
                                <p className="mb-2 text-xs font-bold tracking-[0.3em] text-red-700 dark:text-red-300">DRAF</p>
                                <h3 className="font-bold text-lg uppercase tracking-wide mb-1">KEMENTERIAN AGRARIA DAN TATA RUANG/BADAN PERTANAHAN NASIONAL</h3>
                                <h4 className="font-bold uppercase tracking-wide">BERITA ACARA PEMUSNAHAN ARSIP</h4>
                                <p className="text-xs mt-2">Nomor: {NOMOR_BERITA_ACARA_MANUAL}</p>
                            </div>

                            <div className="mb-6 space-y-4 leading-relaxed">
                                <p>Pada hari ini, <strong>{reportData.tanggal}</strong>, kami yang bertanda tangan di bawah ini:</p>
                                <div className="ml-4">
                                    <p>Unit Kerja: <span className="font-medium">{reportData.unitKerja}</span></p>
                                </div>
                                <p>Telah melakukan penilaian dan pengusulan pemusnahan terhadap arsip yang telah melampaui masa retensinya sebagai berikut:</p>
                            </div>

                            <div className="border rounded mb-6">
                                <Table responsive className="text-xs">
                                    <TableHeader>
                                        <TableRow className="bg-muted/50 hover:bg-muted/50">
                                            <TableHead className="w-10 text-foreground font-bold border-r">No</TableHead>
                                            <TableHead className="text-foreground font-bold border-r">Nomor Berkas</TableHead>
                                            <TableHead className="text-foreground font-bold border-r">Kode</TableHead>
                                            <TableHead className="text-foreground font-bold border-r">Uraian</TableHead>
                                            <TableHead className="text-foreground font-bold border-r">Tanggal Mulai Hitung Retensi</TableHead>
                                            <TableHead className="text-foreground font-bold border-r">Referensi JRA</TableHead>
                                            <TableHead className="text-foreground font-bold">Hasil Akhir</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {reportData.daftarArsip.map((a) => (
                                            <TableRow key={a.no} className="border-t hover:bg-transparent">
                                                <TableCell data-label="No" className="border-r py-2">{a.no}</TableCell>
                                                <TableCell data-label="Nomor Berkas" className="border-r py-2">{a.nomorBerkas}</TableCell>
                                                <TableCell data-label="Kode" className="border-r py-2">{a.kodeKlasifikasi}</TableCell>
                                                <TableCell data-label="Uraian" className="border-r py-2 max-w-xs truncate">{a.uraian}</TableCell>
                                                <TableCell data-label="Tanggal Mulai Hitung Retensi" className="border-r py-2">{a.retentionTriggerLabel}<br />{a.retentionTriggerDate}</TableCell>
                                                <TableCell data-label="Referensi JRA" className="border-r py-2">{a.jraVersion}<br />{a.jraReference}</TableCell>
                                                <TableCell data-label="Hasil Akhir" className="py-2">{a.hasilAkhir}</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>

                            <p className="mb-8 font-medium">Total Berkas: {reportData.totalBerkas} berkas</p>

                            <p className="mb-12">Demikian berita acara ini dibuat untuk dapat digunakan sebagaimana mestinya.</p>

                            <div className="flex flex-col items-center gap-8 mt-12 sm:flex-row sm:justify-between sm:px-8">
                                <div className="text-center w-48">
                                    <p className="mb-16">Mengetahui,<br />Kepala Sub Bagian Tata Usaha</p>
                                    <p className="font-bold underline">____________________</p>
                                    <p className="text-xs">NIP.</p>
                                </div>
                                <div className="text-center w-48">
                                    <p className="mb-16">{reportData.tanggal}<br />Arsiparis</p>
                                    <p className="font-bold underline">____________________</p>
                                    <p className="text-xs">NIP.</p>
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                <DialogFooter className="p-4 border-t bg-background">
                    <Button variant="outline" onClick={() => onOpenChange(false)}>
                        Batal
                    </Button>
                    <Button onClick={onDownloadPdf} disabled={!reportData?.daftarArsip?.length}>
                        <Download className="h-4 w-4 mr-2" />
                        Cetak PDF
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

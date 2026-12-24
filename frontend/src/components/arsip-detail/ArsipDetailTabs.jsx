import { Link } from 'react-router-dom'
import {
    BookOpen, Calendar, ChevronRight, Clock, ExternalLink, FileText, FolderOpen, GitBranch,
    Hash, History, Info, Layers, Loader2, MapPin, RefreshCw, Shield, Tag, User,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Progress } from '@/components/ui/progress'
import {
    Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { namaJalurLokasi } from '@/components/arsip/lokasi-simpan'
import { formatTahun, PESAN_MENUNGGU_PEMICU_RETENSI } from '@/components/arsip/retensi-arsip'
import { labelKelasKeamanan, labelStatusPenyusutan } from '@/lib/label-arsip'
import { formatDate } from './arsip-detail-helpers'
import { EnhancedInfoField, RuleHistoryEntry, RuleProvenanceBadge } from './ArsipDetailWidgets'

export function ArsipDetailTabs({
    arsip,
    itemCount,
    jenisLabel,
    bukanSurat,
    suratUrl,
    statusColor,
    kemajuan,
    keteranganRetensi,
    daysUntilExpiry,
    ruleHistory,
    historyLoading,
    historyError,
    provenanceStatus,
    provenanceMeta,
    isEditor,
    reconciliationBlocked,
    rekonAlasan,
    onOpenReconciliation,
}) {
    return (
        <Tabs defaultValue="identifikasi" className="w-full">
            <TabsList data-print-hidden="true" className="w-full justify-start bg-muted/50 h-auto p-1 rounded-xl flex-wrap">
                <TabsTrigger value="identifikasi" className="gap-1.5 data-[state=active]:bg-card data-[state=active]:shadow-sm rounded-lg px-3 py-2 text-xs sm:text-sm">
                    <FileText className="h-4 w-4" /> Identifikasi
                </TabsTrigger>
                <TabsTrigger value="items" className="gap-1.5 data-[state=active]:bg-card data-[state=active]:shadow-sm rounded-lg px-3 py-2 text-xs sm:text-sm">
                    <Layers className="h-4 w-4" /> Item Arsip
                    <Badge variant="secondary" className="ml-1 text-xs h-5 px-1.5">{itemCount}</Badge>
                </TabsTrigger>
                <TabsTrigger value="retensi" className="gap-1.5 data-[state=active]:bg-card data-[state=active]:shadow-sm rounded-lg px-3 py-2 text-xs sm:text-sm">
                    <Clock className="h-4 w-4" /> Retensi & Lokasi
                </TabsTrigger>
                <TabsTrigger value="aturan" className="gap-1.5 data-[state=active]:bg-card data-[state=active]:shadow-sm rounded-lg px-3 py-2 text-xs sm:text-sm">
                    <History className="h-4 w-4" /> Jejak Aturan
                    {ruleHistory.length > 0 && (
                        <Badge variant="secondary" className="ml-1 h-5 px-1.5 text-xs">{ruleHistory.length}</Badge>
                    )}
                </TabsTrigger>
                <TabsTrigger value="keamanan" className="gap-1.5 data-[state=active]:bg-card data-[state=active]:shadow-sm rounded-lg px-3 py-2 text-xs sm:text-sm">
                    <Shield className="h-4 w-4" /> Keamanan
                </TabsTrigger>
                {arsip.rangkaianId && (
                    <TabsTrigger value="alur" className="gap-1.5 data-[state=active]:bg-card data-[state=active]:shadow-sm rounded-lg px-3 py-2 text-xs sm:text-sm">
                        <GitBranch className="h-4 w-4" /> Alur Surat
                    </TabsTrigger>
                )}
                {!bukanSurat && !arsip.rangkaianId && (
                    <TabsTrigger value="surat" className="gap-1.5 data-[state=active]:bg-card data-[state=active]:shadow-sm rounded-lg px-3 py-2 text-xs sm:text-sm">
                        <BookOpen className="h-4 w-4" /> Surat Asli
                    </TabsTrigger>
                )}
            </TabsList>

            <TabsContent value="identifikasi" className="mt-4">
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base flex items-center gap-2">
                            <div className="p-1.5 rounded-lg bg-blue-100 dark:bg-blue-500/15">
                                <FileText className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                            </div>
                            Identifikasi Berkas
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            <EnhancedInfoField icon={Hash} label="Nomor Berkas" value={arsip.nomorBerkas} />
                            <EnhancedInfoField icon={Tag} label="Kode Klasifikasi" value={arsip.kodeKlasifikasi} />
                            <EnhancedInfoField icon={FileText} label="Uraian Klasifikasi" value={arsip.klasifikasiArsip} className="sm:col-span-2" />
                            <EnhancedInfoField icon={Layers} label="Jenis Arsip" value={jenisLabel} badge variant="secondary" />
                            <EnhancedInfoField icon={Calendar} label="Tahun" value={arsip.tahun?.toString()} />
                            <EnhancedInfoField icon={FileText} label="Uraian Berkas" value={arsip.uraianBerkas} className="sm:col-span-2 whitespace-pre-line" />
                            <EnhancedInfoField icon={Calendar} label="Tanggal Arsip" value={formatDate(arsip.tanggalArsip)} />
                            <EnhancedInfoField icon={Clock} label="Kurun Waktu" value={arsip.kurunWaktu} />
                            <EnhancedInfoField icon={Info} label="Unit Pengolah" value={arsip.unitPengolah} className="sm:col-span-2 lg:col-span-4" />
                        </div>
                    </CardContent>
                </Card>
            </TabsContent>

            <TabsContent value="items" className="mt-4">
                <Card className="overflow-hidden">
                    <CardHeader className="bg-muted/30 border-b pb-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <CardTitle className="text-base flex items-center gap-2">
                                <span className="p-1.5 rounded-lg bg-indigo-100 dark:bg-indigo-500/15 inline-flex">
                                    <Layers className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                                </span>
                                Daftar Item Arsip
                                <Badge className="bg-indigo-100 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-0">{itemCount} Item</Badge>
                            </CardTitle>
                        </div>
                    </CardHeader>
                    <CardContent className="p-0">
                        <Table responsive>
                            <TableHeader className="bg-muted/80">
                                <TableRow>
                                    <TableHead className="w-14">No</TableHead>
                                    <TableHead>Uraian Informasi</TableHead>
                                    <TableHead className="w-32">Tk. Perkembangan</TableHead>
                                    <TableHead className="w-28">Tanggal</TableHead>
                                    <TableHead className="text-center w-16">Jml</TableHead>
                                    <TableHead className="w-24">Media</TableHead>
                                    <TableHead className="w-40">Lokasi</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {arsip.items && arsip.items.length > 0 ? (
                                    arsip.items.map((item, idx) => (
                                        <TableRow key={item.id || idx} className="hover:bg-muted/50 transition-colors group">
                                            <TableCell data-label="No">
                                                <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-muted text-xs font-semibold text-muted-foreground group-hover:bg-indigo-100 dark:group-hover:bg-indigo-500/15 group-hover:text-indigo-700 dark:group-hover:text-indigo-300 transition-colors">
                                                    {item.nomorItem || idx + 1}
                                                </span>
                                            </TableCell>
                                            <TableCell data-label="Uraian Informasi" className="text-foreground font-medium">{item.uraianItem || '-'}</TableCell>
                                            <TableCell data-label="Tk. Perkembangan">
                                                <Badge variant="outline" className="text-xs">{item.tingkatPerkembangan || '-'}</Badge>
                                            </TableCell>
                                            <TableCell data-label="Tanggal" className="text-muted-foreground">{formatDate(item.tanggalItem)}</TableCell>
                                            <TableCell data-label="Jml" className="text-center">
                                                <span className="font-semibold text-foreground">{item.jumlah || 1}</span>
                                            </TableCell>
                                            <TableCell data-label="Media">
                                                <Badge variant="secondary" className="text-xs">{item.mediaType || 'kertas'}</Badge>
                                            </TableCell>
                                            <TableCell data-label="Lokasi" className="text-muted-foreground text-xs">
                                                {[item.lokasiFc, item.lokasiLaci, item.lokasiFolder].filter(Boolean).join(' / ') || '-'}
                                            </TableCell>
                                        </TableRow>
                                    ))
                                ) : arsip.nomorItem ? (
                                    <TableRow className="hover:bg-muted/50 transition-colors group">
                                        <TableCell data-label="No">
                                            <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-muted text-xs font-semibold text-muted-foreground">
                                                {arsip.nomorItem}
                                            </span>
                                        </TableCell>
                                        <TableCell data-label="Uraian Informasi" className="text-foreground font-medium">{arsip.uraianItem || '-'}</TableCell>
                                        <TableCell data-label="Tk. Perkembangan">
                                            <Badge variant="outline" className="text-xs">{arsip.tingkatPerkembangan || '-'}</Badge>
                                        </TableCell>
                                        <TableCell data-label="Tanggal" className="text-muted-foreground">{formatDate(arsip.tanggalArsip)}</TableCell>
                                        <TableCell data-label="Jml" className="text-center font-semibold text-foreground">{arsip.jumlah || 1}</TableCell>
                                        <TableCell data-label="Media">
                                            <Badge variant="secondary" className="text-xs">{arsip.mediaType || 'kertas'}</Badge>
                                        </TableCell>
                                        <TableCell data-label="Lokasi" className="text-muted-foreground text-xs">
                                            {[arsip.lokasiFc, arsip.lokasiLaci, arsip.lokasiFolder].filter(Boolean).join(' / ') || '-'}
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    <TableRow>
                                        <TableCell colSpan={7} className="px-4 py-12 text-center text-muted-foreground italic">
                                            Tidak ada item arsip
                                        </TableCell>
                                    </TableRow>
                                )}
                            </TableBody>
                        </Table>
                        {itemCount > 0 && (
                            <div className="px-4 py-2.5 bg-muted/50 border-t text-xs text-muted-foreground text-center">
                                Menampilkan {itemCount} item
                            </div>
                        )}
                    </CardContent>
                </Card>
            </TabsContent>

            <TabsContent value="retensi" className="mt-4 space-y-4">
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base flex items-center gap-2">
                            <div className="p-1.5 rounded-lg bg-green-100 dark:bg-green-500/15">
                                <MapPin className="h-4 w-4 text-green-600 dark:text-green-400" />
                            </div>
                            Lokasi Penyimpanan
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        {arsip.lokasiSimpan && (
                            <EnhancedInfoField
                                icon={MapPin}
                                label="Lokasi Simpan"
                                value={namaJalurLokasi(arsip.lokasiSimpan.jalur, arsip.lokasiSimpan.code)}
                            />
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <EnhancedInfoField icon={FolderOpen} label="Filing Cabinet (FC)" value={arsip.lokasiFc} />
                            <EnhancedInfoField icon={FolderOpen} label="Laci" value={arsip.lokasiLaci} />
                            <EnhancedInfoField icon={FolderOpen} label="Folder" value={arsip.lokasiFolder} />
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base flex items-center gap-2">
                            <div className="p-1.5 rounded-lg bg-orange-100 dark:bg-orange-500/15">
                                <Clock className="h-4 w-4 text-orange-600 dark:text-orange-400" />
                            </div>
                            Jadwal Retensi Arsip (JRA)
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <EnhancedInfoField icon={Tag} label="Kode JRA" value={arsip.jraKode} />
                            <EnhancedInfoField icon={FileText} label="Uraian JRA" value={arsip.jraUraian} />
                            <EnhancedInfoField icon={Clock} label="Retensi Aktif" value={arsip.retensiAktif} />
                            <EnhancedInfoField icon={Clock} label="Retensi Inaktif" value={arsip.retensiInaktif} />
                            <EnhancedInfoField icon={Info} label="Hasil Akhir" value={arsip.hasilAkhir} teksKosong={keteranganRetensi || undefined} badge variant={arsip.hasilAkhir === 'Permanen' ? 'default' : 'destructive'} />
                            <EnhancedInfoField icon={Calendar} label="Tanggal Kadaluarsa" value={arsip.tanggalKadaluarsa ? formatDate(arsip.tanggalKadaluarsa) : null} teksKosong={keteranganRetensi || undefined} />
                            <EnhancedInfoField icon={Info} label="Status Penyusutan" value={labelStatusPenyusutan(arsip.disposalStatus)} badge variant={statusColor} className="sm:col-span-2" />
                        </div>
                        {keteranganRetensi === PESAN_MENUNGGU_PEMICU_RETENSI && (
                            <p className="mt-3 text-xs text-muted-foreground">
                                Hasil akhir, tanggal kedaluwarsa, dan kemajuan retensi baru dihitung setelah tanggal mulai hitung retensi dicatat dan diverifikasi petugas berbeda melalui Tata Kelola Retensi.
                            </p>
                        )}

                        {kemajuan && (
                            <>
                                <Separator className="my-4" />
                                <div className="space-y-3">
                                    <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                                        <Clock className="h-4 w-4 text-orange-500" /> Kemajuan Masa Aktif
                                    </h3>
                                    <div>
                                        <div className="flex justify-between text-xs mb-1.5 text-muted-foreground">
                                            <span>{formatTahun(kemajuan.tahunBerjalan)} dari {formatTahun(kemajuan.tahunAktif, 0)} tahun</span>
                                            <span className="font-semibold text-foreground">{Math.round(kemajuan.persen)}%</span>
                                        </div>
                                        <Progress value={kemajuan.persen} aria-label="Kemajuan masa aktif" className="h-2.5" />
                                        <p className="mt-1.5 text-xs text-muted-foreground">
                                            Dihitung sejak tanggal mulai hitung retensi {formatDate(kemajuan.tanggalPemicu)}.
                                        </p>
                                    </div>
                                    {daysUntilExpiry !== null && (
                                        <div className={`flex items-center gap-2 text-sm p-3 rounded-lg ${daysUntilExpiry <= 30
                                            ? 'bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 border border-red-100'
                                            : daysUntilExpiry <= 365
                                                ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-100'
                                                : 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-100'
                                            }`}>
                                            <Calendar className="h-4 w-4 shrink-0" />
                                            <span>
                                                {daysUntilExpiry > 0
                                                    ? `Kadaluarsa dalam ${daysUntilExpiry} hari (${formatDate(arsip.tanggalKadaluarsa)})`
                                                    : `Sudah kadaluarsa sejak ${formatDate(arsip.tanggalKadaluarsa)}`
                                                }
                                            </span>
                                        </div>
                                    )}
                                </div>
                            </>
                        )}
                    </CardContent>
                </Card>
            </TabsContent>

            <TabsContent value="aturan" className="mt-4">
                <Card>
                    <CardHeader className="pb-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                                <CardTitle className="flex items-center gap-2 text-base">
                                    <div className="rounded-lg bg-emerald-100 p-1.5 dark:bg-emerald-500/15">
                                        <History className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                    </div>
                                    Jejak Klasifikasi & JRA
                                </CardTitle>
                                <p className="mt-2 max-w-2xl text-xs text-muted-foreground">
                                    Setiap perubahan disimpan sebagai revisi baru. Bukti lama tidak ditimpa sehingga asal keputusan retensi tetap dapat diaudit.
                                </p>
                            </div>
                            <div className="flex flex-col items-end gap-2">
                                <RuleProvenanceBadge status={provenanceStatus} />
                                {isEditor && (
                                    <Button
                                        size="sm"
                                        className="gap-2"
                                        disabled={reconciliationBlocked}
                                        title={rekonAlasan || undefined}
                                        onClick={onOpenReconciliation}
                                    >
                                        <RefreshCw className="h-4 w-4" /> Rekonsiliasi Aturan
                                    </Button>
                                )}
                            </div>
                        </div>
                    </CardHeader>
                    <CardContent>
                        <div className={`mb-4 rounded-lg border p-3 text-sm ${provenanceStatus === 'verified'
                            ? 'border-emerald-200 bg-emerald-50/60 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300'
                            : 'border-amber-200 bg-amber-50/60 text-amber-800 dark:border-amber-800 dark:bg-amber-500/10 dark:text-amber-300'
                            }`}>
                            {provenanceMeta.description}
                            {isEditor && reconciliationBlocked && (
                                <p className="mt-1 font-medium">{rekonAlasan}</p>
                            )}
                        </div>

                        {historyLoading ? (
                            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                                <Loader2 className="h-4 w-4 animate-spin" /> Memuat riwayat aturan...
                            </div>
                        ) : historyError && ruleHistory.length === 0 ? (
                            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-800 dark:bg-red-500/10 dark:text-red-300">
                                {historyError}
                            </div>
                        ) : ruleHistory.length === 0 ? (
                            <div className="rounded-lg border border-dashed p-8 text-center">
                                <History className="mx-auto mb-2 h-8 w-8 text-muted-foreground/50" />
                                <p className="text-sm font-medium">Belum ada bukti aturan</p>
                                <p className="mt-1 text-xs text-muted-foreground">Lakukan rekonsiliasi untuk membuat revisi terverifikasi pertama.</p>
                            </div>
                        ) : (
                            <div className="space-y-3">
                                {historyError && (
                                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-700 dark:border-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
                                        {historyError}
                                    </div>
                                )}
                                {ruleHistory.map(entry => (
                                    <RuleHistoryEntry
                                        key={entry.id || entry.revision}
                                        entry={entry}
                                        current={entry.id === arsip.currentRuleSnapshotId}
                                    />
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>
            </TabsContent>

            <TabsContent value="keamanan" className="mt-4">
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base flex items-center gap-2">
                            <div className="p-1.5 rounded-lg bg-red-100 dark:bg-red-500/15">
                                <Shield className="h-4 w-4 text-red-600" />
                            </div>
                            Keamanan & Penanggung Jawab
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <EnhancedInfoField icon={Shield} label="Klasifikasi Keamanan" value={labelKelasKeamanan(arsip.klasifikasiKeamanan)} badge variant="outline" />
                            <EnhancedInfoField icon={User} label="Penanggung Jawab" value={arsip.personInCharge} />
                            <EnhancedInfoField icon={FileText} label="Keterangan" value={arsip.keterangan} className="sm:col-span-2 whitespace-pre-line" />
                        </div>
                    </CardContent>
                </Card>
            </TabsContent>

            <TabsContent value="surat" className="mt-4">
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base flex items-center gap-2">
                            <div className="p-1.5 rounded-lg bg-teal-100 dark:bg-teal-500/15">
                                <BookOpen className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                            </div>
                            Informasi Surat Asli
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <EnhancedInfoField icon={Hash} label="Nomor Surat" value={arsip.nomorSuratOriginal} />
                            <EnhancedInfoField icon={Calendar} label="Tanggal Surat" value={formatDate(arsip.tanggalSuratOriginal)} />
                            <EnhancedInfoField icon={FileText} label="Perihal" value={arsip.perihalOriginal} className="sm:col-span-2" />
                        </div>
                        {suratUrl && (
                            <>
                                <Separator className="my-4" />
                                <Button asChild variant="outline" className="gap-2 w-full sm:w-auto">
                                    <Link to={suratUrl}>
                                        <ExternalLink className="h-4 w-4" />
                                        Buka {jenisLabel} Asli
                                        <ChevronRight className="h-4 w-4 ml-auto" />
                                    </Link>
                                </Button>
                            </>
                        )}
                    </CardContent>
                </Card>
            </TabsContent>

            {arsip.rangkaianId && (
                <TabsContent value="alur" className="mt-4">
                    <Card>
                        <CardHeader className="pb-3">
                            <CardTitle className="text-base flex items-center gap-2">
                                <div className="p-1.5 rounded-lg bg-purple-100 dark:bg-purple-500/15">
                                    <GitBranch className="h-4 w-4 text-purple-600 dark:text-purple-400" aria-hidden="true" />
                                </div>
                                Alur Surat
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <p className="text-sm">
                                Berkas ini dibuat dari alur surat <span className="font-mono">{arsip.nomorSuratOriginal || '-'}</span>.
                                Setiap surat di dalam alur itu menjadi satu butir berkas.
                            </p>
                            <ol aria-label="Surat dalam berkas" className="space-y-2">
                                {(arsip.items || []).filter(item => item.sourceSuratMasukId || item.sourceSuratKeluarId).map((item, idx) => {
                                    const masuk = Boolean(item.sourceSuratMasukId)
                                    return (
                                        <li key={item.id || idx} className="flex flex-col gap-1 rounded-md border p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                                            <span className="min-w-0 break-words">
                                                <span className="mr-2 text-xs text-muted-foreground">{item.nomorItem || idx + 1}.</span>
                                                {item.uraianItem || "-"}
                                            </span>
                                            <Link
                                                className="shrink-0 font-medium text-primary underline underline-offset-2"
                                                to={masuk ? `/surat/masuk/${item.sourceSuratMasukId}` : `/surat/keluar/${item.sourceSuratKeluarId}`}
                                            >
                                                Buka {masuk ? 'surat masuk' : 'surat keluar'}
                                            </Link>
                                        </li>
                                    )
                                })}
                            </ol>
                            <Button asChild variant="outline" className="gap-2 w-full sm:w-auto">
                                <Link to={`/surat/lacak?rangkaian=${encodeURIComponent(arsip.rangkaianId)}`}>
                                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                                    Buka Alur Surat
                                </Link>
                            </Button>
                        </CardContent>
                    </Card>
                </TabsContent>
            )}
        </Tabs>
    )
}

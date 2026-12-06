import { AlertCircle, Loader2, Plus, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Textarea } from '@/components/ui/textarea'
import { GagalMuatDaftar } from '@/components/GagalMuatDaftar'

export function PenyusutanCreateCard({
    activeTab,
    jenisConf,
    candidates,
    candidatesGagal,
    selectedCandidates,
    createKeterangan,
    creating,
    onRetryCandidates,
    onToggleCandidate,
    onSelectAll,
    onKeteranganChange,
    onClose,
    onSubmit,
}) {
    return (
        <Card className="flex flex-col overflow-hidden border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/10 dark:bg-emerald-500/5 shadow-sm animate-in fade-in slide-in-from-right-4 duration-300 lg:h-full">
            <CardHeader className="pb-3 border-b bg-emerald-50/50 dark:bg-emerald-500/10">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <div className="p-1.5 bg-emerald-100 dark:bg-emerald-500/15 rounded-md text-emerald-700 dark:text-emerald-300">
                            <Plus aria-hidden="true" className="h-4 w-4" />
                        </div>
                        <CardTitle className="text-base text-emerald-950 dark:text-emerald-100">Buat Usulan {jenisConf.label} Baru</CardTitle>
                    </div>
                    <Button type="button" variant="ghost" size="sm" aria-label="Tutup formulir usulan" disabled={creating} onClick={onClose}>
                        <X aria-hidden="true" className="h-4 w-4" />
                    </Button>
                </div>
                <CardDescription>Pilih arsip yang memenuhi syarat untuk di-{activeTab}kan</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col p-0 lg:overflow-hidden">
                {candidatesGagal ? (
                    <GagalMuatDaftar judul="Arsip yang memenuhi syarat gagal dimuat" onCobaLagi={onRetryCandidates} />
                ) : candidates.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
                        <AlertCircle aria-hidden="true" className="h-10 w-10 text-muted-foreground/40 mb-3" />
                        <p className="font-medium text-muted-foreground">Tidak ada arsip yang memenuhi syarat</p>
                        <p className="text-sm text-muted-foreground/70 mt-1 max-w-sm">
                            Pastikan retensi arsip sudah habis dan sesuai dengan kriteria {activeTab}.
                        </p>
                    </div>
                ) : (
                    <>
                        <div className="p-4 border-b bg-background/50 flex items-center justify-between sticky top-0 z-10">
                            <span className="text-sm font-medium">{selectedCandidates.length} arsip dipilih</span>
                            <Button type="button" variant="outline" size="sm" disabled={creating} onClick={onSelectAll} className="h-8 text-xs">
                                {selectedCandidates.length === candidates.length ? 'Hapus Semua' : 'Pilih Semua'}
                            </Button>
                        </div>
                        <ScrollArea className="flex-1 p-4">
                            <div className="space-y-2">
                                {candidates.map(c => (
                                    <label
                                        key={c.id}
                                        className={`flex items-start gap-3 p-3 rounded-md border transition-all cursor-pointer ${selectedCandidates.includes(c.id) ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 shadow-sm' : 'hover:bg-muted/50 border-border'}`}
                                    >
                                        <input
                                            type="checkbox"
                                            disabled={creating}
                                            checked={selectedCandidates.includes(c.id)}
                                            onChange={() => onToggleCandidate(c.id)}
                                            className="mt-1 rounded border-border text-emerald-600 focus:ring-emerald-500"
                                        />
                                        <div className="flex-1 min-w-0">
                                            <div className="flex justify-between gap-2">
                                                <p className="text-sm font-medium text-foreground truncate">{c.uraianBerkas || c.uraianItem || 'Tanpa uraian'}</p>
                                                <Badge variant="secondary" className="text-xs h-5">{c.hasilAkhir || '-'}</Badge>
                                            </div>
                                            <p className="text-xs text-muted-foreground mt-1 font-mono">
                                                {c.kodeKlasifikasi || '-'} • {c.nomorBerkas || '-'}
                                            </p>
                                        </div>
                                    </label>
                                ))}
                            </div>
                        </ScrollArea>
                        <div className="p-4 border-t bg-background">
                            <label htmlFor="penyusutan-keterangan" className="text-sm font-medium mb-1.5 block">Keterangan (opsional)</label>
                            <Textarea
                                id="penyusutan-keterangan"
                                className="resize-none text-sm mb-4"
                                disabled={creating}
                                rows={2}
                                value={createKeterangan}
                                onChange={e => onKeteranganChange(e.target.value)}
                                placeholder="Tambahkan catatan untuk usulan ini..."
                            />
                            <div className="flex gap-2 justify-end">
                                <Button type="button" variant="outline" disabled={creating} onClick={onClose}>Batal</Button>
                                <Button type="button" onClick={onSubmit} disabled={creating || selectedCandidates.length === 0}>
                                    {creating ? <Loader2 aria-hidden="true" className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus aria-hidden="true" className="mr-1.5 h-4 w-4" />}
                                    {creating ? 'Menyimpan…' : `Buat Usulan (${selectedCandidates.length})`}
                                </Button>
                            </div>
                        </div>
                    </>
                )}
            </CardContent>
        </Card>
    )
}

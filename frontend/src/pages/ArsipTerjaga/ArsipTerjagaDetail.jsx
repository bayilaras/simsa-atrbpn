import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { FormField } from '@/components/ui/form-field'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import {
    Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog'
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { Edit, Loader2, Send } from 'lucide-react'
import { formatTanggalSingkat } from '@/lib/format-tanggal'
import { KATEGORI_CONFIG, STATUS_PELAPORAN_CONFIG } from './constants'
import { PERIODE_MAKS, PERIODE_MIN } from './payload'

export default function ArsipTerjagaDetail({
    open, onOpenChange, selectedItem, isEditing, setIsEditing,
    form, setForm, onUpdate, onOpenReport, menyimpan = false
}) {
    return (
        <Dialog open={open} onOpenChange={(next) => { if (!menyimpan) onOpenChange(next) }}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>{isEditing ? 'Edit Arsip Terjaga' : 'Detail Arsip Terjaga'}</DialogTitle>
                    <DialogDescription className="sr-only">Informasi dan pengelolaan metadata arsip terjaga.</DialogDescription>
                </DialogHeader>
                {selectedItem && (
                    <div className="space-y-6">
                        {/* Arsip Info Header */}
                        <div className="bg-muted/50 p-4 rounded-lg border space-y-2">
                            <div className="flex flex-wrap justify-between items-start gap-2">
                                <div className="min-w-0">
                                    <h3 className="font-semibold text-lg">{selectedItem.nomorBerkas || 'Tanpa Nomor Berkas'}</h3>
                                    <p className="text-muted-foreground text-sm">{selectedItem.uraianBerkas || selectedItem.perihalOriginal}</p>
                                </div>
                                <Badge variant="outline" className={KATEGORI_CONFIG[selectedItem.kategoriTerjaga]?.color}>
                                    {KATEGORI_CONFIG[selectedItem.kategoriTerjaga]?.label}
                                </Badge>
                            </div>
                            <div className="text-xs font-mono text-muted-foreground">
                                Kode Klasifikasi: {selectedItem.kodeKlasifikasi || '-'} | No. Surat: {selectedItem.nomorSuratOriginal || '-'}
                            </div>
                        </div>

                        {isEditing ? (
                            <div className="space-y-4">
                                <FormField label="Kategori Terjaga" className="space-y-2">
                                    {({ id }) => (
                                    <Select value={form.kategoriTerjaga} onValueChange={v => setForm(f => ({ ...f, kategoriTerjaga: v }))}>
                                        <SelectTrigger id={id}><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                            {Object.entries(KATEGORI_CONFIG).filter(([k, v]) => !v.legacy || k === selectedItem.kategoriTerjaga).map(([k, v]) => (
                                                <SelectItem key={k} value={k} disabled={v.legacy}>{v.label}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    )}
                                </FormField>
                                <FormField label="Dasar Hukum" className="space-y-2">
                                    {({ id }) => <Textarea id={id} value={form.dasarHukum} onChange={e => setForm(f => ({ ...f, dasarHukum: e.target.value }))} rows={2} />}
                                </FormField>
                                <FormField label="Uraian Isi" className="space-y-2">
                                    {({ id }) => <Textarea id={id} value={form.uraianIsi} onChange={e => setForm(f => ({ ...f, uraianIsi: e.target.value }))} rows={3} />}
                                </FormField>
                                <div className="grid gap-4 sm:grid-cols-2">
                                    <FormField label="Tgl. Review Berikutnya" className="space-y-2">
                                        {({ id }) => <Input id={id} type="date" value={form.tanggalReviewSelanjutnya} onChange={e => setForm(f => ({ ...f, tanggalReviewSelanjutnya: e.target.value }))} />}
                                    </FormField>
                                    <div className="space-y-2">
                                        <Label htmlFor="arsip-terjaga-ubah-periode">Periode Lapor (Hari)</Label>
                                        <Input id="arsip-terjaga-ubah-periode" type="number" inputMode="numeric" value={form.periodePelaporanHari} onChange={e => setForm(f => ({ ...f, periodePelaporanHari: e.target.value }))} min={PERIODE_MIN} max={PERIODE_MAKS} step={1} />
                                    </div>
                                </div>
                                <FormField label="Catatan" className="space-y-2">
                                    {({ id }) => <Textarea id={id} value={form.catatan} onChange={e => setForm(f => ({ ...f, catatan: e.target.value }))} rows={2} />}
                                </FormField>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
                                <div className="space-y-4">
                                    <div>
                                        <p className="text-muted-foreground text-xs font-medium leading-none">Status Pelaporan</p>
                                        <div className="mt-1">
                                            <Badge variant="outline" className={STATUS_PELAPORAN_CONFIG[selectedItem.statusPelaporan]?.color}>
                                                {STATUS_PELAPORAN_CONFIG[selectedItem.statusPelaporan]?.label}
                                            </Badge>
                                        </div>
                                    </div>
                                    <div>
                                        <p className="text-muted-foreground text-xs font-medium leading-none">No. Laporan ANRI</p>
                                        <div className="font-medium mt-1">{selectedItem.nomorLaporanANRI || '-'}</div>
                                    </div>
                                    <div>
                                        <p className="text-muted-foreground text-xs font-medium leading-none">Tanggal Pelaporan Terakhir</p>
                                        <div className="font-medium mt-1">{formatTanggalSingkat(selectedItem.tanggalPelaporan)}</div>
                                    </div>
                                </div>
                                <div className="space-y-4">
                                    <div>
                                        <p className="text-muted-foreground text-xs font-medium leading-none">Dasar Hukum</p>
                                        <div className="mt-1">{selectedItem.dasarHukum || '-'}</div>
                                    </div>
                                    <div>
                                        <p className="text-muted-foreground text-xs font-medium leading-none">Uraian Isi</p>
                                        <div className="mt-1">{selectedItem.uraianIsi || '-'}</div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <p className="text-muted-foreground text-xs font-medium leading-none">Tgl. Penetapan</p>
                                            <div>{formatTanggalSingkat(selectedItem.tanggalPenetapan)}</div>
                                        </div>
                                        <div>
                                            <p className="text-muted-foreground text-xs font-medium leading-none">Periode Lapor</p>
                                            <div>{selectedItem.periodePelaporanHari || 365} hari</div>
                                        </div>
                                    </div>
                                </div>
                                <div className="md:col-span-2">
                                    <p className="text-muted-foreground text-xs font-medium leading-none">Catatan</p>
                                    <div className="mt-1 p-2 bg-muted/20 rounded border">{selectedItem.catatan || '-'}</div>
                                </div>
                            </div>
                        )}
                    </div>
                )}
                <DialogFooter sticky>
                    {isEditing ? (
                        <>
                            <Button variant="outline" disabled={menyimpan} onClick={() => setIsEditing(false)}>Batal</Button>
                            <Button onClick={onUpdate} disabled={menyimpan}>
                                {menyimpan && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                                {menyimpan ? 'Menyimpan…' : 'Simpan Perubahan'}
                            </Button>
                        </>
                    ) : (
                        <>
                            <Button variant="outline" onClick={() => onOpenChange(false)}>Tutup</Button>
                            {selectedItem && (
                                <Button onClick={() => { onOpenChange(false); onOpenReport(selectedItem) }}>
                                    <Send className="h-4 w-4 mr-2" /> Catatan pelaporan
                                </Button>
                            )}
                            <Button variant="secondary" onClick={() => setIsEditing(true)}>
                                <Edit className="h-4 w-4 mr-2" /> Edit Data
                            </Button>
                        </>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

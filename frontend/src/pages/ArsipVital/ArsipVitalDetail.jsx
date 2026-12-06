import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { FormField } from '@/components/ui/form-field'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import {
    Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog'
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { Edit, Loader2 } from 'lucide-react'
import { formatTanggalSingkat } from '@/lib/format-tanggal'
import { KATEGORI_CONFIG, KEKRITISAN_CONFIG, STATUS_PROTEKSI_CONFIG, METODE_PROTEKSI } from './constants'

export default function ArsipVitalDetail({
    open, onOpenChange, selectedItem, isEditing, setIsEditing,
    form, setForm, onUpdate, menyimpan = false
}) {
    return (
        <Dialog open={open} onOpenChange={(next) => { if (!menyimpan) onOpenChange(next) }}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>{isEditing ? 'Edit Arsip Vital' : 'Detail Arsip Vital'}</DialogTitle>
                    <DialogDescription className="sr-only">
                        Informasi dan pengelolaan metadata proteksi arsip vital.
                    </DialogDescription>
                </DialogHeader>
                {selectedItem && (
                    <div className="space-y-6">
                        {/* Arsip Info Header */}
                        <div className="bg-muted/50 p-4 rounded-lg border space-y-2">
                            <div className="flex justify-between items-start">
                                <div>
                                    <h3 className="font-semibold text-lg">{selectedItem.nomorBerkas || 'Tanpa Nomor Berkas'}</h3>
                                    <p className="text-muted-foreground text-sm">{selectedItem.uraianBerkas || selectedItem.perihalOriginal}</p>
                                </div>
                                <div className="flex flex-col items-end gap-1">
                                    <Badge variant="outline" className={KATEGORI_CONFIG[selectedItem.kategoriVital]?.color}>
                                        {KATEGORI_CONFIG[selectedItem.kategoriVital]?.label}
                                    </Badge>
                                    <Badge variant="outline" className={KEKRITISAN_CONFIG[selectedItem.tingkatKekritisan]?.color}>
                                        {KEKRITISAN_CONFIG[selectedItem.tingkatKekritisan]?.label}
                                    </Badge>
                                </div>
                            </div>
                            <div className="text-xs font-mono text-muted-foreground">
                                Kode Klasifikasi: {selectedItem.kodeKlasifikasi || '-'} | No. Surat: {selectedItem.nomorSuratOriginal || '-'}
                            </div>
                        </div>

                        {isEditing ? (
                            <div className="space-y-4">
                                <div className="grid gap-4 sm:grid-cols-2">
                                    <FormField label="Kategori" className="space-y-2">
                                        {({ id }) => (
                                        <Select value={form.kategoriVital} onValueChange={v => setForm(f => ({ ...f, kategoriVital: v }))}>
                                            <SelectTrigger id={id}><SelectValue /></SelectTrigger>
                                            <SelectContent>
                                                {Object.entries(KATEGORI_CONFIG).map(([k, v]) => (
                                                    <SelectItem key={k} value={k}>{v.label}</SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                        )}
                                    </FormField>
                                    <FormField label="Kekritisan" className="space-y-2">
                                        {({ id }) => (
                                        <Select value={form.tingkatKekritisan} onValueChange={v => setForm(f => ({ ...f, tingkatKekritisan: v }))}>
                                            <SelectTrigger id={id}><SelectValue /></SelectTrigger>
                                            <SelectContent>
                                                {Object.entries(KEKRITISAN_CONFIG).map(([k, v]) => (
                                                    <SelectItem key={k} value={k}>{v.label}</SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                        )}
                                    </FormField>
                                </div>
                                <div className="grid gap-4 sm:grid-cols-2">
                                    <FormField label="Status Proteksi" className="space-y-2">
                                        {({ id }) => (
                                        <Select value={form.statusProteksi} onValueChange={v => setForm(f => ({ ...f, statusProteksi: v }))}>
                                            <SelectTrigger id={id}><SelectValue /></SelectTrigger>
                                            <SelectContent>
                                                {Object.entries(STATUS_PROTEKSI_CONFIG).map(([k, v]) => (
                                                    <SelectItem key={k} value={k}>{v.label}</SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                        )}
                                    </FormField>
                                    <FormField label="Metode" className="space-y-2">
                                        {({ id }) => (
                                        <Select value={form.metodeProteksi} onValueChange={v => setForm(f => ({ ...f, metodeProteksi: v }))}>
                                            <SelectTrigger id={id}><SelectValue /></SelectTrigger>
                                            <SelectContent>
                                                {METODE_PROTEKSI.map(m => (
                                                    <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                        )}
                                    </FormField>
                                </div>
                                <FormField label="Alasan Penetapan" className="space-y-2">
                                    {({ id }) => <Textarea id={id} value={form.alasanPenetapan} onChange={e => setForm(f => ({ ...f, alasanPenetapan: e.target.value }))} rows={2} />}
                                </FormField>
                                <div className="grid gap-4 sm:grid-cols-2">
                                    <FormField label="Lokasi Backup" className="space-y-2">
                                        {({ id }) => <Input id={id} value={form.lokasiBackup} onChange={e => setForm(f => ({ ...f, lokasiBackup: e.target.value }))} />}
                                    </FormField>
                                    <FormField label="Tgl. Review" className="space-y-2">
                                        {({ id }) => <Input id={id} type="date" value={form.tanggalReviewSelanjutnya} onChange={e => setForm(f => ({ ...f, tanggalReviewSelanjutnya: e.target.value }))} />}
                                    </FormField>
                                </div>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
                                <div className="space-y-4">
                                    <div>
                                        <p className="text-muted-foreground text-xs font-medium leading-none">Status Proteksi</p>
                                        <div className="mt-1">
                                            <Badge variant="outline" className={STATUS_PROTEKSI_CONFIG[selectedItem.statusProteksi]?.color}>
                                                {STATUS_PROTEKSI_CONFIG[selectedItem.statusProteksi]?.label}
                                            </Badge>
                                        </div>
                                    </div>
                                    <div>
                                        <p className="text-muted-foreground text-xs font-medium leading-none">Metode Proteksi</p>
                                        <div className="font-medium mt-1">{selectedItem.metodeProteksi ? METODE_PROTEKSI.find(m => m.value === selectedItem.metodeProteksi)?.label : '-'}</div>
                                    </div>
                                    <div>
                                        <p className="text-muted-foreground text-xs font-medium leading-none">Lokasi & Media</p>
                                        <div className="font-medium mt-1">{selectedItem.lokasiBackup || '-'} ({selectedItem.mediaBackup || '-'})</div>
                                    </div>
                                </div>
                                <div className="space-y-4">
                                    <div>
                                        <p className="text-muted-foreground text-xs font-medium leading-none">Alasan Penetapan</p>
                                        <div className="mt-1">{selectedItem.alasanPenetapan || '-'}</div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <p className="text-muted-foreground text-xs font-medium leading-none">Tgl. Penetapan</p>
                                            <div>{formatTanggalSingkat(selectedItem.tanggalPenetapan)}</div>
                                        </div>
                                        <div>
                                            <p className="text-muted-foreground text-xs font-medium leading-none">Jadwal Review</p>
                                            <div className="text-red-600 dark:text-red-400 font-medium">{formatTanggalSingkat(selectedItem.tanggalReviewSelanjutnya)}</div>
                                        </div>
                                    </div>
                                    <div>
                                        <p className="text-muted-foreground text-xs font-medium leading-none">Penanggung Jawab</p>
                                        <div>{selectedItem.penanggungJawab || '-'}</div>
                                    </div>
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

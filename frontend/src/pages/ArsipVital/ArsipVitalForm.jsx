import { useState, useCallback, useRef } from 'react'
import { arsipService } from '@/services/arsip.service'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { FormField } from '@/components/ui/form-field'
import { Textarea } from '@/components/ui/textarea'
import {
    Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from '@/components/ui/dialog'
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { ShieldAlert, Search, FileText, Loader2 } from 'lucide-react'
import { useIsianDialog } from '@/hooks/use-isian-dialog'
import { KATEGORI_CONFIG, KEKRITISAN_CONFIG, METODE_PROTEKSI } from './constants'

export default function ArsipVitalForm({ open, onOpenChange, form, setForm, onSubmit, unitKerjaId, menyimpan = false }) {
    const [arsipSearch, setArsipSearch] = useState('')
    const [arsipList, setArsipList] = useState([])
    const [loadingArsip, setLoadingArsip] = useState(false)
    // Hanya jawaban pencarian terbaru yang boleh mengisi daftar pilihan.
    const urutanCari = useRef(0)
    const { tandaiDiubah, bolehTutup, dialogPeringatan } = useIsianDialog({ open })

    const ubah = (patch) => {
        setForm(f => ({ ...f, ...patch }))
        tandaiDiubah()
    }

    const searchArsip = useCallback(async (query) => {
        if (!query || query.length < 3) return
        const urutan = ++urutanCari.current
        setLoadingArsip(true)
        try {
            const res = await arsipService.search({ q: query, limit: 5, unitKerjaId })
            if (urutan === urutanCari.current && res.success) setArsipList(res.data)
        } catch (err) {
            console.error(err)
        } finally {
            if (urutan === urutanCari.current) setLoadingArsip(false)
        }
    }, [unitKerjaId])

    const handleOpenChange = async (val) => {
        if (!val) {
            if (!(await bolehTutup())) return
            setArsipSearch('')
            setArsipList([])
        }
        onOpenChange(val)
    }

    return (
        <>
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <ShieldAlert className="h-5 w-5 text-red-600 dark:text-red-400" />
                        Tetapkan Arsip Vital
                    </DialogTitle>
                    <DialogDescription>
                        Pastikan arsip memenuhi kriteria vital: esensial, tak tergantikan, dan krusial bagi organisasi.
                    </DialogDescription>
                </DialogHeader>
                <div className="grid gap-6 py-4">
                    {/* Arsip Picker */}
                    <div className="space-y-3">
                        <h3 className="text-base font-semibold leading-none">1. Identifikasi Arsip</h3>
                        <div className="p-4 bg-muted/40 rounded-lg space-y-3 border">
                            <Label htmlFor="arsip-vital-cari">Cari Arsip dari Database *</Label>
                            <div className="relative">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                <Input
                                    id="arsip-vital-cari"
                                    placeholder="Ketik nomor berkas atau isi ringkas..."
                                    value={arsipSearch}
                                    onChange={e => { setArsipSearch(e.target.value); searchArsip(e.target.value) }}
                                    className="pl-9"
                                />
                            </div>
                            {loadingArsip && <p className="text-xs text-muted-foreground animate-pulse">Sedang mencari...</p>}
                            {arsipList.length > 0 && !form.arsipId && (
                                <ul aria-label="Hasil pencarian arsip" className="border rounded-md max-h-40 overflow-y-auto bg-card shadow-sm">
                                    {arsipList.map(a => (
                                        <li key={a.id} className="border-b last:border-0">
                                            <button type="button" className="block w-full p-3 text-left text-sm hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring group"
                                                onClick={() => { ubah({ arsipId: a.id }); setArsipSearch(a.nomorBerkas || a.uraianBerkas || a.id) }}>
                                                <span className="block font-medium group-hover:text-red-700 dark:group-hover:text-red-300">{a.nomorBerkas || 'Tanpa Nomor'}</span>
                                                <span className="block text-muted-foreground text-xs">{a.uraianBerkas || a.perihalOriginal || '-'}</span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {form.arsipId && (
                                <div className="flex items-center gap-2 text-sm text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/15 p-2 rounded border border-emerald-200 dark:border-emerald-500/30">
                                    <FileText className="h-4 w-4" />
                                    <span>Arsip berhasil dipilih</span>
                                    <Button variant="ghost" size="sm" className="h-auto p-0 text-muted-foreground ml-auto hover:text-red-600"
                                        onClick={() => { ubah({ arsipId: '' }); setArsipSearch('') }}>Ubah</Button>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Klasifikasi */}
                    <div className="space-y-3">
                        <h3 className="text-base font-semibold leading-none">2. Klasifikasi Kepentingan</h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <FormField label="Kategori Vital *" className="space-y-2">
                                {({ id }) => (
                                    <Select value={form.kategoriVital} onValueChange={v => ubah({ kategoriVital: v })}>
                                        <SelectTrigger id={id}><SelectValue placeholder="Pilih kategori" /></SelectTrigger>
                                        <SelectContent>
                                            {Object.entries(KATEGORI_CONFIG).map(([k, v]) => (
                                                <SelectItem key={k} value={k}>{v.label}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                )}
                            </FormField>
                            <FormField label="Tingkat Kekritisan *" className="space-y-2">
                                {({ id }) => (
                                    <Select value={form.tingkatKekritisan} onValueChange={v => ubah({ tingkatKekritisan: v })}>
                                        <SelectTrigger id={id}><SelectValue placeholder="Pilih tingkat" /></SelectTrigger>
                                        <SelectContent>
                                            {Object.entries(KEKRITISAN_CONFIG).map(([k, v]) => (
                                                <SelectItem key={k} value={k}>{v.label}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                )}
                            </FormField>
                        </div>
                        <FormField label="Alasan Penetapan" className="space-y-2">
                            {({ id }) => (
                                <Textarea
                                    id={id}
                                    value={form.alasanPenetapan}
                                    onChange={e => ubah({ alasanPenetapan: e.target.value })}
                                    placeholder="Jelaskan alasan mengapa arsip ini sangat vital..."
                                    rows={2}
                                />
                            )}
                        </FormField>
                    </div>

                    {/* Proteksi */}
                    <div className="space-y-3">
                        <h3 className="text-base font-semibold leading-none">3. Metode Proteksi & Backup</h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-muted/40 p-4 rounded-lg border">
                            <FormField label="Metode Proteksi" className="space-y-2">
                                {({ id }) => (
                                    <Select value={form.metodeProteksi} onValueChange={v => ubah({ metodeProteksi: v })}>
                                        <SelectTrigger id={id}><SelectValue placeholder="Pilih metode" /></SelectTrigger>
                                        <SelectContent>
                                            {METODE_PROTEKSI.map(m => (
                                                <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                )}
                            </FormField>
                            <FormField label="Jadwal Backup" className="space-y-2">
                                {({ id }) => (
                                    <Select value={form.jadwalBackup} onValueChange={v => ubah({ jadwalBackup: v })}>
                                        <SelectTrigger id={id}><SelectValue placeholder="Pilih jadwal" /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="harian">Harian</SelectItem>
                                            <SelectItem value="mingguan">Mingguan</SelectItem>
                                            <SelectItem value="bulanan">Bulanan</SelectItem>
                                            <SelectItem value="tahunan">Tahunan</SelectItem>
                                        </SelectContent>
                                    </Select>
                                )}
                            </FormField>
                            <FormField label="Lokasi Backup/Simpan" className="space-y-2">
                                {({ id }) => <Input id={id} value={form.lokasiBackup} onChange={e => ubah({ lokasiBackup: e.target.value })} placeholder="contoh: Data Center, Lemari Besi" />}
                            </FormField>
                            <FormField label="Media Backup" className="space-y-2">
                                {({ id }) => <Input id={id} value={form.mediaBackup} onChange={e => ubah({ mediaBackup: e.target.value })} placeholder="contoh: HDD, Cloud, Microfilm" />}
                            </FormField>
                        </div>
                    </div>

                    {/* Tanggal */}
                    <div className="grid gap-4 sm:grid-cols-2">
                        <FormField label="Tgl. Penetapan" className="space-y-2">
                            {({ id }) => <Input id={id} type="date" value={form.tanggalPenetapan} onChange={e => ubah({ tanggalPenetapan: e.target.value })} />}
                        </FormField>
                        <FormField label="Tgl. Review Berikutnya" className="space-y-2">
                            {({ id }) => <Input id={id} type="date" value={form.tanggalReviewSelanjutnya} onChange={e => ubah({ tanggalReviewSelanjutnya: e.target.value })} />}
                        </FormField>
                    </div>
                    <FormField label="Penanggung Jawab" className="space-y-2">
                        {({ id }) => <Input id={id} value={form.penanggungJawab} onChange={e => ubah({ penanggungJawab: e.target.value })} placeholder="Nama penanggung jawab..." />}
                    </FormField>
                </div>
                <DialogFooter sticky>
                    <Button variant="outline" disabled={menyimpan} onClick={() => handleOpenChange(false)}>Batal</Button>
                    <Button onClick={onSubmit} disabled={!form.arsipId || menyimpan}>
                        {menyimpan && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                        {menyimpan ? 'Menyimpan…' : 'Tetapkan'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
        {dialogPeringatan}
        </>
    )
}

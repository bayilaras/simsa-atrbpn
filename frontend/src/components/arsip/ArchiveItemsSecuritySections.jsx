import { AlertTriangle, Archive, Folder, Info, Loader2, MapPin, Plus, Shield, User, X } from 'lucide-react'
import { PESAN_KELAS_TERBATAS_PERAN } from '@/lib/kelas-keamanan'
import { LokasiSimpanPicker } from '@/components/arsip/LokasiSimpanPicker'
import { LABEL_LOKASI_SIMPAN, PETUNJUK_LOKASI_SIMPAN } from '@/components/arsip/lokasi-simpan'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
    GALAT_PERNYATAAN_ARSIP,
    idPetunjuk,
    JUDUL_ARSIP_PERMANEN,
    KLASIFIKASI_KEAMANAN_OPTIONS,
    PERNYATAAN_ARSIP_PERMANEN,
    PESAN_ARSIP_PERMANEN,
    TINGKAT_PERKEMBANGAN_OPTIONS,
} from './archive-dialog-helpers'
import { ArchiveSectionHeader } from './ArchiveIdentificationSection'

export function ArchiveItemsSection({
    items,
    bolehPilihLokasi,
    unitArsip,
    storageLocationId,
    loading,
    onAddItem,
    onRemoveItem,
    onItemChange,
    onLocationChange,
}) {
    return (
        <section className="bg-card rounded-xl border shadow-sm overflow-hidden hover:shadow-md transition-shadow duration-200">
            <div className="bg-amber-50/50 dark:bg-amber-500/10 px-6 py-4 flex flex-wrap items-center justify-between gap-2 border-b border-amber-100/50 dark:border-amber-500/20">
                <ArchiveSectionHeader
                    number={2}
                    title="Detail Item Arsip"
                    icon={Folder}
                    textClass="text-amber-700 dark:text-amber-300"
                    iconBgClass="bg-amber-100 dark:bg-amber-500/15"
                    borderClass="border-amber-200 dark:border-amber-500/30"
                />
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onAddItem}
                    className="text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30 hover:bg-amber-50 dark:hover:bg-amber-500/15 hover:text-amber-800 dark:hover:text-amber-300 hover:border-amber-300 transition-all font-medium"
                >
                    <Plus className="h-4 w-4 mr-1.5" /> Tambah Item
                </Button>
            </div>

            <div className="p-6 space-y-6">
                <Alert className="bg-muted/50 border-border text-muted-foreground">
                    <Info className="h-4 w-4 text-muted-foreground mt-0.5" />
                    <AlertDescription className="text-sm ml-2">
                        Setiap berkas dapat memiliki beberapa item arsip.
                        Klik &ldquo;Tambah Item&rdquo; untuk menambah item baru.
                    </AlertDescription>
                </Alert>

                {items.map((item, index) => (
                    <Card key={index} className="border border-border overflow-hidden shadow-sm hover:shadow-md transition-all duration-200 group">
                        <div className="bg-amber-700 dark:bg-amber-800 text-white px-5 py-3 flex justify-between items-center">
                            <span className="font-semibold flex items-center gap-2 text-sm uppercase tracking-wide">
                                <Folder className="h-4 w-4 text-white/90" />
                                Item Arsip #{index + 1}
                            </span>
                            {items.length > 1 && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => onRemoveItem(index)}
                                    aria-label={`Hapus item arsip #${index + 1}`}
                                    className="text-white/90 hover:text-white hover:bg-white/20 h-7 w-7 p-0 rounded-full transition-colors"
                                >
                                    <X className="h-4 w-4" aria-hidden="true" />
                                </Button>
                            )}
                        </div>

                        <CardContent className="p-5 space-y-5">
                            <div className="grid grid-cols-12 gap-5">
                                <div className="col-span-12 md:col-span-3">
                                    <FormField label="Nomor Item" htmlFor={`arsip-item-${index}-nomor`}>
                                        <Input
                                            id={`arsip-item-${index}-nomor`}
                                            value={item.nomor}
                                            onChange={(e) => onItemChange(index, 'nomor', e.target.value)}
                                            className="bg-muted/50 h-9"
                                        />
                                    </FormField>
                                </div>
                                <div className="col-span-12 md:col-span-9">
                                    <FormField label="Uraian Informasi Item" required htmlFor={`arsip-item-${index}-uraian`}>
                                        <Input
                                            id={`arsip-item-${index}-uraian`}
                                            value={item.uraian}
                                            onChange={(e) => onItemChange(index, 'uraian', e.target.value)}
                                            placeholder="Deskripsi detail item arsip..."
                                            className="bg-muted/50 h-9 focus:border-amber-400 focus:ring-amber-400"
                                        />
                                    </FormField>
                                </div>
                            </div>

                            <div className="grid grid-cols-12 gap-5">
                                <div className="col-span-12 md:col-span-4">
                                    <FormField label="Tingkat Perkembangan" required htmlFor={`arsip-item-${index}-perkembangan`}>
                                        <Select
                                            value={item.perkembangan}
                                            onValueChange={(v) => onItemChange(index, 'perkembangan', v)}
                                        >
                                            <SelectTrigger id={`arsip-item-${index}-perkembangan`} className="bg-muted/50 h-9">
                                                <SelectValue placeholder="Pilih..." />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {TINGKAT_PERKEMBANGAN_OPTIONS.map(opt => (
                                                    <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </FormField>
                                </div>
                                <div className="col-span-12 md:col-span-4">
                                    <FormField label="Tanggal Arsip" required htmlFor={`arsip-item-${index}-tanggal`}>
                                        <Input
                                            id={`arsip-item-${index}-tanggal`}
                                            type="date"
                                            value={item.tanggal}
                                            onChange={(e) => onItemChange(index, 'tanggal', e.target.value)}
                                            className="bg-muted/50 h-9"
                                        />
                                    </FormField>
                                </div>
                                <div className="col-span-12 md:col-span-4">
                                    <FormField label="Jumlah" htmlFor={`arsip-item-${index}-jumlah`}>
                                        <Input
                                            id={`arsip-item-${index}-jumlah`}
                                            type="number"
                                            min="1"
                                            max="10000"
                                            value={item.jumlah}
                                            onChange={(e) => onItemChange(index, 'jumlah', Math.min(10000, Math.max(1, parseInt(e.target.value, 10) || 1)))}
                                            className="bg-muted/50 h-9"
                                        />
                                    </FormField>
                                </div>
                            </div>

                            <div className="pt-4 border-t border-dashed border-border">
                                <p className="text-amber-700 dark:text-amber-300 font-semibold text-xs uppercase tracking-wider flex items-center gap-2 mb-3 leading-none">
                                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                                    Lokasi Penyimpanan Fisik
                                </p>
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-amber-50/30 dark:bg-amber-500/10 p-4 rounded-lg border border-amber-100/50 dark:border-amber-500/20">
                                    <FormField label="No. Filing Cabinet" required htmlFor={`arsip-item-${index}-lokasiFc`}>
                                        <Input
                                            id={`arsip-item-${index}-lokasiFc`}
                                            required
                                            value={item.lokasiFc}
                                            onChange={(e) => onItemChange(index, 'lokasiFc', e.target.value)}
                                            placeholder="Ex: FC-01"
                                            className="bg-card h-9 border-amber-200 dark:border-amber-500/30 focus:border-amber-400 focus:ring-amber-400"
                                        />
                                    </FormField>
                                    <FormField label="No. Laci" required htmlFor={`arsip-item-${index}-lokasiLaci`}>
                                        <Input
                                            id={`arsip-item-${index}-lokasiLaci`}
                                            required
                                            value={item.lokasiLaci}
                                            onChange={(e) => onItemChange(index, 'lokasiLaci', e.target.value)}
                                            placeholder="Ex: L-02"
                                            className="bg-card h-9 border-amber-200 dark:border-amber-500/30 focus:border-amber-400 focus:ring-amber-400"
                                        />
                                    </FormField>
                                    <FormField label="No. Folder" required htmlFor={`arsip-item-${index}-lokasiFolder`}>
                                        <Input
                                            id={`arsip-item-${index}-lokasiFolder`}
                                            required
                                            value={item.lokasiFolder}
                                            onChange={(e) => onItemChange(index, 'lokasiFolder', e.target.value)}
                                            placeholder="Ex: F-003"
                                            className="bg-card h-9 border-amber-200 dark:border-amber-500/30 focus:border-amber-400 focus:ring-amber-400"
                                        />
                                    </FormField>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                ))}

                {bolehPilihLokasi && (
                    <div className="space-y-1.5 border-t border-dashed border-border pt-5">
                        <Label htmlFor="arsip-lokasi-simpan" className="flex items-center gap-2 font-medium text-foreground">
                            <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
                            {LABEL_LOKASI_SIMPAN}
                        </Label>
                        <LokasiSimpanPicker
                            id="arsip-lokasi-simpan"
                            unitKerjaId={unitArsip}
                            value={storageLocationId}
                            onChange={onLocationChange}
                            disabled={loading}
                            aria-describedby="arsip-lokasi-simpan-petunjuk"
                            className="md:w-1/2"
                        />
                        <p id="arsip-lokasi-simpan-petunjuk" className="text-xs italic text-muted-foreground">
                            {PETUNJUK_LOKASI_SIMPAN} Isian No. Filing Cabinet, Laci, dan Folder tetap diisi per item.
                        </p>
                    </div>
                )}
            </div>
        </section>
    )
}

export function ArchiveSecuritySection({
    formData,
    rankSumber,
    kelasSumber,
    opsiKelas,
    kelasNonaktif,
    bantuanKelas,
    kelasSumberDipertahankan,
    pesanKelasSumber,
    onChange,
}) {
    return (
        <section className="bg-card rounded-xl border shadow-sm overflow-hidden hover:shadow-md transition-shadow duration-200">
            <div className="bg-muted/50 px-6 py-4 border-b border-border">
                <ArchiveSectionHeader
                    number={3}
                    title="Keamanan & Catatan Lain"
                    icon={Shield}
                    textClass="text-foreground"
                    iconBgClass="bg-muted"
                    borderClass="border-border"
                />
            </div>

            <div className="p-6 space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <FormField
                        label="Klasifikasi Keamanan"
                        icon={Shield}
                        htmlFor="arsip-klasifikasi-keamanan"
                        hint={rankSumber === undefined
                            ? 'Kelas keamanan surat sumber tidak dikenali; perbaiki sifat surat sebelum mengarsipkan'
                            : `Tingkat kerahasiaan dokumen, minimal ${KLASIFIKASI_KEAMANAN_OPTIONS.find(opt => opt.value === kelasSumber)?.label} sesuai surat sumber`}
                    >
                        <Select
                            value={formData.klasifikasiKeamanan}
                            onValueChange={(v) => onChange('klasifikasiKeamanan', v)}
                        >
                            <SelectTrigger
                                id="arsip-klasifikasi-keamanan"
                                aria-label="Klasifikasi keamanan arsip"
                                aria-describedby={bantuanKelas ? 'klasifikasi-arsip-bantuan' : undefined}
                                className="bg-muted/50 border-border h-10"
                            >
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {opsiKelas.map(opt => (
                                    <SelectItem
                                        key={opt.value}
                                        value={opt.value}
                                        disabled={kelasNonaktif(opt.value)}
                                    >
                                        {opt.label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        {bantuanKelas && (
                            <div id="klasifikasi-arsip-bantuan" className="mt-0.5">
                                <p className="text-xs text-muted-foreground">
                                    {kelasSumberDipertahankan ? pesanKelasSumber : PESAN_KELAS_TERBATAS_PERAN}
                                </p>
                            </div>
                        )}
                    </FormField>

                    <FormField
                        label="Penanggung Jawab"
                        required
                        icon={User}
                        htmlFor="arsip-pic"
                        hint="Nama yang bertanggung jawab atas pengarsipan"
                    >
                        <Input
                            id="arsip-pic"
                            aria-describedby={idPetunjuk('arsip-pic')}
                            required
                            value={formData.personInCharge}
                            onChange={(e) => onChange('personInCharge', e.target.value)}
                            placeholder="Contoh: Nama Staff / Admin"
                            className="bg-muted/50 border-border h-10"
                        />
                    </FormField>
                </div>

                <FormField
                    label="Keterangan Tambahan"
                    htmlFor="arsip-keterangan"
                    hint="Informasi tambahan lain jika diperlukan"
                >
                    <Textarea
                        id="arsip-keterangan"
                        aria-describedby={idPetunjuk('arsip-keterangan')}
                        value={formData.keterangan}
                        onChange={(e) => onChange('keterangan', e.target.value)}
                        placeholder="Catatan..."
                        className="min-h-[80px] bg-muted/50 border-border resize-none"
                    />
                </FormField>
            </div>
        </section>
    )
}

export function ArchivePermanentFooter({
    paham,
    galatPaham,
    loading,
    onPahamChange,
    onCancel,
}) {
    return (
        <div className="z-10 shrink-0 space-y-3 border-t border-border bg-card p-4 shadow-[0_-4px_10px_rgba(0,0,0,0.03)] sm:p-5">
            <div role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
                <p className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                        <strong>{JUDUL_ARSIP_PERMANEN}</strong> {PESAN_ARSIP_PERMANEN}
                    </span>
                </p>
                <label htmlFor="arsip-pernyataan-permanen" className="mt-2 flex items-start gap-2 font-medium">
                    <input
                        id="arsip-pernyataan-permanen"
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 shrink-0 accent-teal-600"
                        checked={paham}
                        disabled={loading}
                        aria-required="true"
                        aria-invalid={galatPaham && !paham ? true : undefined}
                        aria-describedby={galatPaham && !paham ? 'arsip-pernyataan-permanen-galat' : undefined}
                        onChange={(event) => onPahamChange(event.target.checked)}
                    />
                    <span>{PERNYATAAN_ARSIP_PERMANEN}</span>
                </label>
                {galatPaham && !paham && (
                    <p id="arsip-pernyataan-permanen-galat" role="alert" className="mt-1 font-medium text-red-700 dark:text-red-300">
                        {GALAT_PERNYATAAN_ARSIP}
                    </p>
                )}
            </div>
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <Button
                    type="button"
                    variant="secondary"
                    onClick={onCancel}
                    disabled={loading}
                    className="w-full border border-border bg-card text-foreground shadow-sm hover:bg-muted/50 sm:w-auto sm:min-w-[100px]"
                >
                    <X className="h-4 w-4 mr-2" />
                    Batal
                </Button>
                <Button
                    form="archive-form"
                    type="submit"
                    disabled={loading}
                    className="w-full bg-teal-600 text-white shadow-md shadow-teal-600/20 hover:bg-teal-700 sm:w-auto sm:min-w-[180px]"
                >
                    {loading ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                        <Archive className="mr-2 h-4 w-4" />
                    )}
                    {loading ? 'Menyimpan arsip…' : 'Simpan Arsip'}
                </Button>
            </div>
        </div>
    )
}

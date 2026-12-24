import { Link } from 'react-router-dom'
import { Building2, Calendar, Clock, FileArchive, FileText, Hash, Info, Shield } from 'lucide-react'
import { KlasifikasiPicker } from '@/components/KlasifikasiPicker'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import { idPetunjuk, UNIT_PENGOLAH_OPTIONS } from './archive-dialog-helpers'

export function ArchiveSectionHeader({
    number,
    title,
    icon: HeaderIcon,
    textClass = 'text-teal-700 dark:text-teal-300',
    iconBgClass = 'bg-teal-100 dark:bg-teal-500/15',
    borderClass = 'border-teal-200 dark:border-teal-500/30',
}) {
    return (
        <div className={`flex items-center gap-3 pb-3 border-b-2 ${borderClass}`}>
            <div className={`flex items-center justify-center w-8 h-8 rounded-full shrink-0 ${iconBgClass} ${textClass}`}>
                <HeaderIcon className="h-4 w-4" aria-hidden="true" />
            </div>
            <h3 className={`${textClass} font-semibold text-base`}>
                {number}. {title}
            </h3>
        </div>
    )
}

export function ArchiveIdentificationSection({
    formData,
    loading,
    formError,
    onChange,
}) {
    return (
        <section className="bg-card rounded-xl border shadow-sm overflow-hidden hover:shadow-md transition-shadow duration-200">
            <div className="bg-teal-50/50 dark:bg-teal-500/10 px-6 py-4 border-b border-teal-100/50 dark:border-teal-500/20">
                <ArchiveSectionHeader
                    number={1}
                    title="Identifikasi Berkas"
                    icon={FileText}
                    textClass="text-teal-700 dark:text-teal-300"
                    iconBgClass="bg-teal-100 dark:bg-teal-500/15"
                    borderClass="border-teal-200 dark:border-teal-500/30"
                />
            </div>

            <div className="p-6 space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <FormField
                        label="Nomor Berkas"
                        required
                        icon={Hash}
                        htmlFor="arsip-nomor-berkas"
                        hint="Otomatis terisi dari nomor surat, dapat diedit jika perlu"
                    >
                        <Input
                            id="arsip-nomor-berkas"
                            aria-describedby={idPetunjuk('arsip-nomor-berkas')}
                            value={formData.nomorBerkas}
                            onChange={(e) => onChange('nomorBerkas', e.target.value)}
                            placeholder="Contoh: AT.02.02/2172-32/VIII/2025"
                            className="bg-muted/50 border-border focus:border-teal-500 focus:ring-teal-500 h-10"
                        />
                    </FormField>

                    <FormField
                        label="Klasifikasi Arsip & Jadwal Retensi"
                        required
                        icon={FileArchive}
                        htmlFor="arsip-klasifikasi"
                        hint="Pilih klasifikasi arsip, lalu pilih jadwal retensi yang sesuai dari saran yang muncul"
                    >
                        <KlasifikasiPicker
                            id="arsip-klasifikasi"
                            value={formData.kodeKlasifikasi}
                            disabled={loading}
                            selectedClassification={{ id: formData.klasifikasiItemId, kode: formData.kodeKlasifikasi, jenis: formData.klasifikasiArsip }}
                            selectedRetention={formData.jraKode ? { id: formData.jraItemId, kode: formData.jraKode, uraian: formData.jraUraianPreview, retensiAktif: formData.retensiAktifPreview, retensiInaktif: formData.retensiInaktifPreview, keterangan: formData.hasilAkhirPreview } : null}
                            onChange={(kode, klasifikasi, jra) => {
                                onChange('kodeKlasifikasi', kode)
                                onChange('klasifikasiItemId', klasifikasi?.id || '')
                                onChange('klasifikasiArsip', klasifikasi?.jenis || '')
                                if (jra) {
                                    onChange('jraKode', jra.kode || '')
                                    onChange('jraItemId', jra.id || '')
                                    onChange('jraUraianPreview', jra.uraian || '')
                                    onChange('retensiAktifPreview', jra.retensiAktif ?? '')
                                    onChange('retensiInaktifPreview', jra.retensiInaktif ?? '')
                                    onChange('hasilAkhirPreview', jra.keterangan || '')
                                    onChange('jraVersionPreview', jra.ruleSet?.version || jra.version || '')
                                    onChange('jraReferencePreview', jra.ruleSet?.legalBasis || jra.referensi || jra.reference || '')
                                } else {
                                    onChange('jraKode', '')
                                    onChange('jraItemId', '')
                                    onChange('jraUraianPreview', '')
                                    onChange('retensiAktifPreview', '')
                                    onChange('retensiInaktifPreview', '')
                                    onChange('hasilAkhirPreview', '')
                                    onChange('jraVersionPreview', '')
                                    onChange('jraReferencePreview', '')
                                }
                            }}
                            label="Klik untuk memilih klasifikasi arsip..."
                        />
                    </FormField>
                </div>

                <FormField
                    label="Kode Klasifikasi"
                    required
                    htmlFor="arsip-kode-klasifikasi"
                    hint="Otomatis terisi dari klasifikasi arsip yang dipilih"
                >
                    <Input
                        id="arsip-kode-klasifikasi"
                        aria-describedby={idPetunjuk('arsip-kode-klasifikasi')}
                        value={formData.kodeKlasifikasi}
                        readOnly
                        placeholder="Otomatis dari klasifikasi arsip"
                        className="bg-muted/50 border-border text-muted-foreground font-medium w-full md:w-1/2 h-10"
                    />
                </FormField>

                <Separator className="my-2 bg-muted" />

                {formData.jraKode ? (
                    <Alert className="bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 text-emerald-800 dark:text-emerald-300">
                        <Clock className="h-4 w-4 text-emerald-600 mt-0.5" />
                        <AlertDescription className="text-sm ml-2">
                            <span className="font-semibold block mb-0.5 text-emerald-700 dark:text-emerald-300">Jadwal Retensi Arsip Terpilih:</span>
                            <p>
                                <span className="font-mono text-xs bg-emerald-100 dark:bg-emerald-500/15 px-1.5 py-0.5 rounded">{formData.jraKode}</span>
                                <span className="ml-2">{formData.jraUraianPreview}</span>
                            </p>
                        </AlertDescription>
                    </Alert>
                ) : (
                    <Alert className="bg-sky-50 dark:bg-sky-500/15 border-sky-200 text-sky-800 dark:text-sky-300">
                        <Info className="h-4 w-4 text-sky-600 mt-0.5" />
                        <AlertDescription className="text-sm ml-2">
                            <span className="font-semibold block mb-0.5 text-sky-700 dark:text-sky-300">Petunjuk Pengisian JRA:</span>
                            Pilih klasifikasi arsip di atas, kemudian pilih jadwal retensi dari saran yang muncul di panel sebelah kanan.
                        </AlertDescription>
                    </Alert>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-5 p-4 bg-muted/50 rounded-lg border border-border">
                    <FormField label="Aktif" required htmlFor="arsip-retensi-aktif" hint="Masa simpan aktif">
                        <div className="flex items-center gap-2">
                            <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0 shadow-sm shadow-emerald-200" />
                            <Input
                                id="arsip-retensi-aktif"
                                aria-describedby={idPetunjuk('arsip-retensi-aktif')}
                                value={formData.retensiAktifPreview}
                                readOnly
                                placeholder="--"
                                className="bg-card border-border text-foreground h-9"
                            />
                        </div>
                    </FormField>

                    <FormField label="Inaktif" required htmlFor="arsip-retensi-inaktif" hint="Masa simpan inaktif">
                        <div className="flex items-center gap-2">
                            <div className="w-2.5 h-2.5 rounded-full bg-amber-400 shrink-0 shadow-sm shadow-amber-200" />
                            <Input
                                id="arsip-retensi-inaktif"
                                aria-describedby={idPetunjuk('arsip-retensi-inaktif')}
                                value={formData.retensiInaktifPreview}
                                readOnly
                                placeholder="--"
                                className="bg-card border-border text-foreground h-9"
                            />
                        </div>
                    </FormField>

                    <FormField label="Hasil JRA (pratinjau)" htmlFor="arsip-hasil-jra" hint="Dibaca dari butir JRA; tidak dikirim sebagai keputusan manual">
                        <div className="flex items-center gap-2">
                            <div className="w-2.5 h-2.5 rounded-full bg-red-500 shrink-0 shadow-sm shadow-red-200" />
                            <Input
                                id="arsip-hasil-jra"
                                aria-describedby={idPetunjuk('arsip-hasil-jra')}
                                value={formData.hasilAkhirPreview}
                                readOnly
                                placeholder="--"
                                className="bg-card border-border text-foreground h-9"
                            />
                        </div>
                    </FormField>
                </div>

                <div className="space-y-4 p-5 rounded-lg border border-amber-200 bg-amber-50/40 dark:bg-amber-500/10 dark:border-amber-500/30">
                    <div className="flex items-start gap-3">
                        <Calendar className="h-5 w-5 text-amber-700 dark:text-amber-300 mt-0.5" />
                        <div>
                            <p className="font-semibold text-sm text-amber-900 dark:text-amber-200">Tanggal mulai hitung retensi dicatat setelah arsip dibuat</p>
                            <p className="text-xs text-amber-800/80 dark:text-amber-200/80">
                                Registrasi ini tidak menetapkan pemicu atau hasil akhir secara manual. Setelah arsip tersimpan, catat peristiwa beserta bukti dan minta petugas berbeda memverifikasinya melalui Tata Kelola Retensi.
                            </p>
                        </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                        <FormField label="Versi JRA" htmlFor="arsip-versi-jra" hint="Tahun/versi jadwal retensi yang digunakan">
                            <Input
                                id="arsip-versi-jra"
                                aria-describedby={idPetunjuk('arsip-versi-jra')}
                                value={formData.jraVersionPreview}
                                readOnly
                                placeholder="Contoh: JRA 2026 / Revisi 1"
                                className="bg-card border-border h-10"
                            />
                        </FormField>
                        <FormField label="Referensi JRA" htmlFor="arsip-referensi-jra" hint="Nomor peraturan/keputusan atau referensi baris JRA">
                            <Input
                                id="arsip-referensi-jra"
                                aria-describedby={idPetunjuk('arsip-referensi-jra')}
                                value={formData.jraReferencePreview}
                                readOnly
                                placeholder="Nomor dan referensi JRA"
                                className="bg-card border-border h-10"
                            />
                        </FormField>
                    </div>
                    <Button type="button" variant="outline" size="sm" asChild className="w-fit border-amber-400 bg-card">
                        <Link to="/retention-governance"><Shield className="mr-2 h-4 w-4" />Buka Tata Kelola Retensi</Link>
                    </Button>
                </div>

                {formError && (
                    <Alert className="border-red-200 bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-200">
                        <AlertDescription>{formError}</AlertDescription>
                    </Alert>
                )}

                <Separator className="my-2 bg-muted" />

                <FormField
                    label="Uraian Informasi Berkas"
                    required
                    htmlFor="arsip-uraian-berkas"
                    hint="Deskripsi umum tentang berkas atau dokumen"
                >
                    <Textarea
                        id="arsip-uraian-berkas"
                        aria-describedby={idPetunjuk('arsip-uraian-berkas')}
                        value={formData.uraianBerkas}
                        onChange={(e) => onChange('uraianBerkas', e.target.value)}
                        placeholder="Uraian lengkap tentang berkas ini..."
                        className="min-h-[80px] bg-muted/50 border-border resize-none focus:border-teal-500 focus:ring-teal-500"
                    />
                </FormField>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <FormField
                        label="Unit Pengolah"
                        required
                        icon={Building2}
                        htmlFor="arsip-unit-pengolah"
                        hint="Pilih unit yang mengolah/bertanggung jawab atas arsip ini"
                    >
                        <Select value={formData.unitPengolah} onValueChange={(v) => onChange('unitPengolah', v)}>
                            <SelectTrigger id="arsip-unit-pengolah" aria-describedby={idPetunjuk('arsip-unit-pengolah')} className="bg-muted/50 border-border h-10 focus:ring-teal-500">
                                <SelectValue placeholder="-- Pilih Unit Pengolah --" />
                            </SelectTrigger>
                            <SelectContent>
                                {UNIT_PENGOLAH_OPTIONS.map(opt => (
                                    <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </FormField>

                    <FormField
                        label="Kurun Waktu"
                        required
                        icon={Calendar}
                        htmlFor="arsip-kurun-waktu-dari"
                        hint="Rentang waktu periode arsip"
                    >
                        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                            <div className="flex-1">
                                <Input
                                    id="arsip-kurun-waktu-dari"
                                    aria-describedby={idPetunjuk('arsip-kurun-waktu-dari')}
                                    type="date"
                                    required
                                    max={formData.kurunWaktuSampai || undefined}
                                    value={formData.kurunWaktuDari}
                                    onChange={(e) => onChange('kurunWaktuDari', e.target.value)}
                                    className="bg-muted/50 border-border h-10 focus:border-teal-500 focus:ring-teal-500"
                                />
                            </div>
                            <span className="text-muted-foreground font-medium text-sm text-center">s/d</span>
                            <div className="flex-1">
                                <Input
                                    id="arsip-kurun-waktu-sampai"
                                    aria-label="Kurun Waktu sampai tanggal"
                                    type="date"
                                    required
                                    min={formData.kurunWaktuDari || undefined}
                                    value={formData.kurunWaktuSampai}
                                    onChange={(e) => onChange('kurunWaktuSampai', e.target.value)}
                                    className="bg-muted/50 border-border h-10 focus:border-teal-500 focus:ring-teal-500"
                                />
                            </div>
                        </div>
                    </FormField>
                </div>
            </div>
        </section>
    )
}

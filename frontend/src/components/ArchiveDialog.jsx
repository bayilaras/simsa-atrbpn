import { useState, useEffect } from 'react'
import { KlasifikasiPicker } from '@/components/KlasifikasiPicker'
import {
    Dialog,
    DialogContent,
    DialogClose,
    DialogDescription,
    DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import {
    Card,
    CardContent,
} from '@/components/ui/card'
import {
    AlertTriangle,
    Archive,
    Plus,
    Search,
    FileText,
    Folder,
    Clock,
    MapPin,
    X,
    Loader2,
    Info,
    Shield,
    User,
    Hash,
    Calendar,
    Building2,
    FileArchive
} from 'lucide-react'
import { Separator } from '@/components/ui/separator'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Link } from 'react-router-dom'
import { validateArchiveRegistration } from './archive-registration-validation'
import { selectedSuratArchiveRules } from '@/lib/surat-archive-selection'
import { normalisasiSifat } from '@/lib/tindak-lanjut'
import { useAuth } from '@/context/AuthContext'
import { PESAN_KELAS_TERBATAS_PERAN, adaKelasTersembunyi, bolehMemilihKelas, saringOpsiKelas } from '@/lib/kelas-keamanan'
import { LokasiSimpanPicker } from '@/components/arsip/LokasiSimpanPicker'
import { LABEL_LOKASI_SIMPAN, PETUNJUK_LOKASI_SIMPAN, bolehMemilihLokasiUnit } from '@/components/arsip/lokasi-simpan'
import { DialogKonfirmasi } from '@/components/DialogKonfirmasi'
import { useDrafIsian } from '@/hooks/use-draf-isian'
import { permintaanPulihkanDraf } from '@/lib/draf-isian'
import { tandaiBelumDisimpan } from '@/lib/perubahan-belum-disimpan'

const TINGKAT_PERKEMBANGAN_OPTIONS = [
    { value: 'Asli', label: 'Asli' },
    { value: 'Salinan', label: 'Salinan' },
    { value: 'Tembusan', label: 'Tembusan' },
]

const KLASIFIKASI_KEAMANAN_OPTIONS = [
    { value: 'biasa', label: 'Biasa/Terbuka' },
    { value: 'terbatas', label: 'Terbatas' },
    { value: 'rahasia', label: 'Rahasia' },
    { value: 'sangat_rahasia', label: 'Sangat Rahasia' },
]

// Sama dengan RANK_KELAS backend (visibility-spec.ts); arsip dari surat tidak
// boleh berkelas di bawah surat sumbernya (server menolak dengan 422).
const RANK_KELAS = { biasa: 0, terbatas: 1, rahasia: 2, sangat_rahasia: 3 }
const rankKelas = (kelas) => (Object.hasOwn(RANK_KELAS, kelas) ? RANK_KELAS[kelas] : undefined)

/** Kelas surat sumber: sifatSurat untuk surat masuk, klasifikasiKeamanan (NULL = terbatas) untuk surat keluar. */
const kelasSumberSurat = (record = {}, suratType) => {
    const jenis = suratType || (record.klasifikasiKeamanan !== undefined ? 'keluar' : 'masuk')
    return normalisasiSifat(jenis === 'keluar' ? record.klasifikasiKeamanan ?? 'terbatas' : record.sifatSurat)
}

// Surat yang sudah diarsipkan tidak lagi dapat diubah, dihapus, atau diberi
// berkas dari halaman surat (record-access mutable = false di backend), tidak
// ada jalur pembatalan, dan DELETE /api/arsip/:id dinonaktifkan.
const JUDUL_ARSIP_PERMANEN = 'Pengarsipan bersifat permanen.'
const PESAN_ARSIP_PERMANEN =
    'Setelah disimpan, surat ini terkunci: tidak dapat diubah atau dihapus, dan berkas PDF tidak dapat lagi ditambahkan dari halaman surat. Pengarsipan tidak dapat dibatalkan, dan arsip tidak dapat dihapus dari aplikasi.'
const PERNYATAAN_ARSIP_PERMANEN = 'Saya memahami bahwa pengarsipan ini permanen dan tidak dapat dibatalkan.'
const GALAT_PERNYATAAN_ARSIP = 'Centang pernyataan di atas sebelum menyimpan arsip.'

const UNIT_PENGOLAH_OPTIONS = [
    { value: 'Ditjen', label: 'Ditjen' },
    { value: 'SekDitjen', label: 'Sesditjen' },
    { value: 'Dit. BPPT', label: 'Dit. BPPT' },
    { value: 'Dit. PTEP', label: 'Dit. PTEP' },
    { value: 'Dit. KTPP', label: 'Dit. KTPP' },
]

const buildFormData = (record = {}, kelasSumber) => ({
    nomorBerkas: record.nomorSurat || '',
    kodeKlasifikasi: record.klasifikasiKode || record.klasifikasiFasilitatifKode || record.klasifikasiSubstantifKode || '',
    klasifikasiItemId: record.klasifikasiItemId || '',
    klasifikasiArsip: selectedSuratArchiveRules(record).classification?.jenis || '',
    uraianBerkas: record.perihal || '',
    unitPengolah: '',
    kurunWaktuDari: '',
    kurunWaktuSampai: '',
    // JRA
    jraKode: record.jraKode || '',
    jraItemId: record.jraItemId || '',
    jraUraianPreview: record.jraUraian || '',
    retensiAktifPreview: record.jraRetensiAktif ?? '',
    retensiInaktifPreview: record.jraRetensiInaktif ?? '',
    hasilAkhirPreview: record.jraKeterangan || '',
    jraVersionPreview: record.jraVersion || '',
    jraReferencePreview: record.jraReference || '',
    // Keamanan & PIC
    // Kelas sumber tak dikenal dibiarkan kosong: tidak ada kelas yang bisa dipilih.
    klasifikasiKeamanan: rankKelas(kelasSumber) === undefined ? '' : kelasSumber,
    personInCharge: '',
    keterangan: '',
    // Opsional; hanya dikirim bila dipilih.
    storageLocationId: '',
})

const buildItems = ({ perihal, tanggalSurat }) => ([
    {
        nomor: '1',
        uraian: perihal || '',
        perkembangan: 'Asli',
        tanggal: tanggalSurat || '',
        jumlah: 1,
        lokasiFc: '',
        lokasiLaci: '',
        lokasiFolder: ''
    }
])

// Section Header Component with Dashboard Theme Colors
function SectionHeader({ number, title, icon, colorClass = "text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-500/15 border-teal-100" }) {
    const HeaderIcon = icon
    return (
        <div className={`flex items-center gap-3 pb-3 border-b-2 ${colorClass.split(' ')[2]}`}>
            <div className={`flex items-center justify-center w-8 h-8 rounded-full ${colorClass.split(' ')[1]} ${colorClass.split(' ')[0]}`}>
                <HeaderIcon className="h-4 w-4" />
            </div>
            <h3 className={`${colorClass.split(' ')[0]} font-semibold text-base`}>
                {number}. {title}
            </h3>
        </div>
    )
}

// Isian dengan teks bantuan. htmlFor menghubungkan label ke kontrolnya; teks
// bantuan memakai id `${htmlFor}-petunjuk` agar dapat dirujuk aria-describedby.
const idPetunjuk = (id) => `${id}-petunjuk`

function FormField({ label, required, hint, children, icon: Icon, htmlFor }) {
    return (
        <div className="space-y-1.5">
            <Label htmlFor={htmlFor} className="text-foreground font-medium flex items-center gap-2">
                {Icon && <Icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />}
                {label}
                {required && <span className="text-red-500">*</span>}
            </Label>
            {children}
            {hint && (
                <p id={htmlFor ? idPetunjuk(htmlFor) : undefined} className="text-[11px] text-muted-foreground italic mt-0.5">{hint}</p>
            )}
        </div>
    )
}

export function ArchiveDialog({
    open,
    onOpenChange,
    suratData,
    suratType,
    onArchive
}) {
    const [loading, setLoading] = useState(false)
    const [formError, setFormError] = useState('')
    // Pernyataan wajib: pengarsipan mengunci surat dan tidak dapat dibatalkan.
    const [paham, setPaham] = useState(false)
    const [galatPaham, setGalatPaham] = useState(false)

    const { perihal, tanggalSurat } = suratData || {}
    const sourceData = JSON.stringify(suratData || {})
    const kelasSumber = kelasSumberSurat(suratData || {}, suratType)
    const rankSumber = rankKelas(kelasSumber)
    const { user } = useAuth()
    // Dua batas sekaligus: plafon peran menyembunyikan kelas yang pasti ditolak
    // (403), sedangkan kelas di bawah surat sumber tetap tampil tetapi nonaktif.
    // Kelas sumber sendiri boleh dipertahankan pemegang izin kelola walau di
    // atas plafonnya, sama seperti rute archive-full.
    const opsiKelas = saringOpsiKelas(KLASIFIKASI_KEAMANAN_OPTIONS, user?.role, kelasSumber)
    const kelasNonaktif = (kelas) => rankSumber === undefined || RANK_KELAS[kelas] < rankSumber
    const kelasDibatasi = adaKelasTersembunyi(KLASIFIKASI_KEAMANAN_OPTIONS, user?.role)
    // Kelas sumber di atas plafon tetap sah dipakai; pesan umum "hanya Super Admin"
    // akan bertentangan dengan tombol simpan yang aktif, jadi diganti pesan ini.
    const kelasSumberDipertahankan = rankSumber !== undefined
        && !bolehMemilihKelas(user?.role, kelasSumber)
    const pesanKelasSumber = kelasSumberDipertahankan
        ? [
            `Kelas ${KLASIFIKASI_KEAMANAN_OPTIONS.find(opt => opt.value === kelasSumber)?.label} dipertahankan sesuai surat sumber.`,
            rankSumber < RANK_KELAS.sangat_rahasia && 'Kelas yang lebih tinggi hanya dapat dipilih oleh Super Admin.',
        ].filter(Boolean).join(' ')
        : ''
    const bantuanKelas = kelasDibatasi
    const unitArsip = suratData?.unitKerjaId || ''
    const bolehPilihLokasi = bolehMemilihLokasiUnit(user, unitArsip)

    // Form state for Identifikasi Berkas
    const [formData, setFormData] = useState(() => buildFormData(suratData || {}, kelasSumber))

    // Items state
    const [items, setItems] = useState(() => buildItems({ perihal, tanggalSurat }))

    // Draf isian per surat di sessionStorage tab ini (lib/draf-isian.js): bertahan
    // saat sesi berakhir, dihapus saat arsip tersimpan, Batal, atau keluar.
    const { simpanDraf, bacaDraf, hapusDraf } = useDrafIsian({
        userId: user?.id, formulir: `arsip-surat-${suratType || 'masuk'}`, idRekod: suratData?.id,
    })
    const [diubah, setDiubah] = useState(false)
    const [tawaranDraf, setTawaranDraf] = useState(null)

    // Dialog stays mounted between surat, so refill the form from the surat being archived
    useEffect(() => {
        if (!open) return
        const source = JSON.parse(sourceData)
        setFormData(buildFormData(source, kelasSumberSurat(source, suratType)))
        setItems(buildItems(source))
        setFormError('')
        setPaham(false)
        setGalatPaham(false)
        setDiubah(false)
        setTawaranDraf(bacaDraf())
    }, [bacaDraf, open, sourceData, suratType])

    useEffect(() => {
        if (!open || !diubah || tawaranDraf || loading) return
        simpanDraf({ formData, items })
    }, [diubah, formData, items, loading, open, simpanDraf, tawaranDraf])

    // Dialog yang sedang diisi tidak dimuat ulang oleh pembaruan aplikasi.
    useEffect(() => {
        if (!open || !diubah) return undefined
        const token = {}
        tandaiBelumDisimpan(token, true)
        return () => tandaiBelumDisimpan(token, false)
    }, [diubah, open])

    const jawabTawaranDraf = (pulihkan) => {
        const data = tawaranDraf?.data
        setTawaranDraf(null)
        if (!pulihkan || !data) {
            hapusDraf()
            return
        }
        if (data.formData && typeof data.formData === 'object') setFormData(prev => ({ ...prev, ...data.formData }))
        if (Array.isArray(data.items) && data.items.length > 0) setItems(data.items)
        setDiubah(true)
    }

    // Batal, tombol tutup, dan Esc membuang isian dialog beserta drafnya.
    const tutup = () => {
        hapusDraf()
        onOpenChange(false)
    }

    const handleChange = (field, value) => {
        setFormData(prev => ({ ...prev, [field]: value }))
        setDiubah(true)
    }

    const handleItemChange = (index, field, value) => {
        const newItems = [...items]
        newItems[index] = { ...newItems[index], [field]: value }
        setItems(newItems)
        setDiubah(true)
    }

    const addItem = () => {
        setDiubah(true)
        setItems([...items, {
            nomor: String(items.length + 1),
            uraian: '',
            perkembangan: 'Asli',
            tanggal: '',
            jumlah: 1,
            lokasiFc: '',
            lokasiLaci: '',
            lokasiFolder: ''
        }])
    }

    const removeItem = (index) => {
        if (items.length > 1) {
            setDiubah(true)
            const newItems = items.filter((_, i) => i !== index)
            // Renumber items
            newItems.forEach((item, i) => {
                item.nomor = String(i + 1)
            })
            setItems(newItems)
        }
    }

    const handleSubmit = async (e) => {
        e.preventDefault()
        setFormError('')
        if (!paham) {
            setGalatPaham(true)
            document.getElementById('arsip-pernyataan-permanen')?.focus()
            return
        }
        const validationError = validateArchiveRegistration(formData, items)
        if (validationError) {
            setFormError(validationError)
            return
        }
        setLoading(true)
        try {
            // Flatten items[0] data into payload for backward compat
            const firstItem = items[0] || {}
            const registrationData = Object.fromEntries(
                Object.entries(formData).filter(([field, value]) => ![
                    'kurunWaktuDari',
                    'kurunWaktuSampai',
                    'jraUraianPreview',
                    'retensiAktifPreview',
                    'retensiInaktifPreview',
                    'hasilAkhirPreview',
                    'jraVersionPreview',
                    'jraReferencePreview',
                ].includes(field) && !(['klasifikasiKeamanan', 'storageLocationId'].includes(field) && !value)),
            )
            const payload = {
                ...registrationData,
                kurunWaktu: formData.kurunWaktuDari && formData.kurunWaktuSampai
                    ? `${formData.kurunWaktuDari} s/d ${formData.kurunWaktuSampai}`
                    : '',
                // Tanggal arsip (from first item)
                tanggalArsip: firstItem.tanggal || '',
                // Item detail (from first item — backward compat)
                nomorItem: firstItem.nomor || '',
                uraianItem: firstItem.uraian || '',
                tingkatPerkembangan: firstItem.perkembangan || '',
                jumlah: items.length,
                // Lokasi fisik (from first item — backward compat)
                lokasiFc: firstItem.lokasiFc || '',
                lokasiLaci: firstItem.lokasiLaci || '',
                lokasiFolder: firstItem.lokasiFolder || '',
                // Send ALL items so backend can save to arsip_items table
                items: items,
            }
            await onArchive(payload)
            hapusDraf()
            setDiubah(false)
            onOpenChange(false)
        } catch (error) {
            const detailMessage = Array.isArray(error?.details)
                ? error.details.map((detail) => detail.message).filter(Boolean).join('; ')
                : ''
            setFormError(detailMessage || error?.message || 'Gagal menyimpan arsip')
        } finally {
            setLoading(false)
        }
    }

    return (
        <Dialog open={open} onOpenChange={(nextOpen) => { if (loading) return; if (nextOpen) onOpenChange(true); else tutup() }}>
            {/* Added: data-[state=open] styling directly here to ensure checks pass, but DialogContent handles animation via class */}
            <DialogContent
                showCloseButton={false}
                onEscapeKeyDown={(event) => loading && event.preventDefault()}
                onInteractOutside={(event) => loading && event.preventDefault()}
                className="!max-w-[95vw] !w-[95vw] h-[95vh] p-0 gap-0 overflow-hidden flex flex-col bg-muted/50 border-0 rounded-xl shadow-2xl"
            >

                {/* Header - Updated to Teal Gradient (ATR/BPN Style) */}
                <div className="flex shrink-0 items-center gap-3 bg-gradient-to-r from-teal-700 to-teal-600 px-4 py-4 text-white shadow-md sm:gap-4 sm:px-6">
                    <div className="shrink-0 rounded-xl border border-white/10 bg-card/15 p-2.5 shadow-inner backdrop-blur-sm">
                        <Archive className="h-6 w-6 text-white" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <DialogTitle className="text-lg font-bold tracking-tight text-white sm:text-xl">Arsipkan Surat</DialogTitle>
                            <span className="bg-card/20 text-xs px-2 py-0.5 rounded-full font-medium border border-white/10">Input Data</span>
                        </div>
                        <DialogDescription className="mt-0.5 hidden truncate text-sm text-teal-50 opacity-90 sm:block">
                            Lengkapi data arsip dengan teliti untuk kemudahan pencarian.
                        </DialogDescription>
                    </div>
                    <DialogClose disabled={loading} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/80 transition-all hover:bg-card/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-40">
                        <X className="h-5 w-5" />
                        <span className="sr-only">Tutup formulir arsip</span>
                    </DialogClose>
                </div>

                {/* Scrollable Content */}
                <div className="flex-1 overflow-y-auto bg-muted/50">
                    <form id="archive-form" onSubmit={handleSubmit} className="mx-auto max-w-[1600px] space-y-8 p-4 sm:p-6 md:p-8">

                        {/* ==================== SECTION 1: IDENTIFIKASI BERKAS ==================== */}
                        <section className="bg-card rounded-xl border shadow-sm overflow-hidden hover:shadow-md transition-shadow duration-200">
                            <div className="bg-teal-50/50 px-6 py-4 border-b border-teal-100/50">
                                <SectionHeader
                                    number={1}
                                    title="Identifikasi Berkas"
                                    icon={FileText}
                                    colorClass="text-teal-700 dark:text-teal-300 bg-teal-100 dark:bg-teal-500/15 border-teal-200"
                                />
                            </div>

                            <div className="p-6 space-y-6">
                                {/* Row 1: Nomor Berkas & Klasifikasi Arsip */}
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
                                            onChange={(e) => handleChange('nomorBerkas', e.target.value)}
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
                                                handleChange('kodeKlasifikasi', kode)
                                                handleChange('klasifikasiItemId', klasifikasi?.id || '')
                                                handleChange('klasifikasiArsip', klasifikasi?.jenis || '')
                                                // Auto-fill JRA fields
                                                if (jra) {
                                                    handleChange('jraKode', jra.kode || '')
                                                    handleChange('jraItemId', jra.id || '')
                                                    handleChange('jraUraianPreview', jra.uraian || '')
                                                    handleChange('retensiAktifPreview', jra.retensiAktif ?? '')
                                                    handleChange('retensiInaktifPreview', jra.retensiInaktif ?? '')
                                                    handleChange('hasilAkhirPreview', jra.keterangan || '')
                                                    handleChange('jraVersionPreview', jra.ruleSet?.version || jra.version || '')
                                                    handleChange('jraReferencePreview', jra.ruleSet?.legalBasis || jra.referensi || jra.reference || '')
                                                } else {
                                                    handleChange('jraKode', '')
                                                    handleChange('jraItemId', '')
                                                    handleChange('jraUraianPreview', '')
                                                    handleChange('retensiAktifPreview', '')
                                                    handleChange('retensiInaktifPreview', '')
                                                    handleChange('hasilAkhirPreview', '')
                                                    handleChange('jraVersionPreview', '')
                                                    handleChange('jraReferencePreview', '')
                                                }
                                            }}
                                            label="Klik untuk memilih klasifikasi arsip..."
                                        />
                                    </FormField>
                                </div>

                                {/* Row 2: Kode Klasifikasi (auto-filled) */}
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

                                {/* JRA Display - auto-filled from KlasifikasiPicker */}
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

                                {/* JRA Details - 3 columns */}
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-5 p-4 bg-muted/50 rounded-lg border border-border">
                                    <FormField
                                        label="Aktif"
                                        required
                                        htmlFor="arsip-retensi-aktif"
                                        hint="Masa simpan aktif"
                                    >
                                        <div className="flex items-center gap-2">
                                            <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0 shadow-sm shadow-emerald-200"></div>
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

                                    <FormField
                                        label="Inaktif"
                                        required
                                        htmlFor="arsip-retensi-inaktif"
                                        hint="Masa simpan inaktif"
                                    >
                                        <div className="flex items-center gap-2">
                                            <div className="w-2.5 h-2.5 rounded-full bg-amber-400 shrink-0 shadow-sm shadow-amber-200"></div>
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

                                    <FormField
                                        label="Hasil JRA (pratinjau)"
                                        htmlFor="arsip-hasil-jra"
                                        hint="Dibaca dari butir JRA; tidak dikirim sebagai keputusan manual"
                                    >
                                        <div className="flex items-center gap-2">
                                            <div className="w-2.5 h-2.5 rounded-full bg-red-500 shrink-0 shadow-sm shadow-red-200"></div>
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
                                            <p className="font-semibold text-sm text-amber-900 dark:text-amber-200">Pemicu retensi dicatat setelah arsip dibuat</p>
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

                                {/* Uraian Informasi Berkas */}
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
                                        onChange={(e) => handleChange('uraianBerkas', e.target.value)}
                                        placeholder="Uraian lengkap tentang berkas ini..."
                                        className="min-h-[80px] bg-muted/50 border-border resize-none focus:border-teal-500 focus:ring-teal-500"
                                    />
                                </FormField>

                                {/* Unit Pengolah & Kurun Waktu */}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <FormField
                                        label="Unit Pengolah"
                                        required
                                        icon={Building2}
                                        htmlFor="arsip-unit-pengolah"
                                        hint="Pilih unit yang mengolah/bertanggung jawab atas arsip ini"
                                    >
                                        <Select value={formData.unitPengolah} onValueChange={(v) => handleChange('unitPengolah', v)}>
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
                                        <div className="flex items-center gap-3">
                                            <div className="flex-1">
                                                <Input
                                                    id="arsip-kurun-waktu-dari"
                                                    aria-describedby={idPetunjuk('arsip-kurun-waktu-dari')}
                                                    type="date"
                                                    required
                                                    max={formData.kurunWaktuSampai || undefined}
                                                    value={formData.kurunWaktuDari}
                                                    onChange={(e) => handleChange('kurunWaktuDari', e.target.value)}
                                                    className="bg-muted/50 border-border h-10 focus:border-teal-500 focus:ring-teal-500"
                                                />
                                            </div>
                                            <span className="text-muted-foreground font-medium text-sm">s/d</span>
                                            <div className="flex-1">
                                                <Input
                                                    id="arsip-kurun-waktu-sampai"
                                                    aria-label="Kurun Waktu sampai tanggal"
                                                    type="date"
                                                    required
                                                    min={formData.kurunWaktuDari || undefined}
                                                    value={formData.kurunWaktuSampai}
                                                    onChange={(e) => handleChange('kurunWaktuSampai', e.target.value)}
                                                    className="bg-muted/50 border-border h-10 focus:border-teal-500 focus:ring-teal-500"
                                                />
                                            </div>
                                        </div>
                                    </FormField>
                                </div>
                            </div>
                        </section>

                        {/* ==================== SECTION 2: DETAIL ITEM ARSIP ==================== */}
                        <section className="bg-card rounded-xl border shadow-sm overflow-hidden hover:shadow-md transition-shadow duration-200">
                            <div className="bg-amber-50/50 px-6 py-4 flex items-center justify-between border-b border-amber-100/50">
                                <SectionHeader
                                    number={2}
                                    title="Detail Item Arsip"
                                    icon={Folder}
                                    colorClass="text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-500/15 border-amber-200"
                                />
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={addItem}
                                    className="text-amber-700 dark:text-amber-300 border-amber-200 hover:bg-amber-50 dark:hover:bg-amber-500/15 hover:text-amber-800 dark:hover:text-amber-300 hover:border-amber-300 transition-all font-medium"
                                >
                                    <Plus className="h-4 w-4 mr-1.5" /> Tambah Item
                                </Button>
                            </div>

                            <div className="p-6 space-y-6">
                                {/* Info Alert */}
                                <Alert className="bg-muted/50 border-border text-muted-foreground">
                                    <Info className="h-4 w-4 text-muted-foreground mt-0.5" />
                                    <AlertDescription className="text-sm ml-2">
                                        Setiap berkas dapat memiliki beberapa item arsip.
                                        Klik "Tambah Item" untuk menambah item baru.
                                    </AlertDescription>
                                </Alert>

                                {/* Item Cards */}
                                {items.map((item, index) => (
                                    <Card key={index} className="border border-border overflow-hidden shadow-sm hover:shadow-md transition-all duration-200 group">
                                        {/* Item Header - Updated to Amber/Gold Theme */}
                                        <div className="bg-gradient-to-r from-amber-500 to-yellow-500 text-white px-5 py-3 flex justify-between items-center">
                                            <span className="font-semibold flex items-center gap-2 text-sm uppercase tracking-wide">
                                                <Folder className="h-4 w-4 text-white/90" />
                                                Item Arsip #{index + 1}
                                            </span>
                                            {items.length > 1 && (
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() => removeItem(index)}
                                                    aria-label={`Hapus item arsip #${index + 1}`}
                                                    className="text-white/90 hover:text-white hover:bg-card/20 h-7 w-7 p-0 rounded-full transition-colors"
                                                >
                                                    <X className="h-4 w-4" aria-hidden="true" />
                                                </Button>
                                            )}
                                        </div>

                                        <CardContent className="p-5 space-y-5">
                                            {/* Row 1: Nomor & Uraian */}
                                            <div className="grid grid-cols-12 gap-5">
                                                <div className="col-span-12 md:col-span-3">
                                                    <FormField label="Nomor Item" htmlFor={`arsip-item-${index}-nomor`}>
                                                        <Input
                                                            id={`arsip-item-${index}-nomor`}
                                                            value={item.nomor}
                                                            onChange={(e) => handleItemChange(index, 'nomor', e.target.value)}
                                                            className="bg-muted/50 h-9"
                                                        />
                                                    </FormField>
                                                </div>
                                                <div className="col-span-12 md:col-span-9">
                                                    <FormField label="Uraian Informasi Item" required htmlFor={`arsip-item-${index}-uraian`}>
                                                        <Input
                                                            id={`arsip-item-${index}-uraian`}
                                                            value={item.uraian}
                                                            onChange={(e) => handleItemChange(index, 'uraian', e.target.value)}
                                                            placeholder="Deskripsi detail item arsip..."
                                                            className="bg-muted/50 h-9 focus:border-amber-400 focus:ring-amber-400"
                                                        />
                                                    </FormField>
                                                </div>
                                            </div>

                                            {/* Row 2: Tingkat Perkembangan, Tanggal, Jumlah */}
                                            <div className="grid grid-cols-12 gap-5">
                                                <div className="col-span-12 md:col-span-4">
                                                    <FormField label="Tingkat Perkembangan" required htmlFor={`arsip-item-${index}-perkembangan`}>
                                                        <Select
                                                            value={item.perkembangan}
                                                            onValueChange={(v) => handleItemChange(index, 'perkembangan', v)}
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
                                                            onChange={(e) => handleItemChange(index, 'tanggal', e.target.value)}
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
                                                            value={item.jumlah}
                                                            onChange={(e) => handleItemChange(index, 'jumlah', parseInt(e.target.value) || 1)}
                                                            className="bg-muted/50 h-9"
                                                        />
                                                    </FormField>
                                                </div>
                                            </div>

                                            {/* Lokasi Penyimpanan */}
                                            <div className="pt-4 border-t border-dashed border-border">
                                                <Label className="text-amber-700 dark:text-amber-300 font-semibold text-xs uppercase tracking-wider flex items-center gap-2 mb-3">
                                                    <MapPin className="h-3.5 w-3.5" />
                                                    Lokasi Penyimpanan Fisik
                                                </Label>
                                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-amber-50/30 p-4 rounded-lg border border-amber-100/50">
                                                    <FormField label="No. Filing Cabinet" required htmlFor={`arsip-item-${index}-lokasiFc`}>
                                                        <Input
                                                            id={`arsip-item-${index}-lokasiFc`}
                                                            required
                                                            value={item.lokasiFc}
                                                            onChange={(e) => handleItemChange(index, 'lokasiFc', e.target.value)}
                                                            placeholder="Ex: FC-01"
                                                            className="bg-card h-9 border-amber-200 focus:border-amber-400 focus:ring-amber-400"
                                                        />
                                                    </FormField>
                                                    <FormField label="No. Laci" required htmlFor={`arsip-item-${index}-lokasiLaci`}>
                                                        <Input
                                                            id={`arsip-item-${index}-lokasiLaci`}
                                                            required
                                                            value={item.lokasiLaci}
                                                            onChange={(e) => handleItemChange(index, 'lokasiLaci', e.target.value)}
                                                            placeholder="Ex: L-02"
                                                            className="bg-card h-9 border-amber-200 focus:border-amber-400 focus:ring-amber-400"
                                                        />
                                                    </FormField>
                                                    <FormField label="No. Folder" required htmlFor={`arsip-item-${index}-lokasiFolder`}>
                                                        <Input
                                                            id={`arsip-item-${index}-lokasiFolder`}
                                                            required
                                                            value={item.lokasiFolder}
                                                            onChange={(e) => handleItemChange(index, 'lokasiFolder', e.target.value)}
                                                            placeholder="Ex: F-003"
                                                            className="bg-card h-9 border-amber-200 focus:border-amber-400 focus:ring-amber-400"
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
                                            value={formData.storageLocationId}
                                            onChange={(value) => handleChange('storageLocationId', value)}
                                            disabled={loading}
                                            aria-describedby="arsip-lokasi-simpan-petunjuk"
                                            className="md:w-1/2"
                                        />
                                        <p id="arsip-lokasi-simpan-petunjuk" className="text-[11px] italic text-muted-foreground">
                                            {PETUNJUK_LOKASI_SIMPAN} Isian No. Filing Cabinet, Laci, dan Folder tetap diisi per item.
                                        </p>
                                    </div>
                                )}
                            </div>
                        </section>

                        {/* ==================== SECTION 3: KEAMANAN, PIC & CATATAN ==================== */}
                        <section className="bg-card rounded-xl border shadow-sm overflow-hidden hover:shadow-md transition-shadow duration-200">
                            <div className="bg-muted/50 px-6 py-4 border-b border-border">
                                <SectionHeader
                                    number={3}
                                    title="Keamanan & Catatan Lain"
                                    icon={Shield}
                                    colorClass="text-foreground bg-muted border-border"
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
                                            onValueChange={(v) => handleChange('klasifikasiKeamanan', v)}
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
                                                <p className="text-[11px] text-muted-foreground">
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
                                            onChange={(e) => handleChange('personInCharge', e.target.value)}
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
                                        onChange={(e) => handleChange('keterangan', e.target.value)}
                                        placeholder="Catatan..."
                                        className="min-h-[80px] bg-muted/50 border-border resize-none"
                                    />
                                </FormField>
                            </div>
                        </section>

                    </form>
                </div>

                {/* Footer */}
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
                                onChange={(event) => { setPaham(event.target.checked); setGalatPaham(false) }}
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
                            onClick={tutup}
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
            </DialogContent>
            <DialogKonfirmasi
                terbuka={open && Boolean(tawaranDraf)}
                wajibMemilih
                permintaan={permintaanPulihkanDraf(tawaranDraf)}
                onJawab={jawabTawaranDraf}
            />
        </Dialog>
    )
}

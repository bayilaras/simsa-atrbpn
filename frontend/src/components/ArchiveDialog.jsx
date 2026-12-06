import { useState, useEffect } from 'react'
import { useKunciSimpan } from '@/hooks/use-kunci-simpan'
import {
    Dialog,
    DialogContent,
    DialogClose,
    DialogDescription,
    DialogTitle,
} from '@/components/ui/dialog'
import { Archive, X } from 'lucide-react'
import { validateArchiveRegistration } from './archive-registration-validation'
import { useAuth } from '@/context/AuthContext'
import { adaKelasTersembunyi, bolehMemilihKelas, saringOpsiKelas } from '@/lib/kelas-keamanan'
import { bolehMemilihLokasiUnit } from '@/components/arsip/lokasi-simpan'
import { DialogKonfirmasi } from '@/components/DialogKonfirmasi'
import { useDrafIsian } from '@/hooks/use-draf-isian'
import { permintaanPulihkanDraf } from '@/lib/draf-isian'
import { tandaiBelumDisimpan } from '@/lib/perubahan-belum-disimpan'
import {
    buildFormData,
    buildItems,
    kelasSumberSurat,
    KLASIFIKASI_KEAMANAN_OPTIONS,
    RANK_KELAS,
    rankKelas,
} from '@/components/arsip/archive-dialog-helpers'
import { ArchiveIdentificationSection } from '@/components/arsip/ArchiveIdentificationSection'
import {
    ArchiveItemsSection,
    ArchivePermanentFooter,
    ArchiveSecuritySection,
} from '@/components/arsip/ArchiveItemsSecuritySections'

export function ArchiveDialog(props) {
    if (!props.open) return null
    const sourceKey = `${props.suratType || 'masuk'}:${JSON.stringify(props.suratData || {})}`
    return <ArchiveDialogSession key={sourceKey} {...props} />
}

function ArchiveDialogSession({
    open,
    onOpenChange,
    suratData,
    suratType,
    onArchive
}) {
    const [loading, jalankanSimpan] = useKunciSimpan()
    const [formError, setFormError] = useState('')
    const [paham, setPaham] = useState(false)
    const [galatPaham, setGalatPaham] = useState(false)

    const { perihal, tanggalSurat } = suratData || {}
    const kelasSumber = kelasSumberSurat(suratData || {}, suratType)
    const rankSumber = rankKelas(kelasSumber)
    const { user } = useAuth()
    const opsiKelas = saringOpsiKelas(KLASIFIKASI_KEAMANAN_OPTIONS, user?.role, kelasSumber)
    const kelasNonaktif = (kelas) => rankSumber === undefined || RANK_KELAS[kelas] < rankSumber
    const kelasDibatasi = adaKelasTersembunyi(KLASIFIKASI_KEAMANAN_OPTIONS, user?.role)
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

    const [formData, setFormData] = useState(() => buildFormData(suratData || {}, kelasSumber))
    const [items, setItems] = useState(() => buildItems({ ...(suratData || {}), perihal, tanggalSurat }))

    const { simpanDraf, bacaDraf, hapusDraf } = useDrafIsian({
        userId: user?.id, formulir: `arsip-surat-${suratType || 'masuk'}`, idRekod: suratData?.id,
    })
    const [diubah, setDiubah] = useState(false)
    const [tawaranDraf, setTawaranDraf] = useState(() => bacaDraf())

    useEffect(() => {
        if (!open || !diubah || tawaranDraf || loading) return
        simpanDraf({ formData, items })
    }, [diubah, formData, items, loading, open, simpanDraf, tawaranDraf])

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
            lokasiFolder: '',
        }])
    }

    const removeItem = (index) => {
        if (items.length > 1) {
            setDiubah(true)
            const newItems = items.filter((_, i) => i !== index)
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
        await jalankanSimpan(async () => {
            try {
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
                    ].includes(field) && !(['klasifikasiKeamanan', 'storageLocationId', 'klasifikasiItemId', 'jraItemId'].includes(field) && !value)),
                )
                const payload = {
                    ...registrationData,
                    ...(registrationData.klasifikasiItemId ? { klasifikasiItemId: Number(registrationData.klasifikasiItemId) } : {}),
                    ...(registrationData.jraItemId ? { jraItemId: Number(registrationData.jraItemId) } : {}),
                    kurunWaktu: formData.kurunWaktuDari && formData.kurunWaktuSampai
                        ? `${formData.kurunWaktuDari} s/d ${formData.kurunWaktuSampai}`
                        : '',
                    tanggalArsip: firstItem.tanggal || '',
                    nomorItem: firstItem.nomor || '',
                    uraianItem: firstItem.uraian || '',
                    tingkatPerkembangan: firstItem.perkembangan || '',
                    jumlah: items.length,
                    lokasiFc: firstItem.lokasiFc || '',
                    lokasiLaci: firstItem.lokasiLaci || '',
                    lokasiFolder: firstItem.lokasiFolder || '',
                    items,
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
            }
        })
    }

    return (
        <>
            <Dialog open={open && !tawaranDraf} onOpenChange={(nextOpen) => { if (loading) return; if (nextOpen) onOpenChange(true); else tutup() }}>
            <DialogContent
                showCloseButton={false}
                onEscapeKeyDown={(event) => loading && event.preventDefault()}
                onInteractOutside={(event) => loading && event.preventDefault()}
                className="max-w-[95vw]! w-[95vw]! h-[95dvh] p-0 gap-0 overflow-hidden flex flex-col bg-muted/50 border-0 rounded-xl shadow-2xl"
            >
                <div className="flex shrink-0 items-center gap-3 bg-gradient-to-r from-teal-700 to-teal-600 px-4 py-4 text-white shadow-md sm:gap-4 sm:px-6">
                    <div className="shrink-0 rounded-xl border border-white/10 bg-white/15 p-2.5 shadow-inner backdrop-blur-sm">
                        <Archive className="h-6 w-6 text-white" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <DialogTitle className="text-lg font-bold tracking-tight text-white sm:text-xl">Arsipkan Surat</DialogTitle>
                            <span className="bg-white/20 text-xs px-2 py-0.5 rounded-full font-medium border border-white/10">Input Data</span>
                        </div>
                        <DialogDescription className="mt-0.5 hidden truncate text-sm text-teal-50 opacity-90 sm:block">
                            Lengkapi data arsip dengan teliti untuk kemudahan pencarian.
                        </DialogDescription>
                    </div>
                    <DialogClose disabled={loading} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/80 transition-all hover:bg-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-40">
                        <X className="h-5 w-5" />
                        <span className="sr-only">Tutup formulir arsip</span>
                    </DialogClose>
                </div>

                <div className="flex-1 overflow-y-auto bg-muted/50">
                    <form id="archive-form" onSubmit={handleSubmit} className="mx-auto max-w-[1600px] space-y-8 p-4 sm:p-6 md:p-8">
                        <ArchiveIdentificationSection
                            formData={formData}
                            loading={loading}
                            formError={formError}
                            onChange={handleChange}
                        />

                        <ArchiveItemsSection
                            items={items}
                            bolehPilihLokasi={bolehPilihLokasi}
                            unitArsip={unitArsip}
                            storageLocationId={formData.storageLocationId}
                            loading={loading}
                            onAddItem={addItem}
                            onRemoveItem={removeItem}
                            onItemChange={handleItemChange}
                            onLocationChange={(value) => handleChange('storageLocationId', value)}
                        />

                        <ArchiveSecuritySection
                            formData={formData}
                            rankSumber={rankSumber}
                            kelasSumber={kelasSumber}
                            opsiKelas={opsiKelas}
                            kelasNonaktif={kelasNonaktif}
                            bantuanKelas={bantuanKelas}
                            kelasSumberDipertahankan={kelasSumberDipertahankan}
                            pesanKelasSumber={pesanKelasSumber}
                            onChange={handleChange}
                        />
                    </form>
                </div>

                <ArchivePermanentFooter
                    paham={paham}
                    galatPaham={galatPaham}
                    loading={loading}
                    onPahamChange={(checked) => { setPaham(checked); setGalatPaham(false) }}
                    onCancel={tutup}
                />
            </DialogContent>
            </Dialog>
            <DialogKonfirmasi
                terbuka={open && Boolean(tawaranDraf)}
                wajibMemilih
                permintaan={permintaanPulihkanDraf(tawaranDraf)}
                onJawab={jawabTawaranDraf}
            />
        </>
    )
}

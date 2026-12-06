import { lazy, Suspense, useState } from 'react'
import { muatHalaman } from '@/lib/muat-halaman'

// Dialog pengarsipan (+ KlasifikasiPicker), distribusi, serta tab Surat Terhapus
// hanya dipakai saat tindakan dipilih atau tab dibuka Super Admin, sehingga
// diunduh terpisah dari berkas halaman daftar surat.
const ArchiveDialogTertunda = lazy(
    muatHalaman(() => import('@/components/ArchiveDialog').then((m) => ({ default: m.ArchiveDialog }))),
)
const DistributeDialogTertunda = lazy(
    muatHalaman(() => import('@/components/DistributeDialog').then((m) => ({ default: m.DistributeDialog }))),
)
const DaftarSuratTerhapusTertunda = lazy(
    muatHalaman(() => import('@/components/surat/DaftarSuratTerhapus').then((m) => ({ default: m.DaftarSuratTerhapus }))),
)

export function ArchiveDialog(props) {
    const [pernahDibuka, setPernahDibuka] = useState(Boolean(props.open))
    if (props.open && !pernahDibuka) setPernahDibuka(true)
    if (!props.open && !pernahDibuka) return null
    return (
        <Suspense fallback={null}>
            <ArchiveDialogTertunda {...props} />
        </Suspense>
    )
}

export function DistributeDialog(props) {
    const [pernahDibuka, setPernahDibuka] = useState(Boolean(props.open))
    if (props.open && !pernahDibuka) setPernahDibuka(true)
    if (!props.open && !pernahDibuka) return null
    return (
        <Suspense fallback={null}>
            <DistributeDialogTertunda {...props} />
        </Suspense>
    )
}

export function DaftarSuratTerhapus(props) {
    return (
        <Suspense fallback={<p role="status" className="py-8 text-center text-sm text-muted-foreground">Memuat daftar surat terhapus…</p>}>
            <DaftarSuratTerhapusTertunda {...props} />
        </Suspense>
    )
}

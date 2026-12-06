import { useCallback, useEffect, useRef, useState } from 'react'
import distributionService from '@/services/distribution.service'
import { useToast } from '@/hooks/use-toast'

const OPSI_KOSONG = { instruksi: [], jalurAksesTerkendali: false }

/**
 * Unit tujuan disposisi (D6: `bagian_*` hanya label, tidak pernah ditawarkan sebagai target)
 * dan chip instruksi + status jalur akses disposisi surat terkendali (§7). Dipakai DistributeDialog
 * (Task 22) dan GabungDialog (Task 24). `sourceUnitId` yang falsy (mis. dialog belum terbuka) tidak
 * memuat apa pun.
 */
export function useDisposisiOpsi(sourceUnitId) {
    const { toast } = useToast()
    // Lewat ref: `toast` dari useToast tidak selalu stabil antar-render, dan
    // memasukkannya ke dependensi pemuat bisa memicu muat ulang berulang.
    const toastRef = useRef(toast)
    useEffect(() => { toastRef.current = toast })
    const [revisi, setRevisi] = useState(0)
    const requestKey = sourceUnitId ? `${sourceUnitId}:${revisi}` : ''
    const [hasil, setHasil] = useState({
        key: '',
        units: [],
        opsi: OPSI_KOSONG,
        gagal: false,
    })

    useEffect(() => {
        if (!sourceUnitId) return undefined
        let aktif = true
        Promise.all([
            distributionService.getDistributableUnits(sourceUnitId),
            distributionService.getOpsi().catch(() => OPSI_KOSONG),
        ])
            .then(([daftar, pilihan]) => {
                if (!aktif) return
                // D6: unit bagian hanya label, tidak pernah menjadi target disposisi.
                setHasil({
                    key: requestKey,
                    units: Array.isArray(daftar) ? daftar.filter((unit) => unit.unitType !== 'bagian') : [],
                    opsi: pilihan || OPSI_KOSONG,
                    gagal: false,
                })
            })
            .catch((error) => {
                if (!aktif) return
                console.error('Error loading units:', error)
                setHasil((prev) => ({
                    key: requestKey,
                    units: prev.key.startsWith(`${sourceUnitId}:`) ? prev.units : [],
                    opsi: prev.key.startsWith(`${sourceUnitId}:`) ? prev.opsi : OPSI_KOSONG,
                    gagal: true,
                }))
                toastRef.current({ title: 'Gagal', description: 'Gagal memuat daftar unit kerja', variant: 'destructive' })
            })
        return () => { aktif = false }
    }, [sourceUnitId, requestKey])

    const cobaLagi = useCallback(() => {
        if (sourceUnitId) setRevisi((nilai) => nilai + 1)
    }, [sourceUnitId])

    const sesuaiUnit = Boolean(sourceUnitId) && hasil.key.startsWith(`${sourceUnitId}:`)
    const loading = Boolean(sourceUnitId) && hasil.key !== requestKey

    return {
        units: sesuaiUnit ? hasil.units : [],
        instruksi: sesuaiUnit ? hasil.opsi.instruksi : OPSI_KOSONG.instruksi,
        jalurAksesTerkendali: sesuaiUnit ? hasil.opsi.jalurAksesTerkendali : OPSI_KOSONG.jalurAksesTerkendali,
        loading,
        gagal: Boolean(sourceUnitId) && !loading && hasil.gagal,
        cobaLagi,
    }
}

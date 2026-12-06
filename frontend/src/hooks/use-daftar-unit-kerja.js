import { useCallback, useEffect, useState } from 'react'
import settingsService from '@/services/settings.service'
import { UNIT_KERJA_CHANGED_EVENT } from '@/lib/unit-kerja-events'

// Daftar unit kerja untuk pemilih unit. Kegagalan muat dilaporkan lewat
// `gagal` supaya halaman tidak diam-diam tampil tanpa pemilih unit.
export function useDaftarUnitKerja(aktif) {
    const [hasil, setHasil] = useState({ daftar: [], gagal: false })
    const [percobaan, setPercobaan] = useState(0)

    useEffect(() => {
        if (!aktif) return
        let hidup = true
        Promise.resolve()
            .then(() => settingsService.getAllUnitKerja())
            .then((jawaban) => {
                if (!hidup) return
                const daftar = jawaban?.data || jawaban || []
                setHasil({ daftar: Array.isArray(daftar) ? daftar : [], gagal: false })
            })
            .catch((galat) => {
                if (!hidup) return
                console.error('Failed to load unit kerja list:', galat)
                setHasil((lama) => ({ daftar: lama.daftar, gagal: true }))
            })
        return () => { hidup = false }
    }, [aktif, percobaan])

    const cobaLagi = useCallback(() => setPercobaan((nilai) => nilai + 1), [])

    useEffect(() => {
        if (!aktif || typeof window === 'undefined') return undefined
        window.addEventListener(UNIT_KERJA_CHANGED_EVENT, cobaLagi)
        return () => window.removeEventListener(UNIT_KERJA_CHANGED_EVENT, cobaLagi)
    }, [aktif, cobaLagi])

    return {
        daftar: aktif ? hasil.daftar : [],
        gagal: Boolean(aktif) && hasil.gagal,
        cobaLagi,
    }
}

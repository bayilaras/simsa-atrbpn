import rangkaianService from '@/services/rangkaian.service'
import { useEffect, useState } from 'react'
import {
    PERLU_DILENGKAPI_EVENT, PERLU_DILENGKAPI_REFRESH_MS, PERLU_DILENGKAPI_TOTAL_EVENT,
    catatTotalPerluDilengkapi, totalPerluDilengkapiTerakhir,
} from '@/lib/perlu-dilengkapi'
import { useVisibilityPolledResource } from './use-visibility-polled-resource'

const muatRingkasan = ({ signal }) => rangkaianService.ringkasanPerluDilengkapi({}, { signal })
const bacaTotal = (ringkasan) => {
    const total = Number(ringkasan?.total) || 0
    catatTotalPerluDilengkapi(total)
    return total
}
const bacaPeristiwa = (event) => {
    const nilai = Number(event.detail?.total)
    return Number.isFinite(nilai) ? nilai : undefined
}

/**
 * Jumlah "Perlu Dilengkapi" untuk badge sidebar (D7). Irama sama dengan notifikasi (60 detik):
 * paling sering satu permintaan per refreshMs, hanya saat tab terlihat. Ringkasan yang diumumkan
 * tab Perlu Dilengkapi (PERLU_DILENGKAPI_EVENT) dipakai tanpa request tambahan.
 */
export function usePerluDilengkapiCount({ enabled = true, refreshMs = PERLU_DILENGKAPI_REFRESH_MS } = {}) {
    const total = useVisibilityPolledResource({
        enabled,
        refreshMs,
        initialValue: 0,
        fetcher: muatRingkasan,
        parseResult: bacaTotal,
        eventName: PERLU_DILENGKAPI_EVENT,
        parseEvent: bacaPeristiwa,
        abortable: true,
    })

    return { total }
}

/**
 * Total "Perlu Dilengkapi" yang sudah diketahui badge sidebar atau tab-nya, tanpa
 * permintaan sendiri. null selama belum ada yang memuatnya (mis. peran baca-saja).
 */
export function useTotalPerluDilengkapiTersiar() {
    const [total, setTotal] = useState(totalPerluDilengkapiTerakhir)
    useEffect(() => {
        const terima = (event) => {
            const nilai = Number(event.detail?.total)
            if (Number.isFinite(nilai)) setTotal(nilai)
        }
        window.addEventListener(PERLU_DILENGKAPI_TOTAL_EVENT, terima)
        return () => window.removeEventListener(PERLU_DILENGKAPI_TOTAL_EVENT, terima)
    }, [])
    return total
}

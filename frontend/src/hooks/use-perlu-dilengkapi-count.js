import rangkaianService from '@/services/rangkaian.service'
import { PERLU_DILENGKAPI_EVENT, PERLU_DILENGKAPI_REFRESH_MS } from '@/lib/perlu-dilengkapi'
import { useVisibilityPolledResource } from './use-visibility-polled-resource'

const muatRingkasan = ({ signal }) => rangkaianService.ringkasanPerluDilengkapi({}, { signal })
const bacaTotal = (ringkasan) => Number(ringkasan?.total) || 0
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

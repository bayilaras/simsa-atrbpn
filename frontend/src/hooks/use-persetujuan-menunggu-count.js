import { useEffect } from 'react'
import approvalService from '@/services/approval.service'
import {
    PERSETUJUAN_MENUNGGU_EVENT,
    PERSETUJUAN_MENUNGGU_REFRESH_MS,
    PERSETUJUAN_MENUNGGU_SEGARKAN_EVENT,
    umumkanPersetujuanMenunggu,
} from '@/lib/persetujuan-menunggu'
import { getDraftSessionId } from '@/lib/memory-drafts'
import { useVisibilityPolledResource } from './use-visibility-polled-resource'

// Sidebar dan Dashboard memasang hook ini hampir bersamaan. Pemanggil dalam
// lima detik berbagi satu permintaan (yang sedang berjalan atau baru dijawab);
// kegagalan, jumlah yang diumumkan halaman Surat Keluar, dan sesi aplikasi
// baru (keluar, sesi berakhir) membuangnya.
const BAGI_PERMINTAAN_MS = 5000
let permintaanBersama = null

function ambilJumlahMenunggu() {
    const sesi = getDraftSessionId()
    if (permintaanBersama?.sesi === sesi && permintaanBersama.sampai > Date.now()) return permintaanBersama.janji
    const janji = Promise.resolve()
        .then(() => approvalService.getPending())
        .then((daftar) => (Array.isArray(daftar) ? daftar.length : 0))
    const entri = { sesi, sampai: Date.now() + BAGI_PERMINTAAN_MS, janji }
    permintaanBersama = entri
    janji.catch(() => { if (permintaanBersama === entri) permintaanBersama = null })
    return janji
}

const bacaPeristiwa = (event) => {
    const nilai = Number(event.detail?.total)
    return Number.isFinite(nilai) ? nilai : undefined
}

const resetPermintaanBersama = () => {
    permintaanBersama = null
}

/**
 * Jumlah surat keluar yang menunggu keputusan pengguna ini, untuk badge sidebar
 * dan Dashboard.
 */
export function usePersetujuanMenungguCount({ enabled = true, refreshMs = PERSETUJUAN_MENUNGGU_REFRESH_MS } = {}) {
    useEffect(() => {
        if (!enabled || typeof window === 'undefined') return undefined
        const segarkan = () => {
            resetPermintaanBersama()
            ambilJumlahMenunggu()
                .then((total) => umumkanPersetujuanMenunggu(total))
                .catch(() => {})
        }
        window.addEventListener(PERSETUJUAN_MENUNGGU_SEGARKAN_EVENT, segarkan)
        return () => window.removeEventListener(PERSETUJUAN_MENUNGGU_SEGARKAN_EVENT, segarkan)
    }, [enabled])

    const total = useVisibilityPolledResource({
        enabled,
        refreshMs,
        initialValue: 0,
        fetcher: ambilJumlahMenunggu,
        eventName: PERSETUJUAN_MENUNGGU_EVENT,
        parseEvent: bacaPeristiwa,
        onEventAccepted: resetPermintaanBersama,
    })

    return { total }
}

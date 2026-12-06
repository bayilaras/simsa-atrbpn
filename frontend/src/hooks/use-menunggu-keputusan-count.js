import { useEffect, useState } from 'react'
import recordAccessGrantService from '@/services/record-access-grant.service'
import userManagementService from '@/services/user-management.service'
import {
    JUMLAH_KOSONG, MENUNGGU_KEPUTUSAN_EVENT, MENUNGGU_KEPUTUSAN_REFRESH_MS,
    MENUNGGU_KEPUTUSAN_SEGARKAN_EVENT, totalDariDaftar,
} from '@/lib/menunggu-keputusan'
import { getDraftSessionId } from '@/lib/memory-drafts'

// Sidebar dan Dashboard memakai hook ini bersamaan. Hasil terakhir dan
// permintaan yang sedang berjalan disimpan di sini (terikat pada sesi aplikasi)
// agar keduanya berbagi satu pasang permintaan per selang.
let bersama = { sesi: null, waktu: -Infinity, tungguHingga: 0, urutan: 0, nilai: JUMLAH_KOSONG }

function ambilBersamaSesi() {
    const sesi = getDraftSessionId()
    if (bersama.sesi !== sesi) {
        bersama = { sesi, waktu: -Infinity, tungguHingga: 0, urutan: 0, nilai: JUMLAH_KOSONG }
    }
    return bersama
}

function bacaBackoffMs(hasil, fallbackMs) {
    if (hasil.status !== 'rejected') return 0
    const status = hasil.reason?.status || hasil.reason?.response?.status
    if (status !== 429 && status !== 503) return 0
    const retrySeconds = Number(
        hasil.reason?.retryAfterSeconds
        ?? hasil.reason?.data?.retryAfterSeconds
        ?? hasil.reason?.response?.headers?.get?.('Retry-After'),
    )
    return Number.isFinite(retrySeconds) && retrySeconds > 0
        ? Math.min(retrySeconds * 1000, 15 * 60 * 1000)
        : Math.max(fallbackMs, 60_000)
}

function muatBersama(refreshMs, paksa = false) {
    const saatIni = ambilBersamaSesi()
    const sekarang = Date.now()
    if (!paksa && sekarang < (saatIni.tungguHingga || 0)) return
    if (!paksa && sekarang - saatIni.waktu < refreshMs) return
    const sesiPermintaan = saatIni.sesi
    const urutanPermintaan = (saatIni.urutan || 0) + 1
    bersama = { ...saatIni, waktu: sekarang, urutan: urutanPermintaan }
    Promise.allSettled([
        Promise.resolve().then(() => recordAccessGrantService.listForReview({ status: 'pending', page: 1, limit: 1 })),
        Promise.resolve().then(() => userManagementService.listUsers({ role: 'user', isActive: true, page: 1, limit: 1 })),
    ]).then(([akses, akun]) => {
        if (getDraftSessionId() !== sesiPermintaan || bersama.urutan !== urutanPermintaan) return
        const backoffMs = Math.max(bacaBackoffMs(akses, refreshMs), bacaBackoffMs(akun, refreshMs))
        const permohonanAkses = akses.status === 'fulfilled' ? totalDariDaftar(akses.value) : null
        const akunBaru = akun.status === 'fulfilled' ? totalDariDaftar(akun.value) : null
        bersama = {
            ...bersama,
            tungguHingga: backoffMs > 0 ? Date.now() + backoffMs : 0,
            nilai: {
                permohonanAkses: permohonanAkses ?? bersama.nilai.permohonanAkses,
                akunBaru: akunBaru ?? bersama.nilai.akunBaru,
            },
        }
        window.dispatchEvent(new CustomEvent(MENUNGGU_KEPUTUSAN_EVENT, { detail: bersama.nilai }))
    })
}

let jumlahPemakai = 0
const segarkanBersama = () => muatBersama(0, true)

/** Hanya untuk pengujian. */
export function aturUlangMenungguKeputusan() {
    bersama = { sesi: null, waktu: -Infinity, tungguHingga: 0, urutan: 0, nilai: JUMLAH_KOSONG }
}

/**
 * Jumlah permohonan akses dan akun baru yang menunggu keputusan Super Admin,
 * untuk lencana sidebar dan Dashboard.
 */
export function useMenungguKeputusanCount({ enabled = true, refreshMs = MENUNGGU_KEPUTUSAN_REFRESH_MS } = {}) {
    const [jumlah, setJumlah] = useState(() => ambilBersamaSesi().nilai)

    useEffect(() => {
        if (!enabled) return undefined
        const muat = () => {
            if (document.visibilityState === 'hidden') return
            muatBersama(refreshMs)
        }
        const terima = (event) => {
            const nilai = event.detail
            if (nilai && Number.isFinite(nilai.permohonanAkses) && Number.isFinite(nilai.akunBaru)) setJumlah(nilai)
        }
        window.addEventListener(MENUNGGU_KEPUTUSAN_EVENT, terima)
        if (jumlahPemakai === 0) window.addEventListener(MENUNGGU_KEPUTUSAN_SEGARKAN_EVENT, segarkanBersama)
        jumlahPemakai += 1
        document.addEventListener('visibilitychange', muat)
        muat()
        const timer = window.setInterval(muat, refreshMs)
        return () => {
            window.clearInterval(timer)
            window.removeEventListener(MENUNGGU_KEPUTUSAN_EVENT, terima)
            jumlahPemakai -= 1
            if (jumlahPemakai === 0) window.removeEventListener(MENUNGGU_KEPUTUSAN_SEGARKAN_EVENT, segarkanBersama)
            document.removeEventListener('visibilitychange', muat)
        }
    }, [enabled, refreshMs])

    const nilai = enabled ? jumlah : JUMLAH_KOSONG
    return { ...nilai, total: nilai.permohonanAkses + nilai.akunBaru }
}

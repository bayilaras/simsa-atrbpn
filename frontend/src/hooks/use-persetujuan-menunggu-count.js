import { useEffect, useState } from 'react'
import approvalService from '@/services/approval.service'
import { PERSETUJUAN_MENUNGGU_EVENT, PERSETUJUAN_MENUNGGU_REFRESH_MS } from '@/lib/persetujuan-menunggu'
import { getDraftSessionId } from '@/lib/memory-drafts'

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

/**
 * Jumlah surat keluar yang menunggu keputusan pengguna ini, untuk badge sidebar
 * dan Dashboard. Pola sama dengan usePerluDilengkapiCount: paling sering satu
 * permintaan per refreshMs, hanya saat tab terlihat, dan jumlah yang diumumkan
 * halaman Surat Keluar dipakai tanpa request tambahan.
 */
export function usePersetujuanMenungguCount({ enabled = true, refreshMs = PERSETUJUAN_MENUNGGU_REFRESH_MS } = {}) {
    const [total, setTotal] = useState(0)

    useEffect(() => {
        if (!enabled) return undefined
        let aktif = true
        let terakhir = -Infinity
        const muat = () => {
            if (document.visibilityState === 'hidden') return
            if (Date.now() - terakhir < refreshMs) return
            terakhir = Date.now()
            ambilJumlahMenunggu()
                .then((jumlah) => { if (aktif) setTotal(jumlah) })
                .catch(() => { /* Badge bukan jalur kritis: nilai terakhir dipertahankan, dicoba lagi pada siklus berikutnya. */ })
        }
        const terimaJumlah = (event) => {
            const nilai = Number(event.detail?.total)
            if (!aktif || !Number.isFinite(nilai)) return
            terakhir = Date.now()
            permintaanBersama = null
            setTotal(nilai)
        }
        muat()
        const timer = window.setInterval(muat, refreshMs)
        document.addEventListener('visibilitychange', muat)
        window.addEventListener(PERSETUJUAN_MENUNGGU_EVENT, terimaJumlah)
        return () => {
            aktif = false
            window.clearInterval(timer)
            document.removeEventListener('visibilitychange', muat)
            window.removeEventListener(PERSETUJUAN_MENUNGGU_EVENT, terimaJumlah)
        }
    }, [enabled, refreshMs])

    return { total: enabled ? total : 0 }
}

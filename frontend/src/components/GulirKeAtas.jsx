import { useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

/**
 * Halaman baru dibuka dari atas. `<ScrollRestoration />` dari router tidak
 * dipakai karena ia juga menggulir ke atas setiap kali kueri berubah, padahal
 * daftar menyimpan pencarian, filter, dan halaman tabelnya di kueri alamat.
 * Hanya pergantian jalur yang menggulir; Kembali/Maju di peramban (POP)
 * dibiarkan, sehingga peramban memulihkan posisi gulir halaman sebelumnya.
 */
export function GulirKeAtas() {
    const { pathname, hash } = useLocation()
    const jenisNavigasi = useNavigationType()
    const jalurSebelumnya = useRef(pathname)

    useLayoutEffect(() => {
        if (jalurSebelumnya.current === pathname) return
        jalurSebelumnya.current = pathname
        // Tautan ke bagian halaman (#...) diurus peramban sendiri.
        if (jenisNavigasi === 'POP' || hash) return
        window.scrollTo(0, 0)
    }, [pathname, hash, jenisNavigasi])

    return null
}

export default GulirKeAtas

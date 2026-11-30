import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/**
 * Apakah ada halaman SIMSA sebelumnya di riwayat tab ini. Router peramban
 * menyimpan urutan entri di history.state.idx (0 = halaman pertama yang
 * dibuka di tab ini); tanpa itu (mis. router memori di pengujian) halaman
 * pertama dikenali dari location.key "default".
 */
export function adaRiwayatAplikasi(location) {
    const idx = typeof window === 'undefined' ? undefined : window.history.state?.idx
    if (typeof idx === 'number') return idx > 0
    return location.key !== 'default'
}

/**
 * Tombol "Kembali" di halaman detail: kembali ke halaman sebelumnya bila
 * halaman ini dibuka dari dalam aplikasi, atau ke daftarnya bila dibuka
 * langsung (tautan, QR, tab baru), karena navigate(-1) di sana tidak berbuat
 * apa-apa atau malah meninggalkan aplikasi.
 */
export function useKembali(alamatDaftar) {
    const navigate = useNavigate()
    const location = useLocation()
    return useCallback(() => {
        if (adaRiwayatAplikasi(location)) navigate(-1)
        else navigate(alamatDaftar)
    }, [navigate, location, alamatDaftar])
}

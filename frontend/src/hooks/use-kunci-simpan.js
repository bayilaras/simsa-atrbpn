import { useCallback, useRef, useState } from 'react'

/**
 * Penjaga satu aksi simpan pada satu waktu. Klik kedua yang datang sebelum
 * permintaan pertama selesai diabaikan; ref mengunci seketika, sebelum React
 * sempat merender ulang tombol yang dinonaktifkan lewat `menyimpan`.
 *
 * const [menyimpan, jalankan] = useKunciSimpan()
 * jalankan(async () => { await layanan.simpan(...) })
 */
export function useKunciSimpan() {
    const [menyimpan, setMenyimpan] = useState(false)
    const terkunci = useRef(false)

    const jalankan = useCallback(async (aksi) => {
        if (terkunci.current) return undefined
        terkunci.current = true
        setMenyimpan(true)
        try {
            return await aksi()
        } finally {
            terkunci.current = false
            setMenyimpan(false)
        }
    }, [])

    return [menyimpan, jalankan]
}

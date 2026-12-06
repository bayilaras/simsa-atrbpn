/**
 * Format ukuran berkas dalam satuan B / KB / MB / GB.
 */
export function formatUkuranBerkas(bytes, { desimalKb = 1, fallback = '-' } = {}) {
    if (bytes === null || bytes === undefined || bytes === '') return fallback
    const nilai = Number(bytes)
    if (!Number.isFinite(nilai) || nilai < 0) return fallback
    if (nilai === 0) return '0 B'
    if (nilai < 1024) return `${nilai} B`
    if (nilai < 1024 * 1024) return `${(nilai / 1024).toFixed(desimalKb)} KB`
    if (nilai < 1024 * 1024 * 1024) return `${(nilai / (1024 * 1024)).toFixed(2)} MB`
    return `${(nilai / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

/**
 * Ringkas hash kriptografis panjang dengan elipsis di tengah.
 */
export function potongHash(value, awal = 12, akhir = 8, fallback = '—') {
    if (!value) return fallback
    const teks = String(value)
    return teks.length <= awal + akhir + 2 ? teks : `${teks.slice(0, awal)}…${teks.slice(-akhir)}`
}

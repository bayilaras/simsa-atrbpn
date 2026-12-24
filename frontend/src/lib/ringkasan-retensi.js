/**
 * Ringkasan retensi dalam bahasa sehari-hari, mis.
 * "Masa Aktif: 2 tahun · Inaktif: 3 tahun · Nasib Akhir: Musnah".
 * Menerima butir JRA ({ retensiAktif, retensiInaktif, hasilAkhir }).
 */
export function ringkasanRetensi(jra) {
    if (!jra) return ''
    return [
        `Masa Aktif: ${jra.retensiAktif || '-'}`,
        `Inaktif: ${jra.retensiInaktif || '-'}`,
        `Nasib Akhir: ${jra.hasilAkhir || '-'}`,
    ].join(' · ')
}

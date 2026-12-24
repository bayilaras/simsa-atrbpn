/** Kode kategori D7. Cermin backend/src/services/perlu-dilengkapi.constants.ts dengan urutan sama. */
export const KATEGORI_PERLU_DILENGKAPI = [
    'sm_belum_ditindaklanjuti',
    'disposisi_terbuka',
    'sk_tanpa_nd_penjelas',
    'tindak_lanjut_tertahan',
    'siap_diberkaskan',
    'sk_tanpa_asal',
    'berkas_tanpa_arsip',
    'arsip_tanpa_lokasi',
]

export const LABEL_KATEGORI_PERLU_DILENGKAPI = Object.freeze({
    sm_belum_ditindaklanjuti: 'Surat masuk belum ditindaklanjuti',
    disposisi_terbuka: 'Disposisi belum selesai',
    sk_tanpa_nd_penjelas: 'Keputusan tanpa ND penjelas',
    tindak_lanjut_tertahan: 'Tindak lanjut tertahan',
    siap_diberkaskan: 'Siap diarsipkan',
    sk_tanpa_asal: 'Surat keluar belum dikelompokkan',
    berkas_tanpa_arsip: 'Berkas lama tanpa arsip',
    arsip_tanpa_lokasi: 'Berkas tanpa Lokasi Simpan',
})

/**
 * Tiga ember Meja Kerja. Setiap kategori Perlu Dilengkapi masuk tepat satu
 * ember; ember ketiga juga memuat antrean verifikasi Tanggal Mulai Hitung
 * Retensi yang dihitung terpisah.
 */
export const EMBER_MEJA_KERJA = Object.freeze([
    { kunci: 'perlu_tindakan', judul: 'Perlu Tindakan Saya', kategori: ['sm_belum_ditindaklanjuti', 'disposisi_terbuka', 'tindak_lanjut_tertahan'] },
    { kunci: 'menunggu_pihak_lain', judul: 'Menunggu Pihak Lain', kategori: ['sk_tanpa_nd_penjelas', 'sk_tanpa_asal'] },
    { kunci: 'siap_diarsipkan', judul: 'Siap Diarsipkan & Lengkapi Arsip', kategori: ['siap_diberkaskan', 'arsip_tanpa_lokasi', 'berkas_tanpa_arsip'] },
])

export const LABEL_STATUS_DISPOSISI = Object.freeze({
    sent: 'Terkirim',
    received: 'Diterima',
    processed: 'Selesai',
    rejected: 'Ditolak',
})

/** Irama badge = irama notifikasi (useNotifications / app-header: refreshInterval 60000). */
export const PERLU_DILENGKAPI_REFRESH_MS = 60_000
export const PERLU_DILENGKAPI_EVENT = 'simsa:perlu-dilengkapi-ringkasan'

export function formatJumlahBadge(jumlah) {
    return jumlah > 99 ? '99+' : String(jumlah)
}

/** Total terakhir yang diketahui (dari badge sidebar atau tab), untuk penghitung di tab Lacak Surat. */
export const PERLU_DILENGKAPI_TOTAL_EVENT = 'simsa:perlu-dilengkapi-total'
let totalTerakhir = null

export function totalPerluDilengkapiTerakhir() {
    return totalTerakhir
}

/** Catat total terbaru dan beri tahu penghitung yang sedang tampil; tidak memicu permintaan ke server. */
export function catatTotalPerluDilengkapi(total) {
    if (!Number.isFinite(total)) return
    totalTerakhir = total
    window.dispatchEvent(new CustomEvent(PERLU_DILENGKAPI_TOTAL_EVENT, { detail: { total } }))
}

/** Tab Perlu Dilengkapi membagikan ringkasan terbarunya ke badge sidebar tanpa request tambahan. */
export function umumkanRingkasanPerluDilengkapi(ringkasan) {
    const total = Number(ringkasan?.total)
    if (!Number.isFinite(total)) return
    window.dispatchEvent(new CustomEvent(PERLU_DILENGKAPI_EVENT, { detail: { total } }))
    catatTotalPerluDilengkapi(total)
}

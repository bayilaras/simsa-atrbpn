import { resolveEffectiveUnitKerjaId } from '@/lib/unit-kerja-scope'
import { TAB_ARSIP_BAWAAN } from '@/lib/archive-list-query'

export const LABEL_LOKASI_SIMPAN = 'Lokasi Simpan'
export const PETUNJUK_LOKASI_SIMPAN =
    'Opsional. Pilih gedung, ruang, rak, atau boks tempat berkas disimpan. Daftarnya dikelola di menu Lokasi Simpan.'
export const TANPA_LOKASI = 'Belum ditentukan'

/** Nama lokasi dari gedung sampai lokasi itu sendiri, diikuti kodenya. */
export function namaJalurLokasi(jalur = [], code = '') {
    const nama = jalur.map(lokasi => lokasi?.name).filter(Boolean).join(' / ')
    return nama && code ? `${nama} (${code})` : nama || code
}

/** Pohon lokasi dari GET /api/storage-locations/tree menjadi daftar pilihan berurutan. */
export function daftarPilihanLokasi(nodes = [], induk = []) {
    return nodes.flatMap(node => {
        const jalur = [...induk, node]
        return [
            { id: node.id, label: namaJalurLokasi(jalur, node.code) },
            ...daftarPilihanLokasi(node.children || [], jalur),
        ]
    })
}

/**
 * Lokasi simpan suatu unit hanya dapat dipilih pengguna unit itu atau Super
 * Admin; server menolak pilihan lain (bolehMemakaiLokasiUnit di backend).
 */
export function bolehMemilihLokasiUnit(user, unitKerjaId) {
    if (!user || !unitKerjaId) return false
    return user.role === 'super_admin' || resolveEffectiveUnitKerjaId(user) === unitKerjaId
}

/**
 * Rincian jumlah arsip per jenis di satu lokasi (beserta sub-lokasinya). Daftar
 * arsip selalu tampil per jenis, jadi totalnya saja tidak cukup. Kosong bila
 * server tidak mengirim rinciannya.
 */
export function rincianArsipLokasi(lokasi) {
    if (!Number.isFinite(lokasi?.arsipMasukCount) || !Number.isFinite(lokasi?.arsipKeluarCount)) return ''
    const rincian = `${lokasi.arsipMasukCount} arsip surat masuk, ${lokasi.arsipKeluarCount} arsip surat keluar`
    return lokasi.arsipLainnyaCount > 0 ? `${rincian}, ${lokasi.arsipLainnyaCount} arsip lainnya` : rincian
}

/**
 * Tautan ke daftar arsip yang disaring pada satu lokasi simpan (beserta
 * sub-lokasinya). Tanpa `tab`, membuka tab yang berisi arsip; `unit` hanya
 * dipakai Super Admin.
 */
export function tautanArsipLokasi(lokasi, unitKerjaId, tabDiminta) {
    const masuk = lokasi?.arsipMasukCount ?? 0
    const keluar = lokasi?.arsipKeluarCount ?? 0
    const lainnya = lokasi?.arsipLainnyaCount ?? 0
    const tab = tabDiminta
        || (keluar > 0 ? 'keluar' : masuk > 0 ? 'masuk' : lainnya > 0 ? 'lainnya' : TAB_ARSIP_BAWAAN)
    const params = new URLSearchParams({ lokasi: lokasi.id })
    if (unitKerjaId) params.set('unit', unitKerjaId)
    return `/arsip/${tab}?${params}`
}

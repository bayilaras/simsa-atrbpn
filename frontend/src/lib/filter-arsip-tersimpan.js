/**
 * Filter pencarian arsip yang disimpan pengguna (SavedArchiveFilters) berada
 * di localStorage per pengguna dan dapat memuat kata pencarian. Keluar dengan
 * sengaja menghapus semuanya; pengguna lain yang masuk di peramban yang sama
 * tidak mewarisi catatan orang sebelumnya.
 */
const AWALAN = 'simsa:archive-filters:v1:'

export function kunciFilterArsip(userId) {
    return userId ? `${AWALAN}${userId}` : null
}

function hapusYang(cocok) {
    try {
        const tempat = window.localStorage
        const kunci = []
        for (let i = 0; i < tempat.length; i += 1) {
            const nama = tempat.key(i)
            if (nama?.startsWith(AWALAN) && cocok(nama)) kunci.push(nama)
        }
        kunci.forEach(nama => tempat.removeItem(nama))
    } catch {
        // Penyimpanan dapat ditolak kebijakan peramban; keluar tetap berjalan.
    }
}

/** Saat pengguna keluar. */
export function hapusSemuaFilterArsip() {
    hapusYang(() => true)
}

/** Saat pengguna lain masuk di peramban yang sama. */
export function hapusFilterArsipPenggunaLain(userId) {
    hapusYang(nama => !userId || nama !== kunciFilterArsip(userId))
}

import { getDraftSessionId } from './memory-drafts'

/**
 * Halaman daftar surat yang terakhir tampil, agar kembali ke daftar (mis. dari
 * halaman detail) langsung menampilkan baris yang sama sambil memuat ulang,
 * bukan kerangka kosong.
 *
 * - Hanya di memori tab ini (tidak di sessionStorage/localStorage), satu
 *   catatan per daftar.
 * - Berlaku untuk pengguna dan sesi aplikasi yang sama; keluar dan sesi
 *   berakhir memulai sesi baru (lib/memory-drafts.js), sehingga baris lama
 *   tidak pernah tampil ke pengguna lain.
 * - Dipakai hanya bila keadaan daftar (filter, pencarian, halaman) yang
 *   dipulihkan sama persis dengan saat baris itu disimpan.
 * - Daftar selalu dimuat ulang dari server; catatan ini hanya pengisi sementara.
 */
const catatan = new Map()

export function simpanDaftarTerakhir(daftar, { userId, keadaan, data, total, totalPages }) {
    if (!userId || !daftar) return
    catatan.set(daftar, { sesi: getDraftSessionId(), userId, keadaan, data, total, totalPages })
}

export function ambilDaftarTerakhir(daftar, { userId, keadaan }) {
    const isi = catatan.get(daftar)
    if (!isi || !userId || isi.userId !== userId || isi.sesi !== getDraftSessionId() || isi.keadaan !== keadaan) return null
    return isi
}

export function lupakanDaftarTerakhir() {
    catatan.clear()
}

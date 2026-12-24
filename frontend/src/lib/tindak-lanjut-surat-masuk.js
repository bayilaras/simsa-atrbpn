import { tanggalHariIniJakarta } from '@/lib/format-tanggal'

/**
 * Keadaan tindak lanjut surat masuk, dasar warna merah/kuning/hijau:
 * - 'sudah'  : status sudah_dibalas (hijau);
 * - 'proses' : belum selesai, tetapi sudah didisposisikan atau ditindaklanjuti (kuning);
 * - 'belum'  : belum ada disposisi maupun tindak lanjut (merah).
 * sedangDiproses dihitung server; jawaban tanpa bidang itu dibaca sebagai 'belum'.
 */
export function keadaanTindakLanjut(surat) {
    if (surat?.status === 'sudah_dibalas') return 'sudah'
    return surat?.sedangDiproses === true ? 'proses' : 'belum'
}

const SEHARI = 86_400_000

/** Nomor hari dari teks `YYYY-MM-DD`; null bila bukan tanggal. */
function nomorHari(teks) {
    const cocok = /^(\d{4})-(\d{2})-(\d{2})/.exec(typeof teks === 'string' ? teks : '')
    return cocok ? Date.UTC(Number(cocok[1]), Number(cocok[2]) - 1, Number(cocok[3])) / SEHARI : null
}

/**
 * Umur surat masuk yang belum selesai, dalam hari (WIB): dari tanggal diterima,
 * atau dari tanggal surat bila tanggal diterima kosong. Dasar yang sama dipakai
 * urutan "Paling lama belum diproses" di server. null untuk surat yang sudah
 * dibalas, tanpa tanggal, atau bertanggal di masa depan.
 */
export function umurHariSuratMasuk(surat, hariIni = tanggalHariIniJakarta()) {
    if (keadaanTindakLanjut(surat) === 'sudah') return null
    const mulai = nomorHari(surat?.tanggalDiterima) ?? nomorHari(surat?.tanggalSurat)
    const kini = nomorHari(hariIni)
    if (mulai === null || kini === null || kini < mulai) return null
    return kini - mulai
}

/** Teks umur untuk daftar dan detail: "Baru hari ini" atau "Sudah 12 hari"; null bila tidak ditampilkan. */
export function labelUmurSuratMasuk(surat, hariIni) {
    const umur = umurHariSuratMasuk(surat, hariIni)
    if (umur === null) return null
    return umur === 0 ? 'Baru hari ini' : `Sudah ${umur} hari`
}

export const LABEL_SELESAI_TANPA_BALASAN = 'Selesai (Tanpa Balasan)'

/**
 * Label keadaan 'sudah': surat yang ditandai selesai lewat alur surat tanpa
 * surat balasan memakai "Selesai (Tanpa Balasan)" (penanda `selesaiTanpaBalasan`
 * dari server); selebihnya tetap `bawaan` ("Sudah Dibalas").
 */
export function labelSuratSelesai(surat, bawaan = 'Sudah Dibalas') {
    return surat?.selesaiTanpaBalasan === true ? LABEL_SELESAI_TANPA_BALASAN : bawaan
}

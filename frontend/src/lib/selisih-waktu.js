import { parseTanggalAman } from '@/lib/format-tanggal'

const MENIT_PER_JAM = 60
const MENIT_PER_HARI = 24 * MENIT_PER_JAM

/**
 * Selisih dua waktu sebagai teks pendek dengan paling banyak dua satuan:
 * "kurang dari 1 menit", "45 menit", "2 jam 10 menit", "3 hari 4 jam".
 * Mengembalikan null bila salah satu waktu tidak terbaca atau `sampai`
 * mendahului `dari`.
 */
export function selisihWaktu(dari, sampai) {
    const awal = parseTanggalAman(dari)
    const akhir = parseTanggalAman(sampai)
    if (!awal || !akhir) return null
    const menit = Math.floor((akhir.getTime() - awal.getTime()) / 60000)
    if (menit < 0) return null
    if (menit < 1) return 'kurang dari 1 menit'

    const hari = Math.floor(menit / MENIT_PER_HARI)
    const jam = Math.floor((menit % MENIT_PER_HARI) / MENIT_PER_JAM)
    const sisaMenit = menit % MENIT_PER_JAM
    if (hari > 0) return jam > 0 ? `${hari} hari ${jam} jam` : `${hari} hari`
    if (jam > 0) return sisaMenit > 0 ? `${jam} jam ${sisaMenit} menit` : `${jam} jam`
    return `${menit} menit`
}

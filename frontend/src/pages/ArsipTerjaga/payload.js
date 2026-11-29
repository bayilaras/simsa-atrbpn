import { hariIniJakarta } from '@/lib/tindak-lanjut'

// Isian opsional yang boleh dikosongkan; server menyimpan null untuknya.
const OPTIONAL_FIELDS = new Set(['dasarHukum', 'uraianIsi', 'tanggalPenetapan', 'tanggalReviewSelanjutnya', 'catatan'])
export const PERIODE_MIN = 1
export const PERIODE_MAKS = 3650
export const PESAN_PERIODE = `Periode pelaporan harus berupa bilangan bulat ${PERIODE_MIN}–${PERIODE_MAKS} hari.`

const isBlank = value => value == null || (typeof value === 'string' && value.trim() === '')

/** Tanggal yang sama setahun kemudian (TTTT-BB-HH); 29 Februari menjadi 28 Februari. */
export function setahunKemudian(tanggal) {
    const [tahun, bulan, hari] = tanggal.split('-')
    return `${Number(tahun) + 1}-${bulan}-${bulan === '02' && hari === '29' ? '28' : hari}`
}

// Dibuat tiap kali dialog dibuka: tanggal mengikuti hari ini di Jakarta, bukan
// UTC, dan tidak basi pada tab yang dibiarkan terbuka melewati tengah malam.
export function makeInitialForm(hariIni = hariIniJakarta()) {
    return {
        arsipId: '',
        kategoriTerjaga: '',
        dasarHukum: '',
        uraianIsi: '',
        tanggalPenetapan: hariIni,
        tanggalReviewSelanjutnya: setahunKemudian(hariIni),
        periodePelaporanHari: '365',
        catatan: '',
    }
}

// Nilai kosong dari server menjadi '' agar isian tetap terkendali; periode
// disimpan sebagai teks supaya dapat dikosongkan lalu diketik ulang.
export const formFromItem = item => ({
    arsipId: item.arsipId,
    kategoriTerjaga: item.kategoriTerjaga,
    dasarHukum: item.dasarHukum ?? '',
    uraianIsi: item.uraianIsi ?? '',
    tanggalPenetapan: item.tanggalPenetapan?.split('T')[0] ?? '',
    tanggalReviewSelanjutnya: item.tanggalReviewSelanjutnya?.split('T')[0] ?? '',
    periodePelaporanHari: item.periodePelaporanHari == null ? '' : String(item.periodePelaporanHari),
    catatan: item.catatan ?? '',
})

/** Pesan galat untuk periode yang terisi tetapi di luar batas server; null bila sah atau kosong. */
export function galatPeriode(nilai) {
    if (isBlank(nilai)) return null
    const angka = Number(nilai)
    return Number.isInteger(angka) && angka >= PERIODE_MIN && angka <= PERIODE_MAKS ? null : PESAN_PERIODE
}

const denganPeriodeAngka = ([key, value]) => [key, key === 'periodePelaporanHari' ? Number(value) : value]

// Isian kosong tidak dikirim, sehingga server tidak menyimpan apa pun untuknya
// (periode kosong memakai bawaan server).
export function buildCreatePayload(form, unitKerjaId) {
    return Object.fromEntries(
        Object.entries({ ...form, unitKerjaId }).filter(([, value]) => !isBlank(value)).map(denganPeriodeAngka)
    )
}

// Isian opsional yang dikosongkan pengguna dikirim sebagai null untuk
// menghapusnya. Isian yang memang sudah kosong, dan periode yang dikosongkan,
// tidak dikirim dan tetap seperti tersimpan.
export function buildUpdatePayload(form, original) {
    const { arsipId: _arsipId, ...fields } = form
    return Object.fromEntries(Object.entries(fields).flatMap(([key, value]) => {
        if (!isBlank(value)) return [denganPeriodeAngka([key, value])]
        return OPTIONAL_FIELDS.has(key) && !isBlank(original[key]) ? [[key, null]] : []
    }))
}

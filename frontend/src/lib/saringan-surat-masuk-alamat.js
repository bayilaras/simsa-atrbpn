import { PILIHAN_URUTAN_SURAT_MASUK, URUTAN_BAWAAN } from '@/lib/urutan-daftar-surat'

/**
 * Saringan daftar Surat Masuk yang ikut tertulis di alamat halaman
 * (`/surat/masuk?status=belum_diproses&sifat=segera`), supaya angka di halaman
 * lain bisa menautkan ke daftar yang sudah tersaring dan tautannya bisa
 * dibagikan.
 *
 * Hanya lima pilihan ini yang ada di alamat. Kata pencarian, rentang tanggal,
 * tujuan disposisi, unit, dan nomor halaman tetap di keadaan daftar
 * (lib/keadaan-daftar.js) dan dipulihkan saat pengguna kembali ke daftar.
 */

export const STATUS_SARINGAN_SURAT_MASUK = Object.freeze(['belum_diproses', 'sedang_diproses', 'sudah_dibalas'])

// Sama dengan pilihan "Sifat" di SuratMasukFilterPanel.
export const SIFAT_SARINGAN_SURAT_MASUK = Object.freeze([
    'biasa', 'segera', 'sangat_segera', 'terbatas', 'rahasia', 'sangat_rahasia', 'undangan', 'penting',
])

const URUTAN_DIKENAL = PILIHAN_URUTAN_SURAT_MASUK.map(pilihan => pilihan.value)
const SEMUA = 'all'
const JENIS_MAKS = 100

// Urutan ini juga urutan parameter di alamat, sehingga hasil tulis selalu sama.
const ISIAN = Object.freeze([
    {
        kunci: 'status', parameter: 'status', bawaan: SEMUA,
        // Pilihan lama "Belum Diproses" tersimpan sebagai belum_dibalas.
        sah: nilai => (nilai === 'belum_dibalas' ? 'belum_diproses' : (STATUS_SARINGAN_SURAT_MASUK.includes(nilai) ? nilai : null)),
    },
    { kunci: 'sifatSurat', parameter: 'sifat', bawaan: SEMUA, sah: nilai => (SIFAT_SARINGAN_SURAT_MASUK.includes(nilai) ? nilai : null) },
    { kunci: 'tahun', parameter: 'tahun', bawaan: SEMUA, sah: nilai => (/^\d{4}$/.test(nilai) ? nilai : null) },
    {
        kunci: 'jenisSurat', parameter: 'jenis', bawaan: SEMUA,
        sah: nilai => (nilai.trim() && nilai !== SEMUA && nilai.length <= JENIS_MAKS ? nilai : null),
    },
    { kunci: 'urutan', parameter: 'urutan', bawaan: URUTAN_BAWAAN, sah: nilai => (URUTAN_DIKENAL.includes(nilai) && nilai !== URUTAN_BAWAAN ? nilai : null) },
])

const nilaiSah = (isian, nilai) => (typeof nilai === 'string' ? isian.sah(nilai) : null)

/** Saringan yang sah di alamat; pilihan bawaan dan nilai tak dikenal tidak ikut. */
export function bacaSaringanSuratMasuk(searchParams) {
    const hasil = {}
    for (const isian of ISIAN) {
        const nilai = nilaiSah(isian, searchParams.get(isian.parameter))
        if (nilai !== null) hasil[isian.kunci] = nilai
    }
    return hasil
}

/**
 * Alamat baru dengan lima parameter saringan ditulis ulang dari `saringan`.
 * Parameter lain dipertahankan; pilihan bawaan tidak ditulis.
 */
export function tulisSaringanSuratMasuk(searchParams, saringan) {
    const berikut = new URLSearchParams(searchParams)
    for (const isian of ISIAN) berikut.delete(isian.parameter)
    for (const isian of ISIAN) {
        const nilai = nilaiSah(isian, saringan?.[isian.kunci])
        if (nilai !== null && nilai !== isian.bawaan) berikut.set(isian.parameter, nilai)
    }
    return berikut
}

const samaSaringan = (kiri, kanan) => ISIAN.every(isian => (
    (nilaiSah(isian, kiri?.[isian.kunci]) ?? isian.bawaan) === (nilaiSah(isian, kanan?.[isian.kunci]) ?? isian.bawaan)
))

/**
 * Keadaan awal daftar saat halaman dipasang.
 *
 * - Alamat tanpa saringan: keadaan tersimpan dipakai seperti semula.
 * - Alamat dengan saringan yang sama dengan keadaan tersimpan (pengguna kembali
 *   ke daftar atau memuat ulang): keadaan tersimpan dipakai, termasuk halaman
 *   dan kata pencariannya.
 * - Alamat dengan saringan lain (tautan dari dasbor atau tautan yang
 *   dibagikan): daftar mulai dari saringan di alamat, halaman 1, dengan panel
 *   saringan terbuka agar pilihan yang aktif terlihat.
 */
export function keadaanAwalSuratMasuk(tersimpan, searchParams) {
    const dariAlamat = bacaSaringanSuratMasuk(searchParams)
    if (Object.keys(dariAlamat).length === 0) return tersimpan || {}
    if (tersimpan && samaSaringan(tersimpan, dariAlamat)) return tersimpan
    const adaPilihanPanel = Object.keys(dariAlamat).some(kunci => kunci !== 'urutan')
    return adaPilihanPanel ? { ...dariAlamat, lanjutan: true } : dariAlamat
}

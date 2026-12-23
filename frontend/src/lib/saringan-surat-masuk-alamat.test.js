import { describe, expect, it } from 'vitest'
import { bacaSaringanSuratMasuk, keadaanAwalSuratMasuk, tulisSaringanSuratMasuk } from './saringan-surat-masuk-alamat'

const alamat = (teks) => new URLSearchParams(teks)

describe('bacaSaringanSuratMasuk', () => {
    it('membaca lima pilihan saringan yang sah', () => {
        expect(bacaSaringanSuratMasuk(alamat('status=belum_diproses&sifat=sangat_segera&tahun=2026&jenis=Nota%20Dinas&urutan=belum_diproses_terlama')))
            .toEqual({ status: 'belum_diproses', sifatSurat: 'sangat_segera', tahun: '2026', jenisSurat: 'Nota Dinas', urutan: 'belum_diproses_terlama' })
    })

    it('mengabaikan nilai tak dikenal, pilihan bawaan, dan parameter lain', () => {
        expect(bacaSaringanSuratMasuk(alamat('status=dihapus&sifat=all&tahun=26&jenis=&urutan=dicatat_terbaru&page=4&cari=tanah'))).toEqual({})
    })

    it('nilai status lama belum_dibalas dibaca sebagai belum_diproses', () => {
        expect(bacaSaringanSuratMasuk(alamat('status=belum_dibalas'))).toEqual({ status: 'belum_diproses' })
    })
})

describe('tulisSaringanSuratMasuk', () => {
    it('hanya menulis pilihan yang bukan bawaan dan mempertahankan parameter lain', () => {
        const hasil = tulisSaringanSuratMasuk(alamat('ref=dasbor&status=sudah_dibalas'), {
            status: 'all', sifatSurat: 'segera', tahun: 'all', jenisSurat: 'all', urutan: 'dicatat_terbaru',
        })
        expect(hasil.toString()).toBe('ref=dasbor&sifat=segera')
    })

    it('urutan parameter tetap, sehingga menulis ulang hasilnya tidak mengubah alamat', () => {
        const saringan = { status: 'belum_diproses', sifatSurat: 'segera', tahun: '2025', jenisSurat: 'Undangan', urutan: 'diterima_terlama' }
        const sekali = tulisSaringanSuratMasuk(alamat('urutan=x&status=y'), saringan)
        expect(sekali.toString()).toBe('status=belum_diproses&sifat=segera&tahun=2025&jenis=Undangan&urutan=diterima_terlama')
        expect(tulisSaringanSuratMasuk(sekali, saringan).toString()).toBe(sekali.toString())
    })

    it('membuang parameter saringan yang tidak sah dari alamat', () => {
        expect(tulisSaringanSuratMasuk(alamat('status=dihapus&tahun=26'), { status: 'all', tahun: 'all' }).toString()).toBe('')
    })
})

describe('keadaanAwalSuratMasuk', () => {
    const tersimpan = { page: 3, cari: 'tanah', status: 'belum_diproses', sifatSurat: 'all', tahun: 'all', jenisSurat: 'all', urutan: 'dicatat_terbaru' }

    it('alamat tanpa saringan: keadaan tersimpan dipakai seperti semula', () => {
        expect(keadaanAwalSuratMasuk(tersimpan, alamat(''))).toBe(tersimpan)
        expect(keadaanAwalSuratMasuk(null, alamat('ref=dasbor'))).toEqual({})
    })

    it('alamat sama dengan keadaan tersimpan (kembali atau muat ulang): halaman dan pencarian dipulihkan', () => {
        expect(keadaanAwalSuratMasuk(tersimpan, alamat('status=belum_diproses'))).toBe(tersimpan)
    })

    it('alamat dengan saringan lain: mulai dari alamat, halaman 1, panel saringan terbuka', () => {
        expect(keadaanAwalSuratMasuk(tersimpan, alamat('status=sudah_dibalas&sifat=segera')))
            .toEqual({ status: 'sudah_dibalas', sifatSurat: 'segera', lanjutan: true })
        expect(keadaanAwalSuratMasuk(null, alamat('status=belum_diproses')))
            .toEqual({ status: 'belum_diproses', lanjutan: true })
    })

    it('hanya urutan di alamat tidak membuka panel saringan', () => {
        expect(keadaanAwalSuratMasuk(null, alamat('urutan=belum_diproses_terlama'))).toEqual({ urutan: 'belum_diproses_terlama' })
    })
})

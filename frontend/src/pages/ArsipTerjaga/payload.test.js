import { describe, expect, it } from 'vitest'
import { hariIniJakarta } from '@/lib/tindak-lanjut'
import { buildCreatePayload, buildUpdatePayload, formFromItem, galatPeriode, makeInitialForm, PESAN_PERIODE, setahunKemudian } from './payload'

describe('formulir awal arsip terjaga', () => {
    it('memakai hari ini di Jakarta, bukan UTC', () => {
        // 30 November 18.30 UTC sudah 1 Desember 01.30 WIB.
        const dini = hariIniJakarta(new Date('2026-11-30T18:30:00.000Z'))
        expect(dini).toBe('2026-12-01')
        expect(makeInitialForm(dini)).toMatchObject({
            tanggalPenetapan: '2026-12-01', tanggalReviewSelanjutnya: '2027-12-01', periodePelaporanHari: '365',
        })
    })

    it('dibuat baru setiap kali dipanggil', () => {
        const pertama = makeInitialForm('2026-12-01')
        const kedua = makeInitialForm('2026-12-02')
        expect(pertama).not.toBe(kedua)
        expect(kedua.tanggalPenetapan).toBe('2026-12-02')
    })

    it('menggeser 29 Februari ke 28 Februari tahun berikutnya', () => {
        expect(setahunKemudian('2028-02-29')).toBe('2029-02-28')
        expect(setahunKemudian('2026-12-31')).toBe('2027-12-31')
    })
})

describe('payload arsip terjaga', () => {
    const terisi = {
        arsipId: 'a-1', kategoriTerjaga: 'kepulauan', dasarHukum: '', uraianIsi: '  ',
        tanggalPenetapan: '2026-12-01', tanggalReviewSelanjutnya: '', periodePelaporanHari: '', catatan: '',
    }

    it('tidak mengirim isian kosong saat penetapan dibuat', () => {
        expect(buildCreatePayload(terisi, 'ditjen')).toStrictEqual({
            arsipId: 'a-1', kategoriTerjaga: 'kepulauan', tanggalPenetapan: '2026-12-01', unitKerjaId: 'ditjen',
        })
        expect(buildCreatePayload({ ...terisi, periodePelaporanHari: '180' }, 'ditjen').periodePelaporanHari).toBe(180)
    })

    it('mengubah nilai kosong dari server menjadi isian terkendali', () => {
        expect(formFromItem({
            arsipId: 'a-1', kategoriTerjaga: 'kepulauan', dasarHukum: null, uraianIsi: null,
            tanggalPenetapan: '2026-11-01T00:00:00.000Z', tanggalReviewSelanjutnya: null, periodePelaporanHari: 365, catatan: null,
        })).toStrictEqual({
            arsipId: 'a-1', kategoriTerjaga: 'kepulauan', dasarHukum: '', uraianIsi: '',
            tanggalPenetapan: '2026-11-01', tanggalReviewSelanjutnya: '', periodePelaporanHari: '365', catatan: '',
        })
    })

    it('mengirim null hanya untuk isian opsional yang dikosongkan pengguna', () => {
        const tersimpan = formFromItem({
            arsipId: 'a-1', kategoriTerjaga: 'kepulauan', dasarHukum: 'UU 43/2009', uraianIsi: null,
            tanggalPenetapan: '2026-11-01', tanggalReviewSelanjutnya: '2027-11-01', periodePelaporanHari: 365, catatan: null,
        })
        const diubah = { ...tersimpan, dasarHukum: '', tanggalReviewSelanjutnya: '', periodePelaporanHari: '', catatan: 'Ditinjau' }
        expect(buildUpdatePayload(diubah, tersimpan)).toStrictEqual({
            kategoriTerjaga: 'kepulauan', dasarHukum: null, tanggalPenetapan: '2026-11-01',
            tanggalReviewSelanjutnya: null, catatan: 'Ditinjau',
        })
    })

    it('menolak periode di luar batas server dan menerima yang kosong', () => {
        for (const nilai of ['0', '-5', '3651', '1.5', 'abc']) expect(galatPeriode(nilai)).toBe(PESAN_PERIODE)
        for (const nilai of ['', null, undefined, '1', '365', '3650', 30]) expect(galatPeriode(nilai)).toBeNull()
    })
})

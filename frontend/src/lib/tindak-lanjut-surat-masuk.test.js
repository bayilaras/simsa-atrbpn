import { describe, expect, it } from 'vitest'
import { keadaanTindakLanjut, labelUmurSuratMasuk, umurHariSuratMasuk } from './tindak-lanjut-surat-masuk'

const HARI_INI = '2026-12-20'

describe('keadaanTindakLanjut', () => {
    it.each([
        [{ status: 'sudah_dibalas' }, 'sudah'],
        [{ status: 'sudah_dibalas', sedangDiproses: true }, 'sudah'],
        [{ status: 'belum_dibalas', sedangDiproses: true }, 'proses'],
        [{ status: null, sedangDiproses: true }, 'proses'],
        [{ status: 'belum_dibalas' }, 'belum'],
        [{ status: 'belum_dibalas', sedangDiproses: 'true' }, 'belum'],
        [undefined, 'belum'],
    ])('%j → %s', (surat, keadaan) => {
        expect(keadaanTindakLanjut(surat)).toBe(keadaan)
    })
})

describe('umur surat masuk', () => {
    it('dihitung dari tanggal diterima, atau dari tanggal surat bila tanggal diterima kosong', () => {
        expect(umurHariSuratMasuk({ status: 'belum_dibalas', tanggalSurat: '2026-12-01', tanggalDiterima: '2026-12-08' }, HARI_INI)).toBe(12)
        expect(umurHariSuratMasuk({ status: 'belum_dibalas', tanggalSurat: '2026-12-01', tanggalDiterima: null }, HARI_INI)).toBe(19)
        expect(umurHariSuratMasuk({ status: 'belum_dibalas', tanggalSurat: '2026-12-01' }, HARI_INI)).toBe(19)
    })

    it('melewati pergantian bulan dan tahun tanpa bergeser sehari', () => {
        expect(umurHariSuratMasuk({ tanggalSurat: '2026-11-30' }, '2026-12-01')).toBe(1)
        expect(umurHariSuratMasuk({ tanggalSurat: '2025-12-31' }, '2026-01-01')).toBe(1)
        expect(umurHariSuratMasuk({ tanggalSurat: '2024-02-28' }, '2024-03-01')).toBe(2)
    })

    it('surat yang sedang diproses tetap dihitung, yang sudah dibalas tidak', () => {
        expect(umurHariSuratMasuk({ status: 'belum_dibalas', sedangDiproses: true, tanggalSurat: '2026-12-17' }, HARI_INI)).toBe(3)
        expect(umurHariSuratMasuk({ status: 'sudah_dibalas', tanggalSurat: '2026-12-17' }, HARI_INI)).toBeNull()
    })

    it('tanpa tanggal, tanggal tidak sah, atau tanggal di masa depan tidak diberi umur', () => {
        expect(umurHariSuratMasuk({ status: 'belum_dibalas' }, HARI_INI)).toBeNull()
        expect(umurHariSuratMasuk({ status: 'belum_dibalas', tanggalSurat: 'kemarin' }, HARI_INI)).toBeNull()
        expect(umurHariSuratMasuk({ status: 'belum_dibalas', tanggalSurat: '2026-12-21' }, HARI_INI)).toBeNull()
    })

    it('teksnya "Baru hari ini" atau "Sudah N hari"', () => {
        expect(labelUmurSuratMasuk({ tanggalSurat: HARI_INI }, HARI_INI)).toBe('Baru hari ini')
        expect(labelUmurSuratMasuk({ tanggalSurat: '2026-12-19' }, HARI_INI)).toBe('Sudah 1 hari')
        expect(labelUmurSuratMasuk({ tanggalSurat: '2026-11-29' }, HARI_INI)).toBe('Sudah 21 hari')
        expect(labelUmurSuratMasuk({ status: 'sudah_dibalas', tanggalSurat: '2026-11-29' }, HARI_INI)).toBeNull()
    })
})

import { describe, expect, it } from 'vitest'
import { buatIsiTemplateCsv } from './template-impor'

describe('buatIsiTemplateCsv', () => {
    it.each([
        ['surat-masuk', ['Nomor Surat', 'Tanggal Surat', 'Dari', 'Perihal']],
        ['surat-keluar', ['Nomor Surat', 'Tanggal Surat', 'Kepada', 'Perihal']],
        ['arsip', ['Nomor Berkas', 'Tanggal', 'Uraian', 'Jenis Arsip']],
    ])('menghasilkan CSV UTF-8 BOM lengkap dengan kolom wajib untuk %s', (type, kolomWajib) => {
        const isi = buatIsiTemplateCsv(type)
        expect(isi).toBeTruthy()
        expect(isi.startsWith('\uFEFF')).toBe(true)
        const [header, contoh] = isi.slice(1).trim().split('\r\n')
        for (const kolom of kolomWajib) {
            expect(header).toContain(kolom)
        }
        expect(contoh.length).toBeGreaterThan(10)
    })

    it('mengembalikan null untuk jenis yang tidak dikenal', () => {
        expect(buatIsiTemplateCsv('tidak-ada')).toBeNull()
    })
})

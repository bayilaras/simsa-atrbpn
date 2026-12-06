import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { JENIS_NASKAH_DINAS } from './jenis-naskah'

// Formulir dan filter daftar surat memakai satu daftar bersama, agar setiap
// jenis yang dapat disimpan juga dapat disaring. Salinan daftar di formulir
// akan cepat berbeda dari daftar filter, jadi tidak boleh ada lagi.
function bacaSumber(jalur) {
    return readFileSync(new URL(jalur, import.meta.url), 'utf8')
}

describe('daftar jenis surat dan naskah dinas bersama', () => {
    it.each([
        ['TambahSuratMasuk', '../components/surat-masuk/FormulirSuratMasukSections.jsx', 'JenisSifatSuratMasukSection', 'JENIS_SURAT_OPTIONS'],
        ['TambahSuratKeluar', '../components/surat-keluar/FormulirSuratKeluarSections.jsx', 'IdentitasSuratKeluarSection', 'NASKAH_DINAS_OPTIONS'],
    ])('%s memakai daftar bersama, bukan salinannya sendiri', (page, jalurBagian, komponenBagian, salinanLama) => {
        const sumberHalaman = bacaSumber(`../pages/${page}.jsx`)
        const sumberBagian = bacaSumber(jalurBagian)
        expect(sumberHalaman).toContain(`<${komponenBagian}`)
        expect(sumberBagian).toContain("import { JENIS_NASKAH_DINAS } from '@/lib/jenis-naskah'")
        expect(sumberBagian).toContain('options={JENIS_NASKAH_DINAS}')
        expect(sumberHalaman).not.toContain(salinanLama)
        expect(sumberBagian).not.toContain(salinanLama)
        expect(sumberHalaman).not.toContain("'Permohonan Hak Wakaf'")
        expect(sumberBagian).not.toContain("'Permohonan Hak Wakaf'")
    })

    it('tidak memuat nama ganda', () => {
        expect(new Set(JENIS_NASKAH_DINAS).size).toBe(JENIS_NASKAH_DINAS.length)
    })
})

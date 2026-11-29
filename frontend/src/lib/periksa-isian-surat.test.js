import { describe, expect, it } from 'vitest'
import {
    BATAS_ISIAN_SURAT_KELUAR, BATAS_ISIAN_SURAT_MASUK, PESAN_UNGGAH_DIBATALKAN, galatPanjangIsian, unggahDibatalkan,
} from './periksa-isian-surat'

describe('batas panjang isian surat sebelum unggah', () => {
    it('meloloskan isian yang tepat di batasnya dan isian yang bukan teks', () => {
        expect(galatPanjangIsian({
            nomorSurat: 'n'.repeat(255), perihal: 'p'.repeat(2000), dari: 'd'.repeat(255), kepada: 'k'.repeat(255),
            keterangan: undefined, disposisi: ['Ditjen'],
        }, BATAS_ISIAN_SURAT_MASUK)).toBeNull()
        expect(galatPanjangIsian(undefined, BATAS_ISIAN_SURAT_MASUK)).toBeNull()
    })

    it('menyebut isian, batasnya, dan panjang saat ini', () => {
        expect(galatPanjangIsian({ perihal: 'ok', dari: 'd'.repeat(256) }, BATAS_ISIAN_SURAT_MASUK)).toEqual({
            field: 'dari',
            message: 'Pengirim (Dari) maksimal 255 karakter; saat ini 256 karakter.',
        })
        expect(galatPanjangIsian({ keterangan: 'k'.repeat(2001) }, BATAS_ISIAN_SURAT_MASUK))
            .toEqual({ field: 'keterangan', message: 'Keterangan maksimal 2000 karakter; saat ini 2001 karakter.' })
    })

    it('surat keluar mengizinkan Kepada sampai 2000 karakter dan memakai labelnya sendiri', () => {
        expect(galatPanjangIsian({ kepada: 'k'.repeat(2000) }, BATAS_ISIAN_SURAT_KELUAR, { kepada: 'Kepada' })).toBeNull()
        expect(galatPanjangIsian({ kepada: 'k'.repeat(2001) }, BATAS_ISIAN_SURAT_KELUAR, { kepada: 'Kepada' }))
            .toEqual({ field: 'kepada', message: 'Kepada maksimal 2000 karakter; saat ini 2001 karakter.' })
    })
})

describe('unggahan yang dibatalkan', () => {
    it('dikenali dari AbortError, bukan dari galat lain', () => {
        expect(unggahDibatalkan(new DOMException('Upload dibatalkan.', 'AbortError'))).toBe(true)
        expect(unggahDibatalkan(new Error('Gagal'))).toBe(false)
        expect(unggahDibatalkan(null)).toBe(false)
        expect(PESAN_UNGGAH_DIBATALKAN).toMatch(/Surat belum disimpan/)
    })
})

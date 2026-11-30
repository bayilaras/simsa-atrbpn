import { beforeEach, describe, expect, it } from 'vitest'
import { ambilDaftarTerakhir, lupakanDaftarTerakhir, simpanDaftarTerakhir } from './daftar-terakhir'
import { clearMemoryDrafts } from './memory-drafts'

const isi = { data: [{ id: 'a' }], total: 1, totalPages: 1 }

beforeEach(() => { lupakanDaftarTerakhir(); clearMemoryDrafts() })

describe('daftar terakhir', () => {
    it('mengembalikan baris hanya untuk pengguna, sesi, dan keadaan daftar yang sama', () => {
        simpanDaftarTerakhir('surat-masuk', { userId: 'u1', keadaan: '{"page":2}', ...isi })
        expect(ambilDaftarTerakhir('surat-masuk', { userId: 'u1', keadaan: '{"page":2}' })).toMatchObject(isi)
        expect(ambilDaftarTerakhir('surat-masuk', { userId: 'u2', keadaan: '{"page":2}' })).toBeNull()
        expect(ambilDaftarTerakhir('surat-masuk', { userId: 'u1', keadaan: '{}' })).toBeNull()
        expect(ambilDaftarTerakhir('surat-keluar', { userId: 'u1', keadaan: '{"page":2}' })).toBeNull()
    })

    it('sesi aplikasi baru (keluar atau sesi berakhir) membuang baris lama', () => {
        simpanDaftarTerakhir('surat-masuk', { userId: 'u1', keadaan: '{}', ...isi })
        clearMemoryDrafts()
        expect(ambilDaftarTerakhir('surat-masuk', { userId: 'u1', keadaan: '{}' })).toBeNull()
    })
})

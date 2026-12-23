import { describe, expect, it } from 'vitest'
import { selisihWaktu } from './selisih-waktu'

const DIKIRIM = '2026-11-24T02:05:00.000Z'
const setelah = (menit) => new Date(Date.parse(DIKIRIM) + menit * 60000).toISOString()

describe('selisihWaktu', () => {
    it.each([
        [0, 'kurang dari 1 menit'],
        [1, '1 menit'],
        [59, '59 menit'],
        [60, '1 jam'],
        [130, '2 jam 10 menit'],
        [24 * 60, '1 hari'],
        [24 * 60 + 59, '1 hari'],
        [3 * 24 * 60 + 4 * 60 + 30, '3 hari 4 jam'],
    ])('%i menit ditulis "%s"', (menit, teks) => {
        expect(selisihWaktu(DIKIRIM, setelah(menit))).toBe(teks)
    })

    it('detik yang belum genap satu menit tidak dibulatkan ke atas', () => {
        expect(selisihWaktu(DIKIRIM, '2026-11-24T02:05:59.000Z')).toBe('kurang dari 1 menit')
    })

    it('mengembalikan null bila waktu kosong, tidak terbaca, atau terbalik', () => {
        expect(selisihWaktu(DIKIRIM, null)).toBeNull()
        expect(selisihWaktu(undefined, DIKIRIM)).toBeNull()
        expect(selisihWaktu('bukan tanggal', DIKIRIM)).toBeNull()
        expect(selisihWaktu(DIKIRIM, setelah(-5))).toBeNull()
    })
})

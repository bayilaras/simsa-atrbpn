import { beforeEach, describe, expect, it } from 'vitest'
import { hapusFilterArsipPenggunaLain, hapusSemuaFilterArsip, kunciFilterArsip } from './filter-arsip-tersimpan'

beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem(kunciFilterArsip('u1'), '[{"name":"Rahasia"}]')
    window.localStorage.setItem(kunciFilterArsip('u2'), '[]')
    window.localStorage.setItem('vite-ui-theme', 'dark')
})

describe('filter arsip tersimpan', () => {
    it('keluar menghapus filter semua pengguna dan membiarkan data lain', () => {
        hapusSemuaFilterArsip()
        expect(window.localStorage.getItem(kunciFilterArsip('u1'))).toBeNull()
        expect(window.localStorage.getItem(kunciFilterArsip('u2'))).toBeNull()
        expect(window.localStorage.getItem('vite-ui-theme')).toBe('dark')
    })

    it('pengguna yang masuk hanya mempertahankan filternya sendiri', () => {
        hapusFilterArsipPenggunaLain('u2')
        expect(window.localStorage.getItem(kunciFilterArsip('u1'))).toBeNull()
        expect(window.localStorage.getItem(kunciFilterArsip('u2'))).toBe('[]')
    })
})

import process from 'node:process'
import { describe, expect, it, vi } from 'vitest'
import { mulaiMuatHalamanAwal } from './muat-halaman-awal'

describe('mulaiMuatHalamanAwal', () => {
    it('mulai mengunduh Dashboard saat aplikasi dibuka di alamat /', async () => {
        const muatDashboard = vi.fn().mockResolvedValue({ default: () => null })
        await mulaiMuatHalamanAwal('/', { muatDashboard })
        expect(muatDashboard).toHaveBeenCalledOnce()
    })

    it('tidak mengunduh apa pun untuk halaman lain', () => {
        const muatDashboard = vi.fn()
        for (const alamat of ['/login', '/surat/masuk', '/panduan']) {
            expect(mulaiMuatHalamanAwal(alamat, { muatDashboard })).toBeNull()
        }
        expect(muatDashboard).not.toHaveBeenCalled()
    })

    it('kegagalan unduhan tidak menjadi galat yang tak tertangani', async () => {
        const muatDashboard = vi.fn().mockRejectedValue(new Error('jaringan'))
        await expect(mulaiMuatHalamanAwal('/', { muatDashboard })).rejects.toThrow('jaringan')
    })

    it('main.jsx memulainya sebelum aplikasi dirender', async () => {
        const { readFileSync } = await import('node:fs')
        const main = readFileSync(`${process.cwd()}/src/main.jsx`, 'utf8')
        const panggilan = main.indexOf('mulaiMuatHalamanAwal(window.location.pathname)')
        expect(panggilan).toBeGreaterThan(-1)
        expect(panggilan).toBeLessThan(main.indexOf('createRoot('))
    })
})

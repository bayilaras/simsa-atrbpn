import { act, render } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider, useAuth } from './AuthContext'
import {
    aturUlangKontakServer, KODE_SESI_TAK_TERJAWAB, KUNCI_KELUAR_BERSAMA, PESAN_KELUAR_DI_TAB_LAIN,
} from '../lib/sesi-masuk'
import { UMUR_DRAF_MAKS_MS, bacaDrafIsian, kunciDrafIsian, tulisDrafIsian } from '../lib/draf-isian'
import { clearOfflineStorage } from '../lib/offline-storage'

// Pemeriksaan sesi yang tidak terjawab bukan "belum masuk"; keluar di satu tab
// menutup tampilan tab lain; halaman yang dipulihkan dari riwayat memeriksa
// sesinya; draf yang kedaluwarsa dihapus selama tab terbuka.

const service = vi.hoisted(() => ({
    getSession: vi.fn(), signOut: vi.fn(), refreshSession: vi.fn(), signInWithEmail: vi.fn(),
}))
vi.mock('../services/auth.service', () => ({ authService: service }))
vi.mock('../lib/offline-storage', () => ({ clearOfflineStorage: vi.fn().mockResolvedValue({}) }))

const MENIT = 60 * 1000
const KUNCI = kunciDrafIsian({ userId: 'u-1', formulir: 'surat-masuk' })
const takTerjawab = () => Object.assign(new Error('Belum dapat terhubung'), { code: KODE_SESI_TAK_TERJAWAB })
let auth
function Probe() {
    const current = useAuth()
    useEffect(() => { auth = current }, [current])
    return null
}

async function lewati(ms) {
    await act(async () => { await vi.advanceTimersByTimeAsync(ms) })
}

async function buka() {
    render(<AuthProvider><Probe /></AuthProvider>)
    await lewati(0)
}

async function peristiwa(event) {
    await act(async () => {
        window.dispatchEvent(event)
        await vi.advanceTimersByTimeAsync(0)
    })
}

const keluarDiTabLain = () => peristiwa(Object.assign(new Event('storage'), { key: KUNCI_KELUAR_BERSAMA, newValue: String(Date.now()) }))
const halamanDipulihkan = (persisted = true) => peristiwa(Object.assign(new Event('pageshow'), { persisted }))

beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-14T03:00:00Z'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    aturUlangKontakServer()
    window.localStorage.clear()
    window.sessionStorage.clear()
    vi.mocked(clearOfflineStorage).mockClear()
    service.getSession.mockReset().mockResolvedValue({ user: { id: 'u-1', role: 'admin_unit', unitKerjaId: 'dir_bppt' } })
    service.signOut.mockReset().mockResolvedValue(undefined)
    service.refreshSession.mockReset().mockResolvedValue('aktif')
})
afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('pemeriksaan sesi yang tidak terjawab', () => {
    it('tidak dianggap belum masuk dan tidak menghapus data lokal', async () => {
        service.getSession.mockRejectedValue(takTerjawab())
        await buka()

        expect(auth.user).toBeNull()
        expect(auth.loading).toBe(false)
        expect(auth.sesiTakTerjawab).toBe(true)
        expect(clearOfflineStorage).not.toHaveBeenCalled()
    })

    it('Coba lagi yang terjawab memulihkan pengguna tanpa masuk ulang', async () => {
        service.getSession.mockRejectedValueOnce(takTerjawab())
        await buka()
        expect(auth.sesiTakTerjawab).toBe(true)

        await act(async () => { await auth.checkAuth() })
        expect(auth.user).toMatchObject({ id: 'u-1' })
        expect(auth.sesiTakTerjawab).toBe(false)
    })

    it('jawaban "tidak ada sesi" tetap berarti belum masuk', async () => {
        service.getSession.mockResolvedValue(null)
        await buka()

        expect(auth.user).toBeNull()
        expect(auth.sesiTakTerjawab).toBe(false)
        expect(clearOfflineStorage).toHaveBeenCalled()
    })

    it('galat lain tetap berarti belum masuk', async () => {
        service.getSession.mockRejectedValue(new Error('rusak'))
        await buka()

        expect(auth.user).toBeNull()
        expect(auth.sesiTakTerjawab).toBe(false)
    })
})

describe('keluar di tab lain', () => {
    it('keluar menyiarkan penutupan sesi ke tab lain', async () => {
        await buka()
        expect(window.localStorage.getItem(KUNCI_KELUAR_BERSAMA)).toBeNull()

        await act(async () => { await auth.signOut() })
        expect(Number(window.localStorage.getItem(KUNCI_KELUAR_BERSAMA))).toBe(Date.now())
    })

    it('tab lain menutup tampilannya tanpa menghubungi server dan mempertahankan isian', async () => {
        await buka()
        tulisDrafIsian(KUNCI, { formData: { perihal: 'Isian di tab kedua' } })

        await keluarDiTabLain()

        expect(auth.user).toBeNull()
        expect(auth.loading).toBe(false)
        expect(auth.sessionNotice).toBe(PESAN_KELUAR_DI_TAB_LAIN)
        expect(service.signOut).not.toHaveBeenCalled()
        expect(clearOfflineStorage).toHaveBeenCalled()
        expect(bacaDrafIsian(KUNCI).data.formData.perihal).toBe('Isian di tab kedua')
    })

    it('tab yang ditutup dari tab lain tidak lagi keluar otomatis karena tidak aktif', async () => {
        await buka()
        await keluarDiTabLain()
        await lewati(31 * MENIT)

        expect(service.signOut).not.toHaveBeenCalled()
        expect(auth.sessionNotice).toBe(PESAN_KELUAR_DI_TAB_LAIN)
    })
})

describe('halaman dipulihkan dari riwayat peramban', () => {
    it('menutup tampilan bila server tidak lagi menerima sesi', async () => {
        await buka()
        service.refreshSession.mockResolvedValue('berakhir')

        await halamanDipulihkan()

        expect(auth.user).toBeNull()
        expect(service.signOut).not.toHaveBeenCalled()
    })

    it.each(['aktif', 'tidak-diketahui'])('tetap masuk bila jawaban server "%s"', async (status) => {
        await buka()
        service.refreshSession.mockResolvedValue(status)

        await halamanDipulihkan()

        expect(auth.user).toMatchObject({ id: 'u-1' })
    })

    it('tidak bertanya ke server pada pemuatan halaman biasa', async () => {
        await buka()
        service.refreshSession.mockClear()

        await halamanDipulihkan(false)

        expect(service.refreshSession).not.toHaveBeenCalled()
    })
})

describe('draf isian yang kedaluwarsa', () => {
    it('dihapus saat aplikasi dibuka, juga tanpa pengguna yang masuk', async () => {
        tulisDrafIsian(KUNCI, { formData: { perihal: 'Isian kemarin' } })
        vi.setSystemTime(Date.now() + UMUR_DRAF_MAKS_MS + 1)
        service.getSession.mockResolvedValue(null)

        await buka()

        expect(window.sessionStorage.getItem(KUNCI)).toBeNull()
    })

    it('dihapus berkala selama tab terbuka di halaman masuk', async () => {
        service.getSession.mockResolvedValue(null)
        await buka()
        tulisDrafIsian(KUNCI, { formData: { perihal: 'Isian yang ditinggal' } })

        await lewati(UMUR_DRAF_MAKS_MS - MENIT)
        expect(window.sessionStorage.getItem(KUNCI)).not.toBeNull()

        await lewati(6 * MENIT)
        expect(window.sessionStorage.getItem(KUNCI)).toBeNull()
    })
})

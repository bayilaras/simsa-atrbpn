import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePersetujuanMenungguCount } from './use-persetujuan-menunggu-count'
import { umumkanPersetujuanMenunggu } from '@/lib/persetujuan-menunggu'
import { clearMemoryDrafts } from '@/lib/memory-drafts'

const mocks = vi.hoisted(() => ({ getPending: vi.fn() }))
vi.mock('@/services/approval.service', () => ({ default: { getPending: mocks.getPending } }))

// Tiap test memakai sesi aplikasi baru, jadi permintaan bersama tidak terbawa.
beforeEach(() => { mocks.getPending.mockReset(); clearMemoryDrafts() })
afterEach(cleanup)

describe('usePersetujuanMenungguCount', () => {
    it('menghitung surat yang menunggu keputusan pengguna', async () => {
        mocks.getPending.mockResolvedValue([{ suratId: 'a' }, { suratId: 'b' }, { suratId: 'c' }])
        const { result } = renderHook(() => usePersetujuanMenungguCount())
        await waitFor(() => expect(result.current.total).toBe(3))
        expect(mocks.getPending).toHaveBeenCalledTimes(1)
    })

    it('tidak meminta apa pun bila dinonaktifkan', () => {
        const { result } = renderHook(() => usePersetujuanMenungguCount({ enabled: false }))
        expect(result.current.total).toBe(0)
        expect(mocks.getPending).not.toHaveBeenCalled()
    })

    it('kegagalan memuat tidak mengganggu tampilan dan jumlah tetap nol', async () => {
        mocks.getPending.mockRejectedValue(new Error('jaringan'))
        const { result } = renderHook(() => usePersetujuanMenungguCount())
        await waitFor(() => expect(mocks.getPending).toHaveBeenCalledTimes(1))
        expect(result.current.total).toBe(0)
    })

    it('memakai jumlah yang diumumkan halaman Surat Keluar tanpa permintaan tambahan', async () => {
        mocks.getPending.mockResolvedValue([{ suratId: 'a' }])
        const { result } = renderHook(() => usePersetujuanMenungguCount())
        await waitFor(() => expect(result.current.total).toBe(1))
        act(() => umumkanPersetujuanMenunggu(0))
        expect(result.current.total).toBe(0)
        expect(mocks.getPending).toHaveBeenCalledTimes(1)
    })

    it('sidebar dan Dashboard yang dipasang bersamaan berbagi satu permintaan', async () => {
        mocks.getPending.mockResolvedValue([{ suratId: 'a' }, { suratId: 'b' }])
        const sidebar = renderHook(() => usePersetujuanMenungguCount())
        const dashboard = renderHook(() => usePersetujuanMenungguCount())
        await waitFor(() => expect(sidebar.result.current.total).toBe(2))
        await waitFor(() => expect(dashboard.result.current.total).toBe(2))
        // Dashboard dipasang setelah jawaban tiba (berkas halamannya dimuat lazy).
        const nanti = renderHook(() => usePersetujuanMenungguCount())
        await waitFor(() => expect(nanti.result.current.total).toBe(2))
        expect(mocks.getPending).toHaveBeenCalledTimes(1)
    })

    it('sesi aplikasi baru meminta lagi', async () => {
        mocks.getPending.mockResolvedValue([{ suratId: 'a' }])
        const pertama = renderHook(() => usePersetujuanMenungguCount())
        await waitFor(() => expect(pertama.result.current.total).toBe(1))
        clearMemoryDrafts()
        mocks.getPending.mockResolvedValue([])
        const kedua = renderHook(() => usePersetujuanMenungguCount())
        await waitFor(() => expect(mocks.getPending).toHaveBeenCalledTimes(2))
        await waitFor(() => expect(kedua.result.current.total).toBe(0))
    })
})

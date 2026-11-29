import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useKunciSimpan } from './use-kunci-simpan'

describe('useKunciSimpan', () => {
    it('mengabaikan pemanggilan kedua selama yang pertama belum selesai, lalu membuka kunci', async () => {
        let selesaikan
        const aksi = vi.fn(() => new Promise((resolve) => { selesaikan = resolve }))
        const { result } = renderHook(() => useKunciSimpan())

        let pertama
        act(() => { pertama = result.current[1](aksi) })
        // Klik kedua datang sebelum React merender ulang tombol.
        await act(async () => { await result.current[1](aksi) })
        expect(aksi).toHaveBeenCalledTimes(1)
        expect(result.current[0]).toBe(true)

        await act(async () => { selesaikan('ok'); await pertama })
        expect(result.current[0]).toBe(false)

        await act(async () => { result.current[1](aksi); selesaikan('ok') })
        expect(aksi).toHaveBeenCalledTimes(2)
    })

    it('membuka kunci juga bila aksi gagal', async () => {
        const { result } = renderHook(() => useKunciSimpan())
        await act(async () => {
            await expect(result.current[1](async () => { throw new Error('gagal') })).rejects.toThrow('gagal')
        })
        expect(result.current[0]).toBe(false)
        const aksi = vi.fn(async () => 'ok')
        await act(async () => { await result.current[1](aksi) })
        expect(aksi).toHaveBeenCalledTimes(1)
    })
})

import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom'
import { GulirKeAtas } from './GulirKeAtas'

let router
function pasang(awal = '/surat/masuk') {
    router = createMemoryRouter([{
        element: <><GulirKeAtas /><Outlet /></>,
        children: [
            { path: '/surat/masuk', element: <h1>Daftar</h1> },
            { path: '/surat/masuk/:id', element: <h1>Detail</h1> },
        ],
    }], { initialEntries: [awal] })
    render(<RouterProvider router={router} />)
}
const pindah = async (...args) => { await act(async () => { await router.navigate(...args) }) }

beforeEach(() => { window.scrollTo = vi.fn() })
afterEach(cleanup)

describe('GulirKeAtas', () => {
    it('tidak menggulir saat halaman pertama dibuka', () => {
        pasang()
        expect(window.scrollTo).not.toHaveBeenCalled()
    })

    it('halaman baru dibuka dari atas', async () => {
        pasang()
        await pindah('/surat/masuk/sm-1')
        expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
    })

    it('juga saat pindah halaman dengan replace', async () => {
        pasang()
        await pindah('/surat/masuk/sm-1', { replace: true })
        expect(window.scrollTo).toHaveBeenCalledTimes(1)
    })

    it('perubahan kueri (pencarian, filter, halaman tabel) tidak menggulir', async () => {
        pasang()
        await pindah('/surat/masuk?q=undangan')
        await pindah('/surat/masuk?q=undangan&page=2')
        expect(window.scrollTo).not.toHaveBeenCalled()
    })

    it('Kembali/Maju di peramban dibiarkan memulihkan posisi gulirnya', async () => {
        pasang()
        await pindah('/surat/masuk/sm-1')
        window.scrollTo.mockClear()
        await pindah(-1)
        expect(router.state.location.pathname).toBe('/surat/masuk')
        expect(window.scrollTo).not.toHaveBeenCalled()
    })

    it('tautan ke bagian halaman tidak digulir ke atas', async () => {
        pasang()
        await pindah('/surat/masuk/sm-1#lampiran')
        expect(window.scrollTo).not.toHaveBeenCalled()
    })
})

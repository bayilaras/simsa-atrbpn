import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import TambahSuratMasuk from './TambahSuratMasuk'
import TambahSuratKeluar from './TambahSuratKeluar'

// Kepala bagian formulir tidak dibongkar-pasang saat formulir dirender ulang
// (mengetik di isian, menggulir halaman).

const mocks = vi.hoisted(() => ({
    masuk: { create: vi.fn(), getNextNumber: vi.fn(), getById: vi.fn(), update: vi.fn() },
    keluar: { create: vi.fn(), getNextNumber: vi.fn(), getById: vi.fn(), update: vi.fn() },
    dist: { getDistributableUnits: vi.fn(), getOpsi: vi.fn() },
    lacak: vi.fn(),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u-tu', role: 'admin_unit', unitKerjaId: 'sesditjen' } }) }))
vi.mock('@/context/app-config-context', () => ({ useAppConfig: () => ({ capabilities: { fileUploads: false } }) }))
vi.mock('@/hooks/use-required-unit-kerja-scope', () => ({
    useRequiredUnitKerjaScope: () => ({ isSuperAdmin: false, unitKerjaId: 'sesditjen', loading: false }),
}))
vi.mock('@/services/surat-masuk.service', () => ({ suratMasukService: mocks.masuk }))
vi.mock('@/services/surat-keluar.service', () => ({ suratKeluarService: mocks.keluar }))
vi.mock('@/services/distribution.service', () => ({ default: mocks.dist, distributionService: mocks.dist }))
vi.mock('@/services/rangkaian.service', () => ({ rangkaianService: { lacak: mocks.lacak }, default: { lacak: mocks.lacak } }))
vi.mock('@/components/ui/searchable-select', () => ({
    SearchableSelect: ({ id, ariaLabel, value, onValueChange, options }) => (
        <select id={id} aria-label={ariaLabel} value={value} onChange={event => onValueChange(event.target.value)}>
            <option value="">Pilih</option>
            {options.map(option => {
                const item = typeof option === 'string' ? { value: option, label: option } : option
                return <option key={item.value} value={item.value}>{item.label}</option>
            })}
        </select>
    ),
}))

let router

beforeEach(() => {
    vi.clearAllMocks()
    window.sessionStorage.clear()
    Element.prototype.scrollIntoView = vi.fn()
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    mocks.masuk.getNextNumber.mockResolvedValue({ nomorSurat: '001/SM/2026' })
    mocks.keluar.getNextNumber.mockResolvedValue({ nomorSurat: '001/X/09/2026' })
    mocks.dist.getDistributableUnits.mockResolvedValue([])
    mocks.dist.getOpsi.mockResolvedValue({ instruksi: [], jalurAksesTerkendali: false })
    mocks.lacak.mockResolvedValue({ kelompok: [] })
})
afterEach(() => { cleanup(); router?.dispose(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

function tampil(Halaman) {
    router = createMemoryRouter([{ path: '/', element: <Halaman /> }], { initialEntries: ['/'] })
    return render(<RouterProvider router={router} />)
}

describe.each([
    ['surat masuk', TambahSuratMasuk],
    ['surat keluar', TambahSuratKeluar],
])('kepala bagian formulir %s', (_nama, Halaman) => {
    it('tetap elemen yang sama setelah mengetik di isian', () => {
        tampil(Halaman)
        const sebelum = screen.getByRole('heading', { name: 'Identitas Surat' })

        fireEvent.change(screen.getByLabelText(/^Perihal/), { target: { value: 'Perihal uji' } })

        expect(screen.getByLabelText(/^Perihal/)).toHaveValue('Perihal uji')
        expect(screen.getByRole('heading', { name: 'Identitas Surat' })).toBe(sebelum)
    })

    it('tetap elemen yang sama setelah halaman digulir', () => {
        const view = tampil(Halaman)
        const sebelum = screen.getByRole('heading', { name: 'Identitas Surat' })
        const elemen = document.documentElement
        Object.defineProperty(elemen, 'scrollTop', { configurable: true, value: 300 })
        Object.defineProperty(elemen, 'scrollHeight', { configurable: true, value: 1100 })
        Object.defineProperty(elemen, 'clientHeight', { configurable: true, value: 500 })

        act(() => { window.dispatchEvent(new Event('scroll')) })

        expect(view.container.querySelector('[data-indikator-gulir]')).toHaveStyle({ width: '50%' })
        expect(screen.getByRole('heading', { name: 'Identitas Surat' })).toBe(sebelum)
    })
})

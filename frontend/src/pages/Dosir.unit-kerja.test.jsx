import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import Dosir from './Dosir'

// Super Admin memilih unit lewat pemilih unit kerja. Bila daftarnya gagal
// dimuat, halaman harus mengatakannya, bukan tampil tanpa pemilih.

const mocks = vi.hoisted(() => ({ user: {}, units: vi.fn() }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: mocks.user, canWrite: () => true }) }))
vi.mock('@/services/settings.service', () => ({ default: { getAllUnitKerja: mocks.units } }))
vi.mock('@/services/dosir.service', () => ({ default: {
    getAll: vi.fn(async () => []),
    getStats: vi.fn(async () => ({ total: 0, open: 0, closed: 0, archived: 0 })),
} }))

const PESAN = 'Daftar unit kerja gagal dimuat, pemilih unit belum tersedia.'
const tampil = () => render(<MemoryRouter><Dosir /></MemoryRouter>)

beforeEach(() => {
    mocks.units.mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('pemilih unit kerja di halaman Dosir', () => {
    it('daftar unit yang gagal dimuat diberitahukan, dan Coba lagi memunculkan pemilihnya', async () => {
        mocks.user = { id: 'super-1', role: 'super_admin', unitKerjaId: null }
        mocks.units
            .mockRejectedValueOnce(new Error('Tidak dapat terhubung ke server.'))
            .mockResolvedValue([{ id: 'unit-a', name: 'Unit A' }])
        tampil()

        expect(await screen.findByText(PESAN)).toBeInTheDocument()
        expect(screen.queryByText(/Semua Unit Kerja/)).toBeNull()

        fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))

        expect(await screen.findByText(/Semua Unit Kerja/)).toBeInTheDocument()
        expect(screen.queryByText(PESAN)).toBeNull()
        expect(mocks.units).toHaveBeenCalledTimes(2)
    })

    it('daftar unit yang berhasil dimuat tidak menampilkan pesan gagal', async () => {
        mocks.user = { id: 'super-1', role: 'super_admin', unitKerjaId: null }
        mocks.units.mockResolvedValue([{ id: 'unit-a', name: 'Unit A' }])
        tampil()

        expect(await screen.findByText(/Semua Unit Kerja/)).toBeInTheDocument()
        expect(screen.queryByText(PESAN)).toBeNull()
    })

    it('pengguna unit tidak memuat daftar unit dan tidak melihat pesan gagal', async () => {
        mocks.user = { id: 'admin-a', role: 'admin_unit', unitKerjaId: 'ditjen' }
        mocks.units.mockRejectedValue(new Error('Tidak dapat terhubung ke server.'))
        tampil()

        expect(await screen.findByRole('button', { name: /Buat Dosir Baru/ })).toBeEnabled()
        expect(mocks.units).not.toHaveBeenCalled()
        expect(screen.queryByText(PESAN)).toBeNull()
    })
})

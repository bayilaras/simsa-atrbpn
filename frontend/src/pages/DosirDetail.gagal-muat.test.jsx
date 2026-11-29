import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import DosirDetail from './DosirDetail'

// Dosir yang gagal dimuat tidak boleh tampak sebagai "tidak ditemukan".

const mocks = vi.hoisted(() => ({ toast: vi.fn(), getById: vi.fn(), getTimeline: vi.fn() }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'admin_unit', unitKerjaId: 'unit-a' }, canWrite: () => false }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/services/dosir.service', () => ({
    default: { getById: mocks.getById, getTimeline: mocks.getTimeline, addSurat: vi.fn(), removeSurat: vi.fn(), update: vi.fn() },
}))
vi.mock('@/services/surat-masuk.service', () => ({ suratMasukService: { getAll: vi.fn() } }))
vi.mock('@/services/surat-keluar.service', () => ({ suratKeluarService: { getAll: vi.fn() } }))

const dosir = {
    id: 'd1', kode: 'QA-001', judul: 'Dosir sintetis', status: 'open', unitKerjaId: 'unit-a',
    deskripsi: 'Berkas uji', createdAt: '2026-09-14T00:00:00.000Z', updatedAt: '2026-09-14T00:00:00.000Z',
    suratMasuk: [], suratKeluar: [],
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.getTimeline.mockResolvedValue([])
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

function tampil() {
    return render(
        <MemoryRouter initialEntries={['/dosir/d1']}>
            <Routes>
                <Route path="/dosir/:id" element={<DosirDetail />} />
                <Route path="/dosir" element={<h1>Daftar dosir</h1>} />
            </Routes>
        </MemoryRouter>,
    )
}

it('galat server menampilkan "gagal dimuat" dengan Coba lagi, bukan "tidak ditemukan"', async () => {
    mocks.getById.mockRejectedValueOnce(Object.assign(new Error('Server error'), { status: 500 }))
    mocks.getById.mockResolvedValueOnce(dosir)
    tampil()

    expect(await screen.findByRole('heading', { name: 'Dosir Gagal Dimuat' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Dosir Tidak Ditemukan' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))

    expect(await screen.findByText('Dosir sintetis')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Dosir Gagal Dimuat' })).toBeNull()
    expect(mocks.getById).toHaveBeenCalledTimes(2)
})

it('galat jaringan tanpa status juga berarti gagal dimuat', async () => {
    mocks.getById.mockRejectedValue(Object.assign(new Error('Tidak dapat terhubung ke server.'), { code: 'NETWORK_ERROR' }))
    tampil()

    expect(await screen.findByRole('heading', { name: 'Dosir Gagal Dimuat' })).toBeInTheDocument()
})

it('jawaban 404 tetap berarti dosir tidak ditemukan', async () => {
    mocks.getById.mockRejectedValue(Object.assign(new Error('Dosir not found'), { status: 404 }))
    tampil()

    expect(await screen.findByRole('heading', { name: 'Dosir Tidak Ditemukan' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Coba lagi' })).toBeNull()
    await waitFor(() => expect(mocks.getById).toHaveBeenCalledOnce())
})

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import DosirDetail from './DosirDetail'
import { PESAN_DATA_SUDAH_BERUBAH } from '@/lib/data-sudah-berubah'

// F13: Edit Dosir mengirim versi (updatedAt) yang dimuat, sehingga perubahan
// orang lain sejak halaman dibuka tidak tertimpa diam-diam.
const DIMUAT = '2026-09-14T03:04:05.678Z'
const mocks = vi.hoisted(() => ({ getById: vi.fn(), getTimeline: vi.fn(), update: vi.fn() }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'admin_unit', unitKerjaId: 'unit-a' }, canWrite: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/services/dosir.service', () => ({
    default: { getById: mocks.getById, getTimeline: mocks.getTimeline, update: mocks.update, addSurat: vi.fn(), removeSurat: vi.fn() },
}))
vi.mock('@/services/surat-masuk.service', () => ({ suratMasukService: { getAll: vi.fn() } }))
vi.mock('@/services/surat-keluar.service', () => ({ suratKeluarService: { getAll: vi.fn() } }))

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.getById.mockResolvedValue({
        id: 'd1', kode: 'QA-001', judul: 'Dosir sintetis', status: 'open', unitKerjaId: 'unit-a',
        createdAt: '2026-09-14T00:00:00.000Z', updatedAt: DIMUAT, suratMasuk: [], suratKeluar: [],
    })
    mocks.getTimeline.mockResolvedValue([])
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

async function simpanEdit() {
    render(
        <MemoryRouter initialEntries={['/dosir/d1']}>
            <Routes><Route path="/dosir/:id" element={<DosirDetail />} /></Routes>
        </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: /Edit Dosir/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Simpan Perubahan/ }))
}

it('mengirim versi yang dimuat bersama perubahan', async () => {
    mocks.update.mockResolvedValue({})
    await simpanEdit()
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith('d1', expect.objectContaining({
        judul: 'Dosir sintetis', expectedUpdatedAt: DIMUAT,
    })))
})

it('perubahan orang lain ditampilkan dengan pesan versi, dialog tetap terbuka', async () => {
    const galat = Object.assign(new Error('Conflict'), { status: 409, data: { code: 'DATA_SUDAH_BERUBAH' } })
    mocks.update.mockRejectedValue(galat)
    await simpanEdit()
    expect(await screen.findByRole('alert')).toHaveTextContent(PESAN_DATA_SUDAH_BERUBAH)
    expect(screen.getByRole('button', { name: /Simpan Perubahan/ })).toBeInTheDocument()
})

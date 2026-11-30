import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import PenyusutanArsip from './PenyusutanArsip'

// A5: kandidat penyusutan yang gagal dimuat tidak boleh tampil sebagai
// "Tidak ada arsip yang memenuhi syarat".
const mocks = vi.hoisted(() => ({ batches: vi.fn(), candidates: vi.fn() }))
vi.mock('@/services/penyusutan.service', () => ({ penyusutanService: { findAll: mocks.batches, getCandidates: mocks.candidates } }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'arsiparis', role: 'admin_unit', unitKerjaId: 'unit-a' } }) }))
vi.mock('@/hooks/use-required-unit-kerja-scope', () => ({ useRequiredUnitKerjaScope: () => ({ unitKerjaId: 'unit-a', loading: false }) }))
vi.mock('@/components/RequiredUnitKerjaScope', () => ({ RequiredUnitKerjaScope: () => null }))

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.batches.mockResolvedValue({ data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } })
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('kandidat yang gagal dimuat diberitahukan, dan Coba lagi memuat ulang', async () => {
    mocks.candidates
        .mockRejectedValueOnce(new Error('Tidak dapat terhubung ke server.'))
        .mockResolvedValue([{ id: 'arsip-1', nomorArsip: 'ARS-1', uraian: 'Arsip contoh' }])
    render(<MemoryRouter><PenyusutanArsip /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Buat usulan baru' }))

    expect(await screen.findByText('Arsip yang memenuhi syarat gagal dimuat')).toBeInTheDocument()
    expect(screen.queryByText('Tidak ada arsip yang memenuhi syarat')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
    expect(await screen.findByText('0 arsip dipilih')).toBeInTheDocument()
    expect(screen.queryByText('Arsip yang memenuhi syarat gagal dimuat')).toBeNull()
    expect(mocks.candidates).toHaveBeenCalledTimes(2)
})

it('kandidat yang memang kosong tetap tampil sebagai tidak ada arsip', async () => {
    mocks.candidates.mockResolvedValue([])
    render(<MemoryRouter><PenyusutanArsip /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Buat usulan baru' }))
    expect(await screen.findByText('Tidak ada arsip yang memenuhi syarat')).toBeInTheDocument()
})

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const mocks = vi.hoisted(() => ({ getById: vi.fn(), updateStatus: vi.fn(), toast: vi.fn() }))
vi.mock('@/services/layanan-arsip.service', () => ({ layananArsipService: { getById: mocks.getById, updateStatus: mocks.updateStatus } }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'admin-a', role: 'admin_unit', unitKerjaId: 'dir_bppt' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))

import LayananArsipDetail from './Detail'

const permohonan = {
    id: 'la-1', status: 'diajukan', jenisLayanan: 'penggandaan', jumlahRangkap: 1, keperluan: 'Bahan rapat',
    createdAt: '2026-11-01T02:00:00Z', arsip: { nomorBerkas: 'B-1', uraianBerkas: 'Uraian', tahun: 2026, kodeKlasifikasi: 'PT.01' },
    pemohon: { name: 'Pemohon' },
}

const tampilkan = () => render(
    <MemoryRouter initialEntries={['/layanan-arsip/la-1']}>
        <Routes><Route path="/layanan-arsip/:id" element={<LayananArsipDetail />} /></Routes>
    </MemoryRouter>,
)

beforeEach(() => vi.clearAllMocks())
afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('menampilkan teks memuat berbahasa Indonesia', async () => {
    mocks.getById.mockReturnValue(new Promise(() => {}))
    tampilkan()
    expect(screen.getByRole('status')).toHaveTextContent('Memuat detail permohonan...')
    expect(screen.queryByText('Loading...')).toBeNull()
})

it('pesan server saat status gagal diperbarui ditampilkan apa adanya', async () => {
    mocks.getById.mockResolvedValue(permohonan)
    mocks.updateStatus.mockRejectedValue(Object.assign(new Error('Status permohonan sudah berubah. Muat ulang halaman.'), { status: 409 }))
    tampilkan()
    fireEvent.click(await screen.findByRole('button', { name: /Proses Permohonan/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Konfirmasi' }))
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({
        title: 'Gagal', description: 'Status permohonan sudah berubah. Muat ulang halaman.', variant: 'destructive',
    })))
})

it('galat server menampilkan "gagal dimuat" dengan Coba lagi dan tombol kembali', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.getById.mockRejectedValueOnce(Object.assign(new Error('Server error'), { status: 500 }))
    mocks.getById.mockResolvedValueOnce(permohonan)
    tampilkan()

    expect(await screen.findByRole('heading', { name: 'Permohonan Gagal Dimuat' })).toBeInTheDocument()
    expect(screen.queryByText('Data tidak ditemukan')).toBeNull()
    expect(screen.getByRole('button', { name: 'Kembali ke Daftar' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))

    expect(await screen.findByRole('button', { name: /Proses Permohonan/ })).toBeInTheDocument()
    expect(mocks.getById).toHaveBeenCalledTimes(2)
})

it('jawaban 404 berarti permohonan tidak ditemukan, dengan tombol kembali', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.getById.mockRejectedValue(Object.assign(new Error('Permohonan tidak ditemukan'), { status: 404 }))
    tampilkan()

    expect(await screen.findByRole('heading', { name: 'Permohonan Tidak Ditemukan' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Coba lagi' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Kembali ke Daftar' })).toBeInTheDocument()
})

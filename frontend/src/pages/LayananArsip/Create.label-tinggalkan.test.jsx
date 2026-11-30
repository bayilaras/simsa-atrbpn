import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import LayananArsipCreate from './Create'

// Label kontrol terhubung, dan isian yang belum disimpan tidak hilang diam-diam
// saat pengguna berpindah halaman.

const mocks = vi.hoisted(() => ({ toast: vi.fn(), create: vi.fn(), getAll: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u-1', role: 'staff', unitKerjaId: 'unit-a' } }) }))
vi.mock('@/services/layanan-arsip.service', () => ({ layananArsipService: { create: mocks.create } }))
vi.mock('@/services/arsip.service', () => ({ arsipService: { getAll: mocks.getAll } }))

let routers = []
function tampilkan() {
    const router = createMemoryRouter([
        { path: '/layanan-arsip/baru', element: <LayananArsipCreate /> },
        { path: '/layanan-arsip', element: <p>Daftar layanan</p> },
    ], { initialEntries: ['/layanan-arsip/baru'] })
    routers.push(router)
    return render(<RouterProvider router={router} />)
}

beforeEach(() => {
    vi.clearAllMocks()
    mocks.getAll.mockResolvedValue({ data: [{ id: 'arsip-1', nomorBerkas: 'B-001/2026', uraianBerkas: 'Berkas uji', tahun: 2026, unitKerjaId: 'unit-a' }] })
    mocks.create.mockResolvedValue({ success: true })
})
afterEach(() => { cleanup(); routers.forEach(router => router.dispose()); routers = [] })

describe('Buat Permohonan Layanan Arsip', () => {
    it('setiap isian dapat ditemukan lewat labelnya', () => {
        tampilkan()
        expect(screen.getByLabelText('Jenis Layanan')).toHaveAttribute('role', 'combobox')
        expect(screen.getByLabelText('Jumlah Rangkap')).toHaveAttribute('type', 'number')
        expect(screen.getByLabelText('Keperluan')).toBeRequired()
        expect(screen.getByLabelText('Keterangan Tambahan (Opsional)')).toHaveAttribute('maxlength', '2000')
    })

    it('kotak pencarian arsip punya nama', async () => {
        tampilkan()
        fireEvent.click(screen.getByRole('button', { name: 'Cari Arsip' }))
        expect(await screen.findByRole('textbox', { name: 'Cari arsip' })).toBeInTheDocument()
    })

    it('bertanya dulu sebelum meninggalkan isian yang belum disimpan', async () => {
        tampilkan()
        fireEvent.change(screen.getByLabelText('Keperluan'), { target: { value: 'Keperluan uji' } })
        fireEvent.click(screen.getByRole('button', { name: 'Batal' }))

        expect(await screen.findByText('Tinggalkan halaman ini?')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Tinggalkan halaman' }))
        expect(await screen.findByText('Daftar layanan')).toBeInTheDocument()
    })

    it('setelah terkirim langsung kembali ke daftar tanpa bertanya', async () => {
        const view = tampilkan()
        fireEvent.click(screen.getByRole('button', { name: 'Cari Arsip' }))
        fireEvent.click(await screen.findByRole('button', { name: /B-001\/2026/ }))
        fireEvent.change(screen.getByLabelText('Keperluan'), { target: { value: 'Keperluan uji' } })
        fireEvent.submit(view.container.querySelector('form'))

        expect(await screen.findByText('Daftar layanan')).toBeInTheDocument()
        await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce())
        expect(screen.queryByText('Tinggalkan halaman ini?')).not.toBeInTheDocument()
    })
})

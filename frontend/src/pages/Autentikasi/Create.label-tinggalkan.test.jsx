import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import AutentikasiCreate from './Create'

// Label kontrol terhubung, dan isian yang belum disimpan tidak hilang diam-diam
// saat pengguna berpindah halaman.

const mocks = vi.hoisted(() => ({ toast: vi.fn(), create: vi.fn(), getAll: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/services/autentikasi.service', () => ({ autentikasiService: { create: mocks.create } }))
vi.mock('@/services/arsip-elektronik.service', () => ({ arsipElektronikService: { getAll: mocks.getAll } }))
// Checkbox Radix butuh ResizeObserver yang tidak ada di jsdom.
vi.mock('@/components/ui/checkbox', () => ({
    Checkbox: ({ checked, onCheckedChange, ...rest }) => (
        <input type="checkbox" aria-label={rest['aria-label']} checked={Boolean(checked)} onChange={event => onCheckedChange(event.target.checked)} />
    ),
}))

let routers = []
function tampilkan() {
    const router = createMemoryRouter([
        { path: '/autentikasi/baru', element: <AutentikasiCreate /> },
        { path: '/autentikasi', element: <p>Daftar autentikasi</p> },
    ], { initialEntries: ['/autentikasi/baru'] })
    routers.push(router)
    return render(<RouterProvider router={router} />)
}

beforeEach(() => {
    vi.clearAllMocks()
    mocks.getAll.mockResolvedValue({ data: [{ id: 'ae-1', registrationCode: 'AE-2026-0001' }] })
    mocks.create.mockResolvedValue({ success: true })
})
afterEach(() => { cleanup(); routers.forEach(router => router.dispose()); routers = [] })

describe('Buat Autentikasi', () => {
    it('kotak centang arsip punya nama yang dibacakan', async () => {
        tampilkan()
        expect(await screen.findByRole('checkbox', { name: 'Pilih arsip AE-2026-0001' })).toBeInTheDocument()
        expect(screen.getByRole('checkbox', { name: 'Pilih semua arsip' })).toBeInTheDocument()
    })

    it('bertanya dulu sebelum meninggalkan isian yang belum disimpan', async () => {
        tampilkan()
        await screen.findByText('AE-2026-0001')
        fireEvent.change(screen.getByLabelText('Nama Kegiatan'), { target: { value: 'Alih media uji' } })
        fireEvent.click(screen.getByRole('button', { name: 'Kembali' }))

        expect(await screen.findByText('Tinggalkan halaman ini?')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Tetap di halaman' }))
        await waitFor(() => expect(screen.queryByText('Tinggalkan halaman ini?')).not.toBeInTheDocument())
        expect(screen.getByLabelText('Nama Kegiatan')).toHaveValue('Alih media uji')
    })

    it('setelah tersimpan langsung kembali ke daftar tanpa bertanya', async () => {
        const view = tampilkan()
        await screen.findByText('AE-2026-0001')
        fireEvent.change(screen.getByLabelText('Nomor Berita Acara'), { target: { value: '01/BA-AUT/XI/2026' } })
        fireEvent.change(screen.getByLabelText('Nama Kegiatan'), { target: { value: 'Alih media uji' } })
        fireEvent.click(screen.getByRole('checkbox', { name: 'Pilih arsip AE-2026-0001' }))
        fireEvent.submit(view.container.querySelector('form'))

        expect(await screen.findByText('Daftar autentikasi')).toBeInTheDocument()
        expect(screen.queryByText('Tinggalkan halaman ini?')).not.toBeInTheDocument()
    })
})

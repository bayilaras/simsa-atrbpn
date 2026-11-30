import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import AutentikasiCreate from './Create'

// Penolakan server ditampilkan dengan pesannya sendiri, bukan teks umum.

const mocks = vi.hoisted(() => ({ toast: vi.fn(), create: vi.fn(), getAll: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/services/autentikasi.service', () => ({ autentikasiService: { create: mocks.create } }))
vi.mock('@/services/arsip-elektronik.service', () => ({ arsipElektronikService: { getAll: mocks.getAll } }))
vi.mock('@/components/ui/checkbox', () => ({
    Checkbox: ({ checked, onCheckedChange }) => (
        <input type="checkbox" checked={Boolean(checked)} onChange={event => onCheckedChange(event.target.checked)} />
    ),
}))

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.getAll.mockResolvedValue({ data: [{ id: 'ae-1', registrationCode: 'AE-2026-0001' }] })
})
// useBlocker (dipakai useUnsavedChanges) membutuhkan data router.
let routers = []
function tampilkan() {
    const router = createMemoryRouter([{ path: '/', element: <AutentikasiCreate /> }])
    routers.push(router)
    return render(<RouterProvider router={router} />)
}

afterEach(() => { cleanup(); routers.forEach(router => router.dispose()); routers = []; vi.restoreAllMocks() })

async function kirim() {
    const view = tampilkan()
    await screen.findByText('AE-2026-0001')
    fireEvent.change(screen.getByLabelText('Nomor Berita Acara'), { target: { value: '01/BA-AUT/XI/2026' } })
    fireEvent.change(screen.getByLabelText('Nama Kegiatan'), { target: { value: 'Alih media uji' } })
    const [, pilihArsip] = screen.getAllByRole('checkbox')
    fireEvent.click(pilihArsip)
    fireEvent.submit(view.container.querySelector('form'))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce())
    return view
}

const pesanGagal = () => mocks.toast.mock.calls.map(([isi]) => isi).find(isi => isi.variant === 'destructive')

it('menampilkan rincian validasi server per isian', async () => {
    mocks.create.mockRejectedValue(Object.assign(new Error('Validation failed'), {
        status: 400,
        details: [{ field: 'nomorBeritaAcara', message: 'Nomor berita acara maksimal 100 karakter' }],
    }))
    await kirim()

    await waitFor(() => expect(pesanGagal()).toBeTruthy())
    expect(pesanGagal().description).toBe('Data yang dikirim belum valid. Periksa isian berikut: Nomor berita acara maksimal 100 karakter')
})

it('menampilkan pesan penolakan server apa adanya', async () => {
    mocks.create.mockRejectedValue(Object.assign(new Error('Nomor berita acara sudah dipakai.'), { status: 409 }))
    await kirim()

    await waitFor(() => expect(pesanGagal()).toBeTruthy())
    expect(pesanGagal().description).toBe('Nomor berita acara sudah dipakai.')
})

it('membatasi panjang isian sesuai skema server', async () => {
    tampilkan()
    await screen.findByText('AE-2026-0001')

    expect(screen.getByLabelText('Nomor Berita Acara')).toHaveAttribute('maxlength', '100')
    expect(screen.getByLabelText('Nama Kegiatan')).toHaveAttribute('maxlength', '255')
    expect(screen.getByLabelText('Tempat Dilakukan')).toHaveAttribute('maxlength', '150')
    expect(screen.getByLabelText('Jabatan Penanda Tangan (Mengetahui)')).toHaveAttribute('maxlength', '100')
})

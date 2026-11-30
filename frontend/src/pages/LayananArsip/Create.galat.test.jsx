import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import LayananArsipCreate from './Create'

// Penolakan server ditampilkan dengan pesannya sendiri, bukan teks umum.

const mocks = vi.hoisted(() => ({ toast: vi.fn(), create: vi.fn(), getAll: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u-1', role: 'staff', unitKerjaId: 'unit-a' } }) }))
vi.mock('@/services/layanan-arsip.service', () => ({ layananArsipService: { create: mocks.create } }))
vi.mock('@/services/arsip.service', () => ({ arsipService: { getAll: mocks.getAll } }))
vi.mock('@/components/ui/select', () => ({
    Select: ({ children }) => <div>{children}</div>,
    SelectContent: () => null,
    SelectItem: () => null,
    SelectTrigger: ({ children }) => <div>{children}</div>,
    SelectValue: () => null,
}))

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.getAll.mockResolvedValue({ data: [{ id: 'arsip-1', nomorBerkas: 'B-001/2026', uraianBerkas: 'Berkas uji', tahun: 2026, unitKerjaId: 'unit-a' }] })
})
// useBlocker (dipakai useUnsavedChanges) membutuhkan data router.
let routers = []
function tampilkan() {
    const router = createMemoryRouter([{ path: '/', element: <LayananArsipCreate /> }])
    routers.push(router)
    return render(<RouterProvider router={router} />)
}

afterEach(() => { cleanup(); routers.forEach(router => router.dispose()); routers = []; vi.restoreAllMocks() })

async function kirim() {
    const view = tampilkan()
    fireEvent.click(screen.getByRole('button', { name: 'Cari Arsip' }))
    fireEvent.click(await screen.findByRole('button', { name: /B-001\/2026/ }))
    fireEvent.change(screen.getByPlaceholderText('Jelaskan keperluan pengajuan layanan ini...'), { target: { value: 'Keperluan uji' } })
    fireEvent.submit(view.container.querySelector('form'))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce())
    return view
}

const pesanGagal = () => mocks.toast.mock.calls.map(([isi]) => isi).find(isi => isi.variant === 'destructive')

it('menampilkan rincian validasi server per isian', async () => {
    mocks.create.mockRejectedValue(Object.assign(new Error('Validation failed'), {
        status: 400,
        details: [{ field: 'keperluan', message: 'Keperluan harus diisi' }],
    }))
    await kirim()

    await waitFor(() => expect(pesanGagal()).toBeTruthy())
    expect(pesanGagal().description).toBe('Data yang dikirim belum valid. Periksa isian berikut: Keperluan harus diisi')
})

it('menampilkan pesan penolakan server apa adanya', async () => {
    mocks.create.mockRejectedValue(Object.assign(new Error('Arsip ini sedang dipinjam.'), { status: 409 }))
    await kirim()

    await waitFor(() => expect(pesanGagal()).toBeTruthy())
    expect(pesanGagal().description).toBe('Arsip ini sedang dipinjam.')
})

it('tanpa pesan dari server memakai teks cadangan', async () => {
    mocks.create.mockRejectedValue({})
    await kirim()

    await waitFor(() => expect(pesanGagal()).toBeTruthy())
    expect(pesanGagal().description).toBe('Gagal mengajukan permohonan')
})

it('membatasi isian sesuai skema server', () => {
    tampilkan()

    expect(screen.getByPlaceholderText('Jelaskan keperluan pengajuan layanan ini...')).toHaveAttribute('maxlength', '2000')
    expect(screen.getByPlaceholderText('Catatan tambahan...')).toHaveAttribute('maxlength', '2000')
    expect(screen.getByRole('spinbutton')).toHaveAttribute('max', '100')
})

// F9: jumlah rangkap disimpan sebagai teks mentah selama diketik (bukan NaN)
// dan diubah menjadi bilangan saat dikirim, dengan validasi.
async function isiSampaiKirim(jumlah) {
    const view = render(<MemoryRouter><LayananArsipCreate /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'Cari Arsip' }))
    fireEvent.click(await screen.findByRole('button', { name: /B-001\/2026/ }))
    fireEvent.change(screen.getByLabelText('Jumlah Rangkap'), { target: { value: jumlah } })
    fireEvent.change(screen.getByPlaceholderText('Jelaskan keperluan pengajuan layanan ini...'), { target: { value: 'Keperluan uji' } })
    fireEvent.submit(view.container.querySelector('form'))
    return view
}

it('jumlah rangkap dikirim sebagai bilangan', async () => {
    mocks.create.mockResolvedValue({})
    await isiSampaiKirim('3')
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ jumlahRangkap: 3 })))
})

it('jumlah rangkap yang dikosongkan tetap kosong dan ditolak sebelum dikirim', async () => {
    await isiSampaiKirim('')
    expect(screen.getByLabelText('Jumlah Rangkap')).toHaveValue(null)
    await waitFor(() => expect(pesanGagal()?.description).toBe('Jumlah rangkap wajib diisi (1 sampai 100).'))
    expect(mocks.create).not.toHaveBeenCalled()
})

it('jumlah rangkap di luar batas ditolak sebelum dikirim', async () => {
    await isiSampaiKirim('101')
    await waitFor(() => expect(pesanGagal()?.description).toBe('Jumlah rangkap harus 1 sampai 100.'))
    expect(mocks.create).not.toHaveBeenCalled()
})

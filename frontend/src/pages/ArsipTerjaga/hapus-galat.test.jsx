import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ArsipTerjaga from './index'

// Hapus penetapan memakai dialog aplikasi, dan galat muat tampil dengan
// tombol "Coba lagi" alih-alih tampak seperti daftar kosong.

const mocks = vi.hoisted(() => ({
    findAll: vi.fn(), getStats: vi.fn(), getDueForReporting: vi.fn(), delete: vi.fn(), toast: vi.fn(),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'admin_unit', unitKerjaId: 'ditjen' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/services/arsip-terjaga.service', () => ({ arsipTerjagaService: mocks }))
vi.mock('./ReportingDialog', () => ({ default: () => null }))
vi.mock('./ArsipTerjagaForm', () => ({ default: () => null }))
vi.mock('./ArsipTerjagaDetail', () => ({ default: () => null }))

const PENETAPAN = { id: 'at-1', nomorBerkas: 'AT-001', kategoriTerjaga: 'kepulauan', statusPelaporan: 'belum_dilaporkan' }

beforeEach(() => {
    vi.clearAllMocks()
    mocks.findAll.mockResolvedValue({ success: true, data: [PENETAPAN], total: 1, page: 1, totalPages: 1 })
    mocks.getStats.mockResolvedValue({ success: true, data: { total: 1, byStatus: [] } })
    mocks.getDueForReporting.mockResolvedValue({ success: true, data: [] })
    mocks.delete.mockResolvedValue({ success: true })
    vi.spyOn(window, 'confirm').mockImplementation(() => { throw new Error('window.confirm tidak boleh dipakai') })
    vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const mintaHapus = async () => {
    render(<ArsipTerjaga />)
    fireEvent.click(await screen.findByRole('button', { name: 'Hapus penetapan AT-001' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Hapus penetapan arsip terjaga?' })
    expect(dialog).toHaveTextContent('Penetapan arsip terjaga ini akan dihapus. Arsipnya sendiri tetap tersimpan.')
    return within(dialog)
}

describe('hapus penetapan arsip terjaga', () => {
    it('menghapus hanya setelah tombol Hapus di dialog aplikasi dipilih', async () => {
        const dialog = await mintaHapus()
        expect(mocks.delete).not.toHaveBeenCalled()
        fireEvent.click(dialog.getByRole('button', { name: 'Hapus' }))
        await waitFor(() => expect(mocks.delete).toHaveBeenCalledWith('at-1'))
        await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith({ title: 'Berhasil', description: 'Penetapan dihapus' }))
    })

    it('Batal tidak menghapus apa pun', async () => {
        const dialog = await mintaHapus()
        fireEvent.click(dialog.getByRole('button', { name: 'Batal' }))
        await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
        expect(mocks.delete).not.toHaveBeenCalled()
    })
})

describe('galat muat arsip terjaga', () => {
    it('daftar yang gagal dimuat menampilkan galat dan dapat dicoba lagi', async () => {
        mocks.findAll.mockRejectedValueOnce(new Error('Jaringan terputus'))
        render(<ArsipTerjaga />)
        expect(await screen.findByText('Daftar arsip terjaga gagal dimuat')).toBeInTheDocument()
        expect(screen.queryByText('Belum ada arsip terjaga yang ditetapkan')).not.toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
        expect(await screen.findByText('AT-001')).toBeInTheDocument()
        expect(screen.queryByText('Daftar arsip terjaga gagal dimuat')).not.toBeInTheDocument()
    })

    it('jadwal pelaporan yang gagal dimuat tidak tampil sebagai daftar kosong', async () => {
        mocks.getDueForReporting.mockRejectedValueOnce(new Error('Jaringan terputus'))
        render(<ArsipTerjaga />)
        fireEvent.mouseDown(await screen.findByRole('tab', { name: /Pelaporan ANRI/ }), { button: 0, ctrlKey: false })
        expect(await screen.findByText('Jadwal pelaporan gagal dimuat')).toBeInTheDocument()
        expect(screen.queryByText('Tidak ada jadwal pada daftar ini')).not.toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
        expect(await screen.findByText('Tidak ada jadwal pada daftar ini')).toBeInTheDocument()
    })
})

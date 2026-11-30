import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ArsipVital from './index'

// Galat muat tampil dengan tombol "Coba lagi" alih-alih tampak seperti daftar
// kosong atau "Semua Terkendali!".

const mocks = vi.hoisted(() => ({
    findAll: vi.fn(), getStats: vi.fn(), getDueForReview: vi.fn(), toast: vi.fn(),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'admin_unit', unitKerjaId: 'ditjen' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/services/arsip-vital.service', () => ({ arsipVitalService: mocks }))
vi.mock('./ArsipVitalForm', () => ({ default: () => null }))
vi.mock('./ArsipVitalDetail', () => ({ default: () => null }))

beforeEach(() => {
    vi.clearAllMocks()
    mocks.findAll.mockResolvedValue({ success: true, data: [{ id: 'av-1', nomorBerkas: 'AV-001' }], total: 1, page: 1, totalPages: 1 })
    mocks.getStats.mockResolvedValue({ success: true, data: { total: 1, byStatus: [] } })
    mocks.getDueForReview.mockResolvedValue([])
    vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('galat muat arsip vital', () => {
    it('daftar yang gagal dimuat menampilkan galat dan dapat dicoba lagi', async () => {
        mocks.findAll.mockRejectedValueOnce(new Error('Jaringan terputus'))
        render(<ArsipVital />)
        expect(await screen.findByText('Daftar arsip vital gagal dimuat')).toBeInTheDocument()
        expect(screen.queryByText('Belum ada arsip vital yang ditetapkan')).not.toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
        expect(await screen.findByText('AV-001')).toBeInTheDocument()
        expect(screen.queryByText('Daftar arsip vital gagal dimuat')).not.toBeInTheDocument()
    })

    it('monitoring yang gagal dimuat tidak menyatakan "Semua Terkendali!"', async () => {
        mocks.getDueForReview.mockRejectedValueOnce(new Error('Jaringan terputus'))
        render(<ArsipVital />)
        fireEvent.mouseDown(await screen.findByRole('tab', { name: /Monitoring Proteksi/ }), { button: 0, ctrlKey: false })
        expect(await screen.findByText('Data monitoring gagal dimuat')).toBeInTheDocument()
        expect(screen.queryByText('Semua Terkendali!')).not.toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
        expect(await screen.findByText('Semua Terkendali!')).toBeInTheDocument()
    })
})

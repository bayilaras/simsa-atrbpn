import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ArsipVital from './index'

const mocks = vi.hoisted(() => ({ findAll: vi.fn(), getStats: vi.fn(), getDueForReview: vi.fn(), toast: vi.fn() }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'admin_unit', unitKerjaId: 'ditjen' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/services/arsip-vital.service', () => ({ arsipVitalService: mocks }))
vi.mock('./ArsipVitalForm', () => ({ default: () => null }))
vi.mock('./ArsipVitalDetail', () => ({
    default: ({ open, selectedItem }) => open ? <p>Detail terbuka: {selectedItem.nomorBerkas || selectedItem.id}</p> : null,
}))

beforeEach(() => {
    vi.clearAllMocks()
    mocks.findAll.mockResolvedValue({ success: true, data: [], total: 0, page: 1, totalPages: 0 })
    mocks.getStats.mockResolvedValue({ success: true, data: { total: 2, byStatus: [] } })
    mocks.getDueForReview.mockResolvedValue([
        { id: 'vital-1', nomorBerkas: 'VITAL-1', uraianBerkas: 'Arsip sintetis', tingkatKekritisan: 'kritis', statusProteksi: 'perlu_review' },
        { id: 'vital-2', nomorBerkas: null, uraianBerkas: 'Tanpa nomor', tingkatKekritisan: 'penting', statusProteksi: 'perlu_review' },
    ])
})
afterEach(cleanup)

describe('tab Monitoring Proteksi arsip vital', () => {
    it('membuka detail lewat tombol pada baris, tanpa perlu mengeklik baris dengan tetikus', async () => {
        render(<ArsipVital />)
        fireEvent.mouseDown(await screen.findByRole('tab', { name: /Monitoring Proteksi/ }), { button: 0, ctrlKey: false })

        const tombol = await screen.findByRole('button', { name: 'Lihat detail VITAL-1' })
        expect(tombol).toHaveAttribute('type', 'button')
        expect(screen.getByRole('button', { name: 'Lihat detail arsip vital' })).toHaveTextContent('Tanpa nomor berkas')
        tombol.focus()
        expect(tombol).toHaveFocus()
        fireEvent.click(tombol)
        expect(screen.getByText('Detail terbuka: VITAL-1')).toBeInTheDocument()
    })
})

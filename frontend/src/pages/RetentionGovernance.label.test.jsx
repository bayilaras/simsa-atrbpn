import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import RetentionGovernance from './RetentionGovernance'

// Kontrol formulir tata kelola retensi dapat ditemukan lewat labelnya.

const mocks = vi.hoisted(() => ({
    listAppraisals: vi.fn(), listRetentionEvents: vi.fn(), listPermanentTransfers: vi.fn(), toast: vi.fn(),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u-1', role: 'admin_unit', unitKerjaId: 'ditjen' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/services/retention-governance.service', () => ({ default: mocks }))
vi.mock('@/services/arsip.service', () => ({ default: { search: vi.fn().mockResolvedValue({ data: [] }), getById: vi.fn() } }))
vi.mock('@/services/api', () => ({ default: { get: vi.fn().mockResolvedValue({ data: [] }) } }))

beforeEach(() => {
    vi.clearAllMocks()
    const kosong = { data: [], pagination: { total: 0 } }
    mocks.listAppraisals.mockResolvedValue(kosong)
    mocks.listRetentionEvents.mockResolvedValue(kosong)
    mocks.listPermanentTransfers.mockResolvedValue(kosong)
})
afterEach(cleanup)

describe('label tata kelola retensi', () => {
    it('saringan status punya nama', async () => {
        render(<MemoryRouter><RetentionGovernance /></MemoryRouter>)
        expect(await screen.findByRole('combobox', { name: 'Saring status appraisal' })).toBeInTheDocument()
    })

    it('formulir Buat kasus appraisal terhubung ke labelnya', async () => {
        render(<MemoryRouter><RetentionGovernance /></MemoryRouter>)
        fireEvent.click(await screen.findByRole('button', { name: /Buat appraisal/ }))
        await screen.findByRole('dialog', { name: 'Buat kasus appraisal' })

        expect(screen.getByLabelText('Berkas arsip yang dinilai').tagName).toBe('INPUT')
        expect(screen.getByLabelText('Jenis kasus')).toHaveAttribute('role', 'combobox')
        expect(screen.getByLabelText('Usulan hasil')).toHaveAttribute('role', 'combobox')
        expect(screen.getByLabelText('Alasan').tagName).toBe('TEXTAREA')
        expect(screen.getByLabelText('Pertimbangan').tagName).toBe('TEXTAREA')
    })
})

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import RecordAccessGrants from './RecordAccessGrants'

const mocks = vi.hoisted(() => ({ mine: vi.fn(), review: vi.fn(), approve: vi.fn(), role: 'super_admin', toast: vi.fn() }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'operator', role: mocks.role } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/services/record-access-grant.service', () => ({
    default: { listMine: mocks.mine, listForReview: mocks.review, approve: mocks.approve },
}))

function pageResult(category, page, total = 101) {
    return { data: [{ id: `${category}-${page}`, entityType: 'arsip', entityId: `${category}-${(page - 1) * 20 + 1}`,
        status: category === 'mine' ? 'pending' : category, purpose: 'Keperluan dinas', accessMode: 'view' }],
    pagination: { page, limit: 20, total, totalPages: Math.ceil(total / 20) } }
}
function chooseTab(name) {
    fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0, ctrlKey: false })
}
beforeEach(() => {
    vi.clearAllMocks()
    mocks.role = 'super_admin'
    mocks.mine.mockImplementation(({ page }) => Promise.resolve(pageResult('mine', page)))
    mocks.review.mockImplementation(({ page, status }) => Promise.resolve(pageResult(status, page)))
})
afterEach(() => {
    vi.restoreAllMocks()
    cleanup()
})

describe('record access pagination', () => {
    it('reaches record 101 and retains an independent page for each review category', async () => {
        render(<MemoryRouter><RecordAccessGrants /></MemoryRouter>)
        await screen.findByText('mine-1')
        const mineNav = screen.getByRole('navigation', { name: 'Halaman permohonan saya' })
        for (let page = 2; page <= 6; page += 1) {
            fireEvent.click(within(mineNav).getByRole('button', { name: 'Berikutnya' }))
            await screen.findByText(`mine-${(page - 1) * 20 + 1}`)
        }
        expect(within(mineNav).getByRole('button', { name: 'Berikutnya' })).toBeDisabled()
        expect(mocks.mine).toHaveBeenLastCalledWith({ page: 6, limit: 20 })

        chooseTab(/Perlu Keputusan/)
        await screen.findByText('pending-1')
        fireEvent.click(within(screen.getByRole('navigation', { name: 'Halaman perlu keputusan' })).getByRole('button', { name: 'Berikutnya' }))
        await screen.findByText('pending-21')
        chooseTab(/Disetujui/)
        await screen.findByText('approved-1')
        fireEvent.click(within(screen.getByRole('navigation', { name: 'Halaman disetujui' })).getByRole('button', { name: 'Berikutnya' }))
        await screen.findByText('approved-21')
        expect(mocks.review).toHaveBeenCalledWith({ status: 'pending', page: 2, limit: 20 })
        expect(mocks.review).toHaveBeenCalledWith({ status: 'approved', page: 2, limit: 20 })
        chooseTab(/Perlu Keputusan/)
        expect(screen.getByText('pending-21')).toBeInTheDocument()
        chooseTab(/Permohonan Saya/)
        expect(screen.getByText('mine-101')).toBeInTheDocument()
    })

    it('never requests reviewer data for staff and distinguishes failure from an empty list', async () => {
        mocks.role = 'staff'
        mocks.mine.mockRejectedValueOnce(new Error('Daftar belum dapat diambil'))
        render(<MemoryRouter><RecordAccessGrants /></MemoryRouter>)
        expect(await screen.findByRole('alert')).toHaveTextContent('Daftar belum dapat diambil')
        expect(screen.queryByText(/Belum ada permohonan/)).not.toBeInTheDocument()
        expect(mocks.review).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
        await screen.findByText('mine-1')
        await waitFor(() => expect(mocks.mine).toHaveBeenCalledTimes(2))
    })

    it('computes a fresh default expiry when opening approval and locks dialog while saving', async () => {
        const mountTime = new Date('2026-12-01T08:00:00Z').getTime()
        const decisionTime = new Date('2026-12-03T10:30:00Z').getTime()
        const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(mountTime)

        let finishApprove
        mocks.approve.mockImplementation(() => new Promise((resolve) => { finishApprove = resolve }))

        render(<MemoryRouter><RecordAccessGrants /></MemoryRouter>)
        await screen.findByText('mine-1')

        chooseTab(/Perlu Keputusan/)
        await screen.findByText('pending-1')

        nowSpy.mockReturnValue(decisionTime)
        fireEvent.click(screen.getByRole('button', { name: 'Setujui' }))

        const dialog = await screen.findByRole('dialog', { name: 'Setujui akses' })
        const expectedDate = new Date(decisionTime + 24 * 60 * 60 * 1000)
        const expectedLocal = new Date(expectedDate.getTime() - expectedDate.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
        expect(within(dialog).getByLabelText('Berlaku sampai')).toHaveValue(expectedLocal)

        fireEvent.change(within(dialog).getByLabelText('Alasan keputusan'), {
            target: { value: 'Kebutuhan pemeriksaan berkas resmi.' },
        })
        fireEvent.click(within(dialog).getByRole('button', { name: 'Simpan keputusan' }))

        await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Batal' })).toBeDisabled())
        fireEvent.keyDown(dialog, { key: 'Escape' })
        expect(screen.getByRole('dialog', { name: 'Setujui akses' })).toBeInTheDocument()
        expect(mocks.approve).toHaveBeenCalledTimes(1)

        finishApprove({ success: true })
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Setujui akses' })).not.toBeInTheDocument())
    })
})

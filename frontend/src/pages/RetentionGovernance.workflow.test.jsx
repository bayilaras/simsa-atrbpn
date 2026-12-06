import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import RetentionGovernance from './RetentionGovernance'

const {
    mockAuth,
    mockToast,
    mockService,
} = vi.hoisted(() => ({
    mockAuth: {
        user: {
            id: 'user-assessor',
            role: 'admin_unit',
            unitKerjaId: 'unit-1',
            name: 'Assessor Arsip',
        },
    },
    mockToast: vi.fn(),
    mockService: {
        listAppraisals: vi.fn(),
        listRetentionEvents: vi.fn(),
        listPermanentTransfers: vi.fn(),
        getAppraisal: vi.fn(),
        createAppraisal: vi.fn(),
        addEvidence: vi.fn(),
        submitAppraisal: vi.fn(),
        approveAppraisal: vi.fn(),
        rejectAppraisal: vi.fn(),
    },
}))

vi.mock('@/context/AuthContext', () => ({
    useAuth: () => mockAuth,
}))

vi.mock('@/hooks/use-toast', () => ({
    useToast: () => ({ toast: mockToast }),
}))

vi.mock('@/services/retention-governance.service', () => ({
    default: mockService,
}))

function renderPage() {
    return render(
        <MemoryRouter>
            <RetentionGovernance />
        </MemoryRouter>
    )
}

describe('RetentionGovernance — role read-only mode, evidence gate, and appraisal maker-checker SoD', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockAuth.user = {
            id: 'user-assessor',
            role: 'admin_unit',
            unitKerjaId: 'unit-1',
            name: 'Assessor Arsip',
        }
        mockService.listAppraisals.mockResolvedValue({
            data: [],
            pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
        })
        mockService.listRetentionEvents.mockResolvedValue({
            data: [],
            pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
        })
        mockService.listPermanentTransfers.mockResolvedValue({
            data: [],
            pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
        })
    })

    afterEach(() => {
        vi.restoreAllMocks()
    })

    it('puts auditor role in read-only audit mode and hides create appraisal button', async () => {
        mockAuth.user = { id: 'user-auditor', role: 'auditor', unitKerjaId: 'unit-1' }

        renderPage()

        await screen.findByText(/Anda berada dalam mode audit baca-saja\./i)
        expect(screen.queryByRole('button', { name: /Buat penilaian/i })).not.toBeInTheDocument()
    })

    it('disables submit until evidence exists and calls addEvidence for draft owner', async () => {
        const draftAppraisal = {
            id: 'appr-open-11111111',
            arsipId: 'arsip-99999999',
            caseType: 'dinilai_kembali',
            reason: 'Nilai guna perlu ditelaah ulang oleh tim penilai.',
            proposedOutcome: 'permanen',
            proposedRationale: 'Memiliki nilai sejarah operasional strategis.',
            status: 'open',
            assessorId: 'user-assessor',
            evidence: [],
            proposedItemDecisions: [],
            decisions: [],
        }
        mockService.listAppraisals.mockResolvedValue({
            data: [draftAppraisal],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        })
        mockService.getAppraisal
            .mockResolvedValueOnce({ data: draftAppraisal })
            .mockResolvedValueOnce({
                data: {
                    ...draftAppraisal,
                    evidence: [
                        {
                            id: 'ev-1',
                            label: 'Nota Dinas Penilaian',
                            evidenceUri: 'attachment:11111111-1111-4111-8111-111111111111',
                            evidenceSha256: 'a'.repeat(64),
                            mediaType: 'application/pdf',
                        },
                    ],
                },
            })
        mockService.addEvidence.mockResolvedValue({ success: true })

        renderPage()

        fireEvent.click(await screen.findByRole('button', { name: /^Telaah$/i }))

        const submitBtn = await screen.findByRole('button', { name: /Ajukan untuk telaah/i })
        expect(submitBtn).toBeDisabled()

        fireEvent.change(screen.getByLabelText('Label bukti'), { target: { value: 'Nota Dinas Penilaian' } })
        fireEvent.change(screen.getByLabelText('Alamat bukti'), { target: { value: 'attachment:11111111-1111-4111-8111-111111111111' } })
        fireEvent.change(screen.getByLabelText('SHA-256 bukti'), { target: { value: 'a'.repeat(64) } })
        fireEvent.click(screen.getByRole('button', { name: /Tambahkan bukti/i }))

        await waitFor(() => {
            expect(mockService.addEvidence).toHaveBeenCalledWith('appr-open-11111111', {
                label: 'Nota Dinas Penilaian',
                evidenceUri: 'attachment:11111111-1111-4111-8111-111111111111',
                evidenceSha256: 'a'.repeat(64),
                mediaType: 'application/pdf',
            })
        })

        await waitFor(() => {
            expect(screen.getByRole('button', { name: /Ajukan untuk telaah/i })).not.toBeDisabled()
        })
    })

    it('blocks self-review on in_review appraisal (SoD) and allows a distinct reviewer to approve', async () => {
        const inReviewAppraisal = {
            id: 'appr-rev-22222222',
            arsipId: 'arsip-88888888',
            caseType: 'jra_manual',
            reason: 'Retensi manual berdasarkan keputusan tim.',
            proposedOutcome: 'musnah',
            proposedRationale: 'Tidak memiliki nilai guna lanjutan.',
            status: 'in_review',
            assessorId: 'user-assessor',
            evidence: [{ id: 'ev-1', label: 'Bukti', evidenceUri: 'urn:doc:1', evidenceSha256: 'b'.repeat(64) }],
            proposedItemDecisions: [],
            decisions: [],
        }
        mockService.listAppraisals.mockResolvedValue({
            data: [inReviewAppraisal],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        })
        mockService.getAppraisal.mockResolvedValue({ data: inReviewAppraisal })

        // 1. Self-review blocked
        const { unmount } = renderPage()
        fireEvent.click(await screen.findByRole('button', { name: /^Telaah$/i }))

        await screen.findByText(/Assessor tidak boleh menelaah penilaian yang dibuatnya sendiri\./i)
        const selfReason = screen.getByLabelText('Alasan keputusan reviewer')
        fireEvent.change(selfReason, { target: { value: 'Mencoba menyetujui usulan sendiri' } })
        expect(screen.getByRole('button', { name: /Setujui penilaian/i })).toBeDisabled()
        unmount()

        // 2. Distinct reviewer succeeds
        mockAuth.user = { id: 'user-reviewer-2', role: 'admin_unit', unitKerjaId: 'unit-1', name: 'Reviewer Independen' }
        mockService.approveAppraisal.mockResolvedValue({ success: true })

        renderPage()
        fireEvent.click(await screen.findByRole('button', { name: /^Telaah$/i }))

        const reasonBox = await screen.findByLabelText('Alasan keputusan reviewer')
        fireEvent.change(reasonBox, { target: { value: 'Bukti pendukung lengkap dan sesuai JRA.' } })

        const approveBtn = screen.getByRole('button', { name: /Setujui penilaian/i })
        expect(approveBtn).not.toBeDisabled()
        fireEvent.click(approveBtn)

        await waitFor(() => {
            expect(mockService.approveAppraisal).toHaveBeenCalledWith(
                'appr-rev-22222222',
                'Bukti pendukung lengkap dan sesuai JRA.'
            )
        })
    })
})

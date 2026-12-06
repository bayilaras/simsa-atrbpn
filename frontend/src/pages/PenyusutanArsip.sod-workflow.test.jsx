import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import PenyusutanArsip from './PenyusutanArsip'

const {
    mockAuth,
    mockToast,
    mockPenyusutanService,
    mockUnitScope,
} = vi.hoisted(() => ({
    mockAuth: {
        user: {
            id: 'user-admin-1',
            role: 'admin',
            unitKerjaId: 'unit-1',
            name: 'Admin Pertama',
        },
    },
    mockToast: vi.fn(),
    mockPenyusutanService: {
        findAll: vi.fn(),
        getCandidates: vi.fn(),
        findById: vi.fn(),
        create: vi.fn(),
        updateStatus: vi.fn(),
        deleteBatch: vi.fn(),
        recoverInactiveTransfer: vi.fn(),
        getPrintDocument: vi.fn(),
        getBatchPrintDocument: vi.fn(),
    },
    mockUnitScope: {
        unitKerjaId: 'unit-1',
        units: [{ id: 'unit-1', name: 'Sekretariat', code: 'SEK' }],
        loading: false,
        requiresSelection: false,
        setUnitKerjaId: vi.fn(),
    },
}))

vi.mock('@/context/AuthContext', () => ({
    useAuth: () => mockAuth,
}))

vi.mock('@/hooks/use-toast', () => ({
    useToast: () => ({ toast: mockToast }),
}))

vi.mock('@/hooks/use-required-unit-kerja-scope', () => ({
    useRequiredUnitKerjaScope: () => mockUnitScope,
}))

vi.mock('@/components/RequiredUnitKerjaScope', () => ({
    RequiredUnitKerjaScope: () => <div data-testid="unit-scope-bar">Unit Scope</div>,
}))

vi.mock('@/services/penyusutan.service', () => ({
    penyusutanService: mockPenyusutanService,
}))

vi.mock('./PenyusutanExecutionForm', () => ({
    default: ({ batch }) => <div data-testid="execution-form">Form Eksekusi {batch.id}</div>,
}))

function renderPage() {
    return render(
        <MemoryRouter>
            <PenyusutanArsip />
        </MemoryRouter>
    )
}

describe('PenyusutanArsip — SoD guards, batch creation, and legacy transfer read-only', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockAuth.user = {
            id: 'user-admin-1',
            role: 'admin',
            unitKerjaId: 'unit-1',
            name: 'Admin Pertama',
        }
        mockPenyusutanService.findAll.mockResolvedValue({
            data: [],
            pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
        })
        mockPenyusutanService.getCandidates.mockResolvedValue([])
    })

    afterEach(() => {
        vi.restoreAllMocks()
    })

    it('creates a pemindahan batch from selected candidates and sends exact payload', async () => {
        mockPenyusutanService.getCandidates.mockResolvedValue([
            {
                id: 'arsip-1',
                uraianBerkas: 'Berkas Pengadaan 2020',
                kodeKlasifikasi: 'KU.01',
                nomorBerkas: 'B-001',
                hasilAkhir: 'Musnah',
            },
            {
                id: 'arsip-2',
                uraianBerkas: 'Berkas Kepegawaian 2020',
                kodeKlasifikasi: 'KP.02',
                nomorBerkas: 'B-002',
                hasilAkhir: 'Permanen',
            },
        ])
        mockPenyusutanService.create.mockResolvedValue({ id: 'batch-new' })

        renderPage()

        const buatButton = await screen.findByRole('button', { name: /Buat Usulan/i })
        fireEvent.click(buatButton)

        await screen.findByText('Berkas Pengadaan 2020')
        const checkboxes = screen.getAllByRole('checkbox')
        fireEvent.click(checkboxes[0])

        const textarea = screen.getByLabelText(/Keterangan/i)
        fireEvent.change(textarea, { target: { value: 'Pemindahan semester 1' } })

        const submitButton = screen.getByRole('button', { name: /Buat Usulan \(1\)/i })
        expect(submitButton).not.toBeDisabled()
        fireEvent.click(submitButton)

        await waitFor(() => {
            expect(mockPenyusutanService.create).toHaveBeenCalledWith({
                unitKerjaId: 'unit-1',
                jenisPenyusutan: 'pemindahan',
                keterangan: 'Pemindahan semester 1',
                arsipIds: ['arsip-1'],
            })
        })
    })

    it('blocks creator/proposer from reviewing a proposed batch (SoD) and allows a distinct admin', async () => {
        const proposedBatch = {
            id: 'batch-prop-1',
            nomorBA: 'BA/01/2026',
            jenisPenyusutan: 'pemindahan',
            status: 'proposed',
            totalBerkas: 1,
            createdBy: 'user-admin-1',
            proposedBy: 'user-admin-1',
            items: [{ id: 'item-1', arsip: { uraianBerkas: 'Berkas A', kodeKlasifikasi: 'OT.01', nomorBerkas: '01' } }],
        }
        mockPenyusutanService.findAll.mockResolvedValue({
            data: [proposedBatch],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        })
        mockPenyusutanService.findById.mockResolvedValue(proposedBatch)

        const { unmount } = renderPage()

        fireEvent.click(await screen.findByText('BA/01/2026'))

        await screen.findByText(/Pemisahan tugas: peninjau harus berbeda dari pembuat dan pengusul batch\./i)
        expect(screen.queryByRole('button', { name: /^Tinjau$/i })).not.toBeInTheDocument()

        unmount()

        // Distinct admin can review
        mockAuth.user = {
            id: 'user-admin-2',
            role: 'admin',
            unitKerjaId: 'unit-1',
            name: 'Admin Kedua',
        }
        mockPenyusutanService.updateStatus.mockResolvedValue({ ...proposedBatch, status: 'reviewed' })

        renderPage()
        fireEvent.click(await screen.findByText('BA/01/2026'))

        const tinjauBtn = await screen.findByRole('button', { name: /Tinjau/i })
        fireEvent.click(tinjauBtn)

        await waitFor(() => {
            expect(mockPenyusutanService.updateStatus).toHaveBeenCalledWith('batch-prop-1', 'unit-1')
        })
    })

    it('restricts approval of reviewed batch to a distinct super_admin only', async () => {
        const reviewedBatch = {
            id: 'batch-rev-1',
            nomorBA: 'BA/02/2026',
            jenisPenyusutan: 'pemindahan',
            status: 'reviewed',
            totalBerkas: 1,
            createdBy: 'user-creator',
            proposedBy: 'user-creator',
            reviewedBy: 'user-sa-reviewer',
            items: [],
        }
        mockPenyusutanService.findAll.mockResolvedValue({
            data: [reviewedBatch],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        })
        mockPenyusutanService.findById.mockResolvedValue(reviewedBatch)

        // 1. Regular admin blocked
        const { unmount: unmountAdmin } = renderPage()
        fireEvent.click(await screen.findByText('BA/02/2026'))
        await screen.findByText(/Persetujuan batch penyusutan hanya dapat dilakukan oleh Super Admin\./i)
        expect(screen.queryByRole('button', { name: /Setujui/i })).not.toBeInTheDocument()
        unmountAdmin()

        // 2. Super admin who reviewed is blocked by SoD
        mockAuth.user = { id: 'user-sa-reviewer', role: 'super_admin', unitKerjaId: 'unit-1' }
        const { unmount: unmountSelfSa } = renderPage()
        fireEvent.click(await screen.findByText('BA/02/2026'))
        await screen.findByText(/Pemisahan tugas: penyetuju harus berbeda dari pembuat, pengusul, dan peninjau batch\./i)
        expect(screen.queryByRole('button', { name: /Setujui/i })).not.toBeInTheDocument()
        unmountSelfSa()

        // 3. Independent super_admin can approve
        mockAuth.user = { id: 'user-sa-approver', role: 'super_admin', unitKerjaId: 'unit-1' }
        mockPenyusutanService.updateStatus.mockResolvedValue({ ...reviewedBatch, status: 'approved' })
        renderPage()
        fireEvent.click(await screen.findByText('BA/02/2026'))
        const setujuiBtn = await screen.findByRole('button', { name: /Setujui/i })
        fireEvent.click(setujuiBtn)

        await waitFor(() => {
            expect(mockPenyusutanService.updateStatus).toHaveBeenCalledWith('batch-rev-1', 'unit-1')
        })
    })

    it('hides PenyusutanExecutionForm and shows SoD reason when super_admin approved the pemusnahan batch', async () => {
        mockAuth.user = { id: 'user-sa-approver', role: 'super_admin', unitKerjaId: 'unit-1' }
        const approvedPemusnahan = {
            id: 'batch-musnah-1',
            nomorBA: 'BA/MUSNAH/01',
            jenisPenyusutan: 'pemusnahan',
            status: 'approved',
            totalBerkas: 1,
            createdBy: 'u1',
            proposedBy: 'u1',
            reviewedBy: 'u2',
            approvedBy: 'user-sa-approver',
            items: [],
        }
        mockPenyusutanService.findAll.mockResolvedValue({
            data: [approvedPemusnahan],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        })
        mockPenyusutanService.findById.mockResolvedValue(approvedPemusnahan)

        renderPage()
        fireEvent.click(await screen.findByText('BA/MUSNAH/01'))

        await screen.findByText(/Pemisahan tugas: pelaksana harus berbeda dari pembuat, pengusul, peninjau, dan penyetuju batch\./i)
        expect(screen.queryByTestId('execution-form')).not.toBeInTheDocument()
    })

    it('switches to legacy penyerahan tab in read-only mode without create buttons', async () => {
        renderPage()

        const penyerahanTab = await screen.findByRole('tab', { name: /Penyerahan \(Riwayat\)/i })
        fireEvent.mouseDown(penyerahanTab)
        fireEvent.click(penyerahanTab)

        await screen.findByText('Penyerahan lama hanya untuk riwayat')
        expect(screen.queryByRole('button', { name: /Buat usulan baru/i })).not.toBeInTheDocument()
        expect(screen.getByRole('link', { name: /Buka Tata Kelola Retensi/i })).toHaveAttribute('href', '/retention-governance')
    })
})

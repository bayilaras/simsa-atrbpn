import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import RetentionManagement from './RetentionManagement'

const {
    mockAuth,
    mockToast,
    mockRetentionService,
    mockUnitScope,
} = vi.hoisted(() => ({
    mockAuth: {
        user: {
            id: 'user-admin-1',
            role: 'admin',
            unitKerjaId: 'unit-1',
            name: 'Admin Retensi',
        },
    },
    mockToast: vi.fn(),
    mockRetentionService: {
        getSummary: vi.fn(),
        getCandidates: vi.fn(),
        getHolds: vi.fn(),
        placeLegalHold: vi.fn(),
        releaseLegalHold: vi.fn(),
        generateDisposalReport: vi.fn(),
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

vi.mock('@/context/app-config-context', () => ({
    useAppConfig: () => ({ capabilities: { advancedArchiveWorkflows: true } }),
}))

vi.mock('@/hooks/use-toast', () => ({
    useToast: () => ({ toast: mockToast }),
}))

vi.mock('@/hooks/use-required-unit-kerja-scope', () => ({
    useRequiredUnitKerjaScope: () => mockUnitScope,
}))

vi.mock('@/components/RequiredUnitKerjaScope', () => ({
    RequiredUnitKerjaScope: () => <div data-testid="unit-scope">Unit Scope</div>,
}))

vi.mock('@/services/retention.service', () => ({
    default: mockRetentionService,
}))

describe('RetentionManagement — legal hold placement/release and disposal report preview', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockRetentionService.getSummary.mockResolvedValue({
            data: {
                alertLevel: 'high',
                message: '2 arsip sudah melewati batas retensi',
                summary: {
                    willBeInactive: 1,
                    alreadyInactive: 3,
                    willExpire: 2,
                    expired: 2,
                    missingTrigger: 1,
                    held: 1,
                },
                expiredByHasilAkhir: {
                    musnah: 2,
                    permanen: 0,
                    dinilaiKembali: 0,
                },
            },
        })
        mockRetentionService.getHolds.mockResolvedValue({
            data: [
                {
                    id: 'arsip-held-1',
                    nomorBerkas: 'HOLD-001',
                    uraianBerkas: 'Berkas Sengketa Tanah 2021',
                    legalHoldReason: 'Pemeriksaan inspektorat jenderal berlangsung',
                    legalHoldPlacedAt: '2026-03-10T00:00:00.000Z',
                },
            ],
        })
        mockRetentionService.getCandidates.mockResolvedValue({
            data: [
                {
                    id: 'arsip-cand-1',
                    nomorBerkas: 'CAND-001',
                    kodeKlasifikasi: 'HM.01',
                    uraianBerkas: 'Berkas Kadaluarsa Siap Usul',
                    retentionTriggerLabel: 'Berkas selesai diproses',
                    retentionTriggerDate: '2020-01-15',
                    tanggalKadaluarsa: '2025-01-15',
                    hasilAkhir: 'Musnah',
                },
            ],
            summary: {},
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        })
    })

    afterEach(() => {
        vi.restoreAllMocks()
    })

    it('enforces minimum 10-character reason and submits placeLegalHold from candidate row', async () => {
        mockRetentionService.placeLegalHold.mockResolvedValue({ success: true })

        render(<MemoryRouter><RetentionManagement /></MemoryRouter>)

        await screen.findByText('CAND-001')
        expect(screen.getByText(/1 arsip belum memiliki tanggal mulai hitung retensi dan 1 arsip sedang legal hold/i)).toBeInTheDocument()

        const holdBtn = screen.getByTitle('Terapkan legal hold')
        fireEvent.click(holdBtn)

        await screen.findByText('Terapkan Legal Hold')
        const reasonInput = screen.getByLabelText(/Alasan legal hold/i)
        const confirmBtn = screen.getByRole('button', { name: /Terapkan Hold/i })

        // < 10 chars stays disabled
        fireEvent.change(reasonInput, { target: { value: 'singkat' } })
        expect(confirmBtn).toBeDisabled()

        // >= 10 chars enables and submits
        fireEvent.change(reasonInput, { target: { value: '  Sedang dalam pemeriksaan audit BPK RI  ' } })
        expect(confirmBtn).not.toBeDisabled()
        fireEvent.click(confirmBtn)

        await waitFor(() => {
            expect(mockRetentionService.placeLegalHold).toHaveBeenCalledWith(
                'arsip-cand-1',
                'unit-1',
                'Sedang dalam pemeriksaan audit BPK RI'
            )
        })
        expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Legal hold diterapkan' }))
    })

    it('releases an active legal hold from ActiveLegalHoldsCard with audit reason', async () => {
        mockRetentionService.releaseLegalHold.mockResolvedValue({ success: true })

        render(<MemoryRouter><RetentionManagement /></MemoryRouter>)

        await screen.findByText('HOLD-001')
        fireEvent.click(screen.getByRole('button', { name: /Lepas Hold/i }))

        await screen.findByText('Lepas Legal Hold')
        const reasonInput = screen.getByLabelText(/Alasan pelepasan/i)
        fireEvent.change(reasonInput, { target: { value: 'Pemeriksaan selesai berdasarkan BA nomor 12/2026' } })

        const dialogButtons = screen.getAllByRole('button', { name: /Lepas Hold/i })
        const confirmBtn = dialogButtons[dialogButtons.length - 1]
        expect(confirmBtn).not.toBeDisabled()
        fireEvent.click(confirmBtn)

        await waitFor(() => {
            expect(mockRetentionService.releaseLegalHold).toHaveBeenCalledWith(
                'arsip-held-1',
                'unit-1',
                'Pemeriksaan selesai berdasarkan BA nomor 12/2026'
            )
        })
        expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Legal hold dilepas' }))
    })

    it('shows warning toast when disposal report has no eligible archives and opens preview when populated', async () => {
        mockRetentionService.generateDisposalReport.mockResolvedValueOnce({
            data: { daftarArsip: [] },
        })

        render(<MemoryRouter><RetentionManagement /></MemoryRouter>)
        await screen.findByText('CAND-001')

        const generateBtn = screen.getByRole('button', { name: /Generate Berita Acara/i })
        fireEvent.click(generateBtn)

        await waitFor(() => {
            expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({
                title: 'Belum ada arsip yang memenuhi syarat',
            }))
        })
        expect(screen.queryByText('Berita Acara Pemusnahan Arsip')).not.toBeInTheDocument()

        mockRetentionService.generateDisposalReport.mockResolvedValueOnce({
            data: {
                tanggal: '05 Desember 2026',
                unitKerja: 'Sekretariat',
                totalBerkas: 1,
                daftarArsip: [
                    {
                        no: 1,
                        nomorBerkas: 'CAND-001',
                        kodeKlasifikasi: 'HM.01',
                        uraian: 'Berkas Kadaluarsa Siap Usul',
                        retentionTriggerLabel: 'Selesai',
                        retentionTriggerDate: '2020-01-15',
                        jraVersion: '2025.1',
                        jraReference: 'Permen ATR',
                        hasilAkhir: 'Musnah',
                    },
                ],
            },
        })

        fireEvent.click(generateBtn)

        await screen.findByText('Berita Acara Pemusnahan Arsip')
        expect(screen.getByText(/Total Berkas: 1 berkas/i)).toBeInTheDocument()
    })
})

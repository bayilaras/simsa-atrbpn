import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import RetentionManagement from './RetentionManagement'

// Saringan daftar kandidat penyusutan terbaca dari alamat halaman.
const mocks = vi.hoisted(() => ({ retention: { getSummary: vi.fn(), getCandidates: vi.fn(), getHolds: vi.fn() } }))
vi.mock('@/services/retention.service', () => ({ default: mocks.retention }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'arsiparis', role: 'admin_unit', unitKerjaId: 'unit-a' } }) }))
vi.mock('@/context/app-config-context', () => ({ useAppConfig: () => ({ capabilities: { advancedArchiveWorkflows: true } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-required-unit-kerja-scope', () => ({ useRequiredUnitKerjaScope: () => ({ unitKerjaId: 'unit-a', loading: false }) }))
vi.mock('@/components/RequiredUnitKerjaScope', () => ({ RequiredUnitKerjaScope: () => null }))

const KANDIDAT = [{
    id: 'arsip-1', nomorBerkas: 'CAND-001', kodeKlasifikasi: 'HM.01', uraianBerkas: 'Berkas uji',
    retentionTriggerLabel: 'Berkas selesai diproses', retentionTriggerDate: '2020-01-15', tanggalKadaluarsa: '2025-01-15', hasilAkhir: 'Musnah',
}]

function Alamat() {
    const { search } = useLocation()
    return <output aria-label="Alamat halaman">{search}</output>
}

function tampil(entri) {
    render(
        <MemoryRouter initialEntries={[entri]}>
            <Routes>
                <Route path="/retention" element={<>
                    <RetentionManagement />
                    <Link to="/retention?status=inaktif">Tautan arsip inaktif</Link>
                    <Alamat />
                </>} />
            </Routes>
        </MemoryRouter>,
    )
}

const saringanTerakhir = () => mocks.retention.getCandidates.mock.lastCall[1]

beforeEach(() => {
    vi.clearAllMocks()
    mocks.retention.getSummary.mockResolvedValue({ data: { alertLevel: 'none' } })
    mocks.retention.getHolds.mockResolvedValue({ data: [] })
    mocks.retention.getCandidates.mockImplementation(async (_unit, saringan) => ({
        data: KANDIDAT, summary: {}, pagination: { page: saringan.page, limit: 20, total: 60, totalPages: 3 },
    }))
})
afterEach(cleanup)

describe('saringan Manajemen Retensi di alamat halaman', () => {
    it('membuka daftar kandidat dengan status dan hasil akhir dari alamat', async () => {
        tampil('/retention?status=kadaluarsa&hasil=musnah')
        await screen.findByText('CAND-001')

        expect(mocks.retention.getCandidates).toHaveBeenLastCalledWith('unit-a', { page: 1, limit: 20, status: 'kadaluarsa', hasilAkhir: 'Musnah' })
        expect(screen.getByRole('combobox', { name: 'Saring status retensi' })).toHaveTextContent('Kadaluarsa')
    })

    it('alamat tanpa saringan dan nilai tak dikenal memuat semua kandidat', async () => {
        tampil('/retention?status=dihapus&hasil=lain')
        await screen.findByText('CAND-001')

        expect(mocks.retention.getCandidates).toHaveBeenLastCalledWith('unit-a', { page: 1, limit: 20 })
    })

    it('tautan bersaringan saat halaman sudah terbuka mengganti saringan dan kembali ke halaman 1', async () => {
        tampil('/retention')
        await screen.findByText('CAND-001')
        fireEvent.click(screen.getByRole('button', { name: 'Selanjutnya' }))
        await waitFor(() => expect(saringanTerakhir()).toEqual({ page: 2, limit: 20 }))

        fireEvent.click(screen.getByRole('link', { name: 'Tautan arsip inaktif' }))

        await waitFor(() => expect(saringanTerakhir()).toEqual({ page: 1, limit: 20, status: 'inaktif' }))
        expect(screen.getByLabelText('Alamat halaman')).toHaveTextContent('?status=inaktif')
    })
})

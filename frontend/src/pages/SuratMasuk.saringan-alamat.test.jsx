import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import SuratMasuk from './SuratMasuk'
import { kunciKeadaanDaftar, tulisKeadaanDaftar } from '@/lib/keadaan-daftar'

// Saringan daftar Surat Masuk terbaca dari alamat halaman, dan alamat
// mengikuti saringan yang sedang dipakai.
const mocks = vi.hoisted(() => ({
    masuk: { getAll: vi.fn(), getStats: vi.fn(), delete: vi.fn() },
    user: { id: 'admin-a', role: 'admin_unit', unitKerjaId: 'unit-a' },
    toast: vi.fn(),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: mocks.user, canWrite: () => true }) }))
vi.mock('@/context/app-config-context', () => ({ useAppConfig: () => ({
    mode: 'full', capabilities: { metadata: true, files: false, fileUploads: false, externalIntegrations: false },
}) }))
vi.mock('@/services/surat-masuk.service', () => ({ default: mocks.masuk }))
vi.mock('@/services/settings.service', () => ({ default: { getAllUnitKerja: async () => [] } }))
vi.mock('@/components/ArchiveDialog', () => ({ ArchiveDialog: () => null }))
vi.mock('@/components/DistributeDialog', () => ({ DistributeDialog: () => null }))
vi.mock('@/components/ExportButton', () => ({ ExportButton: () => null }))
vi.mock('@/components/ImportFromGDrive', () => ({ default: () => null }))
vi.mock('@/components/ImportFileDialog', () => ({ default: () => null }))

const SURAT = [{ id: 'sm-1', nomorSurat: 'SM-1/2026', perihal: 'Undangan rapat', tanggalSurat: '2026-09-12', status: 'belum_dibalas', isArchived: false }]

function Alamat() {
    const { search } = useLocation()
    return <output aria-label="Alamat halaman">{search}</output>
}

function tampil(entri) {
    render(
        <MemoryRouter initialEntries={[entri]}>
            <Routes>
                <Route path="/dashboard" element={<Link to="/surat/masuk?status=belum_diproses">Buka yang belum diproses</Link>} />
                <Route path="/surat/masuk" element={<><SuratMasuk /><Alamat /></>} />
            </Routes>
        </MemoryRouter>,
    )
}

const parameterTerakhir = () => mocks.masuk.getAll.mock.lastCall[0]
const simpanKeadaan = (keadaan) => tulisKeadaanDaftar(kunciKeadaanDaftar({ userId: 'admin-a', daftar: 'surat-masuk' }), keadaan)

beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    mocks.masuk.getAll.mockImplementation(async params => ({
        success: true, data: SURAT, pagination: { page: params.page, limit: 10, total: 45, totalPages: 5 },
    }))
    mocks.masuk.getStats.mockResolvedValue({ total: 45, belumDibalas: 45, sudahDibalas: 0, diarsipkan: 0 })
})
afterEach(cleanup)

describe('saringan Surat Masuk di alamat halaman', () => {
    it('membuka daftar dengan saringan dari alamat', async () => {
        tampil('/surat/masuk?status=belum_diproses&sifat=segera&tahun=2025&urutan=belum_diproses_terlama')
        await screen.findByText('SM-1/2026')

        expect(parameterTerakhir()).toMatchObject({ page: 1, status: 'belum_diproses', sifatSurat: 'segera', tahun: '2025', urutan: 'belum_diproses_terlama' })
        expect(screen.getByLabelText('Alamat halaman')).toHaveTextContent('?status=belum_diproses&sifat=segera&tahun=2025&urutan=belum_diproses_terlama')
    })

    it('tautan dari halaman lain mengalahkan keadaan tersimpan yang berbeda', async () => {
        simpanKeadaan({ page: 3, cari: 'lama', tahun: '2025', status: 'sudah_dibalas' })
        tampil('/dashboard')
        fireEvent.click(screen.getByRole('link', { name: 'Buka yang belum diproses' }))
        await screen.findByText('SM-1/2026')

        expect(parameterTerakhir()).toMatchObject({ page: 1, status: 'belum_diproses', search: undefined, tahun: undefined })
        expect(screen.getByLabelText('Alamat halaman')).toHaveTextContent('?status=belum_diproses')
    })

    it('nilai tak dikenal di alamat diabaikan dan dibuang dari alamat', async () => {
        tampil('/surat/masuk?status=dihapus&sifat=segera&tahun=26')
        await screen.findByText('SM-1/2026')

        const params = parameterTerakhir()
        expect(params.status).toBeUndefined()
        expect(params.tahun).toBeUndefined()
        expect(params.sifatSurat).toBe('segera')
        await waitFor(() => expect(screen.getByLabelText('Alamat halaman')).toHaveTextContent('?sifat=segera'))
        expect(screen.getByLabelText('Alamat halaman').textContent).toBe('?sifat=segera')
    })

    it('muat ulang dengan saringan yang sama memulihkan halaman dan pencarian tersimpan', async () => {
        simpanKeadaan({ page: 4, cari: 'tanah', status: 'belum_diproses' })
        tampil('/surat/masuk?status=belum_diproses')
        await screen.findByText('SM-1/2026')

        expect(parameterTerakhir()).toMatchObject({ page: 4, search: 'tanah', status: 'belum_diproses' })
    })

    it('alamat tanpa saringan diisi dari keadaan tersimpan yang dipulihkan', async () => {
        simpanKeadaan({ page: 2, tahun: '2025', sifatSurat: 'terbatas' })
        tampil('/surat/masuk')
        await screen.findByText('SM-1/2026')

        expect(parameterTerakhir()).toMatchObject({ page: 2, tahun: '2025', sifatSurat: 'terbatas' })
        await waitFor(() => expect(screen.getByLabelText('Alamat halaman').textContent).toBe('?sifat=terbatas&tahun=2025'))
    })

    it('menghapus semua saringan juga mengosongkan alamat', async () => {
        tampil('/surat/masuk?status=belum_diproses&sifat=segera')
        await screen.findByText('SM-1/2026')

        fireEvent.click(screen.getByRole('button', { name: 'Hapus semua filter' }))

        await waitFor(() => expect(screen.getByLabelText('Alamat halaman')).toBeEmptyDOMElement())
        await waitFor(() => expect(parameterTerakhir().status).toBeUndefined())
        expect(parameterTerakhir().sifatSurat).toBeUndefined()
    })
})

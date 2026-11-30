import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import SuratKeluar from './SuratKeluar'
import { lupakanDaftarTerakhir } from '@/lib/daftar-terakhir'

// P6: baris ber-memo; P3: kembali ke daftar menampilkan baris terakhir.
const mocks = vi.hoisted(() => ({
    keluar: { getAll: vi.fn(), getStats: vi.fn(), delete: vi.fn(), archive: vi.fn() },
    approval: { getPending: vi.fn() },
    renderMenuBaris: 0,
    toast: vi.fn(),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({
    user: { id: 'admin-a', role: 'admin_unit', unitKerjaId: 'unit-a' },
    canWrite: () => true,
}) }))
vi.mock('@/context/app-config-context', () => ({ useAppConfig: () => ({
    mode: 'full', capabilities: { metadata: true, files: false, fileUploads: false, externalIntegrations: false },
}) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }))
vi.mock('@/services/surat-keluar.service', () => ({ default: mocks.keluar }))
vi.mock('@/services/approval.service', () => ({ default: mocks.approval }))
vi.mock('@/services/settings.service', () => ({ default: { getAllUnitKerja: async () => [] } }))
vi.mock('@/components/ArchiveDialog', () => ({ ArchiveDialog: () => null }))
vi.mock('@/components/ExportButton', () => ({ ExportButton: () => null }))
vi.mock('@/components/ImportFromGDrive', () => ({ default: () => null }))
vi.mock('@/components/ImportFileDialog', () => ({ default: () => null }))
vi.mock('@/components/ui/dropdown-menu', async (importOriginal) => {
    const asli = await importOriginal()
    return {
        ...asli,
        // Menu tindakan baris berlabel "Buka menu tindakan surat keluar".
        DropdownMenuTrigger: (props) => {
            if (props.children?.props?.['aria-label'] === 'Buka menu tindakan surat keluar') mocks.renderMenuBaris += 1
            return <asli.DropdownMenuTrigger {...props} />
        },
    }
})

const seratus = Array.from({ length: 100 }, (_, i) => ({
    id: `sk-${i + 1}`, nomorSurat: `SK-${i + 1}/2026`, perihal: `Perihal ${i + 1}`, tanggalSurat: '2026-09-12',
    approvalStatus: 'draft', createdBy: 'admin-a', isArchived: false,
}))

beforeEach(() => {
    vi.clearAllMocks()
    mocks.renderMenuBaris = 0
    lupakanDaftarTerakhir()
    window.sessionStorage.clear()
    mocks.keluar.getAll.mockResolvedValue({ success: true, data: seratus, pagination: { page: 1, limit: 100, total: 100, totalPages: 1 } })
    mocks.keluar.getStats.mockResolvedValue({ total: 100, diarsipkan: 0 })
    mocks.approval.getPending.mockResolvedValue([])
})
afterEach(cleanup)

describe('tabel surat keluar 100 baris', () => {
    it('mencentang satu baris dan mengetik di pencarian tidak merender ulang baris lain', async () => {
        render(<MemoryRouter initialEntries={['/surat/keluar']}><SuratKeluar /></MemoryRouter>)
        await screen.findByText('SK-100/2026')
        const awal = mocks.renderMenuBaris

        fireEvent.click(screen.getByRole('checkbox', { name: 'Pilih surat SK-1/2026' }))
        expect(screen.getByRole('checkbox', { name: 'Pilih surat SK-1/2026' })).toBeChecked()
        expect(mocks.renderMenuBaris - awal).toBeLessThanOrEqual(2)

        const setelahCentang = mocks.renderMenuBaris
        fireEvent.change(screen.getByPlaceholderText(/Cari/), { target: { value: 'S' } })
        expect(mocks.renderMenuBaris - setelahCentang).toBe(0)
    })
})

describe('kembali ke daftar surat keluar', () => {
    it('baris terakhir tetap tampil sambil dimuat ulang; kerangka hanya saat pemuatan pertama', async () => {
        const pertama = render(<MemoryRouter initialEntries={['/surat/keluar']}><SuratKeluar /></MemoryRouter>)
        await screen.findByText('SK-1/2026')
        pertama.unmount()

        // Kembali (navigasi POP): server belum menjawab.
        const jawaban = []
        mocks.keluar.getAll.mockImplementation(() => new Promise((resolve) => { jawaban.push(resolve) }))
        render(<MemoryRouter initialEntries={['/surat/keluar']}><SuratKeluar /></MemoryRouter>)
        expect(screen.getByText('SK-1/2026')).toBeInTheDocument()
        expect(screen.getByText('Memperbarui daftar…')).toBeInTheDocument()
        expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true')

        const halamanBaru = { success: true, data: [seratus[1]], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 } }
        await act(async () => { for (const jawab of jawaban) jawab(halamanBaru) })
        expect(screen.queryByText('SK-1/2026')).toBeNull()
        expect(within(screen.getByRole('table')).getByText('SK-2/2026')).toBeInTheDocument()
        expect(screen.queryByText('Memperbarui daftar…')).toBeNull()
    })
})

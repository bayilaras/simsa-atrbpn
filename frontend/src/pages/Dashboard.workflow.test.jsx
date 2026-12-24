import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import Dashboard from './Dashboard'
import dashboardService from '@/services/dashboard.service'
import settingsService from '@/services/settings.service'

const mocks = vi.hoisted(() => ({ user: {}, navigate: vi.fn(), widgets: {}, motionChanged: null }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: mocks.user,
    canWrite: () => ['super_admin', 'admin_unit', 'admin_dirjen', 'admin_sesditjen'].includes(mocks.user.role) }) }))
vi.mock('@/services/settings.service', () => ({ default: { getAllUnitKerja: vi.fn(async () => [{ id: 'unit-a', name: 'Unit A' }]) } }))
vi.mock('@/context/app-config-context', () => ({ useAppConfig: () => ({ capabilities: { files: false, fileUploads: false } }) }))
vi.mock('react-router-dom', async importOriginal => ({ ...await importOriginal(), useNavigate: () => mocks.navigate }))
// Meja Kerja punya ujinya sendiri (components/dashboard/MejaKerja.test.jsx).
vi.mock('@/components/dashboard/MejaKerja', () => ({ MejaKerja: () => null }))
const persetujuan = vi.hoisted(() => ({ total: 0, opsi: [] }))
vi.mock('@/hooks/use-persetujuan-menunggu-count', () => ({
    usePersetujuanMenungguCount: (opsi) => { persetujuan.opsi.push(opsi); return { total: persetujuan.total } },
}))
const keputusan = vi.hoisted(() => ({ permohonanAkses: 0, akunBaru: 0, opsi: [] }))
vi.mock('@/hooks/use-menunggu-keputusan-count', () => ({
    useMenungguKeputusanCount: (opsi) => {
        keputusan.opsi.push(opsi)
        const aktif = opsi?.enabled !== false
        const permohonanAkses = aktif ? keputusan.permohonanAkses : 0
        const akunBaru = aktif ? keputusan.akunBaru : 0
        return { permohonanAkses, akunBaru, total: permohonanAkses + akunBaru }
    },
}))
vi.mock('react-chartjs-2', () => {
    const Chart = ({ options }) => <div data-testid="chart" data-animation={String(options.animation)} />
    return { Line: Chart, Bar: Chart, Doughnut: Chart }
})
vi.mock('@/services/dashboard.service', () => ({ default: {
    getStats: vi.fn(async () => ({ totalMasuk: 0, totalKeluar: 0, totalArsip: 0, monthlyTrend: [] })),
    getExpiringArchives: vi.fn(async () => []), getUnitKerjaComparison: vi.fn(async () => []),
    getRecentActivity: vi.fn(async () => []), getWidgetData: vi.fn(async () => mocks.widgets),
} }))

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    dashboardService.getStats.mockReset().mockResolvedValue({ totalMasuk: 0, totalKeluar: 0, totalArsip: 0, monthlyTrend: [] })
    dashboardService.getWidgetData.mockReset().mockImplementation(async () => mocks.widgets)
    mocks.user = { id: 'reader', name: 'Siti', role: 'staff', unitKerjaId: 'unit-a' }
    mocks.navigate.mockReset()
    persetujuan.total = 0
    persetujuan.opsi.length = 0
    keputusan.permohonanAkses = 0
    keputusan.akunBaru = 0
    keputusan.opsi.length = 0
    mocks.widgets = { archiveLifecycle: {}, storageCapacity: [], lendingOverview: {}, penyusutanOverview: [], mediaBreakdown: [],
        vitalTerjagaAlerts: { vitalTotal: 0, vitalUnprotected: 0, terjagaTotal: 1, terjagaUnreported: 0,
            terjagaReportingStages: { belum_dilaporkan: 0, dicatat: 1, dikirim: 0, diterima: 0, bukti_diverifikasi: 0, perlu_ditinjau: 0 } } }
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true,
        addEventListener: (_event, callback) => { mocks.motionChanged = callback }, removeEventListener: vi.fn() })))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers() })
// Focus refreshes are skipped within a minute of the last load; the Date-only
// fake clock lets a test move past that.
function passFocusRefreshInterval() {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 61_000)
}
async function show() { render(<MemoryRouter><Dashboard /></MemoryRouter>); await screen.findByRole('heading', { name: 'Halo, Siti' }) }

describe('dashboard daily workflow', () => {
    it('memberi tahu Super Admin permohonan akses dan akun baru yang menunggu, dengan tautan ke daftarnya', async () => {
        mocks.user = { id: 'sa', name: 'Admin', role: 'super_admin', unitKerjaId: null }
        keputusan.permohonanAkses = 3
        keputusan.akunBaru = 1
        render(<MemoryRouter><Dashboard /></MemoryRouter>)
        const priority = await screen.findByRole('region', { name: 'Perlu ditindaklanjuti' })
        expect(priority).toHaveTextContent('3 permohonan akses menunggu keputusan Anda')
        expect(priority).toHaveTextContent('1 akun baru menunggu persetujuan Anda')
        expect(within(priority).getByRole('link', { name: 'Tinjau permohonan akses' })).toHaveAttribute('href', '/record-access-grants?tab=pending')
        expect(within(priority).getByRole('link', { name: 'Tinjau akun yang menunggu' })).toHaveAttribute('href', '/users?persetujuan=menunggu')
        expect(keputusan.opsi.at(-1)).toEqual({ enabled: true })
    })

    it('tidak menampilkan baris itu bila tidak ada yang menunggu, dan tidak menghitungnya untuk peran lain', async () => {
        mocks.user = { id: 'sa', name: 'Admin', role: 'super_admin', unitKerjaId: null }
        const { unmount } = render(<MemoryRouter><Dashboard /></MemoryRouter>)
        const priority = await screen.findByRole('region', { name: 'Perlu ditindaklanjuti' })
        expect(priority).not.toHaveTextContent('permohonan akses')
        expect(priority).not.toHaveTextContent('akun baru')
        unmount()

        mocks.user = { id: 'admin', name: 'Admin Unit', role: 'admin_unit', unitKerjaId: 'unit-a' }
        keputusan.permohonanAkses = 4
        keputusan.akunBaru = 2
        render(<MemoryRouter><Dashboard /></MemoryRouter>)
        await screen.findByRole('region', { name: 'Perlu ditindaklanjuti' })
        expect(keputusan.opsi.at(-1)).toEqual({ enabled: false })
        expect(screen.queryByText(/permohonan akses menunggu/)).toBeNull()
        expect(screen.queryByText(/akun baru menunggu/)).toBeNull()
    })

    it('menampilkan kartu Arsip Lainnya sehingga Total Arsip dapat dijumlahkan dari tiga jenis', async () => {
        mocks.user.role = 'admin_unit'
        dashboardService.getStats.mockResolvedValue({ totalMasuk: 0, totalKeluar: 0, totalArsip: 6, arsipMasuk: 1, arsipKeluar: 2, arsipLainnya: 3, monthlyTrend: [] })
        await show()
        const kartu = (await screen.findByText('Arsip Lainnya')).closest('div')
        expect(kartu).toHaveTextContent('3')
    })

    it('shows the assigned unit by name, never by its code', async () => {
        mocks.user.role = 'admin_unit'
        await show()
        expect(await screen.findByText('Unit A')).toBeInTheDocument()
        expect(screen.queryByText(/unit-a/i)).toBeNull()
    })
    it('tells an approver how many outgoing letters wait for a decision and links to the filtered list', async () => {
        mocks.user.role = 'admin_unit'
        persetujuan.total = 12
        await show()
        const priority = screen.getByRole('region', { name: 'Perlu ditindaklanjuti' })
        expect(priority).toHaveTextContent('12 surat keluar menunggu keputusan Anda')
        expect(within(priority).getByRole('link', { name: 'Tinjau surat yang menunggu' })).toHaveAttribute('href', '/surat/keluar?persetujuan=menunggu_saya')
        expect(persetujuan.opsi.at(-1)).toEqual({ enabled: true })
    })
    it('omits the approval line when nothing waits and never asks for it on behalf of a read-only role', async () => {
        mocks.user.role = 'admin_unit'
        await show()
        expect(screen.getByRole('region', { name: 'Perlu ditindaklanjuti' })).not.toHaveTextContent('menunggu keputusan Anda')
        cleanup()
        mocks.user.role = 'staff'
        persetujuan.total = 5
        await show()
        expect(persetujuan.opsi.at(-1)).toEqual({ enabled: false })
        expect(screen.queryByText(/menunggu keputusan Anda/)).toBeNull()
    })
    it('puts the overdue action before charts and preserves the assigned unit in its destination', async () => {
        mocks.user.role = 'admin_unit'
        mocks.widgets.lendingOverview = { borrowed: 7, overdue: 4 }
        await show()
        const priority = screen.getByRole('region', { name: 'Perlu ditindaklanjuti' })
        expect(priority).toHaveTextContent('4 peminjaman terlambat')
        expect(priority.compareDocumentPosition(screen.getByText('Analisis Tren Surat')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(within(priority).getByRole('link', { name: 'Tinjau peminjaman terlambat' })).toHaveAttribute('href', '/archive-lending?status=overdue&unitKerjaId=unit-a')
    })
    it('labels all-unit totals and asks a super administrator to select a unit at the destination', async () => {
        mocks.user.role = 'super_admin'
        mocks.widgets.lendingOverview = { borrowed: 7, overdue: 4 }
        await show()
        const priority = screen.getByRole('region', { name: 'Perlu ditindaklanjuti' })
        expect(priority).toHaveTextContent('Semua unit kerja')
        expect(within(priority).getByRole('link', { name: 'Pilih unit dan tinjau keterlambatan' })).toHaveAttribute('href', '/archive-lending?status=overdue')
    })
    it('loads all-unit totals for a super administrator without waiting for the unit list', async () => {
        mocks.user.role = 'super_admin'
        settingsService.getAllUnitKerja.mockImplementationOnce(() => new Promise(() => {}))
        await show()
        expect(dashboardService.getStats).toHaveBeenCalledWith(null)
        expect(screen.getByRole('region', { name: 'Perlu ditindaklanjuti' })).toHaveTextContent('Semua unit kerja')
    })
    it('distinguishes no overdue loans from unavailable lending data', async () => {
        mocks.user.role = 'admin_unit'
        mocks.widgets.lendingOverview = { borrowed: 1, overdue: 0 }
        await show()
        expect(screen.getByRole('region', { name: 'Perlu ditindaklanjuti' })).toHaveTextContent('Tidak ada peminjaman terlambat')
        dashboardService.getWidgetData.mockRejectedValueOnce(new Error('Peminjaman belum tersedia'))
        passFocusRefreshInterval()
        fireEvent.focus(window)
        await waitFor(() => expect(screen.getByRole('region', { name: 'Perlu ditindaklanjuti' })).toHaveTextContent('Data peminjaman belum tersedia'))
        expect(screen.getByRole('region', { name: 'Perlu ditindaklanjuti' })).not.toHaveTextContent('Tidak ada peminjaman terlambat')
    })
    it.each(['staff', 'auditor'])('gives %s a primary archive action without inaccessible management links', async role => {
        mocks.user.role = role
        await show()
        const actions = screen.getByRole('region', { name: 'Tindakan utama' })
        fireEvent.click(within(actions).getByRole('button', { name: 'Cari Arsip' }))
        expect(mocks.navigate).toHaveBeenCalledWith('/arsip/masuk')
        expect(screen.queryByRole('button', { name: /Catat Surat/ })).not.toBeInTheDocument()
        expect(screen.queryByRole('region', { name: 'Perlu ditindaklanjuti' })).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /Lihat Semua Jadwal Retensi|Kelola Penyimpanan/ })).not.toBeInTheDocument()
        const chartHeading = screen.getByText('Analisis Tren Surat')
        expect(actions.compareDocumentPosition(chartHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })
    it('labels admin creation actions explicitly and puts them before analytics', async () => {
        mocks.user.role = 'admin_dirjen'
        await show()
        const actions = screen.getByRole('region', { name: 'Tindakan utama' })
        fireEvent.click(within(actions).getByRole('button', { name: 'Catat Surat Masuk' }))
        expect(mocks.navigate).toHaveBeenCalledWith('/surat/masuk/tambah')
        expect(within(actions).getByRole('button', { name: 'Catat Surat Keluar' })).toBeInTheDocument()
        fireEvent.click(within(actions).getByRole('button', { name: 'Buat Surat Inisiatif' }))
        expect(mocks.navigate).toHaveBeenCalledWith('/surat/keluar/inisiatif')
        expect(screen.getByRole('button', { name: 'Kelola Penyimpanan' })).toBeInTheDocument()
    })
    it('does not infer a draft or completed reporting from the recorded status', async () => {
        await show()
        const reporting = screen.getByRole('region', { name: 'Pelaporan arsip terjaga' })
        expect(within(reporting).getByText('Dicatat; pelaporan perlu ditinjau').parentElement).toHaveTextContent('1')
        expect(within(reporting).queryByText('Draf laporan')).not.toBeInTheDocument()
        expect(within(reporting).getByText('Bukti diverifikasi internal').parentElement).toHaveTextContent('0')
        expect(screen.queryByText(/sudah dilaporkan ke ANRI/)).not.toBeInTheDocument()
    })
    it('disables every Chart.js animation and follows changes to reduced motion', async () => {
        await show()
        for (const chart of await screen.findAllByTestId('chart')) expect(chart).toHaveAttribute('data-animation', 'false')
        act(() => mocks.motionChanged({ matches: false }))
        for (const chart of screen.getAllByTestId('chart')) expect(chart).not.toHaveAttribute('data-animation', 'false')
    })
    it('does not allow a delayed refresh for unit A to overwrite the loaded unit B', async () => {
        dashboardService.getStats.mockResolvedValue({ totalMasuk: 101, totalKeluar: 0, totalArsip: 0, monthlyTrend: [] })
        const page = render(<MemoryRouter><Dashboard /></MemoryRouter>)
        await screen.findByRole('heading', { name: 'Halo, Siti' })
        let resolveOld
        let resolveNew
        dashboardService.getStats.mockImplementation(unit => unit === 'unit-a'
            ? new Promise(resolve => { resolveOld = resolve })
            : new Promise(resolve => { resolveNew = resolve }))
        passFocusRefreshInterval()
        fireEvent.focus(window)
        await waitFor(() => expect(resolveOld).toBeTypeOf('function'))
        mocks.user = { ...mocks.user, unitKerjaId: 'unit-b' }
        page.rerender(<MemoryRouter><Dashboard /></MemoryRouter>)
        await waitFor(() => expect(resolveNew).toBeTypeOf('function'))
        expect(screen.queryByText('101')).not.toBeInTheDocument()
        await act(async () => resolveNew({ totalMasuk: 202, totalKeluar: 0, totalArsip: 0, monthlyTrend: [] }))
        expect(await screen.findByText('202')).toBeInTheDocument()
        await act(async () => resolveOld({ totalMasuk: 303, totalKeluar: 0, totalArsip: 0, monthlyTrend: [] }))
        expect(screen.queryByText('303')).not.toBeInTheDocument()
        expect(screen.getByText('202')).toBeInTheDocument()
    })
    it('shows a widget load failure and retries without claiming missing widgets are healthy', async () => {
        dashboardService.getWidgetData.mockRejectedValueOnce(new Error('widgets offline'))
        await show()
        expect(screen.getByRole('alert')).toHaveTextContent('Ringkasan tambahan belum tersedia')
        expect(screen.queryByRole('region', { name: 'Pelaporan arsip terjaga' })).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Coba lagi memuat ringkasan' }))
        expect(await screen.findByRole('region', { name: 'Pelaporan arsip terjaga' })).toBeInTheDocument()
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
    it('labels previous data after a failed background refresh and offers retry', async () => {
        dashboardService.getStats.mockResolvedValue({ totalMasuk: 101, totalKeluar: 0, totalArsip: 0, monthlyTrend: [] })
        await show()
        dashboardService.getStats.mockRejectedValueOnce(new Error('offline'))
        passFocusRefreshInterval()
        fireEvent.focus(window)
        expect(await screen.findByRole('alert')).toHaveTextContent('Data terakhir')
        expect(screen.getByText('101')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Coba lagi memuat ringkasan' }))
        await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    })
});

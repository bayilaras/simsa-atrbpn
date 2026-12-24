import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { AppSidebar } from './app-sidebar'
import { SidebarProvider } from './ui/sidebar'

const state = vi.hoisted(() => ({ role: 'super_admin' }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: state.role } }) }))
vi.mock('@/context/app-config-context', () => ({ useAppConfig: () => ({ features: {}, capabilities: { files: true, advancedArchiveWorkflows: false } }) }))
const perlu = vi.hoisted(() => ({ total: 0, opsi: [] }))
vi.mock('@/hooks/use-perlu-dilengkapi-count', () => ({
    usePerluDilengkapiCount: (opsi) => { perlu.opsi.push(opsi); return { total: perlu.total } },
}))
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
function RouteControl() {
    const navigate = useNavigate()
    return <button onClick={() => navigate('/users')}>Pergi ke pengguna</button>
}
function show({ route = '/', expanded = true } = {}) {
    return render(<MemoryRouter initialEntries={[route]}><SidebarProvider defaultOpen={expanded}><AppSidebar /><RouteControl /></SidebarProvider></MemoryRouter>)
}
beforeEach(() => {
    window.localStorage.clear()
    // Uji di berkas ini memeriksa menu lengkap: pengguna dianggap sudah memilih "semua menu".
    // Bawaan Mode Ringkas untuk Admin Unit diuji tersendiri dengan penyimpanan kosong.
    window.localStorage.setItem('simsa_sidebar_mode_ringkas', '0')
    state.role = 'super_admin'
    perlu.total = 0
    perlu.opsi.length = 0
    persetujuan.total = 0
    persetujuan.opsi.length = 0
    keputusan.permohonanAkses = 0
    keputusan.akunBaru = 0
    keputusan.opsi.length = 0
    vi.stubGlobal('innerWidth', 1366)
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('sidebar task groups', () => {
    it('memberi lencana pada menu yang menunggu keputusan Super Admin dan menaut ke daftarnya', () => {
        keputusan.permohonanAkses = 3
        keputusan.akunBaru = 120
        show({ route: '/audit-log' })
        expect(keputusan.opsi.at(-1)).toEqual({ enabled: true })
        const akses = screen.getByRole('link', { name: 'Persetujuan Akses Arsip (3 permohonan menunggu keputusan)' })
        expect(akses).toHaveAttribute('href', '/record-access-grants?tab=pending')
        expect(within(akses).getByText('3')).toBeInTheDocument()
        const pengguna = screen.getByRole('link', { name: 'Manajemen Pengguna (120 akun menunggu persetujuan)' })
        expect(pengguna).toHaveAttribute('href', '/users?persetujuan=menunggu')
        expect(within(pengguna).getByText('99+')).toBeInTheDocument()
    })

    it('tanpa yang menunggu, menu tetap menaut ke halaman biasa; peran lain tidak menghitungnya', () => {
        const { unmount } = show({ route: '/audit-log' })
        expect(screen.getByRole('link', { name: 'Persetujuan Akses Arsip' })).toHaveAttribute('href', '/record-access-grants')
        expect(screen.getByRole('link', { name: 'Manajemen Pengguna' })).toHaveAttribute('href', '/users')
        unmount()

        state.role = 'admin_unit'
        keputusan.permohonanAkses = 5
        show({ route: '/record-access-grants' })
        expect(keputusan.opsi.at(-1)).toEqual({ enabled: false })
        expect(screen.getByRole('link', { name: 'Persetujuan Akses Arsip' })).toHaveAttribute('href', '/record-access-grants')
    })

    it('keeps daily correspondence visible and lets a focused native button expand secondary links', () => {
        show()
        fireEvent.click(screen.getByRole('button', { name: 'Surat', exact: true }))
        expect(screen.getByRole('link', { name: 'Surat Masuk', exact: true })).toBeVisible()
        const trigger = screen.getByRole('button', { name: 'Administrasi', exact: true })
        expect(trigger).toHaveAttribute('aria-expanded', 'false')
        expect(screen.queryByRole('link', { name: 'Manajemen Pengguna' })).not.toBeInTheDocument()
        act(() => trigger.focus())
        expect(trigger).toHaveFocus()
        expect(trigger.tagName).toBe('BUTTON')
        fireEvent.click(trigger, { detail: 0 })
        expect(trigger).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByRole('link', { name: 'Persetujuan Akses Arsip' })).toHaveAttribute('href', '/record-access-grants')
        fireEvent.click(trigger, { detail: 0 })
        expect(trigger).toHaveAttribute('aria-expanded', 'false')
    })
    it('opens the destination group after route navigation, including nested master routes', () => {
        show({ route: '/master/klasifikasi' })
        expect(screen.getByRole('button', { name: 'Administrasi', exact: true })).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByRole('link', { name: 'Klasifikasi Arsip' })).toHaveAttribute('aria-current', 'page')
        fireEvent.click(screen.getByRole('button', { name: 'Administrasi', exact: true }))
        fireEvent.click(screen.getByRole('button', { name: 'Pergi ke pengguna' }))
        expect(screen.getByRole('button', { name: 'Administrasi', exact: true })).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByRole('link', { name: 'Manajemen Pengguna' })).toHaveAttribute('aria-current', 'page')
    })
    it('navigasi tidak memasang ulang menu; bagian yang dibuka pengguna tertutup lagi seperti sebelumnya', () => {
        show({ route: '/' })
        const tautanDashboard = screen.getByRole('link', { name: 'Dashboard', exact: true })
        const pemicuLayanan = screen.getByRole('button', { name: 'Layanan & Fisik', exact: true })
        fireEvent.click(pemicuLayanan, { detail: 0 })
        expect(pemicuLayanan).toHaveAttribute('aria-expanded', 'true')
        fireEvent.click(screen.getByRole('button', { name: 'Pergi ke pengguna' }))
        // Elemen DOM yang sama: menu tidak dibongkar-pasang.
        expect(screen.getByRole('link', { name: 'Dashboard', exact: true })).toBe(tautanDashboard)
        expect(screen.getByRole('button', { name: 'Layanan & Fisik', exact: true })).toBe(pemicuLayanan)
        expect(pemicuLayanan).toHaveAttribute('aria-expanded', 'false')
        expect(screen.getByRole('button', { name: 'Administrasi', exact: true })).toHaveAttribute('aria-expanded', 'true')
    })
    it('keeps navigation icons available when the desktop sidebar is collapsed', () => {
        show({ expanded: false })
        expect(screen.getByRole('link', { name: 'Manajemen Pengguna' })).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Peminjaman', exact: true })).toBeInTheDocument()
    })
    it('opens the archive group for a detail route shared by incoming and outgoing archives', () => {
        show({ route: '/arsip/detail/qa-record' })
        expect(screen.getByRole('button', { name: 'Siklus Hidup Arsip', exact: true })).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByRole('button', { name: 'Arsip Aktif', exact: true })).toHaveAttribute('aria-expanded', 'true')
    })
    it('preserves role and optional module restrictions after groups are expanded', () => {
        state.role = 'admin_unit'
        show()
        for (const label of ['Administrasi', 'Layanan & Fisik', 'Siklus Hidup Arsip']) {
            fireEvent.click(screen.getByRole('button', { name: label, exact: true }))
        }
        expect(screen.queryByRole('link', { name: 'Manajemen Pengguna' })).not.toBeInTheDocument()
        expect(screen.queryByRole('link', { name: 'Audit Log' })).not.toBeInTheDocument()
        expect(screen.queryByRole('link', { name: 'Monitoring Operasional' })).not.toBeInTheDocument()
        expect(screen.queryByRole('link', { name: 'Penyusutan' })).not.toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Peminjaman', exact: true })).toBeVisible()
    })
    it('offers operational monitoring only to a super administrator', () => {
        show({ route: '/monitoring-operasional' })
        expect(screen.getByRole('link', { name: 'Monitoring Operasional' })).toHaveAttribute('href', '/monitoring-operasional')
        expect(screen.getByRole('link', { name: 'Monitoring Operasional' })).toHaveAttribute('aria-current', 'page')
    })
    it('menawarkan Lacak Surat di grup Surat untuk setiap role terprovisi', () => {
        for (const role of ['staff', 'auditor', 'admin_unit', 'super_admin']) {
            state.role = role
            const { unmount } = show({ route: '/surat/lacak' })
            const link = screen.getByRole('link', { name: 'Lacak Surat' })
            expect(link).toHaveAttribute('href', '/surat/lacak')
            expect(link).toHaveAttribute('aria-current', 'page')
            expect(screen.getByRole('link', { name: 'Surat Masuk', exact: true })).not.toHaveAttribute('aria-current')
            unmount()
        }
    })
    it('menawarkan Formulir di grup Administrasi untuk setiap role terprovisi', () => {
        for (const role of ['staff', 'auditor', 'admin_unit', 'super_admin']) {
            state.role = role
            const { unmount } = show({ route: '/formulir' })
            expect(screen.getByRole('button', { name: 'Administrasi', exact: true })).toHaveAttribute('aria-expanded', 'true')
            const link = screen.getByRole('link', { name: 'Formulir', exact: true })
            expect(link).toHaveAttribute('href', '/formulir')
            expect(link).toHaveAttribute('aria-current', 'page')
            expect(screen.getByRole('link', { name: 'Laporan', exact: true })).not.toHaveAttribute('aria-current')
            unmount()
        }
    })
    it('menampilkan badge Perlu Dilengkapi pada Lacak Surat hanya untuk admin dan menaut langsung ke daftarnya', () => {
        state.role = 'admin_unit'
        perlu.total = 12
        const pertama = show({ route: '/surat/lacak' })
        const link = screen.getByRole('link', { name: 'Lacak Surat (12 perlu dilengkapi)' })
        expect(link).toHaveAttribute('href', '/surat/lacak?tab=perlu-dilengkapi')
        expect(link).toHaveAttribute('aria-current', 'page')
        expect(within(link).getByText('12')).toHaveAttribute('aria-hidden', 'true')
        expect(perlu.opsi.at(-1)).toEqual({ enabled: true })
        pertama.unmount()

        perlu.total = 150
        const kedua = show({ route: '/surat/lacak' })
        expect(within(screen.getByRole('link', { name: 'Lacak Surat (150 perlu dilengkapi)' })).getByText('99+')).toBeInTheDocument()
        kedua.unmount()

        state.role = 'staff'
        perlu.total = 0
        show({ route: '/surat/lacak' })
        expect(perlu.opsi.at(-1)).toEqual({ enabled: false })
        expect(screen.getByRole('link', { name: 'Lacak Surat' })).toHaveAttribute('href', '/surat/lacak')
    })
    it('menampilkan jumlah surat yang menunggu keputusan pada Surat Keluar; menu tetap membuka daftar lengkap', () => {
        state.role = 'admin_unit'
        persetujuan.total = 7
        const pertama = show({ route: '/surat/keluar' })
        const link = screen.getByRole('link', { name: 'Surat Keluar (7 menunggu keputusan Anda)' })
        expect(link).toHaveAttribute('href', '/surat/keluar')
        expect(link).toHaveAttribute('aria-current', 'page')
        expect(within(link).getByText('7')).toHaveAttribute('aria-hidden', 'true')
        expect(persetujuan.opsi.at(-1)).toEqual({ enabled: true })
        pertama.unmount()

        persetujuan.total = 0
        const kedua = show({ route: '/surat/keluar' })
        expect(screen.getByRole('link', { name: 'Surat Keluar', exact: true })).toHaveAttribute('href', '/surat/keluar')
        kedua.unmount()

        state.role = 'staff'
        show({ route: '/surat/keluar' })
        expect(persetujuan.opsi.at(-1)).toEqual({ enabled: false })
        expect(screen.getByRole('link', { name: 'Surat Keluar', exact: true })).toHaveAttribute('href', '/surat/keluar')
    })

    it('menyediakan Mode ringkas (4 menu) untuk admin dan menyembunyikan menu lanjutan sampai dibuka lagi', () => {
        state.role = 'admin_unit'
        persetujuan.total = 4
        perlu.total = 2
        const pertama = show({ route: '/' })

        const toggle = screen.getByRole('button', { name: 'Mode ringkas (4 menu)' })
        expect(toggle).toHaveAttribute('aria-pressed', 'false')
        fireEvent.click(toggle)

        expect(screen.getByRole('button', { name: 'Tampilkan semua menu' })).toHaveAttribute('aria-pressed', 'true')
        expect(screen.getByRole('link', { name: 'Surat Masuk', exact: true })).toBeVisible()
        expect(screen.getByRole('link', { name: 'Surat Keluar (4 menunggu keputusan Anda)' })).toBeVisible()
        expect(screen.getByRole('link', { name: 'Lacak Surat (2 perlu dilengkapi)' })).toBeVisible()
        expect(screen.getByRole('link', { name: 'Distribusi', exact: true })).toBeVisible()
        expect(screen.getByRole('link', { name: 'Arsip Aktif', exact: true })).toHaveAttribute('href', '/arsip/masuk')
        expect(screen.queryByRole('button', { name: 'Siklus Hidup Arsip', exact: true })).toBeNull()
        pertama.unmount()

        // Preferensi tersimpan lintas mount, dan bisa dikembalikan ke semua menu.
        const kedua = show({ route: '/' })
        const bukaSemua = screen.getByRole('button', { name: 'Tampilkan semua menu' })
        fireEvent.click(bukaSemua)
        expect(screen.getByRole('button', { name: 'Siklus Hidup Arsip', exact: true })).toBeInTheDocument()
        kedua.unmount()

        // Staf baca-saja tidak menampilkan tombol Mode ringkas.
        state.role = 'staff'
        show({ route: '/' })
        expect(screen.queryByRole('button', { name: /Mode ringkas|Tampilkan semua menu/ })).toBeNull()
    })

    it('Admin Unit yang belum pernah memilih mulai dari Mode Ringkas, dengan Menu Kearsipan Lanjutan yang dapat dibuka', () => {
        window.localStorage.clear()
        state.role = 'admin_unit'
        perlu.total = 2
        const pertama = show({ route: '/' })

        const bukaSemua = screen.getByRole('button', { name: 'Tampilkan semua menu' })
        expect(bukaSemua).toHaveAttribute('aria-pressed', 'true')
        expect(screen.getByRole('link', { name: 'Surat Masuk', exact: true })).toBeVisible()
        expect(screen.queryByRole('button', { name: 'Siklus Hidup Arsip', exact: true })).toBeNull()
        // Lencana Lacak Surat langsung membuka daftar yang perlu dilengkapi.
        expect(screen.getByRole('link', { name: 'Lacak Surat (2 perlu dilengkapi)' })).toHaveAttribute('href', '/surat/lacak?tab=perlu-dilengkapi')

        // Menu kearsipan yang jarang dipakai tetap satu klik jauhnya.
        expect(screen.queryByRole('link', { name: 'Map Perkara (Dosir)', exact: true })).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'Menu Kearsipan Lanjutan' }))
        expect(screen.getByRole('link', { name: 'Map Perkara (Dosir)', exact: true })).toHaveAttribute('href', '/dosir')
        expect(screen.getByRole('link', { name: 'Lokasi Simpan', exact: true })).toHaveAttribute('href', '/storage-locations')

        // Pilihan "semua menu" disimpan dan dihormati pada kunjungan berikutnya.
        fireEvent.click(bukaSemua)
        expect(screen.getByRole('button', { name: 'Mode ringkas (4 menu)' })).toHaveAttribute('aria-pressed', 'false')
        expect(screen.getByRole('button', { name: 'Siklus Hidup Arsip', exact: true })).toBeInTheDocument()
        pertama.unmount()
        const kedua = show({ route: '/' })
        expect(screen.getByRole('button', { name: 'Mode ringkas (4 menu)' })).toHaveAttribute('aria-pressed', 'false')
        kedua.unmount()

        // Tanpa lencana, tautan Lacak Surat tetap ke halaman pencarian.
        window.localStorage.clear()
        perlu.total = 0
        show({ route: '/' })
        expect(screen.getByRole('link', { name: 'Lacak Surat', exact: true })).toHaveAttribute('href', '/surat/lacak')
    })
})

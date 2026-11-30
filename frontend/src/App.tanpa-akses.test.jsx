import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Penjaga peran dan tab bawaan Arsip pada rute aplikasi yang sebenarnya.
const state = vi.hoisted(() => ({ router: null, user: { role: 'staff', unitKerjaId: 'dir_bppt' } }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ loading: false, isAuthenticated: true, user: state.user }) }))
vi.mock('react-router-dom', async importOriginal => {
    const actual = await importOriginal()
    return { ...actual, createBrowserRouter: routes => {
        state.router = actual.createMemoryRouter(routes, { initialEntries: ['/'] })
        return state.router
    } }
})
vi.mock('@/components/ui/sidebar', () => ({ SidebarProvider: ({ children }) => <div>{children}</div>, SidebarInset: ({ children }) => <div>{children}</div> }))
vi.mock('@/components/app-sidebar', () => ({ AppSidebar: () => null }))
vi.mock('@/components/app-header', () => ({ AppHeader: () => null }))
vi.mock('@/components/AppServiceNotice', () => ({ AppServiceNotice: () => null }))
vi.mock('@/components/ui/toaster', () => ({ Toaster: () => null }))
vi.mock('@/components/OfflineIndicator', () => ({ OfflineIndicator: () => null }))
vi.mock('@/components/IdleWarningBanner', () => ({ IdleWarningBanner: () => null }))
vi.mock('@/pages/Login', () => ({ default: () => <h1>Login</h1> }))
vi.mock('@/pages/Dashboard', () => ({ default: () => <h1>Dashboard tersedia</h1> }))
vi.mock('@/pages/NotFound', () => ({ default: () => <h1>Halaman tidak ditemukan</h1> }))
vi.mock('@/pages/UserManagement', () => ({ default: () => <h1>Manajemen Pengguna tersedia</h1> }))
vi.mock('@/pages/LayananArsip/Create', () => ({ default: () => <h1>Formulir Layanan Arsip</h1> }))
vi.mock('@/pages/Arsip', async () => {
    const { useParams } = await import('react-router-dom')
    function ArsipTiruan() {
        return <h1>Arsip tab {useParams().tab}</h1>
    }
    return { default: ArsipTiruan }
})
import App from './App'

beforeEach(() => { window.scrollTo = vi.fn() })
afterEach(cleanup)

async function buka(alamat) {
    render(<App />)
    await act(async () => { await state.router.navigate(alamat) })
}

describe('halaman di luar hak peran', () => {
    it('menampilkan "Tidak memiliki akses" di tempat, bukan berpindah diam-diam ke Dashboard', async () => {
        state.user = { role: 'admin_unit', unitKerjaId: 'dir_bppt' }
        await buka('/users')
        expect(await screen.findByRole('heading', { name: 'Tidak memiliki akses' })).toBeVisible()
        expect(state.router.state.location.pathname).toBe('/users')
        expect(screen.queryByRole('heading', { name: 'Dashboard tersedia' })).toBeNull()
        expect(screen.queryByRole('heading', { name: 'Manajemen Pengguna tersedia' })).toBeNull()
        expect(screen.getByRole('link', { name: 'Kembali ke Dashboard' })).toHaveAttribute('href', '/')
    })

    it('peran yang berhak tetap membuka halamannya', async () => {
        state.user = { role: 'super_admin', unitKerjaId: null }
        await buka('/users')
        expect(await screen.findByRole('heading', { name: 'Manajemen Pengguna tersedia' })).toBeVisible()
        expect(screen.queryByRole('heading', { name: 'Tidak memiliki akses' })).toBeNull()
    })

    it.each(['super_admin', 'admin_unit', 'admin_dirjen', 'admin_sesditjen'])('formulir Layanan Arsip terbuka untuk %s', async role => {
        state.user = { role, unitKerjaId: role === 'super_admin' || role === 'admin_sesditjen' ? null : 'dir_bppt' }
        await buka('/layanan-arsip/create')
        expect(await screen.findByRole('heading', { name: 'Formulir Layanan Arsip' })).toBeVisible()
    })

    it.each(['staff', 'auditor'])('formulir Layanan Arsip tidak terbuka untuk akun lama %s', async role => {
        state.user = { role, unitKerjaId: 'dir_bppt' }
        await buka('/layanan-arsip/create')
        expect(await screen.findByRole('heading', { name: 'Tidak memiliki akses' })).toBeVisible()
    })
})

describe('tab bawaan Arsip Aktif', () => {
    it('/arsip membuka tab bawaan yang sama dengan tautan "Buka daftar arsip"', async () => {
        state.user = { role: 'admin_unit', unitKerjaId: 'dir_bppt' }
        await buka('/arsip')
        expect(await screen.findByRole('heading', { name: 'Arsip tab keluar' })).toBeVisible()
        expect(state.router.state.location.pathname).toBe('/arsip/keluar')
    })
})

describe('posisi gulir', () => {
    it('halaman baru di kerangka aplikasi dibuka dari atas', async () => {
        state.user = { role: 'super_admin', unitKerjaId: null }
        await buka('/users')
        await screen.findByRole('heading', { name: 'Manajemen Pengguna tersedia' })
        expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
    })
})

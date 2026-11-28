import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Keluar menghapus draf isian. Formulir yang sedang diisi ditanya dulu, sama
// seperti saat berpindah menu.

const state = vi.hoisted(() => ({ signOut: vi.fn() }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({
    user: { id: 'u-1', name: 'Pegawai Uji', email: 'pegawai@example.test', role: 'admin_unit', unitKerjaId: 'dir_bppt' },
    signOut: state.signOut,
}) }))
vi.mock('@/context/app-config-context', () => ({ useAppConfig: () => ({ capabilities: {} }) }))
vi.mock('@/context/theme-context', () => ({ useTheme: () => ({ theme: 'light', setTheme: vi.fn(), textSize: 'standard', setTextSize: vi.fn() }) }))
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }))
vi.mock('@/hooks/useNotifications', () => ({ useNotifications: () => ({
    counts: { total: 0 }, loading: false, hasUrgent: false, refresh: vi.fn(), markAsRead: vi.fn(), markAllAsRead: vi.fn(),
    getByCategory: () => [], suratCount: 0, arsipCount: 0, workflowCount: 0,
}) }))
vi.mock('@/hooks/use-notification-unit-scope', () => ({ useNotificationUnitScope: user => ({
    isSuperAdmin: false, unitKerjaId: user?.unitKerjaId || '', unitKerjaList: [], setUnitKerjaId: vi.fn(), error: '',
}) }))
vi.mock('@/hooks/use-global-search-shortcut', () => ({ useGlobalSearchShortcut: vi.fn() }))
vi.mock('@/services/settings.service', () => ({ default: {
    getPreferences: vi.fn().mockResolvedValue({}), updatePreferences: vi.fn(),
    getAllUnitKerja: vi.fn().mockResolvedValue([]),
} }))
vi.mock('@/components/GlobalSearch', () => ({ GlobalSearch: () => null }))
vi.mock('@/components/OperationsStatusIndicator', () => ({ OperationsStatusIndicator: () => null }))
vi.mock('@/components/ui/sidebar', () => ({ SidebarTrigger: () => null }))
vi.mock('@/lib/app-config', () => ({ default: { name: 'SIMSA', shortName: 'SIMSA', usageBadge: 'Internal' } }))
// Menus render inline so their items can be queried directly.
vi.mock('@/components/ui/dropdown-menu', () => ({
    DropdownMenu: ({ children }) => <div>{children}</div>,
    DropdownMenuTrigger: ({ children }) => <>{children}</>,
    DropdownMenuContent: ({ children }) => <div role="menu">{children}</div>,
    DropdownMenuItem: ({ children, onClick, onSelect }) => <button type="button" role="menuitem" onClick={onSelect || onClick}>{children}</button>,
    DropdownMenuLabel: ({ children }) => <div>{children}</div>,
    DropdownMenuSeparator: () => null,
}))

import { AppHeader } from './app-header'
import { tandaiBelumDisimpan } from '@/lib/perubahan-belum-disimpan'

const penanda = {}

beforeEach(() => { state.signOut.mockReset() })
afterEach(() => {
    tandaiBelumDisimpan(penanda, false)
    cleanup()
})

const tekanKeluar = () => fireEvent.click(screen.getByRole('menuitem', { name: 'Keluar' }))

describe('Keluar dari menu akun', () => {
    it('langsung keluar bila tidak ada isian yang belum disimpan', async () => {
        render(<AppHeader />)
        tekanKeluar()

        await waitFor(() => expect(state.signOut).toHaveBeenCalledOnce())
        // Tanpa argumen: bukan event klik, dan bukan opsi pertahankanIsian.
        expect(state.signOut).toHaveBeenCalledWith()
        expect(screen.queryByRole('alertdialog')).toBeNull()
    })

    it('bertanya dulu bila ada isian yang belum disimpan, dan batal mempertahankan sesi', async () => {
        tandaiBelumDisimpan(penanda, true)
        render(<AppHeader />)
        tekanKeluar()

        const dialog = await screen.findByRole('alertdialog')
        expect(dialog).toHaveTextContent('Keluar dari SIMSA?')
        expect(dialog).toHaveTextContent('isian yang belum disimpan')
        expect(state.signOut).not.toHaveBeenCalled()

        fireEvent.click(screen.getByRole('button', { name: 'Tetap di halaman' }))
        await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
        expect(state.signOut).not.toHaveBeenCalled()
    })

    it('keluar setelah dikonfirmasi', async () => {
        tandaiBelumDisimpan(penanda, true)
        render(<AppHeader />)
        tekanKeluar()

        await screen.findByRole('alertdialog')
        fireEvent.click(screen.getByRole('button', { name: 'Keluar' }))

        await waitFor(() => expect(state.signOut).toHaveBeenCalledOnce())
    })
})

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Notifikasi yang gagal dimuat tidak boleh tampak sebagai "tidak ada notifikasi".

const state = vi.hoisted(() => ({ notif: null, refresh: vi.fn() }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({
    user: { id: 'u-1', name: 'Pegawai Uji', email: 'pegawai@example.test', role: 'admin_unit', unitKerjaId: 'dir_bppt' },
    signOut: vi.fn(),
}) }))
vi.mock('@/context/app-config-context', () => ({ useAppConfig: () => ({ capabilities: {} }) }))
vi.mock('@/context/theme-context', () => ({ useTheme: () => ({ theme: 'light', setTheme: vi.fn(), textSize: 'standard', setTextSize: vi.fn() }) }))
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }))
vi.mock('@/hooks/useNotifications', () => ({ useNotifications: () => state.notif }))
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
// Menus render inline so their content can be queried directly.
vi.mock('@/components/ui/dropdown-menu', () => ({
    DropdownMenu: ({ children }) => <div>{children}</div>,
    DropdownMenuTrigger: ({ children }) => <>{children}</>,
    DropdownMenuContent: ({ children }) => <div role="menu">{children}</div>,
    DropdownMenuItem: ({ children, onClick, onSelect }) => <button type="button" role="menuitem" onClick={onSelect || onClick}>{children}</button>,
    DropdownMenuLabel: ({ children }) => <div>{children}</div>,
    DropdownMenuSeparator: () => null,
}))

import { AppHeader } from './app-header'

const notifikasi = (perubahan = {}) => ({
    counts: { total: 0 }, loading: false, error: null, hasUrgent: false, refresh: state.refresh, markAsRead: vi.fn(), markAllAsRead: vi.fn(),
    getByCategory: () => [], suratCount: 0, arsipCount: 0, workflowCount: 0, ...perubahan,
})

beforeEach(() => { state.refresh.mockReset() })
afterEach(cleanup)

describe('panel notifikasi di header', () => {
    it('menyebut pemuatan gagal dan menyediakan Coba lagi', () => {
        state.notif = notifikasi({ error: 'Tidak dapat terhubung ke server.' })
        render(<AppHeader />)
        fireEvent.click(screen.getByRole('button', { name: /^Notifikasi/ }))

        const galat = screen.getByRole('alert')
        expect(galat).toHaveTextContent('Notifikasi gagal dimuat')
        expect(galat).toHaveTextContent('belum tentu kosong')
        expect(screen.queryByText('Tidak ada notifikasi baru saat ini.')).toBeNull()

        fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
        expect(state.refresh).toHaveBeenCalledOnce()
    })

    it('tanpa galat tetap menampilkan keadaan kosong', () => {
        state.notif = notifikasi()
        render(<AppHeader />)
        fireEvent.click(screen.getByRole('button', { name: /^Notifikasi/ }))

        expect(screen.getByText('Tidak ada notifikasi baru saat ini.')).toBeInTheDocument()
        expect(screen.queryByRole('alert')).toBeNull()
    })
})

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

// Panel notifikasi berisi tombol kategori, filter unit, dan "tandai semua".
// Di dalam menu Radix, Tab ditahan sehingga kontrol itu tak terjangkau keyboard.

const state = vi.hoisted(() => ({ markAllAsRead: vi.fn() }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({
    user: { id: 'u-1', name: 'Pegawai Uji', email: 'pegawai@example.test', role: 'super_admin', unitKerjaId: 'dir_bppt' },
    signOut: vi.fn(),
}) }))
vi.mock('@/context/app-config-context', () => ({ useAppConfig: () => ({ capabilities: {} }) }))
vi.mock('@/context/theme-context', () => ({ useTheme: () => ({ theme: 'light', setTheme: vi.fn(), textSize: 'standard', setTextSize: vi.fn() }) }))
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }))
vi.mock('@/hooks/useNotifications', () => ({ useNotifications: () => ({
    counts: { total: 1 }, loading: false, error: null, hasUrgent: false, refresh: vi.fn(), markAsRead: vi.fn(),
    markAllAsRead: state.markAllAsRead,
    getByCategory: () => [{ id: 'n-1', title: 'Surat menunggu', message: 'Perlu disposisi', category: 'surat-masuk', type: 'info', daysLeft: 2 }],
    suratCount: 1, arsipCount: 0, workflowCount: 0,
}) }))
vi.mock('@/hooks/use-notification-unit-scope', () => ({ useNotificationUnitScope: () => ({
    isSuperAdmin: true, unitKerjaId: 'dir_bppt', selectedUnitKerjaId: 'dir_bppt',
    unitKerjaList: [{ id: 'dir_bppt', label: 'Direktorat Uji' }], setSelectedUnitKerjaId: vi.fn(), loading: false,
}) }))
vi.mock('@/hooks/use-nama-unit-kerja', () => ({ useNamaUnitKerja: () => 'Direktorat Uji' }))
vi.mock('@/hooks/use-global-search-shortcut', () => ({ useGlobalSearchShortcut: vi.fn() }))
vi.mock('@/services/settings.service', () => ({ default: {
    getPreferences: vi.fn().mockResolvedValue({}), updatePreferences: vi.fn(),
    getAllUnitKerja: vi.fn().mockResolvedValue([]),
} }))
vi.mock('@/components/GlobalSearch', () => ({ GlobalSearch: () => null }))
vi.mock('@/components/OperationsStatusIndicator', () => ({ OperationsStatusIndicator: () => null }))
vi.mock('@/components/ui/sidebar', () => ({ SidebarTrigger: () => null }))
vi.mock('@/lib/app-config', () => ({ default: { name: 'SIMSA', shortName: 'SIMSA', usageBadge: 'Internal' } }))

import { AppHeader } from './app-header'

// Popper Radix mengukur elemen; jsdom tidak punya ResizeObserver.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }

afterEach(cleanup)

const bukaPanel = () => {
    const pemicu = screen.getByRole('button', { name: /^Notifikasi/ })
    // Menu Radix terbuka dengan Enter; Popover dengan klik (Enter pada tombol = klik).
    fireEvent.keyDown(pemicu, { key: 'Enter' })
    if (!screen.queryByRole('button', { name: /^Semua/ })) fireEvent.click(pemicu)
}

describe('panel notifikasi dan keyboard', () => {
    it('kontrol panel tidak berada di dalam menu dan Tab tidak ditahan', () => {
        render(<AppHeader />)
        bukaPanel()

        const kontrol = [
            () => screen.getByRole('button', { name: /^Surat\s*\d*$/ }),
            () => screen.getByRole('button', { name: /^Semua\s*\d*$/ }),
            () => screen.getByRole('button', { name: 'Tandai semua notifikasi sebagai sudah dibaca' }),
            () => screen.getByRole('combobox', { name: 'Filter notifikasi berdasarkan unit kerja' }),
            () => screen.getByRole('button', { name: /Surat menunggu/ }),
        ]
        for (const ambil of kontrol) {
            const el = ambil()
            expect(el.closest('[role="menu"]')).toBeNull()
            expect(el).not.toHaveAttribute('tabindex', '-1')
            // fireEvent mengembalikan false bila keydown dicegah (Tab ditahan).
            expect(fireEvent.keyDown(el, { key: 'Tab' })).toBe(true)
        }
    })
})

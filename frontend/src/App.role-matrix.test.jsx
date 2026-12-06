import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    router: null,
    user: { role: 'staff', unitKerjaId: 'dir_bppt' },
    capabilities: { metadata: true, files: true, fileUploads: true, bulkOcr: true, advancedArchiveWorkflows: true, externalIntegrations: true },
    features: { srikandi: false },
}));

vi.mock('@/context/AuthContext', () => ({
    useAuth: () => ({ loading: false, isAuthenticated: true, user: state.user }),
}));
vi.mock('@/context/app-config-context', () => ({
    useAppConfig: () => ({ mode: 'full', capabilities: state.capabilities, features: state.features }),
}));
vi.mock('react-router-dom', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        createBrowserRouter: (routes) => {
            state.router = actual.createMemoryRouter(routes, { initialEntries: ['/'] });
            return state.router;
        },
    };
});

vi.mock('@/components/ui/sidebar', () => ({ SidebarProvider: ({ children }) => <div>{children}</div>, SidebarInset: ({ children }) => <div>{children}</div> }));
vi.mock('@/components/app-sidebar', () => ({ AppSidebar: () => null }));
vi.mock('@/components/app-header', () => ({ AppHeader: () => null }));
vi.mock('@/components/AppServiceNotice', () => ({ AppServiceNotice: () => null }));
vi.mock('@/components/ui/toaster', () => ({ Toaster: () => null }));
vi.mock('@/components/OfflineIndicator', () => ({ OfflineIndicator: () => null }));
vi.mock('@/components/IdleWarningBanner', () => ({ IdleWarningBanner: () => null }));

// Stub halaman agar uji berfokus murni pada matriks RoleGuard & SrikandiFeatureGuard
vi.mock('@/pages/Dashboard', () => ({ default: () => <h1>Page Dashboard</h1> }));
vi.mock('@/pages/AuditLog', () => ({ default: () => <h1>Page AuditLog</h1> }));
vi.mock('@/pages/OperationsMonitoring', () => ({ default: () => <h1>Page Monitoring</h1> }));
vi.mock('@/pages/KlasifikasiArsip', () => ({ default: () => <h1>Page Klasifikasi</h1> }));
vi.mock('@/pages/JadwalRetensi', () => ({ default: () => <h1>Page JRA</h1> }));
vi.mock('@/pages/RegulatoryRuleSets', () => ({ default: () => <h1>Page RegulatoryRules</h1> }));
vi.mock('@/pages/Autentikasi/Index', () => ({ default: () => <h1>Page Autentikasi</h1> }));
vi.mock('@/pages/DistributionInbox', () => ({ default: () => <h1>Page Distribusi</h1> }));
vi.mock('@/pages/RetentionManagement', () => ({ default: () => <h1>Page Retensi</h1> }));
vi.mock('@/pages/RetentionGovernance', () => ({ default: () => <h1>Page RetentionGovernance</h1> }));
vi.mock('@/pages/PenyusutanArsip', () => ({ default: () => <h1>Page Penyusutan</h1> }));
vi.mock('@/pages/StorageLocations', () => ({ default: () => <h1>Page StorageLocations</h1> }));
vi.mock('@/pages/ArchiveLending', () => ({ default: () => <h1>Page ArchiveLending</h1> }));
vi.mock('@/pages/Dosir', () => ({ default: () => <h1>Page Dosir</h1> }));
vi.mock('@/pages/ArsipVital/index', () => ({ default: () => <h1>Page ArsipVital</h1> }));
vi.mock('@/pages/ArsipTerjaga/index', () => ({ default: () => <h1>Page ArsipTerjaga</h1> }));
vi.mock('@/pages/ArsipElektronik/index', () => ({ default: () => <h1>Page ArsipElektronik</h1> }));
vi.mock('@/pages/TunjukSilang', () => ({ default: () => <h1>Page TunjukSilang</h1> }));
vi.mock('@/pages/TambahSuratMasuk', () => ({ default: () => <h1>Page TambahSuratMasuk</h1> }));
vi.mock('@/pages/TambahSuratKeluar', () => ({ default: () => <h1>Page TambahSuratKeluar</h1> }));

import App from './App';

const originalScrollTo = window.scrollTo;

beforeEach(() => {
    window.scrollTo = vi.fn();
    state.features = { srikandi: false };
});

afterEach(() => {
    cleanup();
    window.scrollTo = originalScrollTo;
});

async function visit(path, role, unitKerjaId = role === 'super_admin' ? null : 'dir_bppt') {
    state.user = { role, unitKerjaId };
    render(<App />);
    await act(async () => {
        await state.router.navigate(path);
    });
}

describe('Matriks RoleGuard, NotFound nyata, dan SrikandiFeatureGuard pada App.jsx', () => {
    const SUPER_ADMIN_ROUTES = [
        ['/audit-log', 'Page AuditLog'],
        ['/monitoring-operasional', 'Page Monitoring'],
        ['/master/klasifikasi', 'Page Klasifikasi'],
        ['/master/jra', 'Page JRA'],
        ['/master/regulatory-rules', 'Page RegulatoryRules'],
        ['/autentikasi', 'Page Autentikasi'],
    ];

    it.each(SUPER_ADMIN_ROUTES)('rute khusus Super Admin %s: terbuka bagi super_admin dan ditolak bagi admin_unit/staff/auditor', async (route, heading) => {
        await visit(route, 'super_admin');
        expect(await screen.findByRole('heading', { name: heading })).toBeVisible();
        cleanup();

        for (const deniedRole of ['admin_unit', 'staff', 'auditor']) {
            await visit(route, deniedRole);
            expect(await screen.findByRole('heading', { name: 'Tidak memiliki akses' })).toBeVisible();
            expect(screen.queryByRole('heading', { name: heading })).toBeNull();
            cleanup();
        }
    });

    const ADMIN_ROUTES = [
        ['/distribusi', 'Page Distribusi'],
        ['/retention', 'Page Retensi'],
        ['/penyusutan', 'Page Penyusutan'],
        ['/storage-locations', 'Page StorageLocations'],
        ['/archive-lending', 'Page ArchiveLending'],
        ['/dosir', 'Page Dosir'],
        ['/arsip-vital', 'Page ArsipVital'],
        ['/arsip-terjaga', 'Page ArsipTerjaga'],
        ['/arsip-elektronik', 'Page ArsipElektronik'],
        ['/tunjuk-silang', 'Page TunjukSilang'],
        ['/surat/masuk/tambah', 'Page TambahSuratMasuk'],
        ['/surat/keluar/tambah', 'Page TambahSuratKeluar'],
    ];

    it.each(ADMIN_ROUTES)('rute admin %s: terbuka bagi admin_unit dan ditolak bagi staff', async (route, heading) => {
        await visit(route, 'admin_unit');
        expect(await screen.findByRole('heading', { name: heading })).toBeVisible();
        cleanup();

        await visit(route, 'staff');
        expect(await screen.findByRole('heading', { name: 'Tidak memiliki akses' })).toBeVisible();
        expect(screen.queryByRole('heading', { name: heading })).toBeNull();
        cleanup();
    });

    it('rute /retention-governance mengizinkan admin_unit dan auditor, tetapi menolak staff', async () => {
        await visit('/retention-governance', 'auditor');
        expect(await screen.findByRole('heading', { name: 'Page RetentionGovernance' })).toBeVisible();
        cleanup();

        await visit('/retention-governance', 'staff');
        expect(await screen.findByRole('heading', { name: 'Tidak memiliki akses' })).toBeVisible();
    });

    it('mengarahkan /integrations/srikandi ke halaman NotFound nyata saat fitur srikandi nonaktif', async () => {
        await visit('/integrations/srikandi', 'super_admin');
        expect(state.router.state.location.pathname).toBe('/not-found');
        expect(await screen.findByRole('heading', { name: /Halaman tidak tersedia/i })).toBeVisible();
    });
});

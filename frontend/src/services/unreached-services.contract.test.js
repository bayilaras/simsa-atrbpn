import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import retentionGovernanceService from './retention-governance.service';
import userManagementService from './user-management.service';
import dashboardService from './dashboard.service';
import searchService from './search.service';
import srikandiService from './srikandi.service';
import recordAccessGrantService from './record-access-grant.service';
import suratTerhapusService from './surat-terhapus.service';

const CSRF = 'a'.repeat(64);

function okJson(data = {}) {
    return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: vi.fn().mockResolvedValue(data),
    };
}

describe('Integrasi nyata 7 service frontend melalui ApiClient + fetch (CSRF, URL encoding, query params)', () => {
    let fetchMock;

    beforeEach(() => {
        document.cookie = `csrf-token=${CSRF}; path=/`;
        fetchMock = vi.fn().mockResolvedValue(okJson({ success: true, data: { ok: true } }));
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        document.cookie = 'csrf-token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
        vi.unstubAllGlobals();
    });

    it('retentionGovernanceService memanggil endpoint appraisals, retention-events, dan permanent-transfers dengan X-CSRF-Token', async () => {
        await retentionGovernanceService.listAppraisals({ status: 'open', page: 1 });
        await retentionGovernanceService.createAppraisal({ arsipId: 'a-1', proposedOutcome: 'permanen' });
        await retentionGovernanceService.approveAppraisal('case/1', 'Alasan persetujuan resmi');
        await retentionGovernanceService.createRetentionEvent({ arsipId: 'a-1', eventType: 'kegiatan_selesai' });
        await retentionGovernanceService.verifyRetentionEvent('ev/1', { verdict: 'verified', note: 'Sah' });
        await retentionGovernanceService.recordHandover('mf/1', { referenceNumber: 'BAST-1' });
        await retentionGovernanceService.reviewPermanentTransferCancellation('mf/1', 'req/1', { verdict: 'approved', note: 'Disetujui' });

        expect(fetchMock).toHaveBeenCalledTimes(7);
        expect(fetchMock.mock.calls[0][0]).toContain('/api/retention-governance/appraisals?status=open&page=1');
        expect(fetchMock.mock.calls[2][0]).toContain('/api/retention-governance/appraisals/case%2F1/approve');
        expect(fetchMock.mock.calls[2][1].headers['X-CSRF-Token']).toBe(CSRF);
        expect(fetchMock.mock.calls[6][0]).toContain('/api/retention-governance/permanent-transfers/mf%2F1/cancellations/req%2F1/review');
    });

    it('userManagementService merangkai query listUsers dan menyandikan userId pada mutasi', async () => {
        await userManagementService.listUsers({ search: 'budi', role: 'admin_unit', isActive: false, page: 2, limit: 25 });
        await userManagementService.createUser({ email: 'baru@example.test', role: 'staff' });
        await userManagementService.resetPassword('u/1', 'SandiBaruKu#2026');
        await userManagementService.deactivateUser('u/1');
        await userManagementService.getRoles();

        expect(fetchMock.mock.calls[0][0]).toContain('/api/users?search=budi&role=admin_unit&isActive=false&page=2&limit=25');
        expect(fetchMock.mock.calls[1][1].method).toBe('POST');
        expect(fetchMock.mock.calls[2][0]).toContain('/api/users/u%2F1/password');
        expect(fetchMock.mock.calls[3][1].method).toBe('DELETE');
        expect(fetchMock.mock.calls[3][1].headers['X-CSRF-Token']).toBe(CSRF);
        expect(fetchMock.mock.calls[4][0]).toContain('/api/users/roles');
    });

    it('dashboardService membuka bungkus response.data untuk stats, recent, expiring, comparison, dan widgets', async () => {
        fetchMock.mockResolvedValue(okJson({ success: true, data: { totalMasuk: 12 } }));
        await expect(dashboardService.getStats('sesditjen', 2026)).resolves.toEqual({ totalMasuk: 12 });
        await dashboardService.getRecentActivity('sesditjen', 5);
        await dashboardService.getExpiringArchives('sesditjen', 60);
        await dashboardService.getUnitKerjaComparison('sesditjen', 2026);
        await dashboardService.getWidgetData('sesditjen');

        expect(fetchMock.mock.calls[0][0]).toContain('/api/dashboard/stats?unitKerjaId=sesditjen&tahun=2026');
        expect(fetchMock.mock.calls[1][0]).toContain('/api/dashboard/recent?limit=5&unitKerjaId=sesditjen');
        expect(fetchMock.mock.calls[2][0]).toContain('/api/dashboard/expiring?daysAhead=60&unitKerjaId=sesditjen');
        expect(fetchMock.mock.calls[3][0]).toContain('/api/dashboard/comparison?unitKerjaId=sesditjen&tahun=2026');
        expect(fetchMock.mock.calls[4][0]).toContain('/api/dashboard/widgets?unitKerjaId=sesditjen');
    });

    it('searchService menggabungkan array modules dengan koma dan menyasar content/suggestions', async () => {
        await searchService.search('pengadaan', { unitKerjaId: 'ditjen', modules: ['surat_masuk', 'arsip'], tahun: 2026, page: 1, limit: 10 });
        await searchService.searchByContent('sertifikat', 'ditjen');
        await searchService.getSuggestions('peng', 'ditjen');

        expect(fetchMock.mock.calls[0][0]).toContain('modules=surat_masuk%2Carsip');
        expect(fetchMock.mock.calls[1][0]).toContain('/api/search/content?q=sertifikat&unitKerjaId=ditjen');
        expect(fetchMock.mock.calls[2][0]).toContain('/api/search/suggestions?q=peng&unitKerjaId=ditjen');
    });

    it('srikandiService, recordAccessGrantService, dan suratTerhapusService mengirimkan endpoint, unitKerjaId, dan payload yang tepat', async () => {
        await srikandiService.dispatch('job/1', 'sesditjen');
        await srikandiService.retry('job/1', 'sesditjen', 'Ulang kirim setelah gangguan jaringan.');
        await srikandiService.dispatchDue(' sesditjen ', 5);

        await recordAccessGrantService.request({ entityType: 'arsip', entityId: 'a-1', purpose: 'Kebutuhan telaah resmi minimal dua puluh karakter' });
        await recordAccessGrantService.approve('g/1', { reason: 'Disetujui resmi', expiresInHours: 24 });
        await recordAccessGrantService.revoke('g/1', { reason: 'Selesai digunakan' });

        await suratTerhapusService.daftar('masuk', { unitKerjaId: 'sesditjen', page: 2, limit: 15 });
        await suratTerhapusService.pulihkan('masuk', 'sm/1', 'Dihapus tidak sengaja oleh petugas');

        expect(fetchMock.mock.calls[0][0]).toContain('/api/integrations/srikandi/outbox/job%2F1/dispatch?unitKerjaId=sesditjen');
        expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({ unitKerjaId: 'sesditjen', limit: 5 });
        expect(fetchMock.mock.calls[4][0]).toContain('/api/record-access-grants/g%2F1/approve');
        expect(fetchMock.mock.calls[5][0]).toContain('/api/record-access-grants/g%2F1/revoke');
        expect(fetchMock.mock.calls[6][0]).toContain('/api/surat-terhapus/masuk?unitKerjaId=sesditjen&page=2&limit=15');
        expect(fetchMock.mock.calls[7][0]).toContain('/api/surat-terhapus/masuk/sm%2F1/pulihkan');
    });
});

import express from 'express';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Malformed client input must answer 400 before any query runs; the database
// mock throws, so a request that reached it would answer 500 instead.
const holder = vi.hoisted(() => ({
    user: { id: '10000000-0000-4000-8000-000000000003', email: 'admin@example.test', role: 'admin_unit', unitKerjaId: 'dir_bppt' } as any,
    auditExport: vi.fn(),
}));
vi.mock('../config/database', () => ({
    db: new Proxy({}, { get() { throw new Error('basis data tidak boleh disentuh oleh permintaan yang ditolak'); } }),
    pool: {},
}));
vi.mock('../middlewares/auth.middleware', () => ({
    authMiddleware: (req: any, _res: any, next: any) => { req.user = { ...holder.user }; next(); },
}));
vi.mock('../middlewares/auth.middleware.js', () => ({
    authMiddleware: (req: any, _res: any, next: any) => { req.user = { ...holder.user }; next(); },
}));
vi.mock('../services/export-audit', () => ({ auditExport: holder.auditExport }));
vi.mock('../middlewares/rate-limiter.middleware', async importOriginal => ({
    ...await importOriginal<typeof import('../middlewares/rate-limiter.middleware')>(),
    exportLimiter: (_req: any, _res: any, next: any) => next(),
}));

let app: express.Express;
const ADMIN = holder.user;
const SUPER_ADMIN = { id: '10000000-0000-4000-8000-000000000001', email: 'super@example.test', role: 'super_admin', unitKerjaId: null };
const UUID = '20000000-0000-4000-8000-000000000001';

beforeAll(async () => {
    const { default: dashboardRoutes } = await import('../routes/dashboard.routes');
    const { default: distributionRoutes } = await import('../routes/distribution.routes');
    const { default: suratMasukRoutes } = await import('../routes/surat-masuk.routes');
    const { default: suratKeluarRoutes } = await import('../routes/surat-keluar.routes');
    const { default: arsipRoutes } = await import('../routes/arsip.routes');
    const { exportRoutes } = await import('../routes/export.routes');
    const { default: tunjukSilangRoutes } = await import('../routes/tunjuk-silang.routes');
    const { default: klasifikasiRoutes } = await import('../routes/klasifikasi.routes');
    const { default: jraRoutes } = await import('../routes/jra.routes');
    app = express();
    app.use(express.json());
    app.use('/api/dashboard', dashboardRoutes);
    app.use('/api/distributions', distributionRoutes);
    app.use('/api/surat-masuk', suratMasukRoutes);
    app.use('/api/surat-keluar', suratKeluarRoutes);
    app.use('/api/arsip', arsipRoutes);
    app.use('/api/export', exportRoutes);
    app.use('/api/tunjuk-silang', tunjukSilangRoutes);
    app.use('/api/klasifikasi', klasifikasiRoutes);
    app.use('/api/jra', jraRoutes);
    app.use((error: any, _req: any, res: any, _next: any) => res.status(error?.statusCode || 500).json({ error: error?.message }));
}, 60_000);

beforeEach(() => { holder.user = { ...ADMIN }; vi.restoreAllMocks(); holder.auditExport.mockReset(); });

describe('year filters', () => {
    it.each([
        ['/api/dashboard/stats?tahun=2024.5'],
        ['/api/dashboard/stats?tahun=-1'],
        ['/api/dashboard/comparison?tahun=abc'],
        ['/api/surat-masuk/stats?tahun=1e999'],
        ['/api/surat-keluar/stats?tahun=2024&tahun=2025'],
        ['/api/arsip/stats?tahun=1e999'],
        ['/api/arsip/stats?tahun=1999'],
    ])('rejects %s', async url => {
        const res = await request(app).get(url).expect(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('passes a valid year to the service as a number', async () => {
        const { dashboardService } = await import('../services/dashboard.service.js');
        const spy = vi.spyOn(dashboardService, 'getStats').mockResolvedValue({} as any);
        await request(app).get('/api/dashboard/stats?tahun=2025').expect(200);
        expect(spy).toHaveBeenCalledWith('dir_bppt', 2025, expect.anything());
        await request(app).get('/api/dashboard/stats').expect(200);
        expect(spy).toHaveBeenLastCalledWith('dir_bppt', undefined, expect.anything());
    });
});

describe('export year', () => {
    it.each([
        ['/api/export/surat-masuk/excel?tahun=abc'],
        ['/api/export/surat-masuk/pdf?tahun=2024%22%3B%20x%3D%22y'],
        ['/api/export/surat-keluar/excel?tahun=2024.0'],
        ['/api/export/surat-keluar/pdf?tahun=2024&tahun=2025'],
        ['/api/export/arsip/excel?tahun=%C4%B0'],
        ['/api/export/arsip/pdf?tahun=1999'],
    ])('rejects %s before exporting or auditing', async url => {
        const res = await request(app).get(url).expect(400);
        expect(res.body.error).toBe('INVALID_EXPORT_FILTER');
        expect(holder.auditExport).not.toHaveBeenCalled();
    });

    it('filters and names the file with the parsed year', async () => {
        const { exportService } = await import('../services/export.service');
        const spy = vi.spyOn(exportService, 'generateExcelSuratMasuk').mockResolvedValue(Buffer.from('xlsx') as any);
        const res = await request(app).get('/api/export/surat-masuk/excel?tahun=2025').expect(200);
        expect(spy).toHaveBeenCalledWith(expect.objectContaining({ tahun: 2025 }));
        expect(res.headers['content-disposition']).toMatch(/^attachment; filename="surat-masuk-2025-\d{4}-\d{2}-\d{2}\.xlsx"$/);
        await request(app).get('/api/export/surat-masuk/excel').expect(200);
        expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ tahun: undefined }));
    });
});

describe('ids in params and bodies', () => {
    it('rejects a malformed surat id on the distribution history', async () => {
        await request(app).get('/api/distributions/surat/bukan-uuid').expect(400);
    });

    it('rejects ids sent as arrays when creating a cross-reference', async () => {
        await request(app).post('/api/tunjuk-silang').send({
            sourceType: 'surat_masuk', sourceId: [UUID],
            targetType: 'surat_keluar', targetId: '20000000-0000-4000-8000-000000000002',
            jenisRelasi: 'balasan',
        }).expect(400);
    });
});

describe('klasifikasi and JRA catalogs', () => {
    it.each([
        ['/api/klasifikasi?ruleSetId=abc'],
        ['/api/klasifikasi/stats?ruleSetId=abc'],
        ['/api/klasifikasi/PR?ruleSetId=abc'],
        ['/api/klasifikasi?search=a&search=b'],
        ['/api/jra?ruleSetId=abc'],
        ['/api/jra/S.VI?ruleSetId=abc'],
    ])('rejects %s', async url => {
        await request(app).get(url).expect(400);
    });

    it.each([
        ['post', '/api/klasifikasi', { ruleSetId: UUID, kode: 'x'.repeat(51), jenis: 'Jenis', tipe: 'fasilitatif' }],
        ['post', '/api/klasifikasi', { ruleSetId: UUID, kode: 'PR', jenis: 'Jenis', tipe: 'fasilitatif', level: 'satu' }],
        ['post', '/api/klasifikasi', { ruleSetId: 'abc', kode: 'PR', jenis: 'Jenis', tipe: 'fasilitatif' }],
        ['put', '/api/klasifikasi/items/1', { ruleSetId: UUID, kategori: 'x'.repeat(101) }],
        ['put', '/api/klasifikasi/items/1', { ruleSetId: UUID, isSelectable: 'ya' }],
        ['delete', '/api/klasifikasi/items/1?ruleSetId=abc', undefined],
        ['post', '/api/jra', { ruleSetId: UUID, kode: 'S.1', uraian: 'Uraian', tipe: 'substantif', retensiAktif: 'x'.repeat(151) }],
        ['put', '/api/jra/items/1', { ruleSetId: UUID, sourcePage: 'tiga', calculationMode: 'manual', dispositionCode: 'manual_review', triggerGuidance: 'Dinilai kembali setelah perkara selesai' }],
        ['delete', '/api/jra/items/1?ruleSetId=abc', undefined],
    ])('rejects %s %s for super admin', async (method, url, body) => {
        holder.user = { ...SUPER_ADMIN };
        const call = (request(app) as any)[method](url);
        await (body ? call.send(body) : call).expect(400);
    });
});

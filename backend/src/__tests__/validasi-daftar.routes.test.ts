import express from 'express';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// List endpoints whose handlers read req.query directly: a malformed or
// oversized page must answer 400 before any service or query runs.
const holder = vi.hoisted(() => ({
    user: { id: '10000000-0000-4000-8000-000000000003', email: 'admin@example.test', role: 'admin_unit', unitKerjaId: 'dir_bppt' } as any,
}));
vi.mock('../config/database', () => ({
    db: new Proxy({}, { get() { throw new Error('basis data tidak boleh disentuh oleh permintaan yang ditolak'); } }),
    pool: {},
}));
vi.mock('../middlewares/auth.middleware', () => ({
    authMiddleware: (req: any, _res: any, next: any) => { req.user = { ...holder.user }; next(); },
}));

let app: express.Express;
const ADMIN = holder.user;
const SUPER_ADMIN = { id: '10000000-0000-4000-8000-000000000001', email: 'super@example.test', role: 'super_admin', unitKerjaId: null };

beforeAll(async () => {
    const { reportRoutes } = await import('../routes/report.routes');
    const { default: distributionRoutes } = await import('../routes/distribution.routes');
    const { default: dosirRoutes } = await import('../routes/dosir.routes');
    const { default: arsipVitalRoutes } = await import('../routes/arsip-vital.routes');
    const { default: layananArsipRoutes } = await import('../routes/layanan-arsip.routes');
    const { default: storageLocationRoutes } = await import('../routes/storage-location.routes');
    const { default: auditLogRoutes } = await import('../routes/audit-log.routes');
    const { retentionRoutes } = await import('../routes/retention.routes');
    const { notificationRoutes } = await import('../routes/notification.routes');
    const { default: searchRoutes } = await import('../routes/search.routes');
    app = express();
    app.use(express.json());
    app.use('/api/reports', reportRoutes);
    app.use('/api/distributions', distributionRoutes);
    app.use('/api/dosir', dosirRoutes);
    app.use('/api/arsip-vital', arsipVitalRoutes);
    app.use('/api/layanan-arsip', layananArsipRoutes);
    app.use('/api/storage-locations', storageLocationRoutes);
    app.use('/api/audit-log', auditLogRoutes);
    app.use('/api/retention', retentionRoutes);
    app.use('/api/notifications', notificationRoutes);
    app.use('/api/search', searchRoutes);
    app.use((error: any, _req: any, res: any, _next: any) => res.status(error?.statusCode || 500).json({ error: error?.message }));
}, 60_000);

beforeEach(() => { holder.user = { ...ADMIN }; vi.restoreAllMocks(); });

describe('page, limit, offset and daysAhead are checked before the handler runs', () => {
    it.each([
        ['/api/reports/surat-masuk?limit=1000000'],
        ['/api/reports/surat-keluar?limit=abc'],
        ['/api/reports/arsip?daysAhead=abc'],
        ['/api/reports/lending?page=0'],
        ['/api/distributions/inbox?limit=-1'],
        ['/api/distributions/outbox?page=1.5'],
        ['/api/dosir?limit=1000000'],
        ['/api/dosir?offset=-5'],
        ['/api/arsip-vital?limit=1000000'],
        ['/api/arsip-vital/due-review?daysAhead=1e999'],
        ['/api/layanan-arsip?limit=abc'],
        ['/api/storage-locations?limit=1000000'],
        ['/api/storage-locations?parentId=bukan-uuid'],
        ['/api/storage-locations?level=lantai'],
        ['/api/storage-locations?search=a&search=b'],
        ['/api/retention/candidates?limit=1000000'],
        ['/api/notifications/arsip?daysAhead=abc'],
        ['/api/reports/surat-masuk?limit=50&limit=60'],
    ])('rejects %s', async url => {
        const res = await request(app).get(url).expect(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it.each([
        ['/api/audit-log?limit=100000000'],
        ['/api/audit-log?page=-1'],
        ['/api/audit-log?entityId=abc'],
        ['/api/audit-log?userId=abc'],
    ])('rejects %s for super admin', async url => {
        holder.user = { ...SUPER_ADMIN };
        const res = await request(app).get(url).expect(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('passes a valid page to the handler unchanged', async () => {
        const { reportService } = await import('../services/report.service');
        const spy = vi.spyOn(reportService, 'getSuratMasukReport').mockResolvedValue({ data: [] } as any);
        await request(app).get('/api/reports/surat-masuk?page=2&limit=50').expect(200);
        expect(spy).toHaveBeenCalledWith(expect.objectContaining({ unitKerjaId: 'dir_bppt', page: 2, limit: 50 }));

        const { dosirService } = await import('../services/dosir.service');
        const dosir = vi.spyOn(dosirService, 'getAll').mockResolvedValue([] as any);
        // The Dosir page asks for one row more than it shows.
        await request(app).get('/api/dosir?limit=51&offset=50').expect(200);
        expect(dosir).toHaveBeenCalledWith(expect.objectContaining({ limit: 51, offset: 50 }));
    });
});

describe('global search', () => {
    it('rejects a query longer than 200 characters and malformed paging', async () => {
        await request(app).get(`/api/search?q=${'a'.repeat(201)}`).expect(400);
        await request(app).get('/api/search?q=surat&limit=1000').expect(400);
        await request(app).get('/api/search?q=surat&modules=arsip&modules=dosir').expect(400);
        expect((await request(app).get(`/api/search/suggestions?q=${'a'.repeat(201)}`).expect(200)).body.data).toEqual([]);
    });

    it.each([['a b'], ['??'], ['%_'], ['_ _ _']])('returns nothing for %j, which has no word to search for', async q => {
        // Without a word the queries would have no text predicate and return every record in scope.
        const res = await request(app).get('/api/search').query({ q }).expect(200);
        expect(res.body.data).toMatchObject({ results: [], counts: { total: 0 } });
    });

    it('searches at most eight words, each of letters and digits only', async () => {
        const { globalSearchService } = await import('../services/global-search.service');
        const terms = (globalSearchService as any).extractSearchTerms('Surat_edaran 50% "rapat" nota satu dua tiga empat lima enam tujuh delapan');
        expect(terms).toEqual(['surat', 'edaran', '50', 'rapat', 'nota', 'satu', 'dua', 'tiga']);
        expect((globalSearchService as any).extractSearchTerms('Undangan Pengukuran Tanah Café')).toEqual(['undangan', 'pengukuran', 'tanah', 'café']);
    });

    it('suggestions ask for the first rows only, without counts; full search keeps counts', async () => {
        const { globalSearchService } = await import('../services/global-search.service');
        const kosong = { results: [], counts: { surat_masuk: 0, surat_keluar: 0, arsip: 0, dosir: 0, total: 0 }, pagination: { page: 1, limit: 5, total: 0, hasMore: false } };
        const spy = vi.spyOn(globalSearchService, 'search').mockResolvedValue(kosong);
        await request(app).get('/api/search/suggestions').query({ q: 'undangan' }).expect(200);
        expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 5, withCounts: false }));
        await request(app).get('/api/search').query({ q: 'undangan' }).expect(200);
        expect(spy.mock.lastCall?.[0]).not.toHaveProperty('withCounts');
    });
});

describe('POST /api/retention/disposal-report', () => {
    it.each([
        ['a string instead of a list', { archiveIds: 'semua' }],
        ['an id that is not a UUID', { archiveIds: ['bukan-uuid'] }],
        ['more than 500 ids', { archiveIds: Array.from({ length: 501 }, (_v, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`) }],
        ['an unknown field', { archiveIds: [], semua: true }],
    ])('rejects %s', async (_case, body) => {
        const res = await request(app).post('/api/retention/disposal-report').send(body).expect(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('passes the requested ids to the report', async () => {
        const { arsipService } = await import('../services/arsip.service');
        const { auditLogService } = await import('../services/audit-log.service');
        vi.spyOn(auditLogService, 'logActionOrThrow').mockResolvedValue(undefined as any);
        const spy = vi.spyOn(arsipService, 'generateDisposalReportData').mockResolvedValue({} as any);
        const id = '20000000-0000-4000-8000-000000000001';
        await request(app).post('/api/retention/disposal-report').send({ unitKerjaId: 'dir_bppt', archiveIds: [id] }).expect(200);
        expect(spy).toHaveBeenCalledWith('dir_bppt', [id], expect.any(Array));
    });
});

describe('GET /api/users query', () => {
    it.each([['abc'], ['0'], ['1000'], ['-1']])('refuses limit=%s', async limit => {
        const { listUsersSchema } = await import('../validations/user-management.validation');
        expect(listUsersSchema.safeParse({ limit }).success).toBe(false);
    });

    it('keeps the defaults and refuses a page below one or a long search', async () => {
        const { listUsersSchema } = await import('../validations/user-management.validation');
        expect(listUsersSchema.parse({})).toMatchObject({ page: 1, limit: 20 });
        expect(listUsersSchema.parse({ page: '3', limit: '100' })).toMatchObject({ page: 3, limit: 100 });
        expect(listUsersSchema.safeParse({ page: '0' }).success).toBe(false);
        expect(listUsersSchema.safeParse({ search: 'x'.repeat(201) }).success).toBe(false);
    });
});

import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    user: {
        id: 'user-1',
        email: 'user@example.test',
        name: 'Test User',
        role: 'staff',
        unitKerjaId: 'unit-a' as string | null,
    },
    service: {
        findById: vi.fn(),
        updateStatus: vi.fn(),
        addItems: vi.fn(),
        removeItems: vi.fn(),
        deleteBatch: vi.fn(),
        getCandidates: vi.fn(),
        findAll: vi.fn(),
        create: vi.fn(),
        recoverInactiveTransfer: vi.fn(),
        getExecutionOptions: vi.fn(),
        uploadExecutionEvidence: vi.fn(),
    },
    print: {
        generateDaftarArsipAktif: vi.fn(),
        generateDaftarArsipInaktif: vi.fn(),
        generateDaftarUsulMusnah: vi.fn(),
        generateDaftarUsulPindah: vi.fn(),
        generateDaftarUsulSerah: vi.fn(),
        generateBeritaAcara: vi.fn(),
        generateBeritaAcaraPemindahan: vi.fn(),
        generateBeritaAcaraPemusnahan: vi.fn(),
        generateBeritaAcaraAlihMedia: vi.fn(),
        generateBeritaAcaraPenyerahan: vi.fn(),
        generateSuratPermohonanPenyerahan: vi.fn(),
    },
}));

vi.mock('../middlewares/auth.middleware.js', () => ({
    authMiddleware: (req: any, _res: any, next: any) => {
        req.user = { ...mocks.user };
        next();
    },
}));

vi.mock('../middlewares/role.middleware.js', () => ({
    canWriteMiddleware: () => (_req: any, _res: any, next: any) => next(),
    permissionMiddleware: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../middlewares/validate.middleware.js', () => ({
    validateBody: () => (_req: any, _res: any, next: any) => next(),
    validateQuery: () => (_req: any, _res: any, next: any) => next(),
    uuidParamValidator: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../middlewares/rate-limiter.middleware.js', () => ({
    exportLimiter: (_req: any, _res: any, next: any) => next(),
    sensitiveLimiter: (_req: any, _res: any, next: any) => next(),
    uploadLimiter: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../services/export-audit.js', () => ({
    auditExport: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../services/penyusutan.service.js', () => ({
    penyusutanService: mocks.service,
}));

vi.mock('../services/print-template.service.js', () => ({
    printTemplateService: mocks.print,
}));

const { default: penyusutanRouter } = await import('../routes/penyusutan.routes.js');

const app = express();
app.use(express.json());
app.use('/penyusutan', penyusutanRouter);

const batchPrintCases = [
    ['/penyusutan/batch-1/print/usul-musnah', 'generateDaftarUsulMusnah'],
    ['/penyusutan/batch-1/print/usul-pindah', 'generateDaftarUsulPindah'],
    ['/penyusutan/batch-1/print/usul-serah', 'generateDaftarUsulSerah'],
    ['/penyusutan/batch-1/print/berita-acara', 'generateBeritaAcara'],
    ['/penyusutan/batch-1/print/berita-acara-pemindahan', 'generateBeritaAcaraPemindahan'],
    ['/penyusutan/batch-1/print/berita-acara-pemusnahan', 'generateBeritaAcaraPemusnahan'],
    ['/penyusutan/batch-1/print/berita-acara-alih-media', 'generateBeritaAcaraAlihMedia'],
    ['/penyusutan/batch-1/print/berita-acara-penyerahan', 'generateBeritaAcaraPenyerahan'],
    ['/penyusutan/batch-1/print/surat-permohonan-penyerahan', 'generateSuratPermohonanPenyerahan'],
] as const;

describe('penyusutan batch unit scoping', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        Object.assign(mocks.user, { role: 'staff', unitKerjaId: 'unit-a' });
        mocks.service.findById.mockResolvedValue({ id: 'batch-1', unitKerjaId: 'unit-a' });
        mocks.service.updateStatus.mockResolvedValue({ id: 'batch-1', status: 'proposed' });
        mocks.service.addItems.mockResolvedValue({ added: 1 });
        mocks.service.removeItems.mockResolvedValue({ removed: 1 });
        mocks.service.deleteBatch.mockResolvedValue({ deleted: true });
        mocks.service.findAll.mockResolvedValue({
            data: [],
            pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
        });
        mocks.service.create.mockResolvedValue({ id: 'batch-new', status: 'draft' });
        for (const method of Object.keys(mocks.print)) {
            mocks.print[method as keyof typeof mocks.print].mockResolvedValue(Buffer.from('%PDF-1.4'));
        }
    });

    it('passes the assigned staff unit to every batch read and mutation', async () => {
        await request(app).get('/penyusutan/batch-1?unitKerjaId=unit-b').expect(200);
        await request(app).put('/penyusutan/batch-1/status').send({ catatan: 'usulkan' }).expect(200);
        await request(app).post('/penyusutan/batch-1/items').send({ arsipIds: ['arsip-1'] }).expect(200);
        await request(app).delete('/penyusutan/batch-1/items').send({ arsipIds: ['arsip-1'] }).expect(200);
        await request(app).delete('/penyusutan/batch-1').expect(200);

        expect(mocks.service.findById).toHaveBeenCalledWith('batch-1', 'unit-a', ['biasa']);
        expect(mocks.service.updateStatus).toHaveBeenCalledWith(
            'batch-1',
            expect.objectContaining({
                catatan: 'usulkan',
                user: expect.objectContaining({ id: 'user-1', role: 'staff', unitKerjaId: 'unit-a' }),
            }),
            'unit-a',
            ['biasa'],
        );
        const auditContext = expect.objectContaining({
            userId: 'user-1',
            userEmail: 'user@example.test',
        });
        expect(mocks.service.addItems).toHaveBeenCalledWith(
            'batch-1', ['arsip-1'], 'unit-a', ['biasa'], auditContext,
            expect.objectContaining({ id: 'user-1', role: 'staff', unitKerjaId: 'unit-a' }),
        );
        expect(mocks.service.removeItems).toHaveBeenCalledWith(
            'batch-1', ['arsip-1'], 'unit-a', ['biasa'], auditContext,
            expect.objectContaining({ id: 'user-1', role: 'staff', unitKerjaId: 'unit-a' }),
        );
        expect(mocks.service.deleteBatch).toHaveBeenCalledWith(
            'batch-1', 'unit-a', ['biasa'], auditContext,
            expect.objectContaining({ id: 'user-1', role: 'staff', unitKerjaId: 'unit-a' }),
        );
    });

    it('passes execution evidence and manual recovery reasons with the assigned unit', async () => {
        const executionEvidence = { performedAt: '2026-09-11T00:00:00Z' };
        await request(app).put('/penyusutan/batch-1/status').send({ executionEvidence }).expect(200);
        expect(mocks.service.updateStatus).toHaveBeenCalledWith('batch-1', expect.objectContaining({ executionEvidence }), 'unit-a', ['biasa']);
        await request(app).post('/penyusutan/batch-1/recover-transfer?unitKerjaId=unit-b').send({ reason: 'Reviewed historical transfer proof.' }).expect(200);
        expect(mocks.service.recoverInactiveTransfer).toHaveBeenCalledWith('batch-1', 'Reviewed historical transfer proof.',
            expect.objectContaining({ id: 'user-1' }), 'unit-a', ['biasa']);
    });

    it('rejects an unauthorized or forged evidence upload before storage', async () => {
        const archiveId = '00000000-0000-4000-8000-000000000001';
        await request(app).post('/penyusutan/batch-1/evidence').field('arsipId', archiveId)
            .attach('file', Buffer.from('%PDF-1.7 test'), { filename: 'bukti.pdf', contentType: 'application/pdf' }).expect(403);
        mocks.user.role = 'super_admin';
        await request(app).post('/penyusutan/batch-1/evidence?unitKerjaId=unit-a').field('arsipId', archiveId)
            .attach('file', Buffer.from('not a PDF'), { filename: 'bukti.pdf', contentType: 'application/pdf' }).expect(400);
        expect(mocks.service.uploadExecutionEvidence).not.toHaveBeenCalled();
    });

    it('uploads signed evidence into quarantine without exposing storage locators', async () => {
        mocks.user.role = 'super_admin';
        mocks.service.uploadExecutionEvidence.mockResolvedValue({ id: 'att-1', fileName: 'bukti.pdf',
            malwareScanStatus: 'not_scanned', integrityStatus: 'baseline_recorded', fileUrl: 'private-secret-locator' });
        const result = await request(app).post('/penyusutan/batch-1/evidence?unitKerjaId=unit-a')
            .field('arsipId', '00000000-0000-4000-8000-000000000001')
            .attach('file', Buffer.from('%PDF-1.7 test'), { filename: 'bukti.pdf', contentType: 'application/pdf' }).expect(201);
        expect(result.body.data).toMatchObject({ malwareScanStatus: 'not_scanned' });
        expect(result.body.data).not.toHaveProperty('fileUrl');
    });

    it('fails closed before creating a legacy permanent-transfer batch', async () => {
        await request(app)
            .post('/penyusutan')
            .send({
                unitKerjaId: 'unit-a',
                jenisPenyusutan: 'penyerahan',
                arsipIds: ['arsip-1'],
            })
            .expect(409)
            .expect(({ body }) => {
                expect(body.error).toMatch(/Tata Kelola Retensi.*permanent-transfers/i);
            });

        expect(mocks.service.create).not.toHaveBeenCalled();
    });

    it('passes the assigned staff unit to every batch print generator', async () => {
        for (const [path] of batchPrintCases) {
            await request(app).get(`${path}?unitKerjaId=unit-b`).expect(200);
        }

        for (const [, method] of batchPrintCases) {
            expect(mocks.print[method]).toHaveBeenCalledWith('batch-1', 'unit-a', ['biasa']);
        }
    });

    it('requires and applies a concrete unit selected by super_admin', async () => {
        Object.assign(mocks.user, { role: 'super_admin', unitKerjaId: null });

        await request(app).get('/penyusutan/batch-1').expect(400);
        await request(app).get('/penyusutan/batch-1/print/usul-musnah').expect(400);
        await request(app).get('/penyusutan/batch-1?unitKerjaId=unit-b').expect(200);
        await request(app).get('/penyusutan/batch-1/print/usul-musnah?unitKerjaId=unit-b').expect(200);

        const classifications = ['biasa', 'terbatas', 'rahasia', 'sangat_rahasia'];
        expect(mocks.service.findById).toHaveBeenCalledWith('batch-1', 'unit-b', classifications);
        expect(mocks.print.generateDaftarUsulMusnah).toHaveBeenCalledWith('batch-1', 'unit-b', classifications);
    });

    it.each([
        ['admin_dirjen', 'unexpected-unit', 'ditjen'],
        ['admin_sesditjen', 'unexpected-unit', 'sesditjen'],
        ['auditor', 'audit-unit', 'audit-unit'],
    ])('resolves %s to its authorised record scope', async (role, assignedUnit, expectedScope) => {
        Object.assign(mocks.user, { role, unitKerjaId: assignedUnit });

        await request(app).get('/penyusutan/batch-1?unitKerjaId=unit-b').expect(200);

        expect(mocks.service.findById).toHaveBeenCalledWith(
            'batch-1',
            expectedScope,
            role === 'auditor' ? ['biasa'] : ['biasa', 'terbatas'],
        );
    });

    it.each([
        ['admin_dirjen', null, 'ditjen'],
        ['admin_sesditjen', 'stale-unit', 'sesditjen'],
    ])('forces %s list/create operations to the fixed role mandate', async (
        role, assignedUnit, expectedScope,
    ) => {
        Object.assign(mocks.user, { role, unitKerjaId: assignedUnit });

        await request(app).get('/penyusutan?unitKerjaId=unit-client').expect(200);
        await request(app)
            .post('/penyusutan')
            .send({
                unitKerjaId: 'unit-client',
                jenisPenyusutan: 'pemusnahan',
                arsipIds: ['arsip-1'],
            })
            .expect(201);

        expect(mocks.service.findAll).toHaveBeenCalledWith(expect.objectContaining({
            unitKerjaId: expectedScope,
        }));
        expect(mocks.service.create).toHaveBeenCalledWith(expect.objectContaining({
            unitKerjaId: expectedScope,
            actor: expect.objectContaining({ id: mocks.user.id, role: mocks.user.role }),
        }));
    });

    it('fails closed for a non-super user without an assigned unit', async () => {
        Object.assign(mocks.user, { role: 'auditor', unitKerjaId: null });
        await request(app).get('/penyusutan/batch-1?unitKerjaId=unit-b').expect(403);
        await request(app).get('/penyusutan/batch-1/print/usul-musnah?unitKerjaId=unit-b').expect(403);

        expect(mocks.service.findById).not.toHaveBeenCalled();
        expect(mocks.print.generateDaftarUsulMusnah).not.toHaveBeenCalled();
    });
});

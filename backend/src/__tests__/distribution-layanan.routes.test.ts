import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError, ConflictError, ValidationError } from '../utils/errors.js';
import { publicErrorResponse, publicErrorStatus } from '../utils/public-error.js';

const mocks = vi.hoisted(() => ({
    user: {
        id: 'user-1',
        email: 'user@example.test',
        name: 'Test User',
        role: 'staff',
        unitKerjaId: 'unit-a' as string | null,
    },
    distribution: {
        getDistributableUnits: vi.fn(),
        findInbox: vi.fn(),
        findOutbox: vi.fn(),
        getStats: vi.fn(),
        getHistoryBySurat: vi.fn(),
        findById: vi.fn(),
        distribute: vi.fn(),
        distributeMany: vi.fn(),
        receive: vi.fn(),
        process: vi.fn(),
        reject: vi.fn(),
        kandidatPenyelesaian: vi.fn(),
        samarkan: vi.fn(),
    },
    layanan: {
        findAll: vi.fn(),
        findById: vi.fn(),
        create: vi.fn(),
        updateStatus: vi.fn(),
    },
    recordAccess: {
        check: vi.fn(),
        checkRead: vi.fn(),
    },
    audit: { logAction: vi.fn(), logActionOrThrow: vi.fn() },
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
    roleMiddleware: (allowedRoles: string[]) => (req: any, res: any, next: any) => {
        const staffHierarchy = ['super_admin', 'admin_dirjen', 'admin_sesditjen', 'staff'];
        if (allowedRoles.includes('staff') && staffHierarchy.includes(req.user?.role)) return next();
        if (allowedRoles.includes(req.user?.role)) return next();
        return res.status(403).json({ error: 'Forbidden' });
    },
}));

vi.mock('../middlewares/validate.middleware.js', () => ({
    validateBody: () => (_req: any, _res: any, next: any) => next(),
    validateQuery: () => (_req: any, _res: any, next: any) => next(),
    validateIdParam: () => (_req: any, _res: any, next: any) => next(),
    uuidParamValidator: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../services/distribution.service.js', () => ({
    distributionService: mocks.distribution,
    PESAN_BELUM_DAPAT_MEMBACA: 'Surat belum dapat Anda baca. Ajukan akses atau hubungi TU sebelum menindaklanjuti disposisi.',
}));

vi.mock('../services/layanan-arsip.service.js', () => ({
    layananArsipService: mocks.layanan,
}));

vi.mock('../services/record-access.service.js', () => ({
    recordAccessService: mocks.recordAccess,
    allowedSecurityClassifications: () => ['biasa'],
    isAllowedForClassification: () => true,
}));

vi.mock('../services/audit-log.service.js', () => ({
    default: mocks.audit,
    auditLogService: mocks.audit,
}));

const { default: distributionRouter } = await import('../routes/distribution.routes.js');
const { default: layananRouter } = await import('../routes/layanan-arsip.routes.js');

const app = express();
app.use(express.json());
app.use('/distributions', distributionRouter);
app.use('/layanan-arsip', layananRouter);
app.use((error: unknown, _req: any, res: any, _next: any) => {
    res.status(publicErrorStatus(error)).json(publicErrorResponse(error, 'distribution-fault-test'));
});

describe('distribution route unit scoping', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        Object.assign(mocks.user, { role: 'staff', unitKerjaId: 'unit-a' });
        mocks.distribution.findInbox.mockResolvedValue({ data: [], pagination: {} });
        mocks.distribution.findOutbox.mockResolvedValue({ data: [], pagination: {} });
        mocks.distribution.getStats.mockResolvedValue({ inbox: {}, outbox: {} });
        mocks.distribution.getHistoryBySurat.mockResolvedValue([{ id: 'dist-1' }]);
        mocks.distribution.findById.mockResolvedValue({
            id: 'dist-1',
            surat: {
                id: 'surat-1',
                filePath: 'blob:https://private-storage.example/internal.pdf',
            },
        });
        mocks.distribution.distribute.mockResolvedValue({ id: 'dist-1' });
        mocks.distribution.distributeMany.mockResolvedValue([{ id: 'dist-1' }]);
        mocks.distribution.receive.mockResolvedValue({ id: 'dist-1', status: 'received' });
        mocks.distribution.process.mockResolvedValue({ id: 'dist-1', status: 'processed' });
        mocks.distribution.reject.mockResolvedValue({ id: 'dist-1', status: 'rejected' });
        mocks.recordAccess.check.mockResolvedValue({
            exists: true,
            allowed: true,
            unitKerjaId: 'unit-a',
            classification: 'biasa',
        });
        mocks.recordAccess.checkRead.mockResolvedValue({ exists: true, allowed: true, unitKerjaId: 'unit-a', via: 'owner' });
        mocks.distribution.kandidatPenyelesaian.mockResolvedValue([]);
        mocks.distribution.samarkan.mockImplementation((row: any) => ({ id: row.id, masked: true, suratMasukId: null, surat: { id: null, perihal: null, label: 'Dikecualikan' } }));
        mocks.audit.logActionOrThrow.mockResolvedValue(undefined);
    });

    it('forces list and statistics queries to the caller unit', async () => {
        await request(app).get('/distributions/inbox?unitKerjaId=unit-b').expect(200);
        await request(app).get('/distributions/outbox?unitKerjaId=unit-b').expect(200);
        await request(app).get('/distributions/stats?unitKerjaId=unit-b').expect(200);

        expect(mocks.distribution.findInbox).toHaveBeenCalledWith('unit-a', expect.objectContaining({ lewatBatas: false }), expect.objectContaining({ id: 'user-1' }));
        expect(mocks.distribution.findOutbox).toHaveBeenCalledWith('unit-a', expect.any(Object), ['biasa']);
        expect(mocks.distribution.getStats).toHaveBeenCalledWith('unit-a', ['biasa']);
    });

    it('passes participant scope to detail, history, and every target-unit write', async () => {
        await request(app).get('/distributions/dist-1?unitKerjaId=unit-b').expect(200);
        await request(app).get('/distributions/surat/surat-1?unitKerjaId=unit-b').expect(200);
        await request(app).put('/distributions/dist-1/receive').expect(200);
        await request(app).put('/distributions/dist-1/process').send({}).expect(200);
        await request(app).put('/distributions/dist-1/reject').send({ reason: 'Bukan unit tujuan' }).expect(200);

        expect(mocks.distribution.findById).toHaveBeenCalledWith('dist-1', 'unit-a');
        expect(mocks.distribution.getHistoryBySurat).toHaveBeenCalledWith('surat-1', 'unit-a');
        expect(mocks.distribution.receive).toHaveBeenCalledWith(
            'dist-1', 'user-1', 'unit-a', expect.objectContaining({ userId: 'user-1' }),
        );
        expect(mocks.distribution.process).toHaveBeenCalledWith(
            'dist-1', 'unit-a', expect.objectContaining({ userId: 'user-1' }), {}, expect.objectContaining({ id: 'user-1' }),
        );
        expect(mocks.distribution.reject).toHaveBeenCalledWith(
            'dist-1', 'Bukan unit tujuan', 'unit-a', expect.objectContaining({ userId: 'user-1' }),
        );
    });

    it('requires a concrete unit for super_admin writes and narrows every action to it', async () => {
        Object.assign(mocks.user, { role: 'super_admin', unitKerjaId: null });

        await request(app).get('/distributions/dist-1').expect(200);
        await request(app).put('/distributions/dist-1/process').expect(400);
        await request(app).put('/distributions/dist-1/process?unitKerjaId=unit-b').send({}).expect(200);

        expect(mocks.distribution.findById).toHaveBeenCalledWith('dist-1', 'unit-b');
        expect(mocks.distribution.process).toHaveBeenCalledWith(
            'dist-1', 'unit-b', expect.objectContaining({ userId: 'user-1' }), {}, expect.objectContaining({ id: 'user-1' }),
        );
    });

    it('replaces the nested letter storage locator with an authenticated endpoint', async () => {
        const response = await request(app).get('/distributions/dist-1').expect(200);

        expect(response.body.data.surat).toMatchObject({
            id: 'surat-1',
            hasFile: true,
            filePath: '/api/files/surat_masuk/surat-1',
        });
        expect(JSON.stringify(response.body)).not.toContain('private-storage.example');
    });

    it('rejects processing when the service reports an invalid previous state', async () => {
        mocks.distribution.process.mockRejectedValue(
            new ValidationError('Distribution hanya dapat diproses setelah diterima'),
        );

        await request(app).put('/distributions/dist-1/process').expect(400);
    });

    it.each(['distributeMany', 'receive', 'process', 'reject'] as const)('sanitizes %s errors regardless of misleading domain keywords', async action => {
        mocks.recordAccess.check.mockResolvedValue({ exists: true, allowed: true, mutable: true, unitKerjaId: 'unit-a' });
        for (const keyword of ['Invalid', 'sudah didistribusikan sudah diproses tidak bisa', 'not found']) {
            const marker = `${keyword}: SYNTHETIC_DISTRIBUTION_DATABASE_SECRET`;
            mocks.distribution[action].mockRejectedValueOnce(new Error(marker));
            const response = action === 'distributeMany' ? await request(app).post('/distributions').send({ suratMasukId: 'surat-1', sourceUnitId: 'unit-a', targetUnitId: 'unit-b' })
                : await request(app).put(`/distributions/dist-1/${action}`).send({ reason: 'Bukan unit tujuan' });
            expect(response.status).toBe(500);
            expect(response.body).toMatchObject({ code: 'INTERNAL_ERROR', requestId: 'distribution-fault-test' });
            expect(response.text).not.toContain(marker);
        }
    });

    it('preserves typed missing-record and workflow failures after the route preflight', async () => {
        mocks.distribution.receive.mockRejectedValueOnce(new AppError('Distribution not found', 404));
        const missing = await request(app).put('/distributions/dist-1/receive');
        expect(missing.status).toBe(404);
        expect(missing.body).toMatchObject({ code: 'NOT_FOUND', message: 'Distribution not found' });
        mocks.distribution.reject.mockRejectedValueOnce(new ConflictError('Disposisi ini sudah diselesaikan atau ditolak, jadi tidak dapat ditolak lagi. Muat ulang daftar.'));
        const conflict = await request(app).put('/distributions/dist-1/reject').send({ reason: 'Bukan unit tujuan' });
        expect(conflict.status).toBe(409);
        expect(conflict.body).toMatchObject({ code: 'CONFLICT', message: 'Disposisi ini sudah diselesaikan atau ditolak, jadi tidak dapat ditolak lagi. Muat ulang daftar.' });
    });

    it('hides record existence and denies writes for a non-super user without a unit', async () => {
        Object.assign(mocks.user, { role: 'auditor', unitKerjaId: null });
        mocks.distribution.findById.mockResolvedValue(null);
        mocks.distribution.process.mockRejectedValue(new AppError('Distribution not found', 404));

        await request(app).get('/distributions/dist-1?unitKerjaId=unit-b').expect(404);
        await request(app).put('/distributions/dist-1/process?unitKerjaId=unit-b').expect(403);

        expect(mocks.distribution.findById).toHaveBeenCalledWith('dist-1', '');
        expect(mocks.distribution.process).not.toHaveBeenCalled();
    });

    it('menolak Terima untuk surat yang belum dapat dibaca, tetapi Tolak tetap diizinkan', async () => {
        mocks.recordAccess.checkRead.mockResolvedValue({ exists: true, allowed: false, unitKerjaId: 'sesditjen' });
        const terima = await request(app).put('/distributions/dist-1/receive').expect(403);
        expect(terima.body.error).toBe('Surat belum dapat Anda baca. Ajukan akses atau hubungi TU sebelum menindaklanjuti disposisi.');
        await request(app).put('/distributions/dist-1/reject').send({ reason: 'Bukan unit tujuan' }).expect(200);
        expect(mocks.distribution.receive).not.toHaveBeenCalled();
        expect(mocks.recordAccess.checkRead).toHaveBeenCalledWith(expect.objectContaining({ id: 'user-1' }), 'surat_masuk', 'surat-1');
    });

    it('A-I1: respons Tolak disamarkan bila surat induk tidak dapat dibaca pemanggil', async () => {
        mocks.recordAccess.checkRead.mockResolvedValue({ exists: true, allowed: false, unitKerjaId: 'sesditjen' });
        mocks.distribution.reject.mockResolvedValue({
            id: 'dist-1', status: 'rejected', suratMasukId: 'surat-1', instruction: 'Instruksi rahasia', rejectionReason: 'Bukan unit tujuan',
        });
        const res = await request(app).put('/distributions/dist-1/reject').send({ reason: 'Bukan unit tujuan' }).expect(200);
        expect(mocks.distribution.samarkan).toHaveBeenCalledWith(expect.objectContaining({ id: 'dist-1', suratMasukId: 'surat-1' }));
        expect(res.body.data).toMatchObject({ id: 'dist-1', masked: true, suratMasukId: null });
        expect(res.text).not.toContain('surat-1');
        expect(res.text).not.toContain('Instruksi rahasia');
    });

    it('A-I1: respons Tolak tetap utuh bila surat induk dapat dibaca', async () => {
        mocks.distribution.reject.mockResolvedValue({ id: 'dist-1', status: 'rejected', suratMasukId: 'surat-1', instruction: 'Mohon hadir' });
        const res = await request(app).put('/distributions/dist-1/reject').send({ reason: 'Bukan unit tujuan' }).expect(200);
        expect(res.body.data).toMatchObject({ suratMasukId: 'surat-1', instruction: 'Mohon hadir' });
        expect(mocks.distribution.samarkan).not.toHaveBeenCalled();
    });

    it('N-3: checkRead yang gagal setelah Tolak ter-commit mengembalikan bentuk tersamar, bukan 500', async () => {
        mocks.recordAccess.checkRead.mockRejectedValueOnce(new Error('koneksi putus'));
        mocks.distribution.reject.mockResolvedValue({ id: 'dist-1', status: 'rejected', suratMasukId: 'surat-1', instruction: 'Instruksi rahasia' });
        const res = await request(app).put('/distributions/dist-1/reject').send({ reason: 'Bukan unit tujuan' }).expect(200);
        expect(mocks.distribution.reject).toHaveBeenCalledTimes(1);
        expect(res.body.data).toMatchObject({ id: 'dist-1', masked: true, suratMasukId: null });
        expect(res.text).not.toContain('surat-1');
        expect(res.text).not.toContain('Instruksi rahasia');
    });

    it('lewatBatas=true diteruskan ke kotak disposisi', async () => {
        await request(app).get('/distributions/inbox?lewatBatas=true').expect(200);
        expect(mocks.distribution.findInbox).toHaveBeenCalledWith('unit-a', expect.objectContaining({ lewatBatas: true }), expect.anything());
    });

    it('GET /:id menyamarkan disposisi bila surat induk tidak dapat dibaca, tanpa audit (C-1)', async () => {
        mocks.recordAccess.checkRead.mockResolvedValue({ exists: true, allowed: false, via: 'peserta' });
        const response = await request(app).get('/distributions/dist-1').expect(200);
        expect(response.body.data).toMatchObject({ id: 'dist-1', masked: true, suratMasukId: null, surat: { id: null, perihal: null } });
        expect(JSON.stringify(response.body)).not.toContain('surat-1');
        expect(mocks.recordAccess.checkRead).toHaveBeenCalledWith(expect.objectContaining({ id: 'user-1' }), 'surat_masuk', 'surat-1');
        expect(mocks.audit.logActionOrThrow).not.toHaveBeenCalled();
    });

    it('GET /:id lewat jalur non-pemilik mengaudit view_via_rangkaian (C-1)', async () => {
        mocks.recordAccess.checkRead.mockResolvedValue({ exists: true, allowed: true, via: 'peserta', rangkaianId: 'rs-1', grantId: 'g-1' });
        await request(app).get('/distributions/dist-1').expect(200);
        expect(mocks.audit.logActionOrThrow).toHaveBeenCalledTimes(1);
        expect(mocks.audit.logActionOrThrow).toHaveBeenCalledWith(expect.objectContaining({
            userId: 'user-1', action: 'view_via_rangkaian', entityType: 'surat_masuk', entityId: 'surat-1',
            changes: { via: 'peserta', rangkaianId: 'rs-1', grantId: 'g-1', distribusiId: 'dist-1' },
        }));
    });

    it('GET /:id sebagai pemilik tidak menulis audit view', async () => {
        const response = await request(app).get('/distributions/dist-1').expect(200);
        expect(mocks.audit.logActionOrThrow).not.toHaveBeenCalled();
        // Cabang terbaca eksplisit masked:false (carry-forward akses 2).
        expect(response.body.data.masked).toBe(false);
    });

    it('GET /:id/kandidat-penyelesaian memakai unit konkret dan pengguna pemanggil', async () => {
        mocks.distribution.kandidatPenyelesaian.mockResolvedValue([{ id: 'sk-1', nomorSurat: 'ND-1', perihal: 'Balasan', tanggalSurat: '2026-09-20' }]);
        const response = await request(app).get('/distributions/dist-1/kandidat-penyelesaian?unitKerjaId=unit-b').expect(200);
        expect(response.body).toEqual({ success: true, data: [{ id: 'sk-1', nomorSurat: 'ND-1', perihal: 'Balasan', tanggalSurat: '2026-09-20' }] });
        expect(mocks.distribution.kandidatPenyelesaian).toHaveBeenCalledWith('dist-1', 'unit-a', expect.objectContaining({ id: 'user-1' }));
    });

    it('riwayat disposisi terbuka untuk unit tujuan, dibatasi ke unitnya sendiri', async () => {
        mocks.recordAccess.checkRead.mockResolvedValue({ exists: true, allowed: true, unitKerjaId: 'sesditjen', via: 'peserta' });
        mocks.distribution.getHistoryBySurat.mockResolvedValue([{ distribution: { id: 'dist-1' }, targetUnit: { id: 'unit-a', name: 'Unit A' } }]);

        await request(app).get('/distributions/surat/surat-1').expect(200);

        expect(mocks.recordAccess.checkRead).toHaveBeenCalledWith(expect.objectContaining({ id: 'user-1' }), 'surat_masuk', 'surat-1');
        expect(mocks.distribution.getHistoryBySurat).toHaveBeenCalledWith('surat-1', 'unit-a');
    });

    it('riwayat disposisi untuk pengawas memakai cakupan unit pencatat', async () => {
        mocks.recordAccess.checkRead.mockResolvedValue({ exists: true, allowed: true, unitKerjaId: 'sesditjen', via: 'pengawas' });
        mocks.distribution.getHistoryBySurat.mockResolvedValue([{ distribution: { id: 'dist-1' }, targetUnit: { id: 'unit-b', name: 'Unit B' } }]);

        await request(app).get('/distributions/surat/surat-1').expect(200);

        expect(mocks.distribution.getHistoryBySurat).toHaveBeenCalledWith('surat-1', 'sesditjen');
    });

    it('riwayat disposisi surat tersamar tetap 404 tanpa menyentuh layanan', async () => {
        mocks.recordAccess.checkRead.mockResolvedValue({ exists: true, allowed: false, masked: true, unitKerjaId: 'sesditjen', via: 'peserta' });
        mocks.distribution.getHistoryBySurat.mockClear();

        await request(app).get('/distributions/surat/surat-1').expect(404);

        expect(mocks.distribution.getHistoryBySurat).not.toHaveBeenCalled();
    });

    it('returns 404 when no scoped distribution history is visible', async () => {
        mocks.distribution.getHistoryBySurat.mockResolvedValue([]);

        await request(app).get('/distributions/surat/foreign-surat').expect(404);

        expect(mocks.distribution.getHistoryBySurat).toHaveBeenCalledWith('foreign-surat', 'unit-a');
    });
});

describe('layanan arsip route unit scoping', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        Object.assign(mocks.user, { role: 'staff', unitKerjaId: 'unit-a' });
        mocks.layanan.findAll.mockResolvedValue({ data: [], total: 0 });
        mocks.layanan.findById.mockResolvedValue({ id: 'layanan-1', status: 'diajukan' });
        mocks.layanan.create.mockResolvedValue({ id: 'layanan-1', status: 'diajukan' });
        mocks.layanan.updateStatus.mockResolvedValue({ id: 'layanan-1', status: 'diproses' });
    });

    it('limits staff lists and details to their own request in their unit', async () => {
        await request(app).get('/layanan-arsip?unitKerjaId=unit-b').expect(200);
        await request(app).get('/layanan-arsip/layanan-1?unitKerjaId=unit-b').expect(200);

        expect(mocks.layanan.findAll).toHaveBeenCalledWith(
            expect.objectContaining({ userId: 'user-1' }),
            'unit-a',
            ['biasa'],
        );
        expect(mocks.layanan.findById).toHaveBeenCalledWith('layanan-1', {
            unitScope: 'unit-a', requesterId: 'user-1', canReviewUnit: false,
            securityClassifications: ['biasa'],
        });
    });

    it('scopes reviewer lists, details, and status updates to the reviewer unit', async () => {
        Object.assign(mocks.user, { role: 'admin_dirjen', unitKerjaId: 'ditjen' });

        await request(app).get('/layanan-arsip?unitKerjaId=unit-b').expect(200);
        await request(app).post('/layanan-arsip/layanan-1/status').send({ status: 'diproses', notes: 'Verifikasi' }).expect(200);

        expect(mocks.layanan.findAll).toHaveBeenCalledWith(
            expect.not.objectContaining({ userId: expect.anything() }),
            'ditjen',
            ['biasa'],
        );
        expect(mocks.layanan.findById).toHaveBeenCalledWith('layanan-1', {
            unitScope: 'ditjen', requesterId: 'user-1', canReviewUnit: true,
            securityClassifications: ['biasa'],
        });
        expect(mocks.layanan.updateStatus).toHaveBeenCalledWith(
            'layanan-1', 'diproses', 'user-1', 'Verifikasi', 'ditjen', 'diajukan',
            ['biasa'],
            expect.objectContaining({ userId: 'user-1', userEmail: 'user@example.test' }),
        );
    });

    it('passes archive unit scope when creating a service request', async () => {
        await request(app).post('/layanan-arsip').send({
            arsipId: 'arsip-1', jenisLayanan: 'penggandaan', keperluan: 'Bukti',
        }).expect(201);

        expect(mocks.layanan.create).toHaveBeenCalledWith(
            expect.objectContaining({ arsipId: 'arsip-1', diajukanOleh: 'user-1', status: 'diajukan' }),
            'unit-a',
            ['biasa'],
            expect.objectContaining({ userId: 'user-1', userEmail: 'user@example.test' }),
        );
    });

    it('allows staff to create/read their own request but forbids status mutation', async () => {
        await request(app).post('/layanan-arsip').send({
            arsipId: 'arsip-1', jenisLayanan: 'penggandaan', keperluan: 'Bukti',
        }).expect(201);
        await request(app).get('/layanan-arsip/layanan-1').expect(200);
        await request(app)
            .post('/layanan-arsip/layanan-1/status')
            .send({ status: 'diproses' })
            .expect(403);
        expect(mocks.layanan.updateStatus).not.toHaveBeenCalled();
    });

    it('keeps auditors read-only when service requests are created', async () => {
        Object.assign(mocks.user, { role: 'auditor', unitKerjaId: 'unit-a' });

        await request(app).post('/layanan-arsip').send({
            arsipId: 'arsip-1', jenisLayanan: 'penggandaan', keperluan: 'Bukti',
        }).expect(403);

        expect(mocks.layanan.create).not.toHaveBeenCalled();
    });

    it('uses all-unit scope only for a super_admin reviewer', async () => {
        Object.assign(mocks.user, { role: 'super_admin', unitKerjaId: null });

        await request(app).get('/layanan-arsip/layanan-1').expect(200);

        expect(mocks.layanan.findById).toHaveBeenCalledWith('layanan-1', {
            unitScope: null, requesterId: 'user-1', canReviewUnit: true,
            securityClassifications: ['biasa'],
        });
    });

    it('fails closed with 404 when a request is outside the resolved unit scope', async () => {
        Object.assign(mocks.user, { role: 'auditor', unitKerjaId: null });
        mocks.layanan.findById.mockResolvedValue(null);

        await request(app).get('/layanan-arsip/foreign-request?unitKerjaId=unit-b').expect(404);

        expect(mocks.layanan.findById).toHaveBeenCalledWith('foreign-request', {
            unitScope: '', requesterId: 'user-1', canReviewUnit: true,
            securityClassifications: ['biasa'],
        });
    });
});

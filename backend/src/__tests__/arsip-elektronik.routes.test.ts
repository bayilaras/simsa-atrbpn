import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    service: { findById: vi.fn(), create: vi.fn(), verify: vi.fn() },
    check: vi.fn(),
}));

vi.mock('../config/database', () => ({
    db: new Proxy({}, { get() { throw new Error('basis data tidak boleh disentuh'); } }),
}));
vi.mock('../middlewares/auth.middleware.js', () => ({
    authMiddleware: (req: any, _res: any, next: any) => {
        req.user = { id: '10000000-0000-4000-8000-000000000003', email: 'admin@example.test', role: 'admin_unit', unitKerjaId: 'dir_bppt' };
        next();
    },
}));
vi.mock('../middlewares/role.middleware.js', () => ({
    permissionMiddleware: () => (_req: any, _res: any, next: any) => next(),
}));
vi.mock('../services/arsip-elektronik.service.js', () => ({ arsipElektronikService: state.service }));
vi.mock('../services/record-access.service.js', () => ({
    allowedSecurityClassifications: () => ['biasa'],
    recordAccessService: { check: state.check },
}));

const { default: router } = await import('../routes/arsip-elektronik.routes.js');
const app = express();
app.use(express.json());
app.use('/api/arsip-elektronik', router);
app.use((error: any, _req: any, res: any, _next: any) => res.status(error?.statusCode ?? 500).json({ error: error?.message }));

const ARSIP = '20000000-0000-4000-8000-000000000001';
const BERKAS = '20000000-0000-4000-8000-000000000002';
const REKAMAN = '20000000-0000-4000-8000-000000000003';

beforeEach(() => {
    vi.clearAllMocks();
    state.check.mockResolvedValue({ exists: true, allowed: true, mutable: true });
    state.service.findById.mockResolvedValue({ id: REKAMAN, arsipId: ARSIP });
    state.service.verify.mockResolvedValue({ id: REKAMAN, statusVerifikasi: 'verified' });
});

describe('POST /api/arsip-elektronik', () => {
    it('answers 409 when the file already has electronic metadata', async () => {
        state.service.create.mockRejectedValue(Object.assign(new Error('duplicate key'), {
            cause: { code: '23505', constraint: 'arsip_elektronik_attachment_unique' },
        }));
        const res = await request(app).post('/api/arsip-elektronik')
            .send({ arsipId: ARSIP, fileAttachmentId: BERKAS }).expect(409);
        expect(res.body.message).toMatch(/sudah/);
    });

    it('still answers 500 for other database failures', async () => {
        state.service.create.mockRejectedValue(new Error('koneksi putus'));
        await request(app).post('/api/arsip-elektronik')
            .send({ arsipId: ARSIP, fileAttachmentId: BERKAS }).expect(500);
    });
});

describe('POST /api/arsip-elektronik/:id/verify', () => {
    it.each([
        ['a status list', { status: ['verified'] }],
        ['an unknown status', { status: 'approved' }],
        ['a note over 2000 characters', { status: 'rejected', catatan: 'x'.repeat(2001) }],
        ['a note that is not text', { status: 'rejected', catatan: { teks: 'catatan' } }],
    ])('rejects %s with 400 before verifying', async (_label, body) => {
        await request(app).post(`/api/arsip-elektronik/${REKAMAN}/verify`).send(body).expect(400);
        expect(state.service.verify).not.toHaveBeenCalled();
    });

    it('passes a valid decision and note to the service', async () => {
        await request(app).post(`/api/arsip-elektronik/${REKAMAN}/verify`)
            .send({ status: 'rejected', catatan: 'Hasil pindai buram' }).expect(200);
        expect(state.service.verify).toHaveBeenCalledWith(REKAMAN, '10000000-0000-4000-8000-000000000003', 'rejected', 'Hasil pindai buram', expect.anything());
        await request(app).post(`/api/arsip-elektronik/${REKAMAN}/verify`).send({ status: 'verified', catatan: '' }).expect(200);
    });
});

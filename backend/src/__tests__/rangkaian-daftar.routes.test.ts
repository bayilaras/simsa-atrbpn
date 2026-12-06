import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    user: { id: 'user-1', email: 'user@example.test', name: 'Pengguna', role: 'admin_unit', unitKerjaId: 'dir_bppt' as string | null },
    list: vi.fn(),
}));
vi.mock('../middlewares/auth.middleware.js', () => ({
    authMiddleware: (req: any, _res: any, next: any) => { req.user = { ...mocks.user }; next(); },
}));
vi.mock('../services/rangkaian-daftar.service.js', () => ({ rangkaianDaftarService: { list: mocks.list } }));

const { default: router } = await import('../routes/rangkaian-daftar.routes.js');
const app = express();
app.use(express.json());
app.use('/api/rangkaian', router);

describe('GET /api/rangkaian', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        Object.assign(mocks.user, { role: 'admin_unit', unitKerjaId: 'dir_bppt' });
        mocks.list.mockResolvedValue({ data: [{ id: 'r-1' }], pagination: { page: 2, limit: 20, total: 21, totalPages: 2 }, meta: { aksiDiizinkan: [] } });
    });

    it('meneruskan filter tervalidasi dan mengembalikan amplop standar', async () => {
        const response = await request(app).get('/api/rangkaian?status=diberkaskan&unitPengolahId=dir_bppt&page=2').expect(200);
        expect(mocks.list).toHaveBeenCalledWith(expect.objectContaining({ id: 'user-1' }),
            { status: 'diberkaskan', unitPengolahId: 'dir_bppt', page: 2, limit: 20 });
        expect(response.body).toEqual({ success: true, data: [{ id: 'r-1' }], pagination: { page: 2, limit: 20, total: 21, totalPages: 2 }, meta: { aksiDiizinkan: [] } });
    });

    it.each([
        ['status=digabung'],
        ['asal=lainnya'],
        ['limit=51'],
        ['page=0'],
        ['unitKerjaId=ditjen'],
    ])('menolak kueri %s dengan 400', async query => {
        await request(app).get(`/api/rangkaian?${query}`).expect(400);
        expect(mocks.list).not.toHaveBeenCalled();
    });

    it('menolak pengguna yang belum terprovisi', async () => {
        Object.assign(mocks.user, { role: 'user', unitKerjaId: null });
        await request(app).get('/api/rangkaian').expect(403);
        expect(mocks.list).not.toHaveBeenCalled();
    });

    it.each([
        ['staff', 'sesditjen'],
        ['auditor', 'sesditjen'],
    ])('mengizinkan %s (read-only) — meneruskan aktor dan mengembalikan payload daftar', async (role, unitKerjaId) => {
        Object.assign(mocks.user, { role, unitKerjaId });
        const response = await request(app).get('/api/rangkaian').expect(200);
        expect(mocks.list).toHaveBeenCalledWith(
            expect.objectContaining({ role, unitKerjaId }),
            expect.objectContaining({ page: 1, limit: 20 }),
        );
        expect(response.body).toMatchObject({
            data: [{ id: 'r-1' }],
            pagination: { page: 2, limit: 20, total: 21, totalPages: 2 },
        });
    });
});

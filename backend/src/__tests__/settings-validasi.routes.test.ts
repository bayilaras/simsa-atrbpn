import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    user: {
        id: '550e8400-e29b-41d4-a716-446655440030',
        email: 'admin@example.test',
        role: 'admin_unit',
        unitKerjaId: 'dir_bppt' as string | null,
    },
}));
// Validasi template berjalan sebelum transaksi, jadi layanan asli dipakai tanpa database.
vi.mock('../config/database', () => ({ db: {} }));
vi.mock('../middlewares/auth.middleware', () => ({
    authMiddleware: (req: any, _res: any, next: any) => { req.user = { ...mocks.user }; next(); },
}));

const { settingsRoutes } = await import('../routes/settings.routes');
const { settingsService } = await import('../services/settings.service');
const { publicErrorResponse, publicErrorStatus } = await import('../utils/public-error.js');

const app = express();
app.use(express.json());
app.use('/api/settings', settingsRoutes);
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(publicErrorStatus(error)).json(publicErrorResponse(error));
});

afterEach(() => { vi.restoreAllMocks(); });

describe('PUT /api/settings/surat-templates — galat validasi', () => {
    beforeEach(() => {
        mocks.user.role = 'admin_unit';
        mocks.user.unitKerjaId = 'dir_bppt';
    });

    it('format tanpa {noUrut} dijawab 400 beserta pesan validasinya', async () => {
        const res = await request(app)
            .put('/api/settings/surat-templates')
            .send({ unitKerjaId: 'dir_bppt', masukFormat: 'SM/{tahun}' })
            .expect(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(res.body.message).toMatch(/^Format Nomor Surat Masuk harus 3-255 karakter, memuat \{noUrut\} dan \{tahun\}/);
    });

    it('galat tak terduga tetap 500', async () => {
        vi.spyOn(settingsService, 'updateSuratTemplates').mockRejectedValue(new Error('koneksi putus'));
        const res = await request(app)
            .put('/api/settings/surat-templates')
            .send({ unitKerjaId: 'dir_bppt', masukFormat: '{noUrut}/SM/{tahun}' })
            .expect(500);
        expect(res.body).toEqual({ error: 'Format nomor surat gagal disimpan. Silakan coba lagi.' });
    });
});

describe('PUT /api/settings/profile — nama profil', () => {
    it.each([
        ['kosong', '', 'Nama wajib diisi.'],
        ['hanya spasi', '   ', 'Nama wajib diisi.'],
        ['lebih dari 255 karakter', 'N'.repeat(256), 'Nama maksimal 255 karakter.'],
        ['bukan teks', 42, 'Nama harus berupa teks.'],
    ])('menolak nama %s (400) tanpa memanggil layanan', async (_label, name, pesan) => {
        const update = vi.spyOn(settingsService, 'updateProfile');
        const res = await request(app).put('/api/settings/profile').send({ name, image: '' }).expect(400);
        expect(res.body.error).toBe(pesan);
        expect(update).not.toHaveBeenCalled();
    });

    it('menolak isian tanpa nama maupun foto (400)', async () => {
        const update = vi.spyOn(settingsService, 'updateProfile');
        const res = await request(app).put('/api/settings/profile').send({}).expect(400);
        expect(res.body.error).toBe('Isi nama atau URL foto profil.');
        expect(update).not.toHaveBeenCalled();
    });

    it('menyimpan nama yang sudah dipangkas beserta foto akun Google', async () => {
        const update = vi.spyOn(settingsService, 'updateProfile').mockResolvedValue({ id: mocks.user.id } as any);
        await request(app).put('/api/settings/profile')
            .send({ name: '  Budi Santoso  ', image: ' https://lh3.googleusercontent.com/a/foto ' }).expect(200);
        expect(update.mock.calls[0][1]).toEqual({ name: 'Budi Santoso', image: 'https://lh3.googleusercontent.com/a/foto' });
    });

    it('foto saja tetap boleh diperbarui tanpa nama', async () => {
        const update = vi.spyOn(settingsService, 'updateProfile').mockResolvedValue({ id: mocks.user.id } as any);
        await request(app).put('/api/settings/profile').send({ image: 'https://lh4.googleusercontent.com/a/baru' }).expect(200);
        expect(update.mock.calls[0][1]).toEqual({ name: undefined, image: 'https://lh4.googleusercontent.com/a/baru' });
    });

    it('foto boleh dikosongkan saat nama disimpan', async () => {
        const update = vi.spyOn(settingsService, 'updateProfile').mockResolvedValue({ id: mocks.user.id } as any);
        await request(app).put('/api/settings/profile').send({ name: 'Budi', image: '' }).expect(200);
        expect(update.mock.calls[0][1]).toEqual({ name: 'Budi', image: '' });
    });

    it.each([
        ['host lain', 'https://example.test/foto.jpg'],
        ['http', 'http://lh3.googleusercontent.com/a/foto'],
        ['alamat dalam aplikasi', '/api/files/surat_masuk/550e8400-e29b-41d4-a716-446655440031?download=1'],
        ['host mirip', 'https://lh3.googleusercontent.com.example.test/a/foto'],
        ['berkredensial', 'https://pengguna@lh3.googleusercontent.com/a/foto'],
        ['skema lain', 'javascript:alert(1)'],
        ['terlalu panjang', `https://lh3.googleusercontent.com/a/${'f'.repeat(2048)}`],
    ])('menolak foto dari %s (400) tanpa memanggil layanan', async (_label, image) => {
        const update = vi.spyOn(settingsService, 'updateProfile');
        const res = await request(app).put('/api/settings/profile').send({ name: 'Budi', image }).expect(400);
        expect(res.body.error).toMatch(/^URL foto profil hanya dapat memakai foto akun Google/);
        expect(update).not.toHaveBeenCalled();
    });
});

describe('PUT /api/settings/unit-kerja/:id — nama unit', () => {
    beforeEach(() => {
        mocks.user.role = 'super_admin';
        mocks.user.unitKerjaId = null;
    });

    it.each([
        ['kosong', '', 'Nama unit kerja wajib diisi.'],
        ['hanya spasi', '   ', 'Nama unit kerja wajib diisi.'],
        ['lebih dari 255 karakter', 'U'.repeat(256), 'Nama unit kerja maksimal 255 karakter.'],
        ['bukan teks', null, 'Nama unit kerja harus berupa teks.'],
    ])('menolak nama %s (400) tanpa memanggil layanan', async (_label, name, pesan) => {
        const update = vi.spyOn(settingsService, 'updateUnitKerja');
        const res = await request(app).put('/api/settings/unit-kerja/dir_bppt').send({ name }).expect(400);
        expect(res.body.error).toBe(pesan);
        expect(update).not.toHaveBeenCalled();
    });

    it('menyimpan nama yang sudah dipangkas', async () => {
        const update = vi.spyOn(settingsService, 'updateUnitKerja').mockResolvedValue({ id: 'dir_bppt' } as any);
        await request(app).put('/api/settings/unit-kerja/dir_bppt').send({ name: '  Dit. BPPT  ' }).expect(200);
        expect(update.mock.calls[0][1].name).toBe('Dit. BPPT');
    });
});

describe('unit kerja dan format nomor: tipe isian', () => {
    beforeEach(() => {
        mocks.user.role = 'super_admin';
        mocks.user.unitKerjaId = null;
    });

    it.each([
        ['keterangan bukan teks', { description: { isi: 'x' } }],
        ['keterangan terlalu panjang', { description: 'k'.repeat(5001) }],
        ['penanda distribusi bukan pilihan', { canReceiveDistribution: 'ya' }],
    ])('PUT unit kerja menolak %s (400) tanpa memanggil layanan', async (_label, body) => {
        const update = vi.spyOn(settingsService, 'updateUnitKerja');
        await request(app).put('/api/settings/unit-kerja/dir_bppt').send(body).expect(400);
        expect(update).not.toHaveBeenCalled();
    });

    it.each([
        ['kode bukan teks', { id: ['dir_baru'], name: 'Direktorat Baru' }],
        ['kode lebih dari 50 karakter', { id: 'd'.repeat(51), name: 'Direktorat Baru' }],
        ['unit induk bukan teks', { id: 'dir_baru', name: 'Direktorat Baru', parentId: 7 }],
        ['jenis unit terlalu panjang', { id: 'dir_baru', name: 'Direktorat Baru', unitType: 'j'.repeat(31) }],
    ])('POST unit kerja menolak %s (400) tanpa memanggil layanan', async (_label, body) => {
        const create = vi.spyOn(settingsService, 'createUnitKerja');
        await request(app).post('/api/settings/unit-kerja').send(body).expect(400);
        expect(create).not.toHaveBeenCalled();
    });

    it('POST unit kerja dengan kode yang sudah ada dijawab 409', async () => {
        vi.spyOn(settingsService, 'createUnitKerja').mockRejectedValue(
            Object.assign(new Error('duplicate key'), { code: '23505', constraint: 'unit_kerja_pkey' }));
        const res = await request(app).post('/api/settings/unit-kerja').send({ id: 'dir_bppt', name: 'Dit. BPPT' }).expect(409);
        expect(res.body.message).toBe('Kode unit kerja sudah dipakai.');
    });

    it('POST unit kerja yang sah diteruskan dengan isian yang dipangkas', async () => {
        const create = vi.spyOn(settingsService, 'createUnitKerja').mockResolvedValue({ id: 'dir_baru' } as any);
        await request(app).post('/api/settings/unit-kerja')
            .send({ id: ' dir_baru ', name: ' Direktorat Baru ', parentId: 'ditjen', unitType: 'direktorat' }).expect(201);
        expect(create.mock.calls[0][0]).toEqual({ id: 'dir_baru', name: 'Direktorat Baru', description: undefined, parentId: 'ditjen', unitType: 'direktorat' });
    });

    it('PUT format nomor menolak format yang bukan teks (400)', async () => {
        mocks.user.role = 'admin_unit';
        mocks.user.unitKerjaId = 'dir_bppt';
        const update = vi.spyOn(settingsService, 'updateSuratTemplates');
        const res = await request(app).put('/api/settings/surat-templates')
            .send({ unitKerjaId: 'dir_bppt', masukFormat: ['{noUrut}/{tahun}'] }).expect(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
        expect(update).not.toHaveBeenCalled();
    });
});

import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema';
import { PENGGUNA, USER_ID, bootRangkaianDatabase, seedRangkaianFixture } from './helpers/rangkaian-pglite';

const holder = vi.hoisted(() => ({
    db: null as any,
    user: null as any,
}));

vi.mock('../config/database', () => ({
    get db() { return holder.db; },
    pool: { query: async () => { throw new Error('pool tidak dipakai dalam uji PGlite ini'); } },
}));
vi.mock('../config/database.js', () => ({
    get db() { return holder.db; },
    pool: { query: async () => { throw new Error('pool tidak dipakai dalam uji PGlite ini'); } },
}));
vi.mock('../middlewares/auth.middleware', () => ({
    authMiddleware: (req: any, _res: any, next: any) => {
        req.user = holder.user;
        next();
    },
}));
vi.mock('../middlewares/auth.middleware.js', () => ({
    authMiddleware: (req: any, _res: any, next: any) => {
        req.user = holder.user;
        next();
    },
}));
vi.mock('../config/rate-limits.js', async importOriginal => ({
    ...await importOriginal<typeof import('../config/rate-limits.js')>(),
    createRateLimiterStore: () => undefined,
}));
vi.mock('../services/srikandi-producer.service.js', () => ({
    srikandiBusinessProducer: {
        suratMasukCreated: vi.fn().mockResolvedValue(undefined),
        suratKeluarCreated: vi.fn().mockResolvedValue(undefined),
    },
}));

const { default: suratMasukRouter } = await import('../routes/surat-masuk.routes');
const { default: suratKeluarRouter } = await import('../routes/surat-keluar.routes');
const { default: distributionRouter } = await import('../routes/distribution.routes');
const { default: approvalRouter } = await import('../routes/approval.routes');

const APPROVER_BPPT_ID = '10000000-0000-4000-8000-000000000777';
const APPROVER_BPPT = {
    id: APPROVER_BPPT_ID,
    email: 'approver-bppt@example.test',
    name: 'Penyetuju BPPT',
    role: 'admin_unit',
    unitKerjaId: 'dir_bppt',
};

describe('DB-backed HTTP CRUD Inti Persuratan (Surat Masuk -> Disposisi -> Surat Keluar -> Approval)', () => {
    let database: PGlite;
    let app: express.Express;

    beforeAll(async () => {
        database = await bootRangkaianDatabase();
        holder.db = drizzle(database, { schema });
        await seedRangkaianFixture(database);

        await database.query(
            `INSERT INTO users (id, email, name, role, unit_kerja_id, is_active, email_verified)
             VALUES ($1, 'approver-bppt@example.test', 'Penyetuju BPPT', 'admin_unit', 'dir_bppt', true, true)`,
            [APPROVER_BPPT_ID],
        );

        app = express();
        app.use(express.json());
        app.use('/api/surat-masuk', suratMasukRouter);
        app.use('/api/surat-keluar', suratKeluarRouter);
        app.use('/api/distributions', distributionRouter);
        app.use('/api/approval', approvalRouter);
        app.use((err: any, _req: any, res: any, _next: any) => {
            res.status(err?.statusCode || 500).json({ error: err?.message || 'Internal error' });
        });
    }, 90_000);

    afterAll(async () => {
        holder.db = null;
        await database?.close();
    });

    beforeEach(() => {
        holder.user = PENGGUNA.tu;
    });

    it('menegakkan RBAC dan batas klasifikasi pada POST /api/surat-masuk dan POST /api/surat-keluar', async () => {
        // Staf read-only ditolak 403 pada POST surat masuk dan surat keluar
        holder.user = PENGGUNA.staffSes;
        await request(app)
            .post('/api/surat-masuk')
            .send({
                unitKerjaId: 'sesditjen',
                nomorSurat: 'SM-STAF/2026',
                tanggalSurat: '2026-04-01',
                perihal: 'Ditolak karena staf',
                dari: 'Pengirim',
                sifatSurat: 'Biasa',
            })
            .expect(403);

        await request(app)
            .post('/api/surat-keluar')
            .send({
                unitKerjaId: 'sesditjen',
                naskahDinas: 'Nota Dinas',
                tanggalSurat: '2026-04-01',
                perihal: 'Ditolak karena staf',
                kepada: 'Penerima',
                klasifikasiKeamanan: 'biasa',
            })
            .expect(403);

        // admin_unit tidak boleh mendaftarkan surat masuk berklasifikasi Rahasia
        holder.user = PENGGUNA.tu;
        await request(app)
            .post('/api/surat-masuk')
            .send({
                unitKerjaId: 'sesditjen',
                nomorSurat: 'R-999/2026',
                tanggalSurat: '2026-04-01',
                perihal: 'Melebihi kewenangan kelas',
                dari: 'Pengirim',
                sifatSurat: 'Rahasia',
            })
            .expect(403);
    });

    it('menjalankan alur end-to-end HTTP+DB: POST surat masuk -> POST/receive/process disposisi -> POST surat keluar -> submit/pending/reject approval', async () => {
        // 1. Sesditjen mencatat Surat Masuk baru lewat HTTP nyata
        holder.user = PENGGUNA.tu;
        const smRes = await request(app)
            .post('/api/surat-masuk')
            .send({
                unitKerjaId: 'sesditjen',
                nomorSurat: 'EXT-CRUD-001/2027',
                tanggalSurat: '2027-04-02',
                perihal: 'Koordinasi penyusunan peta tematik pertanahan',
                dari: 'Kanwil ATR/BPN Jawa Barat',
                sifatSurat: 'Biasa',
                jenisSurat: 'Surat Dinas',
            })
            .expect(201);
        const suratMasukId = smRes.body.data.id as string;
        expect(smRes.body.data).toMatchObject({
            nomorSurat: 'EXT-CRUD-001/2027',
            unitKerjaId: 'sesditjen',
        });
        expect(smRes.body.data.noUrut).toBeGreaterThan(0);

        // Verifikasi tersimpan di DB & dapat dibaca lewat GET /:id
        const smDetail = await request(app)
            .get(`/api/surat-masuk/${suratMasukId}`)
            .expect(200);
        expect(smDetail.body.data.perihal).toBe('Koordinasi penyusunan peta tematik pertanahan');

        // 2. Spoofing sourceUnitId milik unit lain pada POST /api/distributions ditolak 403
        holder.user = PENGGUNA.bppt;
        await request(app)
            .post('/api/distributions')
            .send({
                suratMasukId,
                sourceUnitId: 'sesditjen',
                targetUnitId: 'dir_ptep',
                instruksi: 'Upaya spoofing unit pengirim',
            })
            .expect(403);

        // 3. Sesditjen mendisposisikan surat masuk ke dir_bppt
        holder.user = PENGGUNA.tu;
        const distRes = await request(app)
            .post('/api/distributions')
            .send({
                suratMasukId,
                sourceUnitId: 'sesditjen',
                targetUnitId: 'dir_bppt',
                instruksi: 'Mohon telaah teknis dan siapkan konsep nota dinas balasan.',
            });
        expect(distRes.status, JSON.stringify(distRes.body)).toBe(201);
        const distributionId = distRes.body.data.id as string;
        expect(distRes.body.data).toMatchObject({
            suratMasukId,
            sourceUnitId: 'sesditjen',
            targetUnitId: 'dir_bppt',
            status: 'sent',
        });

        // 4. dir_bppt menerima (receive) lalu memproses (process) disposisi
        holder.user = PENGGUNA.bppt;
        const recvRes = await request(app)
            .put(`/api/distributions/${distributionId}/receive`)
            .expect(200);
        expect(recvRes.body.data.status).toBe('received');

        const procRes = await request(app)
            .put(`/api/distributions/${distributionId}/process`)
            .send({ catatanPenyelesaian: 'Telaah teknis telah diselesaikan dan disiapkan konsep tindak lanjut.' })
            .expect(200);
        expect(procRes.body.data.status).toBe('processed');

        // 5. dir_bppt membuat konsep Surat Keluar (Nota Dinas, draft)
        const skRes = await request(app)
            .post('/api/surat-keluar')
            .send({
                unitKerjaId: 'dir_bppt',
                naskahDinas: 'Nota Dinas',
                tanggalSurat: '2027-04-03',
                perihal: 'Tindak lanjut koordinasi peta tematik pertanahan',
                kepada: 'Sekretaris Direktorat Jenderal',
                klasifikasiKeamanan: 'biasa',
            })
            .expect(201);
        const suratKeluarId = skRes.body.data.id as string;
        expect(skRes.body.data).toMatchObject({
            unitKerjaId: 'dir_bppt',
            naskahDinas: 'Nota Dinas',
            approvalStatus: 'draft',
        });

        // 6. dir_bppt mengajukan persetujuan ke APPROVER_BPPT -> cek GET /pending -> reject dengan catatan
        const submitRes = await request(app)
            .post('/api/approval/submit')
            .send({
                suratId: suratKeluarId,
                nextApproverId: APPROVER_BPPT_ID,
                notes: 'Mohon persetujuan konsep nota dinas.',
            })
            .expect(200);
        expect(submitRes.body.data).toMatchObject({
            entityType: 'surat_keluar',
            entityId: suratKeluarId,
            status: 'pending',
        });

        holder.user = APPROVER_BPPT;
        const pendingRes = await request(app)
            .get('/api/approval/pending')
            .expect(200);
        expect(pendingRes.body.data.map((row: any) => row.suratId)).toContain(suratKeluarId);

        const rejectRes = await request(app)
            .post('/api/approval/reject')
            .send({
                suratId: suratKeluarId,
                notes: 'Perbaiki lampiran tabel wilayah sebelum disetujui.',
            })
            .expect(200);
        expect(rejectRes.body.data).toMatchObject({ success: true });

        // Verifikasi riwayat persetujuan & status akhir di DB
        const histRes = await request(app)
            .get(`/api/approval/history/${suratKeluarId}`)
            .expect(200);
        expect(histRes.body.data.map((entry: any) => entry.action)).toEqual(
            expect.arrayContaining(['SUBMIT', 'REJECT']),
        );

        const dbSk = await database.query<{ approval_status: string }>(
            'SELECT approval_status FROM surat_keluar WHERE id = $1',
            [suratKeluarId],
        );
        expect(dbSk.rows[0].approval_status).toBe('rejected');
        expect(USER_ID.tu).toBeTruthy();
    });
});

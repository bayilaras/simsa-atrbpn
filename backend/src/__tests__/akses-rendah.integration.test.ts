import type { PGlite } from '@electric-sql/pglite';
import express from 'express';
import request from 'supertest';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema';
import { publicErrorResponse, publicErrorStatus } from '../utils/public-error.js';
import { PENGGUNA, USER_ID, bootRangkaianDatabase, seedRangkaianFixture } from './helpers/rangkaian-pglite';

const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock('../config/database', () => ({
    get db() { return holder.db; },
    pool: { query: async () => { throw new Error('pool tidak dipakai dalam uji ini'); } },
}));
vi.mock('../middlewares/auth.middleware', () => ({
    authMiddleware: (req: any, _res: any, next: any) => {
        const raw = req.headers['x-uji-pengguna'];
        req.user = raw ? { email: 'uji@example.test', ...JSON.parse(String(raw)) } : undefined;
        next();
    },
}));
vi.mock('../middlewares/rate-limiter.middleware', () => ({
    lendingLimiter: (_req: any, _res: any, next: any) => next(),
    sensitiveLimiter: (_req: any, _res: any, next: any) => next(),
}));

// Jawaban akses yang tidak boleh membedakan "tidak ada" dari "tidak boleh".
const ARSIP = {
    rahasiaSes: '65000000-0000-4000-8000-000000000001',
    terbatasSes: '65000000-0000-4000-8000-000000000002',
    biasaSes: '65000000-0000-4000-8000-000000000003',
    biasaBppt: '65000000-0000-4000-8000-000000000004',
    tidakAda: '65000000-0000-4000-8000-0000000000ff',
} as const;
const BATCH = {
    campuran: '66000000-0000-4000-8000-000000000001',
    terbuka: '66000000-0000-4000-8000-000000000002',
} as const;
const DRAF = {
    klasifikasi: '67000000-0000-4000-8000-000000000001',
    jra: '67000000-0000-4000-8000-000000000002',
    tidakAda: '67000000-0000-4000-8000-0000000000ff',
} as const;

let database: PGlite;
let app: express.Express;
const sebagai = (user: object) => ({ 'x-uji-pengguna': JSON.stringify(user) });

beforeAll(async () => {
    database = await bootRangkaianDatabase();
    holder.db = drizzle(database, { schema });
    const { default: archiveLendingRouter } = await import('../routes/archive-lending.routes');
    const { default: klasifikasiRouter } = await import('../routes/klasifikasi.routes');
    const { default: jraRouter } = await import('../routes/jra.routes');
    app = express();
    app.use(express.json());
    app.use('/api/archive-lending', archiveLendingRouter);
    app.use('/api/klasifikasi', klasifikasiRouter);
    app.use('/api/jra', jraRouter);
    app.use((error: any, _req: any, res: any, _next: any) => {
        res.status(publicErrorStatus(error)).json(publicErrorResponse(error));
    });
}, 90_000);
afterAll(async () => { await database?.close(); });
beforeEach(async () => {
    await seedRangkaianFixture(database);
    await database.exec(`
        INSERT INTO arsip (id, unit_kerja_id, jenis_arsip, tahun, klasifikasi_keamanan, nomor_berkas, kode_klasifikasi, uraian_berkas) VALUES
            ('${ARSIP.rahasiaSes}','sesditjen','masuk',2026,'rahasia','R-1/2026','HK.01','Berkas rahasia'),
            ('${ARSIP.terbatasSes}','sesditjen','masuk',2026,'terbatas','R-2/2026','HK.01','Berkas terbatas'),
            ('${ARSIP.biasaSes}','sesditjen','masuk',2026,'biasa','R-3/2026','HK.01','Berkas biasa'),
            ('${ARSIP.biasaBppt}','dir_bppt','masuk',2026,'biasa','R-4/2026','HK.01','Berkas unit lain')
        ON CONFLICT (id) DO NOTHING;
    `);
});

describe('QR arsip', () => {
    const qr = (id: string, user: object) => request(app).get(`/api/archive-lending/qr/arsip/${id}`).set(sebagai(user));

    it('menjawab sama untuk arsip yang tidak ada, milik unit lain, dan di atas kelas pemanggil', async () => {
        const tidakAda = await qr(ARSIP.tidakAda, PENGGUNA.tu);
        const unitLain = await qr(ARSIP.biasaBppt, PENGGUNA.tu);
        const diAtasKelas = await qr(ARSIP.rahasiaSes, PENGGUNA.tu);
        expect(tidakAda.status).toBe(404);
        for (const response of [unitLain, diAtasKelas]) {
            expect(response.status).toBe(tidakAda.status);
            expect(response.body).toEqual(tidakAda.body);
        }
    });

    it('tetap membuat QR untuk arsip dalam kelas pemanggil', async () => {
        const response = await qr(ARSIP.terbatasSes, PENGGUNA.tu).expect(200);
        expect(response.body.data.qrDataUrl).toMatch(/^data:image\/png;base64,/);
        expect(response.body.data.arsip.id).toBe(ARSIP.terbatasSes);
    });
});

describe('isi versi aturan yang belum aktif', () => {
    beforeEach(async () => {
        await database.exec(`
            INSERT INTO regulatory_rule_sets (id, instrument_type, version, name, legal_basis, regulation_number, status, effective_from, created_by) VALUES
                ('${DRAF.klasifikasi}','klasifikasi','draf-uji-akses','Draf klasifikasi uji','Regulasi uji','TEST/DRAF/1','draft','2027-01-01','${USER_ID.superAdmin}'),
                ('${DRAF.jra}','jra','draf-uji-akses','Draf JRA uji','Regulasi uji','TEST/DRAF/2','draft','2027-01-01','${USER_ID.superAdmin}')
            ON CONFLICT (id) DO NOTHING;
        `);
    });

    it.each([
        ['klasifikasi', DRAF.klasifikasi],
        ['jra', DRAF.jra],
    ])('/api/%s?ruleSetId=<draf> menjawab seperti versi yang tidak ada bagi selain super_admin', async (path, draftId) => {
        for (const user of [PENGGUNA.tu, PENGGUNA.staffSes]) {
            const tidakAda = await request(app).get(`/api/${path}`).query({ ruleSetId: DRAF.tidakAda }).set(sebagai(user));
            const draf = await request(app).get(`/api/${path}`).query({ ruleSetId: draftId }).set(sebagai(user));
            const pohon = await request(app).get(`/api/${path}`).query({ ruleSetId: draftId, format: 'tree' }).set(sebagai(user));
            expect(tidakAda.status).toBe(404);
            for (const response of [draf, pohon]) {
                expect(response.status).toBe(tidakAda.status);
                expect(response.body).toEqual(tidakAda.body);
            }
        }
        const kode = await request(app).get(`/api/${path}/HK`).query({ ruleSetId: draftId }).set(sebagai(PENGGUNA.tu));
        expect(kode.status).toBe(404);
        await request(app).get(`/api/${path}`).query({ ruleSetId: draftId }).set(sebagai(PENGGUNA.superAdmin)).expect(200);
    });

    it('statistik klasifikasi draf hanya untuk super_admin', async () => {
        await request(app).get('/api/klasifikasi/stats').query({ ruleSetId: DRAF.klasifikasi }).set(sebagai(PENGGUNA.tu)).expect(404);
        await request(app).get('/api/klasifikasi/stats').query({ ruleSetId: DRAF.klasifikasi }).set(sebagai(PENGGUNA.superAdmin)).expect(200);
    });
});

describe('hitungan batch penyusutan di Dashboard', () => {
    it('sama dengan daftar batch: batch yang memuat arsip di atas kelas pemanggil tidak dihitung', async () => {
        await database.exec(`
            INSERT INTO penyusutan_arsip (id, unit_kerja_id, jenis_penyusutan) VALUES
                ('${BATCH.campuran}','sesditjen','pemindahan'),
                ('${BATCH.terbuka}','sesditjen','pemindahan')
            ON CONFLICT (id) DO NOTHING;
            INSERT INTO penyusutan_items (penyusutan_id, arsip_id) VALUES
                ('${BATCH.campuran}','${ARSIP.terbatasSes}'),
                ('${BATCH.campuran}','${ARSIP.rahasiaSes}'),
                ('${BATCH.terbuka}','${ARSIP.biasaSes}');
        `);
        const { dashboardService } = await import('../services/dashboard.service');
        const { penyusutanService } = await import('../services/penyusutan.service');
        const total = (overview: { count: number }[]) => overview.reduce((sum, row) => sum + Number(row.count), 0);

        for (const kelas of [['biasa', 'terbatas'], ['biasa', 'terbatas', 'rahasia', 'sangat_rahasia']]) {
            const daftar = await penyusutanService.findAll({ unitKerjaId: 'sesditjen', securityClassifications: kelas });
            const widget = await dashboardService.getWidgetData('sesditjen', kelas);
            expect(total(widget.penyusutanOverview)).toBe(daftar.pagination.total);
        }
        const terbatas = await penyusutanService.findAll({ unitKerjaId: 'sesditjen', securityClassifications: ['biasa', 'terbatas'] });
        expect(terbatas.data.map(row => row.id)).toEqual([BATCH.terbuka]);
    }, 30_000);
});

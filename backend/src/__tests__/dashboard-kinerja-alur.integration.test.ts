import type { PGlite } from '@electric-sql/pglite';
import express from 'express';
import request from 'supertest';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema';
import { createMigratedPglite, insertUser, resetRangkaianFixture, seedUnits, uid, type PenggunaUji } from './helpers/lacak-pglite';

// Ringkasan kinerja alur surat sampai arsip di halaman Pengawasan: rata-rata
// waktu antartahap, berkas arsip tanpa lokasi simpan, dan progres verifikasi
// pemicu retensi per unit kerja.

const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock('../config/database', () => ({
    get db() { return holder.db; },
    pool: { query: async () => { throw new Error('pool tidak dipakai dalam uji ini'); } },
}));
vi.mock('../middlewares/auth.middleware', () => ({
    authMiddleware: (req: any, _res: any, next: any) => {
        const raw = req.headers['x-uji-pengguna'];
        req.user = raw ? JSON.parse(String(raw)) : undefined;
        next();
    },
}));

let database: PGlite;
let app: express.Express;
let service: typeof import('../services/dashboard.service').dashboardService;
let cache: typeof import('../utils/memory-cache').dashboardCache;
const sebagai = (user: PenggunaUji) => ({ 'x-uji-pengguna': JSON.stringify(user) });

const superAdmin = { id: uid(921), email: 'super@example.test', name: 'Super Admin', role: 'super_admin', unitKerjaId: null } satisfies PenggunaUji;
const adminBppt = { id: uid(922), email: 'admin-bppt@example.test', name: 'Admin BPPT', role: 'admin_unit', unitKerjaId: 'dir_bppt' } satisfies PenggunaUji;

const rs = (n: number) => uid(500_000 + n);
const ars = (n: number) => uid(800 + n);
const LOKASI = uid(750);
const PEMICU = { menunggu: uid(761), terverifikasi: uid(762) } as const;

type Alur = {
    n: number; asal?: string; status: string; pencatat: string; pengolah?: string | null;
    selesai?: string | null; diberkaskan?: string | null; digabungKe?: string | null; disposisi?: string[];
};

async function alur(a: Alur) {
    const berkas = a.status === 'diberkaskan';
    await database.query(
        `INSERT INTO rangkaian_surat (id, kode, asal, status, unit_pencatat_id, unit_pengolah_id, judul, tahun,
             klasifikasi_item_id, selesai_at, diberkaskan_at, diberkaskan_by, digabung_ke_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 2026, $8, $9::timestamptz, $10::timestamptz, $11, $12)`,
        [rs(a.n), `RS-2026-${String(a.n).padStart(6, '0')}`, a.asal ?? 'surat_masuk', a.status, a.pencatat, a.pengolah ?? null,
            `Alur uji ${a.n}`, berkas ? 1 : null, a.selesai ?? null,
            berkas ? (a.diberkaskan ?? a.selesai) : null, berkas ? superAdmin.id : null, a.digabungKe ?? null],
    );
    for (const [index, sentAt] of (a.disposisi ?? []).entries()) {
        await database.query(
            `INSERT INTO surat_distributions (surat_masuk_id, source_unit_id, target_unit_id, status, rangkaian_id, sent_at)
             VALUES ($1, 'sesditjen', 'dir_bppt', 'processed', $2, $3::timestamp)`,
            [uid(300_000 + a.n * 10 + index), rs(a.n), sentAt],
        );
    }
}

async function arsip(n: number, unit: string, opsi: {
    rangkaian?: number | null; dibuat?: string; lokasiId?: string | null; lokasiFc?: string | null; pemicuAktif?: string | null;
} = {}) {
    await database.query(
        `INSERT INTO arsip (id, unit_kerja_id, jenis_arsip, tahun, nomor_berkas, rangkaian_id, created_at,
             storage_location_id, lokasi_fc, lokasi_laci, lokasi_folder, current_retention_trigger_event_id)
         VALUES ($1, $2, 'masuk', 2026, $3, $4, coalesce($5::timestamp, now()), $6, $7, '  ', NULL, $8)`,
        [ars(n), unit, `BRK-${n}`, opsi.rangkaian ? rs(opsi.rangkaian) : null, opsi.dibuat ?? null,
            opsi.lokasiId ?? null, opsi.lokasiFc ?? null, opsi.pemicuAktif ?? null],
    );
}

async function pemicu(id: string, arsipId: string) {
    await database.query(
        `INSERT INTO retention_trigger_events (id, arsip_id, revision, event_type, event_date, label, evidence_uri, evidence_sha256, actor_id)
         VALUES ($1, $2, 1, 'berkas_ditutup', '2026-03-04', 'Berkas ditutup', 'urn:uji:kinerja', $3, $4)`,
        [id, arsipId, 'c'.repeat(64), superAdmin.id],
    );
}

/** Baris fixture saja: status, waktu, dan penunjuk pemicu diisi langsung tanpa rantai bukti lengkap. */
async function tanpaPengaman(isi: () => Promise<void>) {
    await database.exec('RESET ROLE; SET session_replication_role = replica;');
    try {
        await isi();
    } finally {
        await database.exec('SET session_replication_role = origin; SET ROLE simsa_migrator;');
    }
}

async function kosongkan() {
    await tanpaPengaman(async () => {
        await database.exec('TRUNCATE arsip, storage_locations, audit_log CASCADE');
    });
    await resetRangkaianFixture(database);
    await seedUnits(database, [
        { id: 'sesditjen', name: 'Sekretariat Ditjen', pengawas: true },
        { id: 'dir_bppt', name: 'Dit. BPPT' },
        { id: 'dir_ptep', name: 'Dit. PTEP' },
    ]);
    for (const user of [superAdmin, adminBppt]) await insertUser(database, user);
}

async function isiContoh() {
    await tanpaPengaman(async () => {
        await database.query(
            `INSERT INTO storage_locations (id, unit_kerja_id, code, name, level) VALUES ($1, 'dir_bppt', 'BOX-01', 'Boks 01', 'box')`, [LOKASI]);

        // 1: disposisi 1 Mar → selesai 3 Mar (2 hari) → arsip dibuat 6 Mar (3 hari); waktu arsip mengalahkan diberkaskan_at.
        await alur({ n: 1, status: 'diberkaskan', pencatat: 'sesditjen', pengolah: 'dir_bppt', selesai: '2026-03-03T00:00:00Z',
            diberkaskan: '2026-03-04T00:00:00Z', disposisi: ['2026-03-02 00:00:00', '2026-03-01 00:00:00'] });
        await arsip(1, 'dir_bppt', { rangkaian: 1, dibuat: '2026-03-06 00:00:00' });
        // 2: belum punya arsip, jadi memakai diberkaskan_at: 4 hari lalu 1 hari.
        await alur({ n: 2, status: 'diberkaskan', pencatat: 'sesditjen', pengolah: 'dir_ptep', selesai: '2026-03-05T00:00:00Z',
            diberkaskan: '2026-03-06T00:00:00Z', disposisi: ['2026-03-01 00:00:00'] });
        // 3: inisiatif tanpa disposisi; selesai → arsip 2 hari. Arsipnya punya lokasi lama dan pemicu yang belum diverifikasi.
        await alur({ n: 3, asal: 'inisiatif', status: 'diberkaskan', pencatat: 'dir_bppt', pengolah: 'dir_bppt', selesai: '2026-03-02T00:00:00Z' });
        await arsip(3, 'dir_bppt', { rangkaian: 3, dibuat: '2026-03-04 00:00:00', lokasiFc: 'FC-1' });
        await pemicu(PEMICU.menunggu, ars(3));
        // 4: data lama tidak masuk rata-rata; arsipnya tetap dihitung, berlokasi dan terverifikasi.
        await alur({ n: 4, asal: 'data_lama', status: 'diberkaskan', pencatat: 'dir_bppt', pengolah: 'dir_bppt', selesai: '2026-03-01T00:00:00Z',
            disposisi: ['2026-01-01 00:00:00'] });
        await arsip(4, 'dir_bppt', { rangkaian: 4, dibuat: '2026-03-31 00:00:00', lokasiId: LOKASI, pemicuAktif: PEMICU.terverifikasi });
        await pemicu(PEMICU.terverifikasi, ars(4));
        // 5: masih aktif, belum selesai.
        await alur({ n: 5, status: 'aktif', pencatat: 'sesditjen', disposisi: ['2026-03-01 00:00:00'] });
        // 6: sudah digabung ke alur lain.
        await alur({ n: 6, status: 'digabung', pencatat: 'sesditjen', selesai: '2026-03-11T00:00:00Z', digabungKe: rs(1),
            disposisi: ['2026-03-01 00:00:00'] });
        // 7: urutan waktu tidak wajar (selesai sebelum disposisi pertama).
        await alur({ n: 7, status: 'selesai', pencatat: 'sesditjen', selesai: '2026-03-05T00:00:00Z', disposisi: ['2026-03-10 00:00:00'] });
        // 8: inisiatif unit lain; selesai → arsip 2 hari, arsip tanpa lokasi dan tanpa pemicu.
        await alur({ n: 8, asal: 'inisiatif', status: 'diberkaskan', pencatat: 'dir_ptep', pengolah: 'dir_ptep', selesai: '2026-03-02T00:00:00Z' });
        await arsip(8, 'dir_ptep', { rangkaian: 8, dibuat: '2026-03-04 00:00:00' });
        // Arsip yang bukan dari alur surat tidak dihitung.
        await arsip(9, 'dir_ptep', {});
    });
}

beforeAll(async () => {
    database = await createMigratedPglite();
    holder.db = drizzle(database, { schema });
    ({ dashboardService: service } = await import('../services/dashboard.service'));
    ({ dashboardCache: cache } = await import('../utils/memory-cache'));
    const { default: dashboardRouter } = await import('../routes/dashboard.routes');
    app = express();
    app.use('/api/dashboard', dashboardRouter);
    app.use((err: any, _req: any, res: any, _next: any) => {
        res.status(err?.statusCode || 500).json({ success: false, error: err?.message || 'Internal error' });
    });
}, 180_000);
afterAll(async () => { await database?.close(); });

beforeEach(async () => {
    cache.clear();
    await kosongkan();
});

describe('dashboardService.loadKinerjaAlur', () => {
    it('tanpa data mengembalikan rata-rata kosong, bukan nol hari', async () => {
        const kosong = { rataRataHari: null, jumlahAlur: 0 };
        expect(await service.loadKinerjaAlur()).toEqual({
            waktuPenyelesaian: { disposisiKeSelesai: kosong, selesaiKeDiarsipkan: kosong, disposisiKeDiarsipkan: kosong },
            berkasArsip: 0,
            berkasTanpaLokasi: 0,
            verifikasiPemicu: { terverifikasi: 0, menungguVerifikasi: 0, belumDicatat: 0 },
            perUnit: [],
        });
    });

    it('menghitung rata-rata antartahap tanpa data lama, alur digabung, alur belum selesai, dan urutan waktu tidak wajar', async () => {
        await isiContoh();
        const hasil = await service.loadKinerjaAlur();
        expect(hasil.waktuPenyelesaian).toEqual({
            disposisiKeSelesai: { rataRataHari: 3, jumlahAlur: 2 },
            selesaiKeDiarsipkan: { rataRataHari: 2, jumlahAlur: 4 },
            disposisiKeDiarsipkan: { rataRataHari: 5, jumlahAlur: 2 },
        });
    });

    it('menghitung berkas arsip dari alur surat per unit: tanpa lokasi simpan dan progres verifikasi pemicu', async () => {
        await isiContoh();
        const hasil = await service.loadKinerjaAlur();
        expect(hasil.perUnit).toEqual([
            { unitKerjaId: 'dir_bppt', unitKerjaNama: 'Dit. BPPT', berkasArsip: 3, tanpaLokasi: 1, terverifikasi: 1, menungguVerifikasi: 1, belumDicatat: 1 },
            { unitKerjaId: 'dir_ptep', unitKerjaNama: 'Dit. PTEP', berkasArsip: 1, tanpaLokasi: 1, terverifikasi: 0, menungguVerifikasi: 0, belumDicatat: 1 },
        ]);
        expect(hasil.berkasArsip).toBe(4);
        expect(hasil.berkasTanpaLokasi).toBe(2);
        expect(hasil.verifikasiPemicu).toEqual({ terverifikasi: 1, menungguVerifikasi: 1, belumDicatat: 2 });
    });

    it('mempersempit hitungan ke satu unit kerja', async () => {
        await isiContoh();
        const hasil = await service.loadKinerjaAlur('dir_ptep');
        expect(hasil.waktuPenyelesaian).toEqual({
            disposisiKeSelesai: { rataRataHari: 4, jumlahAlur: 1 },
            selesaiKeDiarsipkan: { rataRataHari: 1.5, jumlahAlur: 2 },
            disposisiKeDiarsipkan: { rataRataHari: 5, jumlahAlur: 1 },
        });
        expect(hasil.perUnit.map((row) => row.unitKerjaId)).toEqual(['dir_ptep']);
        expect(hasil.berkasArsip).toBe(1);
    });
});

describe('GET /api/dashboard/kinerja-alur', () => {
    it('hanya untuk super_admin dan hanya memuat agregat', async () => {
        await isiContoh();
        await request(app).get('/api/dashboard/kinerja-alur').set(sebagai(adminBppt)).expect(403);
        await request(app).get('/api/dashboard/kinerja-alur').expect(401);

        const response = await request(app).get('/api/dashboard/kinerja-alur').set(sebagai(superAdmin)).expect(200);
        expect(response.body.success).toBe(true);
        expect(Object.keys(response.body.data).sort())
            .toEqual(['berkasArsip', 'berkasTanpaLokasi', 'perUnit', 'verifikasiPemicu', 'waktuPenyelesaian']);
        expect(response.body.data.berkasArsip).toBe(4);
        const teks = JSON.stringify(response.body);
        for (const isi of ['BRK-', 'Alur uji', 'RS-2026']) expect(teks).not.toContain(isi);
    });

    it('unitKerjaId mempersempit hitungan untuk super_admin', async () => {
        await isiContoh();
        const response = await request(app).get('/api/dashboard/kinerja-alur?unitKerjaId=dir_bppt').set(sebagai(superAdmin)).expect(200);
        expect(response.body.data.perUnit).toEqual([
            { unitKerjaId: 'dir_bppt', unitKerjaNama: 'Dit. BPPT', berkasArsip: 3, tanpaLokasi: 1, terverifikasi: 1, menungguVerifikasi: 1, belumDicatat: 1 },
        ]);
        expect(response.body.data.waktuPenyelesaian.disposisiKeSelesai).toEqual({ rataRataHari: 2, jumlahAlur: 1 });
    });
});

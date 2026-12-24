import type { PGlite } from '@electric-sql/pglite';
import express from 'express';
import request from 'supertest';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema';
import {
    createMigratedPglite, insertRangkaian, insertSuratMasuk, insertUser, resetRangkaianFixture, seedUnits, uid, type PenggunaUji,
} from './helpers/lacak-pglite';

// Tautan dosir ke alur surat (rangkaian) dan berkas arsip: gerbang akses saat
// menautkan dan melepas, serta penyamaran baris untuk pembaca yang tidak berhak.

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
const sebagai = (user: PenggunaUji) => ({ 'x-uji-pengguna': JSON.stringify(user) });

const adminBppt = { id: uid(911), email: 'admin-bppt@example.test', name: 'Admin BPPT', role: 'admin_unit', unitKerjaId: 'dir_bppt' } satisfies PenggunaUji;
const adminPtep = { id: uid(912), email: 'admin-ptep@example.test', name: 'Admin PTEP', role: 'admin_unit', unitKerjaId: 'dir_ptep' } satisfies PenggunaUji;
const auditorBppt = { id: uid(913), email: 'auditor-bppt@example.test', name: 'Auditor BPPT', role: 'auditor', unitKerjaId: 'dir_bppt' } satisfies PenggunaUji;
const superAdmin = { id: uid(914), email: 'super@example.test', name: 'Super Admin', role: 'super_admin', unitKerjaId: null } satisfies PenggunaUji;

const DOSIR = uid(700);
const DOSIR_PTEP = uid(701);
const LOKASI = uid(750);
const ARSIP = {
    bppt: uid(801), ptep: uid(802), rahasia: uid(803), dariAlur: uid(804), alurUnitLain: uid(805),
} as const;
const JUDUL_PTEP = 'Sengketa lahan unit lain';
const JUDUL_RAHASIA = 'Penyelidikan sangat sensitif';
const ACAK = uid(999_999);

let RS: { terbuka: string; unitLain: string; rahasia: string; diberkaskan: string; digabung: string; arsipUnitLain: string };

const tautanRangkaian = async (dosirId: string, rangkaianId: string) =>
    (await database.query('SELECT 1 FROM dosir_rangkaian WHERE dosir_id = $1 AND rangkaian_id = $2', [dosirId, rangkaianId])).rows.length;
const tautanArsip = async (dosirId: string, arsipId: string) =>
    (await database.query('SELECT 1 FROM dosir_arsip WHERE dosir_id = $1 AND arsip_id = $2', [dosirId, arsipId])).rows.length;
const auditDosir = async (dosirId: string) =>
    (await database.query<{ action: string; changes: any }>(
        `SELECT action, changes FROM audit_log WHERE entity_type = 'dosir' AND entity_id = $1 ORDER BY created_at, id`, [dosirId])).rows;

async function arsip(id: string, unit: string, nomor: string, opsi: { kelas?: string; rangkaianId?: string; lokasi?: string } = {}) {
    await database.query(
        `INSERT INTO arsip (id, unit_kerja_id, jenis_arsip, tahun, nomor_berkas, uraian_berkas, kode_klasifikasi,
             klasifikasi_keamanan, rangkaian_id, storage_location_id)
         VALUES ($1, $2, 'masuk', 2026, $3, $4, 'PT.01', $5, $6, $7)`,
        [id, unit, nomor, `Uraian ${nomor}`, opsi.kelas ?? 'biasa', opsi.rangkaianId ?? null, opsi.lokasi ?? null],
    );
}

beforeAll(async () => {
    database = await createMigratedPglite();
    holder.db = drizzle(database, { schema });
    const { default: dosirRouter } = await import('../routes/dosir.routes');
    app = express();
    app.use(express.json());
    app.use('/api/dosir', dosirRouter);
    app.use((err: any, _req: any, res: any, _next: any) => {
        res.status(err?.statusCode || 500).json({ success: false, error: err?.message || 'Internal error' });
    });
}, 180_000);
afterAll(async () => { await database?.close(); });

beforeEach(async () => {
    // Baris arsip yang berasal dari alur surat tidak dapat dihapus lewat jalur biasa.
    await database.exec('RESET ROLE; SET session_replication_role = replica;');
    await database.exec('TRUNCATE dosir, audit_log, arsip, storage_locations CASCADE');
    await database.exec('SET session_replication_role = origin; SET ROLE simsa_migrator;');
    await resetRangkaianFixture(database);
    await seedUnits(database, [{ id: 'dir_bppt', name: 'Dit. BPPT' }, { id: 'dir_ptep', name: 'Dit. PTEP' }]);
    for (const user of [adminBppt, adminPtep, auditorBppt, superAdmin]) await insertUser(database, user);

    const smBppt = await insertSuratMasuk(database, { n: 1, unit: 'dir_bppt', nomor: 'SM-1/2026', tanggal: '2026-01-05', perihal: 'Permohonan data' });
    const smPtep = await insertSuratMasuk(database, { n: 2, unit: 'dir_ptep', nomor: 'SM-2/2026', tanggal: '2026-01-06', perihal: JUDUL_PTEP });
    const smRahasia = await insertSuratMasuk(database, { n: 3, unit: 'dir_bppt', nomor: 'SM-3/2026', tanggal: '2026-01-07', perihal: JUDUL_RAHASIA, sifat: 'Rahasia' });
    const smBerkas = await insertSuratMasuk(database, { n: 4, unit: 'dir_bppt', nomor: 'SM-4/2026', tanggal: '2026-01-08', perihal: 'Laporan akhir' });
    const smBerkasLain = await insertSuratMasuk(database, { n: 5, unit: 'dir_bppt', nomor: 'SM-5/2026', tanggal: '2026-01-09', perihal: 'Laporan lanjutan' });

    const terbuka = await insertRangkaian(database, {
        n: 1, kode: 'RS-2026-000001', tahun: 2026, pencatat: 'dir_bppt', judul: 'Permohonan data',
        anggota: [{ jenis: 'surat_masuk', id: smBppt, peran: 'induk', unit: 'dir_bppt' }],
    });
    const unitLain = await insertRangkaian(database, {
        n: 2, kode: 'RS-2026-000002', tahun: 2026, pencatat: 'dir_ptep', judul: JUDUL_PTEP,
        anggota: [{ jenis: 'surat_masuk', id: smPtep, peran: 'induk', unit: 'dir_ptep' }],
    });
    const rahasia = await insertRangkaian(database, {
        n: 3, kode: 'RS-2026-000003', tahun: 2026, pencatat: 'dir_bppt', judul: JUDUL_RAHASIA,
        anggota: [{ jenis: 'surat_masuk', id: smRahasia, peran: 'induk', unit: 'dir_bppt' }],
    });
    const diberkaskan = await insertRangkaian(database, {
        n: 4, kode: 'RS-2026-000004', tahun: 2026, pencatat: 'dir_bppt', pengolah: 'dir_bppt', judul: 'Laporan akhir', status: 'selesai',
        anggota: [{ jenis: 'surat_masuk', id: smBerkas, peran: 'induk', unit: 'dir_bppt' }],
    });
    const arsipUnitLain = await insertRangkaian(database, {
        n: 5, kode: 'RS-2026-000005', tahun: 2026, pencatat: 'dir_bppt', pengolah: 'dir_ptep', judul: 'Laporan lanjutan', status: 'selesai',
        anggota: [{ jenis: 'surat_masuk', id: smBerkasLain, peran: 'induk', unit: 'dir_bppt' }],
    });
    const digabung = uid(500_006);
    RS = {
        terbuka: terbuka.id, unitLain: unitLain.id, rahasia: rahasia.id, diberkaskan: diberkaskan.id,
        digabung, arsipUnitLain: arsipUnitLain.id,
    };

    // Baris fixture saja: status berkas dan arsip dari alur surat diisi langsung, tanpa rantai bukti lengkap.
    await database.exec('RESET ROLE; SET session_replication_role = replica;');
    await database.query(
        `UPDATE rangkaian_surat SET status = 'diberkaskan', klasifikasi_item_id = 1, diberkaskan_at = now(), diberkaskan_by = $1
          WHERE id = ANY($2::uuid[])`, [superAdmin.id, [RS.diberkaskan, RS.arsipUnitLain]]);
    await database.query(
        `INSERT INTO rangkaian_surat (id, kode, asal, status, unit_pencatat_id, judul, tahun, digabung_ke_id)
         VALUES ($1, 'RS-2026-000006', 'surat_masuk', 'digabung', 'dir_bppt', 'Alur yang sudah digabung', 2026, $2)`,
        [RS.digabung, RS.terbuka]);
    await database.query(
        `INSERT INTO storage_locations (id, unit_kerja_id, code, name, level) VALUES ($1, 'dir_bppt', 'BOX-01', 'Boks 01', 'box')`, [LOKASI]);
    await arsip(ARSIP.bppt, 'dir_bppt', 'BRK-BPPT', { lokasi: LOKASI });
    await arsip(ARSIP.ptep, 'dir_ptep', 'BRK-PTEP');
    await arsip(ARSIP.rahasia, 'dir_bppt', 'BRK-RAHASIA', { kelas: 'rahasia' });
    await arsip(ARSIP.dariAlur, 'dir_bppt', 'BRK-ALUR', { rangkaianId: RS.diberkaskan });
    await arsip(ARSIP.alurUnitLain, 'dir_ptep', 'BRK-ALUR-PTEP', { rangkaianId: RS.arsipUnitLain });
    await database.exec('SET session_replication_role = origin; SET ROLE simsa_migrator;');

    await database.query(`INSERT INTO dosir (id, unit_kerja_id, kode, judul) VALUES ($1, 'dir_bppt', 'BPPT-2026-001', 'Perkara uji')`, [DOSIR]);
    await database.query(`INSERT INTO dosir (id, unit_kerja_id, kode, judul) VALUES ($1, 'dir_ptep', 'PTEP-2026-001', 'Perkara unit lain')`, [DOSIR_PTEP]);
});

const tautRangkaian = (user: PenggunaUji, rangkaianId: string, notes?: string, dosirId = DOSIR) =>
    request(app).post(`/api/dosir/${dosirId}/rangkaian`).set(sebagai(user)).send(notes === undefined ? { rangkaianId } : { rangkaianId, notes });
const tautArsip = (user: PenggunaUji, arsipId: string, notes?: string, dosirId = DOSIR) =>
    request(app).post(`/api/dosir/${dosirId}/arsip`).set(sebagai(user)).send(notes === undefined ? { arsipId } : { arsipId, notes });

describe('POST /api/dosir/:id/rangkaian', () => {
    it('menautkan alur surat yang terbaca pemanggil dan mencatatnya di audit', async () => {
        const response = await tautRangkaian(adminBppt, RS.terbuka, 'Bahan perkara').expect(201);
        expect(response.body.data).toMatchObject({ dosirId: DOSIR, rangkaianId: RS.terbuka, notes: 'Bahan perkara', addedBy: adminBppt.id });
        expect(await tautanRangkaian(DOSIR, RS.terbuka)).toBe(1);
        expect(await auditDosir(DOSIR)).toEqual([
            { action: 'update', changes: { rangkaianLinked: { rangkaianId: RS.terbuka, notes: 'Bahan perkara' } } },
        ]);
    });

    it('menjawab sama untuk alur surat yang tidak ada dan yang tidak terbaca pemanggil', async () => {
        const tidakAda = await tautRangkaian(adminBppt, ACAK).expect(404);
        const unitLain = await tautRangkaian(adminBppt, RS.unitLain).expect(404);
        expect(unitLain.body).toEqual(tidakAda.body);
        expect(JSON.stringify(unitLain.body)).not.toContain(JUDUL_PTEP);
        expect(await tautanRangkaian(DOSIR, RS.unitLain)).toBe(0);
        expect(await auditDosir(DOSIR)).toEqual([]);
    });

    it('menolak tautan ganda, alur yang sudah digabung, dan dosir yang sudah ditutup', async () => {
        await tautRangkaian(adminBppt, RS.terbuka).expect(201);
        const ganda = await tautRangkaian(adminBppt, RS.terbuka).expect(409);
        expect(ganda.body.error).toBe('Alur surat ini sudah ada di dosir.');

        const digabung = await tautRangkaian(adminBppt, RS.digabung).expect(409);
        expect(digabung.body.error).toContain('sudah digabung');
        expect(await tautanRangkaian(DOSIR, RS.digabung)).toBe(0);

        await database.query(`UPDATE dosir SET status = 'closed' WHERE id = $1`, [DOSIR]);
        const tertutup = await tautRangkaian(adminBppt, RS.diberkaskan).expect(409);
        expect(tertutup.body.error).toContain('tidak dapat ditambah tautan');
        await request(app).delete(`/api/dosir/${DOSIR}/rangkaian/${RS.terbuka}`).set(sebagai(adminBppt)).expect(409);
        expect(await tautanRangkaian(DOSIR, RS.terbuka)).toBe(1);
    });

    it('menolak peran hanya-baca, dosir unit lain, dan isian yang tidak valid', async () => {
        await tautRangkaian(auditorBppt, RS.terbuka).expect(403);
        await tautRangkaian(adminBppt, RS.terbuka, undefined, DOSIR_PTEP).expect(404);
        await request(app).post(`/api/dosir/${DOSIR}/rangkaian`).set(sebagai(adminBppt)).send({ rangkaianId: 'bukan-uuid' }).expect(400);
        await request(app).post(`/api/dosir/${DOSIR}/rangkaian`).set(sebagai(adminBppt)).send({ rangkaianId: RS.terbuka, lain: 1 }).expect(400);
        expect(await tautanRangkaian(DOSIR, RS.terbuka)).toBe(0);
        expect(await tautanRangkaian(DOSIR_PTEP, RS.terbuka)).toBe(0);
    });
});

describe('GET /api/dosir/:id/rangkaian', () => {
    beforeEach(async () => {
        for (const id of [RS.terbuka, RS.unitLain, RS.rahasia, RS.diberkaskan, RS.arsipUnitLain]) {
            await tautRangkaian(superAdmin, id, `Catatan ${id.slice(-1)}`).expect(201);
        }
    });

    it('tautan tidak memberi hak baca: alur yang tidak terbaca tampil tersamar tanpa id, kode, judul, atau catatan', async () => {
        const response = await request(app).get(`/api/dosir/${DOSIR}/rangkaian`).set(sebagai(adminBppt)).expect(200);
        const data: any[] = response.body.data;
        expect(data).toHaveLength(5);

        const teks = JSON.stringify(response.body);
        expect(teks).not.toContain(RS.unitLain);
        expect(teks).not.toContain('RS-2026-000002');
        expect(teks).not.toContain(JUDUL_PTEP);
        // Judul alur dengan induk berklasifikasi terkendali tidak pernah terbaca tanpa izin akses.
        expect(teks).not.toContain(JUDUL_RAHASIA);

        const tersamar = data.filter((row) => row.masked);
        expect(tersamar.length).toBeGreaterThanOrEqual(1);
        for (const row of tersamar) expect(Object.keys(row).sort()).toEqual(['addedAt', 'label', 'masked']);
        expect(tersamar[0].label).toBe('Dikecualikan');

        const terbuka = data.find((row) => row.id === RS.terbuka);
        expect(terbuka).toMatchObject({
            masked: false, kode: 'RS-2026-000001', judul: 'Permohonan data', status: 'aktif', tahun: 2026,
            unitPengolahId: null, unitPengolahNama: null, arsipId: null, nomorBerkas: null, notes: 'Catatan 1',
        });
        expect(typeof terbuka.addedAt).toBe('string');
    });

    it('berkas arsip dari alur surat hanya tampil bila arsipnya boleh dibaca pembaca', async () => {
        const admin = await request(app).get(`/api/dosir/${DOSIR}/rangkaian`).set(sebagai(adminBppt)).expect(200);
        expect(admin.body.data.find((row: any) => row.id === RS.diberkaskan)).toMatchObject({
            status: 'diberkaskan', unitPengolahId: 'dir_bppt', unitPengolahNama: 'Dit. BPPT', arsipId: ARSIP.dariAlur, nomorBerkas: 'BRK-ALUR',
        });
        // Alur terbaca (unit pencatat), tetapi berkas arsipnya milik unit lain.
        expect(admin.body.data.find((row: any) => row.id === RS.arsipUnitLain)).toMatchObject({
            masked: false, status: 'diberkaskan', unitPengolahId: 'dir_ptep', arsipId: null, nomorBerkas: null,
        });
        expect(JSON.stringify(admin.body)).not.toContain('BRK-ALUR-PTEP');
        expect(JSON.stringify(admin.body)).not.toContain(ARSIP.alurUnitLain);

        const superRes = await request(app).get(`/api/dosir/${DOSIR}/rangkaian`).set(sebagai(superAdmin)).expect(200);
        expect(superRes.body.data.every((row: any) => row.masked === false)).toBe(true);
        expect(superRes.body.data.map((row: any) => row.id).sort())
            .toEqual([RS.terbuka, RS.unitLain, RS.rahasia, RS.diberkaskan, RS.arsipUnitLain].sort());
        expect(superRes.body.data.find((row: any) => row.id === RS.arsipUnitLain))
            .toMatchObject({ arsipId: ARSIP.alurUnitLain, nomorBerkas: 'BRK-ALUR-PTEP' });
        expect(superRes.body.data.find((row: any) => row.id === RS.unitLain)).toMatchObject({ judul: JUDUL_PTEP });
    });

    it('dosir di luar cakupan unit pemanggil dijawab 404', async () => {
        const response = await request(app).get(`/api/dosir/${DOSIR}/rangkaian`).set(sebagai(adminPtep)).expect(404);
        expect(response.body).toEqual({ success: false, error: 'Dosir tidak ditemukan atau sudah dihapus.' });
        await request(app).get(`/api/dosir/${ACAK}/rangkaian`).set(sebagai(superAdmin)).expect(404);
    });
});

describe('DELETE /api/dosir/:id/rangkaian/:rangkaianId', () => {
    beforeEach(async () => {
        await tautRangkaian(superAdmin, RS.terbuka).expect(201);
        await tautRangkaian(superAdmin, RS.unitLain).expect(201);
        await database.exec('TRUNCATE audit_log');
    });

    it('melepas tautan yang terbaca dan mencatatnya di audit', async () => {
        const response = await request(app).delete(`/api/dosir/${DOSIR}/rangkaian/${RS.terbuka}`).set(sebagai(adminBppt)).expect(200);
        expect(response.body).toEqual({ success: true, message: 'Alur surat dilepas dari dosir.' });
        expect(await tautanRangkaian(DOSIR, RS.terbuka)).toBe(0);
        expect(await auditDosir(DOSIR)).toEqual([{ action: 'update', changes: { rangkaianUnlinked: { rangkaianId: RS.terbuka } } }]);
    });

    it('tautan ke alur yang tidak terbaca dijawab sama dengan yang tidak tertaut, dan tetap ada', async () => {
        const tidakTertaut = await request(app).delete(`/api/dosir/${DOSIR}/rangkaian/${RS.diberkaskan}`).set(sebagai(adminBppt)).expect(404);
        const tersembunyi = await request(app).delete(`/api/dosir/${DOSIR}/rangkaian/${RS.unitLain}`).set(sebagai(adminBppt)).expect(404);
        expect(tersembunyi.body).toEqual(tidakTertaut.body);
        expect(await tautanRangkaian(DOSIR, RS.unitLain)).toBe(1);
        expect(await auditDosir(DOSIR)).toEqual([]);

        await request(app).delete(`/api/dosir/${DOSIR}/rangkaian/${RS.unitLain}`).set(sebagai(superAdmin)).expect(200);
        expect(await tautanRangkaian(DOSIR, RS.unitLain)).toBe(0);
    });
});

describe('tautan berkas arsip', () => {
    it('menautkan arsip yang boleh dibaca dan menolak arsip unit lain, arsip terkendali, dan arsip yang tidak ada dengan jawaban yang sama', async () => {
        const response = await tautArsip(adminBppt, ARSIP.bppt, 'Berkas utama').expect(201);
        expect(response.body.data).toMatchObject({ dosirId: DOSIR, arsipId: ARSIP.bppt, notes: 'Berkas utama', addedBy: adminBppt.id });

        const tidakAda = await tautArsip(adminBppt, ACAK).expect(404);
        for (const id of [ARSIP.ptep, ARSIP.rahasia]) {
            const ditolak = await tautArsip(adminBppt, id).expect(404);
            expect(ditolak.body).toEqual(tidakAda.body);
            expect(await tautanArsip(DOSIR, id)).toBe(0);
        }
        const ganda = await tautArsip(adminBppt, ARSIP.bppt).expect(409);
        expect(ganda.body.error).toBe('Berkas arsip ini sudah ada di dosir.');
        await tautArsip(auditorBppt, ARSIP.dariAlur).expect(403);
        expect(await auditDosir(DOSIR)).toEqual([
            { action: 'update', changes: { arsipLinked: { arsipId: ARSIP.bppt, notes: 'Berkas utama' } } },
        ]);
    });

    it('daftar menyamarkan arsip yang tidak boleh dibaca pembaca dan memuat lokasi simpan arsip yang terbaca', async () => {
        for (const id of [ARSIP.bppt, ARSIP.ptep, ARSIP.dariAlur]) await tautArsip(superAdmin, id, `Catatan ${id.slice(-1)}`).expect(201);
        // Arsip terkendali hanya dapat ditautkan pemegang izin akses; di sini tautannya sudah ada lebih dulu.
        await tautArsip(superAdmin, ARSIP.rahasia).expect(404);
        await database.query(`INSERT INTO dosir_arsip (dosir_id, arsip_id, notes) VALUES ($1, $2, 'Catatan terkendali')`, [DOSIR, ARSIP.rahasia]);

        const response = await request(app).get(`/api/dosir/${DOSIR}/arsip`).set(sebagai(adminBppt)).expect(200);
        const data: any[] = response.body.data;
        expect(data).toHaveLength(4);
        const teks = JSON.stringify(response.body);
        for (const rahasia of [ARSIP.ptep, ARSIP.rahasia, 'BRK-PTEP', 'BRK-RAHASIA', 'Uraian BRK-RAHASIA', 'Catatan terkendali']) expect(teks).not.toContain(rahasia);

        const tersamar = data.filter((row) => row.masked);
        expect(tersamar).toHaveLength(2);
        for (const row of tersamar) {
            expect(Object.keys(row).sort()).toEqual(['addedAt', 'label', 'masked']);
            expect(row.label).toBe('Dikecualikan');
        }
        expect(data.find((row) => row.id === ARSIP.bppt)).toMatchObject({
            masked: false, nomorBerkas: 'BRK-BPPT', uraianBerkas: 'Uraian BRK-BPPT', tahun: 2026, kodeKlasifikasi: 'PT.01',
            unitKerjaId: 'dir_bppt', storageLocationId: LOKASI, lokasiSimpan: { id: LOKASI, kode: 'BOX-01', nama: 'Boks 01' },
            rangkaianId: null, notes: 'Catatan 1',
        });
        expect(data.find((row) => row.id === ARSIP.dariAlur)).toMatchObject({
            nomorBerkas: 'BRK-ALUR', storageLocationId: null, lokasiSimpan: null, rangkaianId: RS.diberkaskan,
        });

        const superRes = await request(app).get(`/api/dosir/${DOSIR}/arsip`).set(sebagai(superAdmin)).expect(200);
        expect(superRes.body.data.filter((row: any) => !row.masked).map((row: any) => row.id).sort())
            .toEqual([ARSIP.bppt, ARSIP.ptep, ARSIP.dariAlur].sort());
        await request(app).get(`/api/dosir/${DOSIR}/arsip`).set(sebagai(adminPtep)).expect(404);
    });

    it('melepas arsip yang terbaca; tautan ke arsip yang tidak terbaca tetap ada', async () => {
        await tautArsip(superAdmin, ARSIP.bppt).expect(201);
        await tautArsip(superAdmin, ARSIP.ptep).expect(201);
        await database.exec('TRUNCATE audit_log');

        const tidakTertaut = await request(app).delete(`/api/dosir/${DOSIR}/arsip/${ARSIP.dariAlur}`).set(sebagai(adminBppt)).expect(404);
        const tersembunyi = await request(app).delete(`/api/dosir/${DOSIR}/arsip/${ARSIP.ptep}`).set(sebagai(adminBppt)).expect(404);
        expect(tersembunyi.body).toEqual(tidakTertaut.body);
        expect(await tautanArsip(DOSIR, ARSIP.ptep)).toBe(1);

        const response = await request(app).delete(`/api/dosir/${DOSIR}/arsip/${ARSIP.bppt}`).set(sebagai(adminBppt)).expect(200);
        expect(response.body).toEqual({ success: true, message: 'Berkas arsip dilepas dari dosir.' });
        expect(await tautanArsip(DOSIR, ARSIP.bppt)).toBe(0);
        expect(await auditDosir(DOSIR)).toEqual([{ action: 'update', changes: { arsipUnlinked: { arsipId: ARSIP.bppt } } }]);
    });
});

describe('DELETE /api/dosir/:id', () => {
    it('mencatat tautan alur surat dan berkas arsip yang ikut terhapus', async () => {
        await tautRangkaian(superAdmin, RS.terbuka, 'Catatan alur').expect(201);
        await tautRangkaian(superAdmin, RS.unitLain).expect(201);
        await tautArsip(superAdmin, ARSIP.ptep, 'Catatan arsip').expect(201);

        await request(app).delete(`/api/dosir/${DOSIR}`).set(sebagai(adminBppt)).expect(200);
        expect(await tautanRangkaian(DOSIR, RS.unitLain)).toBe(0);
        expect(await tautanArsip(DOSIR, ARSIP.ptep)).toBe(0);

        const hapus = (await auditDosir(DOSIR)).filter((row) => row.action === 'delete');
        expect(hapus).toHaveLength(1);
        const { rangkaian, arsip: arsipTerhapus } = hapus[0].changes.tautanTerhapus;
        expect(rangkaian.map((t: any) => t.rangkaianId).sort()).toEqual([RS.terbuka, RS.unitLain].sort());
        expect(rangkaian.find((t: any) => t.rangkaianId === RS.terbuka)).toMatchObject({ notes: 'Catatan alur' });
        expect(arsipTerhapus).toEqual([expect.objectContaining({ arsipId: ARSIP.ptep, notes: 'Catatan arsip' })]);
        // Alur surat dan arsipnya sendiri tidak ikut terhapus.
        expect((await database.query('SELECT 1 FROM rangkaian_surat WHERE id = $1', [RS.terbuka])).rows).toHaveLength(1);
        expect((await database.query('SELECT 1 FROM arsip WHERE id = $1', [ARSIP.ptep])).rows).toHaveLength(1);
    });
});

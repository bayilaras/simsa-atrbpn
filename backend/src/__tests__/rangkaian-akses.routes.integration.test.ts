import type { PGlite } from '@electric-sql/pglite';
import express from 'express';
import request from 'supertest';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema';
import {
    ANGGOTA, DISPOSISI, GRANT, PENGGUNA, RAHASIA, RANGKAIAN, SURAT, USER_ID, bootRangkaianDatabase, seedRangkaianFixture,
} from './helpers/rangkaian-pglite';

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
vi.mock('../services/blob-storage.service', () => ({
    blobStorageService: { downloadFile: vi.fn(), uploadFile: vi.fn(), uploadUntrustedFile: vi.fn(), deleteFile: vi.fn(), deleteFileGeneration: vi.fn() },
}));
vi.mock('../services/malware-scan-dispatch.service.js', () => ({ scheduleMalwareScanWake: vi.fn() }));

let database: PGlite;
let app: express.Express;
const sebagai = (user: object) => ({ 'x-uji-pengguna': JSON.stringify(user) });

async function auditRows() {
    return (await database.query<any>(`SELECT action, entity_type, entity_id, changes FROM audit_log ORDER BY created_at`)).rows;
}

beforeAll(async () => {
    database = await bootRangkaianDatabase();
    holder.db = drizzle(database, { schema });
    const { default: suratMasukRouter } = await import('../routes/surat-masuk.routes');
    const { default: suratKeluarRouter } = await import('../routes/surat-keluar.routes');
    const { default: rangkaianRouter } = await import('../routes/rangkaian.routes');
    app = express();
    app.use(express.json());
    app.use('/api/surat-masuk', suratMasukRouter);
    app.use('/api/surat-keluar', suratKeluarRouter);
    app.use('/api/rangkaian', rangkaianRouter);
    app.use((error: any, _req: any, res: any, _next: any) => res.status(error?.statusCode || 500).json({ error: error?.message }));
}, 90_000);
afterAll(async () => { await database?.close(); });
beforeEach(async () => { await seedRangkaianFixture(database); });

describe('GET detail surat lintas unit', () => {
    it('pengawas (admin_unit@sesditjen) membaca ND BPPT dan tercatat view_via_rangkaian', async () => {
        const response = await request(app).get(`/api/surat-keluar/${SURAT.skBpptBiasa}`).set(sebagai(PENGGUNA.tu)).expect(200);
        expect(response.body.data).toMatchObject({ id: SURAT.skBpptBiasa, unitKerjaId: 'dir_bppt', aksesMelalui: 'pengawas' });
        // T16-2: pengawas (bukan pemilik) atas SK 'Nota Dinas' → hanya tindak lanjut.
        expect(response.body.data.aksiDiizinkan).toEqual(expect.arrayContaining(['saya_balas', 'buat_nota_dinas']));
        expect(response.body.data.aksiDiizinkan).toHaveLength(2);
        const [audit] = await auditRows();
        expect(audit).toMatchObject({ action: 'view_via_rangkaian', entity_type: 'surat_keluar', entity_id: SURAT.skBpptBiasa });
        expect(audit.changes).toMatchObject({ via: 'pengawas' });
    });

    it('peserta membaca induk surat masuk tanpa mengubah status disposisi', async () => {
        const response = await request(app).get(`/api/surat-masuk/${SURAT.smBiasa}`).set(sebagai(PENGGUNA.bppt)).expect(200);
        expect(response.body.data.aksesMelalui).toBe('peserta');
        const statuses = (await database.query<any>(`SELECT target_unit_id, status FROM surat_distributions ORDER BY id`)).rows;
        expect(statuses).toEqual([
            { target_unit_id: 'dir_bppt', status: 'received' },
            { target_unit_id: 'dir_ptep', status: 'rejected' },
            { target_unit_id: 'dir_ptep', status: 'sent' },
        ]);
    });

    it('pemilik membaca tanpa audit lintas unit', async () => {
        const response = await request(app).get(`/api/surat-masuk/${SURAT.smBiasa}`).set(sebagai(PENGGUNA.tu)).expect(200);
        expect(response.body.data.aksesMelalui).toBe('owner');
        expect(await auditRows()).toHaveLength(0);
    });

    it('pemilik membaca dengan id huruf besar tetap 200 (F1)', async () => {
        // Semua konstanta SURAT/RANGKAIAN/ANGGOTA di helper hanya berisi
        // digit (tanpa a-f), jadi memakai id ad hoc sendiri di sini agar
        // huruf besar benar-benar diuji, bukan no-op pada uppercase().
        const idAsli = '3a0b0000-00c0-4d00-8e00-00000000000f';
        await database.query(`INSERT INTO surat_masuk (id, unit_kerja_id, no_urut, tahun, sifat_surat, perihal, tanggal_surat)
            VALUES ($1, 'sesditjen', 99, 2026, 'biasa', 'Uji id huruf besar rute', '2026-09-01')`, [idAsli]);
        const response = await request(app).get(`/api/surat-masuk/${idAsli.toUpperCase()}`).set(sebagai(PENGGUNA.tu)).expect(200);
        expect(response.body.data).toMatchObject({ id: idAsli, aksesMelalui: 'owner' });
    });

    it('admin_sesditjen dengan unit NULL membaca sebagai pengawas', async () => {
        const response = await request(app).get(`/api/surat-keluar/${SURAT.skBpptBiasa}`).set(sebagai(PENGGUNA.adminSesNull)).expect(200);
        expect(response.body.data.aksesMelalui).toBe('pengawas');
    });

    it.each([
        ['non-peserta', PENGGUNA.plp, 'surat-masuk', SURAT.smBiasa],
        ['disposisi ditolak', PENGGUNA.ptep, 'surat-masuk', SURAT.smBiasa],
        ['grant tanpa jangkauan', PENGGUNA.bppt, 'surat-masuk', SURAT.smTerbatas],
        ['admin_unit@dir_bppt bukan pengawas', PENGGUNA.bppt, 'surat-masuk', SURAT.smTunggal],
        ['staff lama tanpa jangkauan', PENGGUNA.staffSes, 'surat-keluar', SURAT.skBpptBiasa],
        ['auditor lama tanpa jangkauan', PENGGUNA.auditorSes, 'surat-keluar', SURAT.skBpptBiasa],
    ])('%s tetap 404 tanpa audit', async (_nama, user, path, id) => {
        await request(app).get(`/api/${path}/${id}`).set(sebagai(user)).expect(404);
        expect(await auditRows()).toHaveLength(0);
    });

    // Surat unit sendiri yang tampil di daftar: ditolak dengan kode permohonan
    // akses, tetap tanpa isi surat dan tanpa audit baca.
    it('node terkendali tanpa grant milik unit sendiri dijawab 403 perlu persetujuan tanpa audit', async () => {
        const response = await request(app).get(`/api/surat-keluar/${SURAT.skBpptNull}`).set(sebagai(PENGGUNA.bppt)).expect(403);
        expect(response.body.code).toBe('ACCESS_APPROVAL_REQUIRED');
        expect(response.body).not.toHaveProperty('data');
        expect(await auditRows()).toHaveLength(0);
    });

    it('PUT/DELETE lintas unit tetap 404 dan data tidak berubah', async () => {
        await request(app).put(`/api/surat-keluar/${SURAT.skBpptBiasa}`).set(sebagai(PENGGUNA.tu)).send({ perihal: 'Diubah pengawas' }).expect(404);
        await request(app).delete(`/api/surat-keluar/${SURAT.skBpptBiasa}`).set(sebagai(PENGGUNA.tu)).expect(404);
        await request(app).put(`/api/surat-masuk/${SURAT.smBiasa}`).set(sebagai(PENGGUNA.bppt)).send({ perihal: 'Diubah peserta' }).expect(404);
        await request(app).delete(`/api/surat-masuk/${SURAT.smBiasa}`).set(sebagai(PENGGUNA.bppt)).expect(404);
        const sk = (await database.query<any>(`SELECT perihal, is_deleted FROM surat_keluar WHERE id = '${SURAT.skBpptBiasa}'`)).rows[0];
        const sm = (await database.query<any>(`SELECT perihal, is_deleted FROM surat_masuk WHERE id = '${SURAT.smBiasa}'`)).rows[0];
        expect(sk).toEqual({ perihal: 'Tindak lanjut permohonan data', is_deleted: false });
        expect(sm).toEqual({ perihal: 'Permohonan data pertanahan', is_deleted: false });
    });

    it('grant manage + jangkauan pengawas tidak membuka mutasi: tu tetap 404 pada PUT/DELETE skBpptNull', async () => {
        await request(app).put(`/api/surat-keluar/${SURAT.skBpptNull}`).set(sebagai(PENGGUNA.tu)).send({ perihal: 'Diubah lewat grant manage' }).expect(404);
        await request(app).delete(`/api/surat-keluar/${SURAT.skBpptNull}`).set(sebagai(PENGGUNA.tu)).expect(404);
        const sk = (await database.query<any>(`SELECT perihal, is_deleted FROM surat_keluar WHERE id = '${SURAT.skBpptNull}'`)).rows[0];
        expect(sk).toEqual({ perihal: RAHASIA.perihalSkNull, is_deleted: false });
        expect(await auditRows()).toHaveLength(0);
    });
});

describe('aksiDiizinkan dan statusAlur dari server (T16)', () => {
    it('pemilik (TU) surat masuk induk mendapat seluruh aksi pemilik', async () => {
        const { body } = await request(app).get(`/api/surat-masuk/${SURAT.smBiasa}`).set(sebagai(PENGGUNA.tu)).expect(200);
        // Surat anggota alur yang masih berjalan diarsipkan utuh lewat alurnya, jadi `arsipkan` tidak ditawarkan.
        expect([...body.data.aksiDiizinkan].sort()).toEqual(['buat_nota_dinas', 'disposisi', 'edit', 'hapus', 'saya_balas', 'tautkan']);
        expect(body.data).toMatchObject({
            statusAlur: 'ditindaklanjuti',
            distribusiUnitSaya: null,
            rangkaian: { id: RANGKAIAN.rs1, kode: 'RS-2026-000001', status: 'aktif' },
            alurArsip: { melaluiRangkaian: true, sudahAdaBerkasArsip: false, alasanDitahan: expect.stringContaining('RS-2026-000001') },
        });
    });

    it('direktorat penerima disposisi (received) mendapat tindak lanjut dan penyelesaian, tanpa mengubah status disposisi', async () => {
        const { body } = await request(app).get(`/api/surat-masuk/${SURAT.smBiasa}`).set(sebagai(PENGGUNA.bppt)).expect(200);
        expect([...body.data.aksiDiizinkan].sort()).toEqual(['buat_nota_dinas', 'penyelesaian', 'saya_balas']);
        expect(body.data.distribusiUnitSaya).toEqual({ id: DISPOSISI.rs1Bppt, status: 'received' });
        const [row] = (await database.query<any>(`SELECT status FROM surat_distributions WHERE id = '${DISPOSISI.rs1Bppt}'`)).rows;
        expect(row.status).toBe('received');
    });

    it('statusAlur tidak menghitung balasan dari surat keluar yang dihapus (soft delete) — spec §656, GC#29 (F1)', async () => {
        // Satu-satunya relasi aktif ke SM induk: balasan dari SK yang sudah dihapus lunak.
        await database.exec(`
            UPDATE rangkaian_relasi SET jenis_relasi = 'balasan' WHERE dari_anggota_id = '${ANGGOTA.rs1SkBiasa}';
            UPDATE rangkaian_relasi SET cancelled_at = now(), cancelled_by = '${USER_ID.tu}', cancellation_reason = 'Relasi penjelas dibatalkan untuk uji'
                WHERE dari_anggota_id = '${ANGGOTA.rs1SkNull}';
            UPDATE surat_keluar SET is_deleted = true WHERE id = '${SURAT.skBpptBiasa}';`);
        const { body } = await request(app).get(`/api/surat-masuk/${SURAT.smBiasa}`).set(sebagai(PENGGUNA.tu)).expect(200);
        expect(body.data.statusAlur).toBe('didisposisikan');
        // Tanpa disposisi hidup pun tetap terdaftar, bukan ditindaklanjuti.
        await database.exec(`UPDATE surat_distributions SET status = 'rejected' WHERE surat_masuk_id = '${SURAT.smBiasa}';`);
        const tanpaDisposisi = await request(app).get(`/api/surat-masuk/${SURAT.smBiasa}`).set(sebagai(PENGGUNA.tu)).expect(200);
        expect(tanpaDisposisi.body.data.statusAlur).toBe('terdaftar');
    });

    it('statusAlur tidak menganggap relasi menjelaskan/merujuk sebagai tindak lanjut (F1)', async () => {
        // Relasi tindak_lanjut dari SK hidup diubah menjadi 'merujuk'; tersisa 'menjelaskan' (fixture) dan 'merujuk'.
        await database.exec(`
            UPDATE rangkaian_relasi SET jenis_relasi = 'merujuk' WHERE dari_anggota_id = '${ANGGOTA.rs1SkBiasa}';`);
        const { body } = await request(app).get(`/api/surat-masuk/${SURAT.smBiasa}`).set(sebagai(PENGGUNA.tu)).expect(200);
        expect(body.data.statusAlur).toBe('didisposisikan');
        // Kontrol: relasi yang sama sebagai balasan dari SK hidup → ditindaklanjuti.
        await database.exec(`
            UPDATE rangkaian_relasi SET jenis_relasi = 'balasan' WHERE dari_anggota_id = '${ANGGOTA.rs1SkBiasa}';`);
        const balasan = await request(app).get(`/api/surat-masuk/${SURAT.smBiasa}`).set(sebagai(PENGGUNA.tu)).expect(200);
        expect(balasan.body.data.statusAlur).toBe('ditindaklanjuti');
    });

    it('statusAlur surat keluar: hanya balasan/tindak lanjut dari surat keluar hidup yang dihitung (F1)', async () => {
        await database.exec(`
            INSERT INTO rangkaian_relasi (rangkaian_id, dari_anggota_id, ke_anggota_id, jenis_relasi, keterangan)
            VALUES ('${RANGKAIAN.rs1}','${ANGGOTA.rs1SkNull}','${ANGGOTA.rs1SkBiasa}','merujuk','Rujukan antar-ND');`);
        const rujukan = await request(app).get(`/api/surat-keluar/${SURAT.skBpptBiasa}`).set(sebagai(PENGGUNA.bppt)).expect(200);
        expect(rujukan.body.data.statusAlur).toBe('terdaftar');
        await database.exec(`
            UPDATE rangkaian_relasi SET jenis_relasi = 'tindak_lanjut' WHERE dari_anggota_id = '${ANGGOTA.rs1SkNull}' AND ke_anggota_id = '${ANGGOTA.rs1SkBiasa}';`);
        const hidup = await request(app).get(`/api/surat-keluar/${SURAT.skBpptBiasa}`).set(sebagai(PENGGUNA.bppt)).expect(200);
        expect(hidup.body.data.statusAlur).toBe('ditindaklanjuti');
        await database.exec(`UPDATE surat_keluar SET is_deleted = true WHERE id = '${SURAT.skBpptNull}';`);
        const dihapus = await request(app).get(`/api/surat-keluar/${SURAT.skBpptBiasa}`).set(sebagai(PENGGUNA.bppt)).expect(200);
        expect(dihapus.body.data.statusAlur).toBe('terdaftar');
    });

    it('pemilik surat masuk tunggal: statusAlur terdaftar tanpa rangkaian; staff lama tanpa aksi', async () => {
        const tu = await request(app).get(`/api/surat-masuk/${SURAT.smTunggal}`).set(sebagai(PENGGUNA.tu)).expect(200);
        expect(tu.body.data).toMatchObject({ statusAlur: 'terdaftar', rangkaian: null, distribusiUnitSaya: null });
        expect(tu.body.data.aksiDiizinkan).toContain('disposisi');
        const staff = await request(app).get(`/api/surat-masuk/${SURAT.smTunggal}`).set(sebagai(PENGGUNA.staffSes)).expect(200);
        expect(staff.body.data.aksiDiizinkan).toEqual([]);
    });

    it('surat masuk terarsip: pemilik masih dapat menautkan, tanpa edit/hapus/disposisi (C-3)', async () => {
        await database.exec(`UPDATE surat_masuk SET is_archived = true WHERE id = '${SURAT.smTunggal}'`);
        const { body } = await request(app).get(`/api/surat-masuk/${SURAT.smTunggal}`).set(sebagai(PENGGUNA.tu)).expect(200);
        expect(body.data.aksiDiizinkan).toContain('tautkan');
        for (const aksi of ['edit', 'hapus', 'disposisi', 'arsipkan']) expect(body.data.aksiDiizinkan).not.toContain(aksi);
    });

    it('rangkaian dengan disposisi terbuka: pencatat pengawas mendapat Tutup Disposisi, bukan Tandai Selesai/Berkaskan', async () => {
        const { body } = await request(app).get(`/api/rangkaian/${RANGKAIAN.rs1}`).set(sebagai(PENGGUNA.tu)).expect(200);
        expect([...body.data.aksiDiizinkan].sort()).toEqual(['batal_relasi', 'gabung', 'tutup_disposisi', 'ubah_unit_pengolah']);
    });

    it('super_admin tanpa unit pengawas tidak ditawari Tutup Disposisi (CTRL-1)', async () => {
        const { body } = await request(app).get(`/api/rangkaian/${RANGKAIAN.rs1}`).set(sebagai(PENGGUNA.superAdmin)).expect(200);
        expect([...body.data.aksiDiizinkan].sort()).toEqual(['batal_relasi', 'gabung', 'ubah_unit_pengolah']);
    });

    it('tanpa penghalang: unit pengolah mendapat Tandai Selesai dan Berkaskan (by-surat juga)', async () => {
        await database.exec(`
            UPDATE surat_distributions SET status = 'processed', processed_at = now() WHERE id = '${DISPOSISI.rs1Bppt}';
            UPDATE surat_keluar SET approval_status = 'approved' WHERE id IN ('${SURAT.skBpptBiasa}', '${SURAT.skBpptNull}');`);
        const detail = await request(app).get(`/api/rangkaian/${RANGKAIAN.rs1}`).set(sebagai(PENGGUNA.bppt)).expect(200);
        expect([...detail.body.data.aksiDiizinkan].sort()).toEqual(['berkaskan', 'tandai_selesai']);
        const bySurat = await request(app).get(`/api/rangkaian/by-surat/surat_masuk/${SURAT.smBiasa}`).set(sebagai(PENGGUNA.bppt)).expect(200);
        expect([...bySurat.body.data.aksiDiizinkan].sort()).toEqual(['berkaskan', 'tandai_selesai']);
    });

    it('node yang terbaca lewat grant: audit memuat grantIds, grant ditandai terpakai, dan grantIds tidak ada di body (T16-8)', async () => {
        const { body } = await request(app).get(`/api/rangkaian/${RANGKAIAN.rs2}`).set(sebagai(PENGGUNA.ptep)).expect(200);
        expect(body.data).not.toHaveProperty('grantIds');
        expect(JSON.stringify(body)).not.toContain(GRANT.ptepSmTerbatas);
        const [audit] = await auditRows();
        expect(audit).toMatchObject({ action: 'view_via_rangkaian', entity_type: 'rangkaian_surat', entity_id: RANGKAIAN.rs2 });
        expect(audit.changes.grantIds).toEqual([GRANT.ptepSmTerbatas]);
        const [grant] = (await database.query<any>(`SELECT last_used_at FROM record_access_grants WHERE id = '${GRANT.ptepSmTerbatas}'`)).rows;
        expect(grant.last_used_at).not.toBeNull();
    });
});

describe('GET /api/rangkaian', () => {
    it('pengawas mendapat rangkaian tersamar dan tercatat di audit', async () => {
        const response = await request(app).get(`/api/rangkaian/${RANGKAIAN.rs2}`).set(sebagai(PENGGUNA.tu)).expect(200);
        expect(response.body.data.aksesMelalui).toBe('pengawas');
        expect(response.body.data.anggota[0]).toEqual({ anggotaId: ANGGOTA.rs2Sm, jenis: 'surat_masuk', unitNama: 'Sekretariat Ditjen', label: 'Dikecualikan', masked: true, dapatAjukanAkses: false });
        expect(JSON.stringify(response.body)).not.toContain(RAHASIA.perihalSmTerbatas);
        const [audit] = await auditRows();
        expect(audit).toMatchObject({ action: 'view_via_rangkaian', entity_type: 'rangkaian_surat', entity_id: RANGKAIAN.rs2 });
    });

    it('non-peserta mendapat 404 tanpa audit', async () => {
        await request(app).get(`/api/rangkaian/${RANGKAIAN.rs1}`).set(sebagai(PENGGUNA.plp)).expect(404);
        expect(await auditRows()).toHaveLength(0);
    });

    it('pemilik tanpa jangkauan (staff lama) tidak diaudit sebagai lintas unit', async () => {
        const response = await request(app).get(`/api/rangkaian/${RANGKAIAN.rs1}`).set(sebagai(PENGGUNA.staffSes)).expect(200);
        expect(response.body.data.aksesMelalui).toBe('owner');
        expect(await auditRows()).toHaveLength(0);
    });

    it('by-surat mengembalikan rangkaian anggota, null untuk surat tunggal, 404 bila surat tak terbaca', async () => {
        const anggota = await request(app).get(`/api/rangkaian/by-surat/surat_masuk/${SURAT.smBiasa}`).set(sebagai(PENGGUNA.bppt)).expect(200);
        expect(anggota.body.data.rangkaian.id).toBe(RANGKAIAN.rs1);
        const tunggal = await request(app).get(`/api/rangkaian/by-surat/surat_keluar/${SURAT.skBpptTunggal}`).set(sebagai(PENGGUNA.bppt)).expect(200);
        expect(tunggal.body).toEqual({ success: true, data: null });
        await request(app).get(`/api/rangkaian/by-surat/surat_masuk/${SURAT.smBiasa}`).set(sebagai(PENGGUNA.plp)).expect(404);
    });

    it('memvalidasi parameter', async () => {
        await request(app).get('/api/rangkaian/bukan-uuid').set(sebagai(PENGGUNA.tu)).expect(400);
        await request(app).get(`/api/rangkaian/by-surat/arsip/${SURAT.smBiasa}`).set(sebagai(PENGGUNA.tu)).expect(400);
        await request(app).get('/api/rangkaian/by-surat/surat_masuk/bukan-uuid').set(sebagai(PENGGUNA.tu)).expect(400);
    });
});

// F-I3: tombol Tutup per baris — `dapatDitutup` dihitung dengan predikat Tutup
// (CTRL-1, cakupan pengawas atas unit SM, status sent/received) per disposisi.
describe('GET /api/rangkaian/:id — dapatDitutup per disposisi (F-I3)', () => {
    const DIST_BAGIAN = '52000000-0000-4000-8000-0000000000f3';
    beforeEach(async () => {
        // SM Bagian Umum (di luar cakupan pengawas) masuk rs1 lewat tautan/gabung, dengan disposisi terbuka.
        await database.exec(`
            INSERT INTO rangkaian_anggota (rangkaian_id, surat_masuk_id, unit_kerja_id, peran, sumber)
                VALUES ('${RANGKAIAN.rs1}', '${SURAT.smBagian}', 'bagian_umum', 'anggota', 'tautan');
            INSERT INTO surat_distributions (id, surat_masuk_id, source_unit_id, target_unit_id, status, rangkaian_id)
                VALUES ('${DIST_BAGIAN}', '${SURAT.smBagian}', 'bagian_umum', 'dir_uji', 'sent', '${RANGKAIAN.rs1}');
        `);
    });

    const petaDitutup = (body: any) => Object.fromEntries(body.data.disposisi.map((d: any) => [d.id, d.dapatDitutup]));

    it('pengawas: hanya baris terbuka dengan SM dalam cakupan yang dapat ditutup', async () => {
        const res = await request(app).get(`/api/rangkaian/${RANGKAIAN.rs1}`).set(sebagai(PENGGUNA.tu)).expect(200);
        expect(res.body.data.aksiDiizinkan).toContain('tutup_disposisi');
        expect(petaDitutup(res.body)).toMatchObject({
            [DISPOSISI.rs1Bppt]: true,   // received, SM sesditjen
            [DISPOSISI.rs1Ptep]: false,  // rejected
            [DIST_BAGIAN]: false,        // SM bagian_umum di luar cakupan → server 403
        });
        // Setara endpoint: baris di luar cakupan memang ditolak server.
        await request(app).post(`/api/rangkaian/disposisi/${DIST_BAGIAN}/tutup`).set(sebagai(PENGGUNA.tu))
            .send({ alasan: 'Target tidak dapat memproses surat ini' }).expect(403);
    });

    it('super_admin (CTRL-1) dan admin non-pengawas: tidak ada baris yang dapat ditutup', async () => {
        for (const pengguna of [PENGGUNA.superAdmin, PENGGUNA.bppt]) {
            const res = await request(app).get(`/api/rangkaian/${RANGKAIAN.rs1}`).set(sebagai(pengguna)).expect(200);
            expect(Object.values(petaDitutup(res.body)).every((v) => v === false)).toBe(true);
        }
    });
});

// Tombol Batalkan Relasi per relasi — `bolehBatal` memakai predikat endpoint
// batal: pembuat relasi (FULL_ADMIN) atau pengawas unit pencatat.
describe('GET /api/rangkaian/:id — bolehBatal per relasi', () => {
    beforeEach(async () => {
        await database.exec(`
            UPDATE rangkaian_relasi SET created_by = '${USER_ID.bppt}' WHERE rangkaian_id = '${RANGKAIAN.rs1}' AND jenis_relasi = 'tindak_lanjut';
            UPDATE rangkaian_relasi SET created_by = '${USER_ID.ptep}' WHERE rangkaian_id = '${RANGKAIAN.rs1}' AND jenis_relasi = 'menjelaskan';
        `);
    });

    const petaBatal = (body: any) => Object.fromEntries(body.data.relasi.map((r: any) => [r.jenisRelasi, r.bolehBatal]));
    const relasiId = async (jenis: string) => (await database.query<{ id: string }>(
        `SELECT id::text AS id FROM rangkaian_relasi WHERE rangkaian_id = $1 AND jenis_relasi = $2`, [RANGKAIAN.rs1, jenis])).rows[0].id;

    it('pembuat relasi bukan pengawas: true hanya pada relasinya, setara endpoint batal', async () => {
        const res = await request(app).get(`/api/rangkaian/${RANGKAIAN.rs1}`).set(sebagai(PENGGUNA.bppt)).expect(200);
        expect(res.body.data.aksiDiizinkan).not.toContain('batal_relasi');
        // menjelaskan dibuat admin unit lain → false.
        expect(petaBatal(res.body)).toEqual({ tindak_lanjut: true, menjelaskan: false });
        await request(app).post(`/api/rangkaian/relasi/${await relasiId('menjelaskan')}/batal`).set(sebagai(PENGGUNA.bppt))
            .send({ alasan: 'Relasi dibuat keliru oleh unit lain' }).expect(403);
        await request(app).post(`/api/rangkaian/relasi/${await relasiId('tindak_lanjut')}/batal`).set(sebagai(PENGGUNA.bppt))
            .send({ alasan: 'Relasi dibuat keliru oleh unit ini' }).expect(200);
    });

    it('pengawas dan super_admin: true pada semua relasi', async () => {
        for (const pengguna of [PENGGUNA.tu, PENGGUNA.superAdmin]) {
            const res = await request(app).get(`/api/rangkaian/${RANGKAIAN.rs1}`).set(sebagai(pengguna)).expect(200);
            expect(res.body.data.aksiDiizinkan).toContain('batal_relasi');
            expect(petaBatal(res.body)).toEqual({ tindak_lanjut: true, menjelaskan: true });
        }
    });

    it('rangkaian diberkaskan: tidak ada relasi yang dapat dibatalkan', async () => {
        // Seperti guard-surat-masuk.integration: PGlite ini tanpa baris
        // klasifikasi_arsip, jadi CHECK berkas dilepas hanya di DB uji ini.
        await database.query('ALTER TABLE rangkaian_surat DROP CONSTRAINT IF EXISTS rangkaian_berkas_check');
        await database.query(`UPDATE rangkaian_surat SET status = 'diberkaskan', diberkaskan_at = now(), diberkaskan_by = $2
            WHERE id = $1`, [RANGKAIAN.rs1, USER_ID.tu]);
        const res = await request(app).get(`/api/rangkaian/${RANGKAIAN.rs1}`).set(sebagai(PENGGUNA.bppt)).expect(200);
        expect(petaBatal(res.body)).toEqual({ tindak_lanjut: false, menjelaskan: false });
    });
});

describe('PUT multipart surat masuk anggota rangkaian (N-2)', () => {
    // Uji ini sengaja tanpa sanitizeInput global (app.ts memasangnya sebelum
    // multer, sehingga isi multipart tidak pernah tersanitasi di sana). Route
    // wajib menyanitasi isi multipart SEBELUM guard membandingkan nilai lama.
    const koreksi = async () => (await database.query<any>(
        `SELECT count(*)::int AS n FROM audit_log WHERE entity_type = 'rangkaian_surat' AND changes->>'koreksiAnggota' = 'true'`)).rows[0].n;

    it('perihal yang hanya beda tag/spasi disimpan tersanitasi, bukan mentah', async () => {
        await request(app).put(`/api/surat-masuk/${SURAT.smBiasa}`).set(sebagai(PENGGUNA.tu))
            .field('perihal', 'Permohonan <b>data</b>   pertanahan').expect(200);
        const sm = (await database.query<any>(`SELECT perihal FROM surat_masuk WHERE id = '${SURAT.smBiasa}'`)).rows[0];
        expect(sm.perihal).toBe('Permohonan data pertanahan');
        expect(await koreksi()).toBe(0);
    });

    it('perihal bertag yang benar-benar berubah tetap wajib alasan', async () => {
        await request(app).put(`/api/surat-masuk/${SURAT.smBiasa}`).set(sebagai(PENGGUNA.tu))
            .field('perihal', 'Permohonan <i>data</i> baru').expect(400);
        const sm = (await database.query<any>(`SELECT perihal FROM surat_masuk WHERE id = '${SURAT.smBiasa}'`)).rows[0];
        expect(sm.perihal).toBe('Permohonan data pertanahan');
    });
});

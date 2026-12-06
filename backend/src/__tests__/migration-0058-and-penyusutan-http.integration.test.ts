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
vi.mock('../middlewares/auth.middleware', () => ({
    authMiddleware: (req: any, _res: any, next: any) => {
        req.user = holder.user;
        next();
    },
}));
vi.mock('../config/rate-limits.js', async importOriginal => ({
    ...await importOriginal<typeof import('../config/rate-limits.js')>(),
    createRateLimiterStore: () => undefined,
}));

const { default: penyusutanRouter } = await import('../routes/penyusutan.routes');
const { canonicalSha256 } = await import('../services/retention-governance.service');

const IDS = {
    arsipDraft: '73000000-0000-4000-8000-000000000001',
    arsipLend: '73000000-0000-4000-8000-000000000002',
    boxLend: '73000000-0000-4000-8000-000000000003',
    arsipEligible: '73000000-0000-4000-8000-000000000004',
    ruleSetKlas: '73000000-0000-4000-8000-000000000005',
    ruleSetJra: '73000000-0000-4000-8000-000000000006',
    snapshotEligible: '73000000-0000-4000-8000-000000000007',
    triggerEligible: '73000000-0000-4000-8000-000000000008',
    batchExec: '73000000-0000-4000-8000-000000000011',
    itemExec: '73000000-0000-4000-8000-000000000012',
    autentikasi1: '73000000-0000-4000-8000-000000000021',
};

describe('Migrasi 0058 (Trigger Imutabilitas & Indeks Unik) + Penyusutan HTTP (PGlite nyata)', () => {
    let database: PGlite;
    let app: express.Express;

    beforeAll(async () => {
        database = await bootRangkaianDatabase();
        holder.db = drizzle(database, { schema });
        await seedRangkaianFixture(database);

        await database.exec(`
            INSERT INTO storage_locations (id, unit_kerja_id, code, name, level, capacity)
            VALUES ('${IDS.boxLend}', 'sesditjen', 'G9-R1-B01', 'Boks Uji 0058', 'box', 10);

            INSERT INTO arsip (id, unit_kerja_id, jenis_arsip, tahun, nomor_berkas, uraian_berkas, klasifikasi_keamanan)
            VALUES
                ('${IDS.arsipDraft}', 'sesditjen', 'masuk', 2020, 'P58-01', 'Berkas Uji Trigger 0058', 'biasa'),
                ('${IDS.arsipLend}', 'sesditjen', 'masuk', 2021, 'P58-02', 'Berkas Uji Peminjaman Unik 0058', 'biasa');
        `);

        // Seed satu arsip layak penyusutan (provenance + pemicu retensi terverifikasi)
        await database.exec('RESET ROLE; SET session_replication_role = replica;');
        await database.query(
            `INSERT INTO regulatory_rule_sets (
                id, instrument_type, version, name, legal_basis, regulation_number, status, effective_from, created_by
            ) VALUES
                ($1, 'klasifikasi', '2026-p58', 'Klasifikasi P58', 'Permen Uji', '1/2026', 'active', '2026-01-01', $3),
                ($2, 'jra', '2026-p58', 'JRA P58', 'Permen Uji', '2/2026', 'active', '2026-01-01', $3)`,
            [IDS.ruleSetKlas, IDS.ruleSetJra, USER_ID.superAdmin],
        );
        const klasRow = await database.query<{ id: number }>(
            `INSERT INTO klasifikasi_arsip (rule_set_id, kode, jenis, tipe, source_record_key)
             VALUES ($1, 'PT.58', 'Pertanahan P58', 'substantif', 'klas:PT.58') RETURNING id`,
            [IDS.ruleSetKlas],
        );
        const jraRow = await database.query<{ id: number }>(
            `INSERT INTO jadwal_retensi_arsip (
                rule_set_id, kode, uraian, retensi_aktif, retensi_inaktif, keterangan,
                tipe, active_months, inactive_months, calculation_mode, disposition_code
            ) VALUES (
                $1, 'PT.58.01', 'Arsip Uji Pemindahan', '1 tahun', '1 tahun', 'Musnah',
                'substantif', 12, 12, 'duration', 'musnah'
            ) RETURNING id`,
            [IDS.ruleSetJra],
        );
        const snapshot = {
            schemaVersion: 1,
            mapping: null,
            classification: { itemId: klasRow.rows[0].id, ruleSetId: IDS.ruleSetKlas, code: 'PT.58', title: 'Pertanahan P58' },
            retention: {
                itemId: jraRow.rows[0].id,
                ruleSetId: IDS.ruleSetJra,
                code: 'PT.58.01',
                title: 'Arsip Uji Pemindahan',
                activeText: '1 tahun',
                inactiveText: '1 tahun',
                activeMonths: 12,
                inactiveMonths: 12,
                calculationMode: 'duration',
                dispositionCode: 'musnah',
                dispositionText: 'Musnah',
                triggerGuidance: null,
            },
        };
        const snapshotSha256 = canonicalSha256(snapshot);
        const retentionDecisionHash = canonicalSha256(snapshot.retention);
        const klasSnapshotHash = canonicalSha256(snapshot.classification);

        await database.query(
            `INSERT INTO arsip (
                id, unit_kerja_id, jenis_arsip, tahun, nomor_berkas, uraian_berkas, klasifikasi_keamanan,
                kode_klasifikasi, klasifikasi_arsip_id, klasifikasi_rule_set_id, klasifikasi_snapshot_hash,
                jra_kode, jra_item_id, jra_rule_set_id, jra_version, jra_reference,
                retensi_aktif, retensi_inaktif, hasil_akhir,
                rule_provenance_status, retention_decision_hash, current_rule_snapshot_id,
                current_retention_trigger_event_id, retention_trigger_type, retention_trigger_label,
                retention_trigger_date, retention_trigger_evidence, tanggal_kadaluarsa,
                disposal_status, legal_hold
            ) VALUES (
                $1, 'sesditjen', 'masuk', 2020, 'P58-03', 'Berkas Layak Penyusutan HTTP', 'biasa',
                'PT.58', $2, $3, $4,
                'PT.58.01', $5, $6, '2026-p58', 'Permen Uji',
                '1 tahun', '1 tahun', 'Musnah',
                'verified', $7, $8,
                $9, 'kegiatan_selesai', 'Selesai 2020', '2020-01-01', 'urn:uji:p58', '2022-01-01',
                'active', false
            )`,
            [
                IDS.arsipEligible, klasRow.rows[0].id, IDS.ruleSetKlas, klasSnapshotHash,
                jraRow.rows[0].id, IDS.ruleSetJra, retentionDecisionHash, IDS.snapshotEligible, IDS.triggerEligible,
            ],
        );
        await database.query(
            `INSERT INTO arsip_rule_snapshots (
                id, arsip_id, revision, status, klasifikasi_item_id, klasifikasi_rule_set_id,
                jra_item_id, jra_rule_set_id, snapshot, snapshot_sha256, created_by
            ) VALUES ($1, $2, 1, 'verified', $3, $4, $5, $6, $7::jsonb, $8, $9)`,
            [
                IDS.snapshotEligible, IDS.arsipEligible, klasRow.rows[0].id, IDS.ruleSetKlas,
                jraRow.rows[0].id, IDS.ruleSetJra, JSON.stringify(snapshot), snapshotSha256, USER_ID.superAdmin,
            ],
        );
        await database.query(
            `INSERT INTO retention_trigger_events (
                id, arsip_id, revision, event_type, event_date, label, evidence_uri, evidence_sha256, actor_id
            ) VALUES ($1, $2, 1, 'kegiatan_selesai', '2020-01-01', 'Selesai 2020', 'urn:uji:p58', $3, $4)`,
            [IDS.triggerEligible, IDS.arsipEligible, 'e'.repeat(64), USER_ID.tu],
        );
        await database.query(
            `INSERT INTO retention_trigger_verifications (event_id, verdict, note, verifier_id)
             VALUES ($1, 'verified', 'Terverifikasi independen', $2)`,
            [IDS.triggerEligible, USER_ID.superAdmin],
        );
        await database.exec('SET session_replication_role = origin; SET ROLE simsa_migrator;');

        app = express();
        app.use(express.json());
        app.use('/api/penyusutan', penyusutanRouter);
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

    describe('Trigger imutabilitas migrasi 0058', () => {
        it('penyusutan_items_executed_immutable mengizinkan mutasi saat draft namun menolak UPDATE dan DELETE (SQLSTATE 55000) setelah executed', async () => {
            await database.query(
                `INSERT INTO penyusutan_arsip (id, unit_kerja_id, jenis_penyusutan, status, created_by)
                 VALUES ($1, 'sesditjen', 'pemindahan', 'draft', $2)`,
                [IDS.batchExec, USER_ID.tu],
            );
            await database.query(
                `INSERT INTO penyusutan_items (id, penyusutan_id, arsip_id, nomor_urut, keterangan)
                 VALUES ($1, $2, $3, 1, 'Catatan awal')`,
                [IDS.itemExec, IDS.batchExec, IDS.arsipDraft],
            );

            // Saat batch masih draft, UPDATE diperbolehkan
            await database.query(
                `UPDATE penyusutan_items SET keterangan = 'Catatan diubah saat draft' WHERE id = $1`,
                [IDS.itemExec],
            );

            // Ubah status batch menjadi executed
            await database.query(
                `UPDATE penyusutan_arsip SET status = 'executed' WHERE id = $1`,
                [IDS.batchExec],
            );

            // Setelah executed, UPDATE dan DELETE item wajib ditolak oleh trigger 0058
            await expect(
                database.query(`UPDATE penyusutan_items SET keterangan = 'Ubah ilegal' WHERE id = $1`, [IDS.itemExec]),
            ).rejects.toThrow(/imutabel/i);

            await expect(
                database.query(`DELETE FROM penyusutan_items WHERE id = $1`, [IDS.itemExec]),
            ).rejects.toThrow(/imutabel/i);
        });

        it('autentikasi_finalized_immutable mengizinkan finalisasi dari NULL lalu menolak UPDATE dan DELETE setelah file_lampiran terisi', async () => {
            await database.query(
                `INSERT INTO autentikasi (id, nomor_berita_acara, tanggal_autentikasi, dilakukan_oleh, kegiatan, jumlah_arsip)
                 VALUES ($1, 'BA-AUT-001/2026', '2026-03-10', $2, 'Alih Media Warkah Uji', 5)`,
                [IDS.autentikasi1, USER_ID.tu],
            );

            // Sebelum difinalisasi (file_lampiran IS NULL), UPDATE untuk melampirkan PDF final diizinkan
            await database.query(
                `UPDATE autentikasi
                 SET file_lampiran = 'https://store.private.blob.vercel-storage.com/autentikasi/ba.pdf',
                     file_lampiran_sha256 = $2,
                     file_lampiran_size_bytes = 4096
                 WHERE id = $1`,
                [IDS.autentikasi1, 'd'.repeat(64)],
            );

            // Setelah difinalisasi, UPDATE maupun DELETE wajib ditolak oleh trigger 0058
            await expect(
                database.query(`UPDATE autentikasi SET kegiatan = 'Ubah pasca finalisasi' WHERE id = $1`, [IDS.autentikasi1]),
            ).rejects.toThrow(/imutabel/i);

            await expect(
                database.query(`DELETE FROM autentikasi WHERE id = $1`, [IDS.autentikasi1]),
            ).rejects.toThrow(/imutabel/i);
        });
    });

    describe('Indeks unik parsial & ekspresi migrasi 0058', () => {
        it('mencegah peminjaman aktif ganda pada arsip dan boks yang sama, tetapi mengizinkan pinjam ulang setelah returned', async () => {
            // Peminjaman arsip aktif pertama sukses
            const firstArsip = await database.query<{ id: string }>(
                `INSERT INTO archive_lending (lending_type, arsip_id, borrower_id, borrower_name, borrow_date, due_date, status)
                 VALUES ('arsip', $1, $2, 'Peminjam 1', '2026-04-01', '2026-04-10', 'borrowed') RETURNING id`,
                [IDS.arsipLend, USER_ID.tu],
            );

            // Peminjaman aktif kedua pada arsip sama wajib ditolak (23505)
            await expect(
                database.query(
                    `INSERT INTO archive_lending (lending_type, arsip_id, borrower_id, borrower_name, borrow_date, due_date, status)
                     VALUES ('arsip', $1, $2, 'Peminjam 2', '2026-04-02', '2026-04-12', 'overdue')`,
                    [IDS.arsipLend, USER_ID.tu],
                ),
            ).rejects.toThrow(/archive_lending_active_arsip_uidx|unique/i);

            // Setelah dikembalikan, peminjaman baru pada arsip sama berhasil
            await database.query(`UPDATE archive_lending SET status = 'returned', return_date = '2026-04-05' WHERE id = $1`, [firstArsip.rows[0].id]);
            await database.query(
                `INSERT INTO archive_lending (lending_type, arsip_id, borrower_id, borrower_name, borrow_date, due_date, status)
                 VALUES ('arsip', $1, $2, 'Peminjam 3', '2026-04-06', '2026-04-16', 'borrowed')`,
                [IDS.arsipLend, USER_ID.tu],
            );

            // Peminjaman boks aktif ganda wajib ditolak (23505)
            await database.query(
                `INSERT INTO archive_lending (lending_type, storage_location_id, borrower_id, borrower_name, borrow_date, due_date, status)
                 VALUES ('box', $1, $2, 'Peminjam Boks 1', '2026-04-01', '2026-04-10', 'borrowed')`,
                [IDS.boxLend, USER_ID.tu],
            );
            await expect(
                database.query(
                    `INSERT INTO archive_lending (lending_type, storage_location_id, borrower_id, borrower_name, borrow_date, due_date, status)
                     VALUES ('box', $1, $2, 'Peminjam Boks 2', '2026-04-02', '2026-04-12', 'borrowed')`,
                    [IDS.boxLend, USER_ID.tu],
                ),
            ).rejects.toThrow(/archive_lending_active_box_uidx|unique/i);
        });

        it('menolak duplikasi email tanpa beda huruf besar/kecil (users_email_lower_uidx)', async () => {
            await database.query(
                `INSERT INTO users (email, name, role, unit_kerja_id) VALUES ('Unik.Case@Example.Test', 'User A', 'staff', 'sesditjen')`,
            );
            await expect(
                database.query(
                    `INSERT INTO users (email, name, role, unit_kerja_id) VALUES ('unik.case@example.test', 'User B', 'staff', 'sesditjen')`,
                ),
            ).rejects.toThrow(/users_email_lower_uidx|unique/i);
        });
    });

    describe('HTTP DB-backed /api/penyusutan (RBAC nyata + Zod + SQL)', () => {
        it('menolak peran staff (read-only) dengan 403 pada POST /api/penyusutan', async () => {
            holder.user = PENGGUNA.staffSes;
            const res = await request(app)
                .post('/api/penyusutan')
                .send({
                    unitKerjaId: 'sesditjen',
                    jenisPenyusutan: 'alih_media',
                    arsipIds: [IDS.arsipLend],
                    keterangan: 'Tidak boleh dibuat staf',
                })
                .expect(403);
            expect(res.body).toHaveProperty('error');
        });

        it('menolak jenis penyerahan legacy lewat Zod (400), lalu membuat batch alih_media, menegakkan isolasi unit pada GET/:id, dan menghapus batch draft lewat HTTP nyata', async () => {
            holder.user = PENGGUNA.tu;
            // Penyerahan permanen legacy wajib ditolak oleh schema validasi
            await request(app)
                .post('/api/penyusutan')
                .send({
                    unitKerjaId: 'sesditjen',
                    jenisPenyusutan: 'penyerahan',
                    arsipIds: [IDS.arsipLend],
                })
                .expect(400);

            const created = await request(app)
                .post('/api/penyusutan')
                .send({
                    unitKerjaId: 'sesditjen',
                    jenisPenyusutan: 'pemindahan',
                    arsipIds: [IDS.arsipEligible],
                    keterangan: 'Batch pemindahan integrasi DB',
                })
                .expect(201);
            const batchId = created.body.data?.id ?? created.body.id;
            expect(batchId).toMatch(/^[0-9a-f-]{36}$/i);

            // Daftar dan detail unit sendiri berhasil
            const detail = await request(app)
                .get(`/api/penyusutan/${batchId}`)
                .expect(200);
            expect(detail.body.data?.jenisPenyusutan ?? detail.body.jenisPenyusutan).toBe('pemindahan');

            // Unit lain (dir_bppt) tidak boleh mengakses batch sesditjen -> 404
            holder.user = PENGGUNA.bppt;
            await request(app)
                .get(`/api/penyusutan/${batchId}`)
                .expect(404);

            // Admin unit asal menghapus batch draft -> terhapus di DB
            holder.user = PENGGUNA.tu;
            await request(app)
                .delete(`/api/penyusutan/${batchId}`)
                .expect(200);

            const remaining = await database.query(
                'SELECT id FROM penyusutan_arsip WHERE id = $1',
                [batchId],
            );
            expect(remaining.rows).toHaveLength(0);
        });
    });
});

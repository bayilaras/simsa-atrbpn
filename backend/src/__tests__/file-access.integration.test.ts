import { Readable } from 'node:stream';
import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema';
import { PENGGUNA, bootRangkaianDatabase, seedRangkaianFixture } from './helpers/rangkaian-pglite';

const holder = vi.hoisted(() => ({
    db: null as any,
    user: null as any,
    downloadFile: vi.fn(),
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
vi.mock('../services/blob-storage.service', () => ({
    blobStorageService: {
        downloadFile: holder.downloadFile,
    },
}));

const { default: fileAccessRouter } = await import('../routes/file-access.routes');

const IDS = {
    smBiasa: '71000000-0000-4000-8000-000000000001',
    smQuarantined: '71000000-0000-4000-8000-000000000002',
    arsipRahasia: '71000000-0000-4000-8000-000000000003',
    attClean: '71000000-0000-4000-8000-000000000011',
    attInfected: '71000000-0000-4000-8000-000000000012',
    attRahasia: '71000000-0000-4000-8000-000000000013',
};

const BLOB = {
    clean: 'https://store.private.blob.vercel-storage.com/surat-masuk/clean.pdf',
    infected: 'https://store.private.blob.vercel-storage.com/surat-masuk/infected.pdf',
    rahasia: 'https://store.private.blob.vercel-storage.com/arsip/rahasia.pdf',
};

describe('GET /api/files/:entityType/:entityId (DB-backed PGlite + RBAC + Grant + Quarantine)', () => {
    let database: PGlite;
    let app: express.Express;

    beforeAll(async () => {
        database = await bootRangkaianDatabase();
        holder.db = drizzle(database, { schema });
        await seedRangkaianFixture(database);

        await database.exec(`
            INSERT INTO surat_masuk (id, unit_kerja_id, no_urut, tahun, nomor_surat, tanggal_surat, perihal, dari, sifat_surat, file_path, file_original_name)
            VALUES
                ('${IDS.smBiasa}', 'sesditjen', 901, 2026, 'SM-901/2026', '2026-03-01', 'Surat biasa bersih', 'Kanwil A', 'Biasa', '${BLOB.clean}', 'surat-bersih.pdf'),
                ('${IDS.smQuarantined}', 'sesditjen', 902, 2026, 'SM-902/2026', '2026-03-01', 'Surat terkarantina', 'Kanwil B', 'Biasa', '${BLOB.infected}', 'virus.pdf');

            INSERT INTO arsip (id, unit_kerja_id, jenis_arsip, tahun, nomor_berkas, uraian_berkas, klasifikasi_keamanan)
            VALUES
                ('${IDS.arsipRahasia}', 'sesditjen', 'masuk', 2026, 'R-901', 'Berkas rahasia negara', 'rahasia');

            INSERT INTO file_attachments (
                id, entity_type, entity_id, file_name, file_url, storage_access,
                sha256, size_bytes, malware_scan_status, integrity_status
            ) VALUES
                ('${IDS.attClean}', 'surat_masuk', '${IDS.smBiasa}', 'surat-bersih.pdf', '${BLOB.clean}', 'private',
                 '${'a'.repeat(64)}', 1024, 'clean', 'verified'),
                ('${IDS.attInfected}', 'surat_masuk', '${IDS.smQuarantined}', 'virus.pdf', '${BLOB.infected}', 'private',
                 '${'b'.repeat(64)}', 1024, 'infected', 'verified'),
                ('${IDS.attRahasia}', 'arsip', '${IDS.arsipRahasia}', 'rahasia.pdf', '${BLOB.rahasia}', 'private',
                 '${'c'.repeat(64)}', 2048, 'clean', 'verified');
        `);

        app = express();
        app.use('/api/files', fileAccessRouter);
    }, 90_000);

    afterAll(async () => {
        holder.db = null;
        await database?.close();
    });

    beforeEach(async () => {
        holder.user = PENGGUNA.tu;
        holder.downloadFile.mockReset();
        await database.exec('DELETE FROM audit_log; DELETE FROM record_access_grants;');
    });

    it('mengalirkan PDF bersih dengan header sandbox keamanan penuh dan mencatat baris audit_log', async () => {
        holder.downloadFile.mockResolvedValue({
            stream: Readable.from([Buffer.from('%PDF-1.7 test')]),
            mimeType: 'application/pdf',
            fileName: 'surat-bersih.pdf',
        });

        const res = await request(app)
            .get(`/api/files/surat_masuk/${IDS.smBiasa}`)
            .expect(200);

        expect(res.headers['content-type']).toContain('application/pdf');
        expect(res.headers['content-disposition']).toContain('inline');
        expect(res.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
        expect(res.headers['cache-control']).toBe('private, no-store, max-age=0');
        expect(res.headers['x-content-type-options']).toBe('nosniff');

        const audits = await database.query<{ action: string; entity_type: string; entity_id: string }>(
            'SELECT action, entity_type, entity_id FROM audit_log',
        );
        expect(audits.rows).toEqual([
            { action: 'view', entity_type: 'surat_masuk', entity_id: IDS.smBiasa },
        ]);
    });

    it('memaksa MIME tidak aman (text/html) menjadi application/octet-stream + attachment', async () => {
        holder.downloadFile.mockResolvedValue({
            stream: Readable.from([Buffer.from('<html><script>alert(1)</script></html>')]),
            mimeType: 'text/html',
            fileName: 'berbahaya.html',
        });

        const res = await request(app)
            .get(`/api/files/attachment/${IDS.attClean}`)
            .expect(200);

        expect(res.headers['content-type']).toContain('application/octet-stream');
        expect(res.headers['content-disposition']).toContain('attachment');
    });

    it('menolak berkas terkarantina (infected) dengan 423 tanpa pernah memanggil blobStorageService', async () => {
        const res = await request(app)
            .get(`/api/files/surat_masuk/${IDS.smQuarantined}`)
            .expect(423);

        expect(res.body).toMatchObject({ error: 'File quarantined' });
        expect(holder.downloadFile).not.toHaveBeenCalled();

        const attRes = await request(app)
            .get(`/api/files/attachment/${IDS.attInfected}`)
            .expect(423);
        expect(attRes.body).toMatchObject({ error: 'File quarantined' });
        expect(holder.downloadFile).not.toHaveBeenCalled();
    });

    it('menolak akses lintas unit (dir_bppt membaca berkas sesditjen) dengan 404', async () => {
        holder.user = PENGGUNA.bppt;

        const res = await request(app)
            .get(`/api/files/surat_masuk/${IDS.smBiasa}`)
            .expect(404);

        expect(res.body).toMatchObject({ error: 'File not found' });
        expect(holder.downloadFile).not.toHaveBeenCalled();
    });

    it('menegakkan grant pada arsip rahasia: 404 tanpa grant, 200 view dengan grant view (last_used_at tercatat), 403 saat ?download=1', async () => {
        // 1. Tanpa grant -> 404 fail-closed
        await request(app)
            .get(`/api/files/attachment/${IDS.attRahasia}`)
            .expect(404);
        expect(holder.downloadFile).not.toHaveBeenCalled();

        // 2. Sisipkan grant aktif berjenis view-only
        const inserted = await database.query<{ id: string }>(
            `INSERT INTO record_access_grants (
                requester_id, target_user_id, entity_type, entity_id, unit_kerja_id,
                required_classification, purpose, access_mode, status,
                decided_by, decided_at, decision_reason, expires_at
            ) VALUES (
                $2, $2, 'arsip', $1, 'sesditjen',
                'rahasia', 'Kebutuhan penayangan arsip rahasia untuk telaah resmi', 'view', 'approved',
                $3, now(), 'Disetujui hanya untuk tayang di layar', now() + interval '1 day'
            ) RETURNING id`,
            [IDS.arsipRahasia, PENGGUNA.tu.id, PENGGUNA.superAdmin.id],
        );
        const grantId = inserted.rows[0].id;

        // 3. ?download=1 ditolak 403 karena access_mode='view'
        const dlRes = await request(app)
            .get(`/api/files/attachment/${IDS.attRahasia}?download=1`)
            .expect(403);
        expect(dlRes.body).toMatchObject({ error: 'Download not approved' });
        expect(holder.downloadFile).not.toHaveBeenCalled();

        // 4. Penayangan inline berhasil, mencatat last_used_at pada grant dan audit_log
        holder.downloadFile.mockResolvedValue({
            stream: Readable.from([Buffer.from('%PDF-1.7 rahasia')]),
            mimeType: 'application/pdf',
            fileName: 'rahasia.pdf',
        });
        await request(app)
            .get(`/api/files/attachment/${IDS.attRahasia}`)
            .expect(200);

        const used = await database.query<{ last_used_at: Date | null }>(
            'SELECT last_used_at FROM record_access_grants WHERE id = $1',
            [grantId],
        );
        expect(used.rows[0].last_used_at).not.toBeNull();

        const audits = await database.query<{ changes: any }>(
            "SELECT changes FROM audit_log WHERE entity_type = 'file_attachment' AND entity_id = $1",
            [IDS.attRahasia],
        );
        expect(audits.rows[0].changes).toMatchObject({
            grantId,
            accessMode: 'view',
            classification: 'rahasia',
        });
    });
});

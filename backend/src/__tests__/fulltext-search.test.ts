import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema';
import { PENGGUNA, bootRangkaianDatabase, seedRangkaianFixture } from './helpers/rangkaian-pglite';

const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock('../config/database', () => ({
    get db() { return holder.db; },
    pool: { query: async () => { throw new Error('pool tidak dipakai dalam uji PGlite ini'); } },
}));

const { fullTextSearchService } = await import('../services/fulltext-search.service');

const ID = {
    nomorMatch: '70000000-0000-4000-8000-000000000001',
    perihalMatch: '70000000-0000-4000-8000-000000000002',
    ocrMatch: '70000000-0000-4000-8000-000000000003',
    relatedOcr: '70000000-0000-4000-8000-000000000004',
    rahasiaOcr: '70000000-0000-4000-8000-000000000005',
    unitLain: '70000000-0000-4000-8000-000000000006',
    literalWildcard: '70000000-0000-4000-8000-000000000007',
};

describe('FullTextSearchService (PGlite nyata)', () => {
    let database: PGlite;

    beforeAll(async () => {
        database = await bootRangkaianDatabase();
        holder.db = drizzle(database, { schema });
        await seedRangkaianFixture(database);

        await database.exec(`
            INSERT INTO arsip (
                id, unit_kerja_id, jenis_arsip, tahun, nomor_berkas, uraian_berkas,
                nomor_surat_original, perihal_original, extracted_text, keterangan,
                jra_kode, jra_uraian, klasifikasi_keamanan, created_at
            ) VALUES
                ('${ID.nomorMatch}', 'sesditjen', 'masuk', 2026, 'B-001', 'Berkas pengadaan umum',
                 'ND-123/BPN/2026', 'Surat biasa', 'Isi dokumen lain', 'Catatan',
                 'PT.01', 'Pertanahan', 'biasa', '2026-03-01 10:00:00'),
                ('${ID.perihalMatch}', 'sesditjen', 'masuk', 2026, 'B-002', 'Uraian singkat',
                 'SM-002/2026', 'Laporan pengadaan tanah jalan tol', 'Ringkasan proyek jalan', NULL,
                 'PT.02', 'Pengadaan Tanah', 'biasa', '2026-03-02 10:00:00'),
                ('${ID.ocrMatch}', 'sesditjen', 'keluar', 2025, 'B-003', 'Arsip sertifikat',
                 'SK-003/2025', 'Dokumen teknis', 'Bersama ini disampaikan kajian pengadaan tanah dan infrastruktur strategis nasional untuk wilayah kabupaten.', 'Keterangan OCR',
                 'PT.03', 'Infrastruktur', 'biasa', '2026-03-03 10:00:00'),
                ('${ID.relatedOcr}', 'sesditjen', 'keluar', 2025, 'B-004', 'Arsip terkait infrastruktur',
                 'SK-004/2025', 'Nota teknis lanjutan', 'Evaluasi infrastruktur strategis kabupaten beserta dokumen pendukung pengadaan.', NULL,
                 'PT.03', 'Infrastruktur', 'biasa', '2026-03-04 10:00:00'),
                ('${ID.rahasiaOcr}', 'sesditjen', 'masuk', 2026, 'B-005', 'Berkas rahasia pengadaan',
                 'R-005/2026', 'Rahasia koordinasi', 'Rahasia pengadaan tanah sensitif tingkat tinggi.', NULL,
                 'PT.04', 'Rahasia', 'rahasia', '2026-03-05 10:00:00'),
                ('${ID.unitLain}', 'dir_bppt', 'masuk', 2026, 'B-006', 'Berkas unit lain',
                 'ND-123/BPN/2026', 'Pengadaan tanah unit lain', 'Pengadaan tanah unit lain', NULL,
                 'PT.01', 'Pertanahan', 'biasa', '2026-03-06 10:00:00'),
                ('${ID.literalWildcard}', 'sesditjen', 'masuk', 2026, 'B-007', 'Target capaian 100% (C++)',
                 'SM-007/2026', 'Evaluasi 100%_(tahap-1)', 'Capaian realisasi 100%_(tahap-1) untuk modul (C++).', NULL,
                 'PT.05', 'Evaluasi', 'biasa', '2026-03-07 10:00:00');
        `);
    }, 90_000);

    afterAll(async () => {
        holder.db = null;
        await database?.close();
    });

    it('menjalankan pencarian SQL nyata, memeringkat kecocokan nomor/perihal/OCR, menyoroti frasa, dan menyaring stopword', async () => {
        const res = await fullTextSearchService.search({
            query: 'pengadaan tanah',
            unitKerjaId: 'sesditjen',
            securityClassifications: ['biasa'],
            user: PENGGUNA.tu,
            sortBy: 'relevance',
        });

        expect(res.searchTerms).toEqual(['pengadaan', 'tanah']);
        expect(res.total).toBe(2);
        expect(res.page).toBe(1);
        expect(res.totalPages).toBe(1);
        // Kecocokan pada perihal (skor 8 + jraUraian 4 = 12) harus berada di atas kecocokan OCR saja (skor 5)
        expect(res.data.map(r => r.id)).toEqual([ID.perihalMatch, ID.ocrMatch]);
        expect(res.data[0].matchedFields).toContain('perihal');
        expect(res.data[0].matchScore).toBeGreaterThan(res.data[1].matchScore);
        expect(res.data[1].matchedFields).toContain('extractedText');
        expect(res.data[1].highlightedText).toContain('**pengadaan tanah**');
        expect(res.data[1].matchSnippet).toContain('pengadaan tanah');
    });

    it('memprioritaskan kecocokan nomor surat persis dan menegakkan isolasi unit kerja', async () => {
        const res = await fullTextSearchService.search({
            query: 'ND-123/BPN/2026',
            unitKerjaId: 'sesditjen',
            securityClassifications: ['biasa'],
            user: PENGGUNA.tu,
        });

        expect(res.total).toBe(1);
        expect(res.data[0].id).toBe(ID.nomorMatch);
        expect(res.data[0].matchedFields).toContain('nomorSurat');
        expect(res.data[0].matchScore).toBeGreaterThanOrEqual(10);
        expect(res.data[0].matchSnippet).toBe('Nomor: ND-123/BPN/2026');
    });

    it('menerapkan filter jenisArsip, tahun, dan klasifikasi keamanan (fail-closed untuk [] dan terisolasi untuk rahasia)', async () => {
        const keluar2025 = await fullTextSearchService.search({
            query: 'pengadaan tanah',
            unitKerjaId: 'sesditjen',
            jenisArsip: 'keluar',
            tahun: 2025,
            securityClassifications: ['biasa'],
            user: PENGGUNA.tu,
        });
        expect(keluar2025.data.map(r => r.id)).toEqual([ID.ocrMatch]);

        const failClosed = await fullTextSearchService.search({
            query: 'pengadaan tanah',
            unitKerjaId: 'sesditjen',
            securityClassifications: [],
            user: PENGGUNA.tu,
        });
        expect(failClosed.total).toBe(0);
        expect(failClosed.data).toEqual([]);

        // Tanpa izin akses eksplisit (record_access_grants), isi OCR arsip rahasia tidak
        // pernah dicocokkan meskipun pemanggil adalah super_admin.
        const withoutGrant = await fullTextSearchService.search({
            query: 'sensitif tingkat tinggi',
            unitKerjaId: 'sesditjen',
            securityClassifications: null,
            user: PENGGUNA.superAdmin,
        });
        expect(withoutGrant.total).toBe(0);

        // Setelah grant aktif disetujui untuk arsip rahasia tersebut, pencarian OCR menemukan
        // dan menyoroti cuplikan isi berkasnya.
        await database.query(
            `INSERT INTO record_access_grants (
                requester_id, target_user_id, entity_type, entity_id, unit_kerja_id,
                required_classification, purpose, access_mode, status,
                decided_by, decided_at, decision_reason, expires_at
            ) VALUES (
                $2, $2, 'arsip', $1, 'sesditjen',
                'rahasia', 'Keperluan audit resmi untuk verifikasi isi arsip rahasia', 'view', 'approved',
                $3, now(), 'Disetujui untuk kebutuhan audit resmi', now() + interval '1 day'
            )`,
            [ID.rahasiaOcr, PENGGUNA.tu.id, PENGGUNA.superAdmin.id],
        );
        try {
            const withGrant = await fullTextSearchService.search({
                query: 'sensitif tingkat tinggi',
                unitKerjaId: 'sesditjen',
                securityClassifications: null,
                user: PENGGUNA.tu,
            });
            expect(withGrant.data.map(r => r.id)).toEqual([ID.rahasiaOcr]);
            expect(withGrant.data[0].highlightedText).toContain('**sensitif tingkat tinggi**');
        } finally {
            await database.query(`DELETE FROM record_access_grants WHERE entity_id = $1`, [ID.rahasiaOcr]);
        }
    });

    it('menjaga wildcard SQL (% dan _) dan metakarakter regex ((C++)) tetap harfiah saat mencocokkan dan menyorot', async () => {
        const res = await fullTextSearchService.search({
            query: '100%_(tahap-1)',
            unitKerjaId: 'sesditjen',
            securityClassifications: ['biasa'],
            user: PENGGUNA.tu,
        });
        expect(res.total).toBe(1);
        expect(res.data[0].id).toBe(ID.literalWildcard);
        expect(res.data[0].highlightedText).toContain('**100%_(tahap-1)**');

        const regexMeta = await fullTextSearchService.search({
            query: '(C++)',
            unitKerjaId: 'sesditjen',
            securityClassifications: ['biasa'],
            user: PENGGUNA.tu,
        });
        expect(regexMeta.total).toBe(1);
        expect(regexMeta.data[0].id).toBe(ID.literalWildcard);
        expect(regexMeta.data[0].highlightedText).toContain('**(C++)**');
    });

    it('getSuggestions mengembalikan saran nomor & perihal sesuai unit dan klasifikasi', async () => {
        const suggestions = await fullTextSearchService.getSuggestions(
            'pengadaan',
            'sesditjen',
            10,
            ['biasa'],
        );
        expect(suggestions).toContain('Laporan pengadaan tanah jalan tol');
        expect(suggestions).not.toContain('Rahasia koordinasi');
        expect(suggestions).not.toContain('Pengadaan tanah unit lain');
    });

    it('searchByKeywords menemukan arsip berdasarkan kata kunci OCR sambil menghormati hak akses pengguna', async () => {
        const res = await fullTextSearchService.searchByKeywords(
            ['infrastruktur', 'sensitif'],
            'sesditjen',
            { user: PENGGUNA.tu, securityClassifications: ['biasa'] },
        );
        const ids = res.data.map(r => r.id);
        expect(ids).toContain(ID.ocrMatch);
        expect(ids).toContain(ID.relatedOcr);
        expect(ids).not.toContain(ID.rahasiaOcr);
        expect(res.total).toBe(2);
    });

    it('getRelatedDocuments mengembalikan dokumen terkait di unit yang sama tanpa menyertakan dokumen sumber atau arsip rahasia', async () => {
        const related = await fullTextSearchService.getRelatedDocuments(
            ID.ocrMatch,
            'sesditjen',
            5,
            ['biasa'],
            PENGGUNA.tu,
        );
        expect(related.map(r => r.id)).toEqual([ID.relatedOcr]);

        // Dokumen rahasia tidak boleh menghasilkan dokumen terkait untuk staf/admin unit tanpa izin
        const deniedRelated = await fullTextSearchService.getRelatedDocuments(
            ID.rahasiaOcr,
            'sesditjen',
            5,
            ['biasa'],
            PENGGUNA.tu,
        );
        expect(deniedRelated).toEqual([]);
    });
});

// Real PostgreSQL multi-connection concurrency & migration 0059 index plan suite.
// Executed in CI across PostgreSQL 16/17/18 via `npm run test:postgres-locks`.
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { dbState } from './helpers/db-proxy.js';
import { createRangkaianTestDatabase, type RangkaianTestDatabase, type TestUser } from './helpers/rangkaian-db.js';

vi.mock('../src/config/database', () => import('./helpers/db-proxy.js'));
vi.mock('../src/config/database.js', () => import('./helpers/db-proxy.js'));

const { FileFixityService } = await import('../src/services/file-fixity.service.js');
const { archiveLendingService } = await import('../src/services/archive-lending.service.js');
const { arsipService } = await import('../src/services/arsip.service.js');
const { jakartaDate } = await import('../src/utils/jakarta-date.js');

const UNIT = 'sesditjen';
const PAYLOAD = Buffer.from('%PDF-1.7 concurrent fixity check payload');
const PAYLOAD_SHA = createHash('sha256').update(PAYLOAD).digest('hex');

function collectPlanIndexNames(node: any, out: string[] = []): string[] {
    if (!node || typeof node !== 'object') return out;
    if (typeof node['Index Name'] === 'string') out.push(node['Index Name']);
    if (Array.isArray(node.Plans)) {
        for (const child of node.Plans) collectPlanIndexNames(child, out);
    }
    return out;
}

const adaPostgres = Boolean(process.env.TEST_POSTGRES_URL);

describe.skipIf(!adaPostgres)('Konkurensi PostgreSQL nyata (SKIP LOCKED, double-borrow, advisory lock) & indeks migrasi 0059', () => {
    let h: RangkaianTestDatabase;
    let tu: TestUser;

    beforeAll(async () => {
        h = await createRangkaianTestDatabase('concurrencylocks');
        dbState.db = h.db;
        await h.seedUnits();
        tu = await h.seedUser('admin_unit', UNIT);
    }, 120_000);

    afterAll(async () => {
        await h?.close();
    });

    it('FileFixityService: dua worker bersamaan memakai FOR UPDATE SKIP LOCKED mengklaim berkas berbeda tanpa duplikasi', async () => {
        const att1 = '81000000-0000-4000-8000-000000000001';
        const att2 = '81000000-0000-4000-8000-000000000002';
        await h.pool.query(
            `INSERT INTO file_attachments (
                id, entity_type, entity_id, file_name, file_url, storage_access,
                sha256, size_bytes, malware_scan_status, integrity_status
             ) VALUES
                ($1, 'arsip', '81000000-0000-4000-8000-000000000011', 'f1.pdf', 'https://store.private.blob.vercel-storage.com/f1.pdf', 'private', $3, $4, 'clean', 'verified'),
                ($2, 'arsip', '81000000-0000-4000-8000-000000000012', 'f2.pdf', 'https://store.private.blob.vercel-storage.com/f2.pdf', 'private', $3, $4, 'clean', 'verified')`,
            [att1, att2, PAYLOAD_SHA, PAYLOAD.length],
        );
        await h.pool.query(
            `INSERT INTO file_fixity_jobs (attachment_id, next_check_at)
             VALUES ($1, now() - interval '1 hour'), ($2, now() - interval '1 hour')`,
            [att1, att2],
        );

        const claimedByWorker: string[] = [];
        let releaseGate!: () => void;
        let arrived = 0;
        const bothClaimed = new Promise<void>((resolve) => { releaseGate = resolve; });

        const makeDownload = (workerLabel: string) => async (locator: string) => {
            claimedByWorker.push(`${workerLabel}:${locator}`);
            arrived += 1;
            if (arrived === 2) releaseGate();
            await Promise.race([bothClaimed, new Promise((r) => setTimeout(r, 1500))]);
            return { stream: Readable.from([PAYLOAD]), mimeType: 'application/pdf', fileName: 'fixity.pdf' };
        };

        const config = {
            batchSize: 1,
            intervalSeconds: 86_400,
            retrySeconds: 300,
            maximumBytes: 50 * 1024 * 1024,
            timeoutMs: 10_000,
        };
        const [r1, r2] = await Promise.all([
            new FileFixityService(h.pool, makeDownload('w1')).run(config),
            new FileFixityService(h.pool, makeDownload('w2')).run(config),
        ]);

        expect(r1.checked + r2.checked).toBe(2);
        expect(r1.matched + r2.matched).toBe(2);
        const locators = claimedByWorker.map((entry) => entry.split(':').slice(1).join(':'));
        expect(new Set(locators).size).toBe(2);
    });

    it('archiveLendingService.borrow: dua peminjam bersamaan pada arsip sama -> tepat satu berhasil dan satu gagal tanpa baris aktif ganda', async () => {
        const arsipId = '82000000-0000-4000-8000-000000000001';
        await h.pool.query(
            `INSERT INTO arsip (id, unit_kerja_id, jenis_arsip, tahun, nomor_berkas, uraian_berkas, klasifikasi_keamanan, lending_status)
             VALUES ($1, $2, 'masuk', 2026, 'RACE-LEND-1', 'Arsip uji balapan peminjaman', 'biasa', 'available')`,
            [arsipId, UNIT],
        );
        const dueDate = jakartaDate(new Date(Date.now() + 7 * 86_400_000));

        // Tahan kunci baris arsip di koneksi terpisah lalu lepaskan serentak agar kedua transaksi benar-benar beradu.
        const blocker = await h.pool.connect();
        await blocker.query('BEGIN');
        await blocker.query('SELECT id FROM arsip WHERE id = $1 FOR UPDATE', [arsipId]);

        const borrowAttempt = (name: string) => archiveLendingService.borrow(
            {
                lendingType: 'arsip',
                arsipId,
                borrowerId: tu.id,
                borrowerName: name,
                dueDate,
                purpose: 'Uji konkurensi peminjaman ganda',
            },
            UNIT,
            { userId: tu.id, userEmail: tu.email },
            ['biasa'],
        );

        let settled: PromiseSettledResult<any>[];
        try {
            const pending = Promise.allSettled([borrowAttempt('Peminjam A'), borrowAttempt('Peminjam B')]);
            await new Promise((r) => setTimeout(r, 150));
            await blocker.query('COMMIT');
            settled = await pending;
        } finally {
            blocker.release();
        }

        const ok = settled.filter((s) => s.status === 'fulfilled');
        const fail = settled.filter((s) => s.status === 'rejected');
        expect(ok).toHaveLength(1);
        expect(fail).toHaveLength(1);

        const activeRows = await h.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM archive_lending WHERE arsip_id = $1 AND status IN ('borrowed', 'overdue')`,
            [arsipId],
        );
        expect(activeRows[0].n).toBe(1);
    });

    it('arsipService.create (tolakNomorBerkasGanda): pg_advisory_xact_lock mencegah dua nomor berkas identik lolos bersamaan', async () => {
        const nomor = 'ADV-LOCK-2026-001';
        const buat = (uraian: string) => arsipService.create(
            {
                unitKerjaId: UNIT,
                jenisArsip: 'masuk',
                tahun: 2026,
                nomorBerkas: nomor,
                uraianBerkas: uraian,
                klasifikasiKeamanan: 'biasa',
            } as any,
            { userId: tu.id, userEmail: tu.email },
            { tolakNomorBerkasGanda: true, sumber: 'manual' },
        );

        const results = await Promise.allSettled([buat('Arsip A'), buat('Arsip B')]);
        const fulfilled = results.filter((r) => r.status === 'fulfilled');
        const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);
        expect(rejected[0].reason).toMatchObject({ statusCode: 409 });

        const rows = await h.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM arsip WHERE unit_kerja_id = $1 AND tahun = 2026 AND nomor_berkas = $2',
            [UNIT, nomor],
        );
        expect(rows[0].n).toBe(1);
    });

    it('migrasi 0059: memverifikasi fillfactor=70, indeks pg_trgm/antrean scan, dan rencana EXPLAIN memakai indeks trigram', async () => {
        const fill = await h.query<{ reloptions: string[] | null }>(
            `SELECT reloptions FROM pg_class WHERE relname = 'shared_rate_limits'`,
        );
        expect(fill[0].reloptions).toContain('fillfactor=70');

        const expectedIndexes = [
            'surat_masuk_perihal_trgm_idx',
            'surat_masuk_dari_trgm_idx',
            'surat_keluar_perihal_trgm_idx',
            'surat_keluar_kepada_trgm_idx',
            'idx_perf_trgm_surat_masuk_nomor_raw',
            'idx_perf_trgm_surat_masuk_kepada',
            'idx_perf_trgm_surat_masuk_keterangan',
            'idx_perf_trgm_surat_keluar_nomor_raw',
            'idx_perf_trgm_dosir_judul',
            'idx_perf_trgm_dosir_kode',
            'idx_perf_trgm_dosir_deskripsi',
            'idx_perf_trgm_arsip_nomor_berkas',
            'idx_perf_trgm_arsip_uraian_berkas',
            'idx_perf_trgm_arsip_nomor_surat_orig',
            'idx_perf_trgm_arsip_perihal_orig',
            'idx_perf_trgm_arsip_kode_klasifikasi',
            'idx_perf_trgm_arsip_keterangan',
            'arsip_fulltext_fts_gin_idx',
            'idx_file_attachments_scan_work_queue',
        ];
        const existing = await h.query<{ indexname: string }>(
            `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
            [expectedIndexes],
        );
        expect(existing.map((r) => r.indexname).sort()).toEqual([...expectedIndexes].sort());

        const droppedQueueIndex = await h.query<{ indexname: string }>(
            `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_file_attachments_pending_scan_queue'`,
        );
        expect(droppedQueueIndex).toHaveLength(0);

        // Verifikasi planner Postgres menggunakan indeks trigram 0049/0059 pada kueri ILIKE
        const client = await h.pool.connect();
        try {
            await client.query('BEGIN');
            await client.query('SET LOCAL enable_seqscan = off');
            const smExplain = await client.query(
                `EXPLAIN (FORMAT JSON) SELECT id FROM surat_masuk WHERE perihal ILIKE '%pertanahan%'`,
            );
            const arsipExplain = await client.query(
                `EXPLAIN (FORMAT JSON) SELECT id FROM arsip WHERE uraian_berkas ILIKE '%pertanahan%'`,
            );
            await client.query('ROLLBACK');

            expect(collectPlanIndexNames(smExplain.rows[0]['QUERY PLAN'][0].Plan)).toContain('surat_masuk_perihal_trgm_idx');
            expect(collectPlanIndexNames(arsipExplain.rows[0]['QUERY PLAN'][0].Plan)).toContain('idx_perf_trgm_arsip_uraian_berkas');
        } finally {
            client.release();
        }
    });
});
